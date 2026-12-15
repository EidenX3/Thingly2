import crypto from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import {
  calculateCartTotals,
  computeTotalStock,
  FIXED_CHECKOUT_COUNTRY,
  getVariantImageSource,
  isValidBangladeshPhoneNumber,
  isSafeProductImageSource,
  isSafeReviewImageSource,
  isSafeReviewVideoSource,
  normalizePhoneNumber,
  normalizeStoreSettings,
  normalizeTagRules,
  phoneNumbersMatch,
  resolveProductBadge,
  slugify,
  validateCheckoutInput,
  validateCouponForSubtotal,
  verifyOrderTrackingOtp,
} from '../src/lib/catalog-utils.ts';
import { INITIAL_STORE_SETTINGS } from '../src/lib/seed-data.ts';
import type {
  Address,
  Category,
  CheckoutPayload,
  Coupon,
  CustomerSummary,
  FulfillmentStatus,
  Order,
  PaymentStatus,
  Product,
  ProductVariant,
  Review,
  ReviewMediaItem,
  StoreSettings,
  TagRulesSettings,
  UserProfile,
} from '../src/lib/types.ts';
import {
  decimalToNumber,
  mapAddressToDto,
  mapCategoryToDto,
  mapCouponToDto,
  mapOrderToDto,
  mapProductToDto,
  mapReviewToDto,
  mapSettingValueToDto,
  mapUserToProfile,
  parseProductSpecs,
  roundMoney,
  type ProductWithRelations,
} from './mappers.ts';
import { getStorageKeyFromUrl } from './media-storage.ts';

export class AppError extends Error {
  readonly statusCode: number;
  readonly fieldErrors?: Record<string, string>;

  constructor(statusCode: number, message: string, fieldErrors?: Record<string, string>) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.fieldErrors = fieldErrors;
  }
}

export type StoreDbClient = PrismaClient;
type TxClient = Prisma.TransactionClient;

const STORE_SETTINGS_KEY = 'store_settings';
const PRODUCT_RELATIONS = {
  media: { orderBy: { sortOrder: 'asc' as const } },
  variants: { include: { media: true }, orderBy: { sortOrder: 'asc' as const } },
  productTags: { include: { tag: true } },
};

function isPersistableProductMediaUrl(url: string): boolean {
  return (
    /^https:\/\//i.test(url) ||
    /^\/products\/[a-z0-9._/-]+$/i.test(url) && !url.includes('..') ||
    /^\/uploads\/(products|reviews)\/[a-z0-9][a-z0-9._-]{0,159}\.(png|jpe?g|webp|gif|mp4|webm|ogg|mov)$/i.test(url) ||
    /^svg:[a-z0-9-]+$/i.test(url)
  );
}

function createOrderNumber(): string {
  const num = crypto.randomInt(100000, 999999);
  return `TH-${num}`;
}

export class StoreRepository {
  private readonly prisma: StoreDbClient;

  constructor(prisma: StoreDbClient) {
    this.prisma = prisma;
  }

  private async loadSettingsFromDb(db: TxClient | StoreDbClient = this.prisma): Promise<StoreSettings> {
    const row = await db.storeSetting.findUnique({ where: { key: STORE_SETTINGS_KEY } });
    return mapSettingValueToDto(row?.value);
  }

  private async recordAdminMutationTx(
    tx: TxClient,
    actorUserId: string | undefined,
    action: string,
    entityType: string,
    entityId?: string,
    metadata?: Record<string, unknown>,
  ): Promise<void> {
    await tx.auditLog.create({
      data: {
        actorUserId: actorUserId || null,
        action,
        entityType,
        entityId: entityId ?? null,
        ...(metadata ? { metadata: metadata as unknown as Prisma.InputJsonValue } : {}),
      },
    });
  }

  private async recomputeProductRatingTx(tx: TxClient, productId: string): Promise<void> {
    const approved = await tx.review.findMany({
      where: { productId, status: 'APPROVED' },
      select: { rating: true },
    });
    if (approved.length === 0) {
      await tx.product.update({
        where: { id: productId },
        data: { reviewCount: 0, rating: 0.0 },
      });
      return;
    }
    const avg = approved.reduce((sum, r) => sum + r.rating, 0) / approved.length;
    const rounded = Math.round(avg * 10) / 10;
    await tx.product.update({
      where: { id: productId },
      data: { reviewCount: approved.length, rating: rounded },
    });
  }

  private async syncProductBadgesWithRulesTx(tx: TxClient, rules: TagRulesSettings): Promise<void> {
    const products = await tx.product.findMany();
    for (const prod of products) {
      const mode = prod.badgeMode.toLowerCase() as 'auto' | 'manual' | 'none';
      const nextBadge = resolveProductBadge(
        { badge: prod.badge ?? undefined, badgeMode: mode, salesCount: prod.salesCount },
        rules,
      );
      if (nextBadge !== prod.badge) {
        await tx.product.update({
          where: { id: prod.id },
          data: { badge: nextBadge ?? null },
        });
      }
    }
  }

  private async persistProductRelationsTx(
    tx: TxClient,
    productId: string,
    images: string[],
    imageNames: Record<string, string>,
    variants: ProductVariant[],
    tags: string[],
  ): Promise<void> {
    const existingMedia = await tx.productMedia.findMany({ where: { productId } });
    const imageSet = new Set(images);
    const obsoleteMediaIds = existingMedia.filter((m) => !imageSet.has(m.url)).map((m) => m.id);
    if (obsoleteMediaIds.length > 0) {
      await tx.productMedia.deleteMany({ where: { id: { in: obsoleteMediaIds } } });
    }

    const mediaIds = new Map<string, string>();
    for (let index = 0; index < images.length; index++) {
      const url = images[index];
      const existing = existingMedia.find((media) => media.url === url);
      const displayName = String(
        imageNames[url] || url.split('/').pop() || 'Product image ' + (index + 1),
      ).slice(0, 120);
      const storageKey = getStorageKeyFromUrl(url) ?? null;
      const row = existing
        ? await tx.productMedia.update({
            where: { id: existing.id },
            data: { displayName, sortOrder: index, storageKey },
          })
        : await tx.productMedia.create({
            data: {
              productId,
              url,
              displayName,
              mediaType: 'IMAGE',
              storageKey,
              sortOrder: index,
            },
          });
      mediaIds.set(url, row.id);
    }

    const normalizedVariants = variants.map((variant, sortOrder) => ({
      ...variant,
      id: String(variant.id || crypto.randomUUID()),
      name: variant.name.trim().slice(0, 160),
      sku: variant.sku.trim().slice(0, 100),
      colorOption: variant.colorOption.trim().slice(0, 100),
      plugOption: variant.plugOption.trim().slice(0, 100),
      price: roundMoney(Math.max(0, variant.price)),
      stock: Math.max(0, Math.floor(variant.stock)),
      sortOrder,
    }));
    const variantIds = normalizedVariants.map((variant) => variant.id);
    await tx.productVariant.deleteMany({
      where: { productId, ...(variantIds.length > 0 ? { id: { notIn: variantIds } } : {}) },
    });
    for (const variant of normalizedVariants) {
      const conflict = await tx.productVariant.findUnique({ where: { id: variant.id } });
      if (conflict && conflict.productId !== productId) {
        throw new AppError(409, 'A variant identifier is already assigned to another product.');
      }
      await tx.productVariant.upsert({
        where: { id: variant.id },
        create: {
          id: variant.id,
          productId,
          name: variant.name || 'Standard Option',
          colorOption: variant.colorOption || 'Default',
          plugOption: variant.plugOption || 'None',
          sku: variant.sku,
          price: variant.price,
          stock: variant.stock,
          mediaId: variant.imageUrl ? mediaIds.get(variant.imageUrl) ?? null : null,
          sortOrder: variant.sortOrder,
        },
        update: {
          name: variant.name || 'Standard Option',
          colorOption: variant.colorOption || 'Default',
          plugOption: variant.plugOption || 'None',
          sku: variant.sku,
          price: variant.price,
          stock: variant.stock,
          mediaId: variant.imageUrl ? mediaIds.get(variant.imageUrl) ?? null : null,
          sortOrder: variant.sortOrder,
        },
      });
    }

    await tx.productTag.deleteMany({ where: { productId } });
    const cleanedTags = Array.from(
      new Map(
        tags.map((tag) => [tag.trim().toLocaleLowerCase(), tag.trim().slice(0, 60)]),
      ).values(),
    ).filter(Boolean);
    for (const name of cleanedTags) {
      const stem = slugify(name).slice(0, 68) || 'tag';
      const suffix = crypto.createHash('sha256').update(name.toLowerCase()).digest('hex').slice(0, 8);
      const slug = stem + '-' + suffix;
      const tag = await tx.tag.upsert({
        where: { slug },
        create: {
          name,
          slug,
          isSystem: ['trending', 'viral', 'limited run', 'giftable', 'rgb', 'wireless'].includes(
            name.toLowerCase(),
          ),
        },
        update: { name },
      });
      await tx.productTag.create({ data: { productId, tagId: tag.id } });
    }
  }

  async syncFirebaseUser(input: {
    firebaseUid: string;
    email?: string;
    fullName?: string;
    phone?: string;
    photoURL?: string;
  }): Promise<UserProfile> {
    const firebaseUid = String(input.firebaseUid || '').trim();
    const email = String(input.email || '').trim().toLowerCase().slice(0, 191);
    const fullName = String(input.fullName || '').trim().slice(0, 120);
    if (!firebaseUid || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new AppError(400, 'Verified Firebase user identity is incomplete.');
    }

    const [byUid, byEmail] = await Promise.all([
      this.prisma.user.findUnique({ where: { firebaseUid }, include: { adminPermissions: true } }),
      this.prisma.user.findUnique({ where: { email }, include: { adminPermissions: true } }),
    ]);
    if (byUid && byEmail && byUid.id !== byEmail.id) {
      throw new AppError(409, 'This verified email is already linked to another account.');
    }

    const existing = byUid ?? byEmail;
    if (existing?.accountStatus !== undefined && existing.accountStatus !== 'ACTIVE') {
      throw new AppError(403, 'This account is suspended or disabled.');
    }
    const profileFields = {
      firebaseUid,
      email,
      ...(fullName ? { fullName } : {}),
      phone: input.phone ? String(input.phone).trim().slice(0, 32) : existing?.phone ?? null,
      photoURL: input.photoURL ? String(input.photoURL).trim().slice(0, 512) : existing?.photoURL ?? null,
    };

    const user = existing
      ? await this.prisma.user.update({
          where: { id: existing.id },
          data: profileFields,
          include: { adminPermissions: true },
        })
      : await this.prisma.user.create({
          data: {
            ...profileFields,
            fullName: fullName || email.split('@')[0].slice(0, 120),
            role: 'CUSTOMER',
            accountStatus: 'ACTIVE',
          },
          include: { adminPermissions: true },
        });
    return mapUserToProfile(user);
  }

  async getUserById(userId: string): Promise<UserProfile | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { adminPermissions: true },
    });
    if (!user || user.accountStatus !== 'ACTIVE') {
      return null;
    }
    return mapUserToProfile(user);
  }

  async getUserByFirebaseUid(firebaseUid: string): Promise<UserProfile | null> {
    const user = await this.prisma.user.findUnique({
      where: { firebaseUid },
      include: { adminPermissions: true },
    });
    if (!user || user.accountStatus !== 'ACTIVE') return null;
    return mapUserToProfile(user);
  }

  async checkRegistration(input: { email?: string; phone?: string }): Promise<{
    emailRegistered: boolean;
    phoneRegistered: boolean;
  }> {
    const normalizedEmail = String(input.email || '').trim().toLowerCase();
    const normalizedPhone = normalizePhoneNumber(String(input.phone || ''));

    let emailRegistered = false;
    if (normalizedEmail) {
      const match = await this.prisma.user.findUnique({
        where: { email: normalizedEmail },
        select: { id: true },
      });
      emailRegistered = Boolean(match);
    }

    let phoneRegistered = false;
    if (normalizedPhone.length >= 6) {
      const usersWithPhone = await this.prisma.user.findMany({
        where: { phone: { not: null } },
        select: { phone: true },
      });
      phoneRegistered = usersWithPhone.some(
        (u) => u.phone && phoneNumbersMatch(u.phone, normalizedPhone),
      );
    }

    return { emailRegistered, phoneRegistered };
  }

  async getStorefrontData(): Promise<{
    categories: Category[];
    products: Product[];
    reviews: Review[];
    settings: StoreSettings;
  }> {
    const [categories, products, reviews, settings] = await Promise.all([
      this.prisma.category.findMany({
        where: { status: 'ACTIVE' },
        orderBy: { sortOrder: 'asc' },
      }),
      this.prisma.product.findMany({
        where: { status: 'ACTIVE' },
        orderBy: { createdAt: 'desc' },
        include: PRODUCT_RELATIONS,
      }),
      this.prisma.review.findMany({
        where: { status: 'APPROVED' },
        orderBy: { createdAt: 'desc' },
        include: { media: { orderBy: { sortOrder: 'asc' } } },
      }),
      this.loadSettingsFromDb(),
    ]);

    const mappedProducts = products.map((p) => {
      const dto = mapProductToDto(p);
      return {
        ...dto,
        badge: resolveProductBadge(dto, settings),
      };
    });

    return {
      categories: categories.map(mapCategoryToDto),
      products: mappedProducts,
      reviews: reviews.map(mapReviewToDto),
      settings,
    };
  }

  async validateCoupon(input: { code?: string; subtotal?: number }): Promise<Coupon> {
    const normalizedCode = String(input.code || '').trim().toUpperCase();
    if (!normalizedCode) {
      throw new AppError(400, 'Promo code is required.');
    }
    const couponRow = await this.prisma.coupon.findUnique({ where: { code: normalizedCode } });
    if (!couponRow) {
      throw new AppError(404, 'Promo code not recognized.');
    }
    const coupon = mapCouponToDto(couponRow);
    const check = validateCouponForSubtotal(coupon, Number(input.subtotal || 0));
    if (!check.valid) {
      throw new AppError(400, check.error || 'Promo code cannot be applied.');
    }
    return coupon;
  }

  async createOrderCheckout(input: {
    payload: CheckoutPayload;
    authUser?: UserProfile | null;
  }): Promise<{ order: Order; idempotentReplay: boolean }> {
    const { payload, authUser } = input;
    const normalizedPayload: CheckoutPayload = {
      ...payload,
      shippingMethod: 'STANDARD',
      shippingAddress: {
        ...payload.shippingAddress,
        country: FIXED_CHECKOUT_COUNTRY,
      },
    };

    const validationErrors = validateCheckoutInput(normalizedPayload);
    if (Object.keys(validationErrors).length > 0) {
      throw new AppError(400, 'Please complete all required checkout fields.', validationErrors);
    }

    const idempotencyKey = payload.idempotencyKey?.trim().slice(0, 128) || undefined;
    const normalizedPhone = normalizePhoneNumber(normalizedPayload.shippingAddress.phone);
    const cleanEmail = normalizedPayload.customerEmail.trim().toLowerCase();
    const cleanName = normalizedPayload.customerName.trim();
    const bkashNum =
      normalizedPayload.paymentMethod === 'ONLINE'
        ? normalizedPayload.bkashNumber?.trim()
        : undefined;
    const bkashTrx =
      normalizedPayload.paymentMethod === 'ONLINE'
        ? normalizedPayload.bkashTransactionId?.trim()
        : undefined;

    try {
      return await this.prisma.$transaction(async (tx) => {
      if (idempotencyKey) {
        const existing = await tx.order.findUnique({
          where: { idempotencyKey },
          include: { items: true, payments: { orderBy: { createdAt: 'desc' } } },
        });
        if (existing) {
          return { order: mapOrderToDto(existing), idempotentReplay: true };
        }
      }

      if (normalizedPayload.paymentMethod === 'ONLINE' && bkashTrx) {
        const duplicateTrx = await tx.payment.findFirst({
          where: {
            transactionId: bkashTrx,
            status: { in: ['PENDING_VERIFICATION', 'PAID'] },
          },
          select: { id: true },
        });
        if (duplicateTrx) {
          throw new AppError(
            409,
            'This bKash Transaction ID has already been used on another order.',
            { bkashTransactionId: 'Transaction ID already submitted.' },
          );
        }
      }

      const settings = await this.loadSettingsFromDb(tx);
      const uniqueProductIds = Array.from(
        new Set(normalizedPayload.items.map((item) => item.productId).filter(Boolean)),
      );
      if (uniqueProductIds.length === 0) {
        throw new AppError(400, 'Cart cannot be empty.');
      }

      // Row-level lock inside MySQL InnoDB transaction to prevent concurrent overselling
      if (typeof (tx as unknown as { $queryRawUnsafe?: unknown }).$queryRawUnsafe === 'function') {
        uniqueProductIds.sort();
        const placeholders = uniqueProductIds.map(() => '?').join(', ');
        await tx.$queryRawUnsafe(
          `SELECT id FROM products WHERE id IN (${placeholders}) FOR UPDATE`,
          ...uniqueProductIds,
        );
        const variantIds = Array.from(
          new Set(normalizedPayload.items.map((item) => item.variantId).filter(Boolean)),
        ).sort();
        if (variantIds.length > 0) {
          const variantPlaceholders = variantIds.map(() => '?').join(', ');
          await tx.$queryRawUnsafe(
            `SELECT id FROM product_variants WHERE id IN (${variantPlaceholders}) FOR UPDATE`,
            ...variantIds,
          );
        }
      }

      const productRows = await tx.product.findMany({
        where: { id: { in: uniqueProductIds } },
        include: PRODUCT_RELATIONS,
      });
      const productMap = new Map(productRows.map((p) => [p.id, mapProductToDto(p)]));

      // Aggregate requested quantity per (productId, variantId) to catch duplicate line items
      const requestedCounts = new Map<string, number>();
      const productQuantities = new Map<string, number>();
      const variantQuantities = new Map<string, number>();
      for (const reqItem of normalizedPayload.items) {
        const qty = Math.floor(Number(reqItem.quantity) || 0);
        if (qty <= 0) {
          throw new AppError(400, 'Item quantity must be at least 1.');
        }
        const key = `${reqItem.productId}::${reqItem.variantId || ''}`;
        requestedCounts.set(key, (requestedCounts.get(key) || 0) + qty);
        productQuantities.set(reqItem.productId, (productQuantities.get(reqItem.productId) || 0) + qty);
        if (reqItem.variantId) {
          variantQuantities.set(reqItem.variantId, (variantQuantities.get(reqItem.variantId) || 0) + qty);
        }
      }

      const resolvedItems: {
        productId: string;
        variantId?: string;
        variantName?: string;
        title: string;
        sku: string;
        price: number;
        quantity: number;
        image: string;
      }[] = [];

      const workingProducts = new Map<string, Product>();
      for (const [id, dto] of productMap.entries()) {
        workingProducts.set(id, {
          ...dto,
          variants: dto.variants.map((v) => ({ ...v })),
        });
      }

      for (const reqItem of normalizedPayload.items) {
        const prod = workingProducts.get(reqItem.productId);
        if (!prod || prod.status !== 'active') {
          throw new AppError(400, 'One or more products are unavailable.');
        }
        const qty = Math.floor(Number(reqItem.quantity) || 0);
        if (prod.variants.length > 0 && !reqItem.variantId) {
          throw new AppError(400, `Choose an option for "${prod.title}" before checkout.`);
        }
        const variant = reqItem.variantId
          ? prod.variants.find((v) => v.id === reqItem.variantId)
          : undefined;
        if (reqItem.variantId && !variant) {
          throw new AppError(400, `Selected variant is no longer available for "${prod.title}".`);
        }

        const availableStock = variant ? variant.stock : prod.stock;
        if (availableStock < qty) {
          throw new AppError(
            409,
            `Insufficient stock for "${prod.title}"${variant ? ` (${variant.name})` : ''}. Available: ${availableStock}.`,
          );
        }

        const unitPrice = roundMoney(variant ? variant.price : prod.basePrice);
        resolvedItems.push({
          productId: prod.id,
          variantId: variant?.id,
          variantName: variant?.name,
          title: prod.title,
          sku: variant ? variant.sku : prod.sku,
          price: unitPrice,
          quantity: qty,
          image: getVariantImageSource(prod, variant),
        });

        if (variant) {
          variant.stock -= qty;
          prod.stock = computeTotalStock(prod.stock, prod.variants);
        } else {
          prod.stock -= qty;
        }
        prod.salesCount += qty;
      }

      // Apply & validate coupon atomically from MySQL
      let couponDto: Coupon | null = null;
      let claimedCouponId: string | undefined;
      const preTotals = calculateCartTotals(
        normalizedPayload.items,
        Array.from(productMap.values()),
        settings,
        'STANDARD',
        null,
      );

      if (normalizedPayload.couponCode?.trim()) {
        const codeUpper = normalizedPayload.couponCode.trim().toUpperCase();
        const couponRow = await tx.coupon.findUnique({ where: { code: codeUpper } });
        if (!couponRow) {
          throw new AppError(400, 'Promo code not recognized.');
        }
        const candidate = mapCouponToDto(couponRow);
        const check = validateCouponForSubtotal(candidate, preTotals.subtotal);
        if (!check.valid) {
          throw new AppError(400, check.error || 'Promo code cannot be applied.');
        }
        const claimed = await tx.coupon.updateMany({
          where: {
            id: couponRow.id,
            active: true,
            usageCount: { lt: couponRow.usageLimit },
          },
          data: { usageCount: { increment: 1 } },
        });
        if (claimed.count === 0) {
          throw new AppError(409, 'This promo code has reached its usage limit.');
        }
        couponDto = candidate;
        claimedCouponId = couponRow.id;
      }

      const totals = calculateCartTotals(
        normalizedPayload.items,
        Array.from(productMap.values()),
        settings,
        'STANDARD',
        couponDto,
      );

      // Persist stock & salesCount updates + automatic badges
      const rules = normalizeTagRules(settings.tagRules);
      for (const [variantId, quantity] of variantQuantities) {
        const updated = await tx.productVariant.updateMany({
          where: { id: variantId, stock: { gte: quantity } },
          data: { stock: { decrement: quantity } },
        });
        if (updated.count !== 1) {
          throw new AppError(409, 'Stock changed while checkout was being placed. Please refresh your bag.');
        }
      }
      for (const updatedProd of workingProducts.values()) {
        const orig = productMap.get(updatedProd.id)!;
        if (orig.salesCount === updatedProd.salesCount && orig.stock === updatedProd.stock) {
          continue;
        }
        const quantity = productQuantities.get(updatedProd.id) ?? 0;
        const stockResult = await tx.product.updateMany({
          where: { id: updatedProd.id, stock: { gte: quantity } },
          data: {
            stock: { decrement: quantity },
            salesCount: { increment: quantity },
          },
        });
        if (stockResult.count !== 1) {
          throw new AppError(409, `Insufficient stock for "${updatedProd.title}". Please refresh your bag.`);
        }
        const nextBadge = resolveProductBadge(
          {
            badge: updatedProd.badge,
            badgeMode: updatedProd.badgeMode,
            salesCount: updatedProd.salesCount,
          },
          rules,
        );
        await tx.product.update({
          where: { id: updatedProd.id },
          data: {
            badge: nextBadge ?? null,
            badgeMode: updatedProd.badgeMode === 'manual'
              ? 'MANUAL'
              : updatedProd.badgeMode === 'none'
                ? 'NONE'
                : 'AUTO',
            featured: Boolean(nextBadge),
          },
        });
      }

      // Sync customer phone onto authenticated user if missing
      if (authUser && normalizedPhone && !authUser.phone) {
        await tx.user.update({
          where: { id: authUser.uid },
          data: { phone: normalizedPayload.shippingAddress.phone.trim() },
        });
      }

      const initialPaymentStatus: PaymentStatus =
        normalizedPayload.paymentMethod === 'ONLINE' ? 'PENDING_VERIFICATION' : 'UNPAID';

      const created = await tx.order.create({
        data: {
          orderNumber: createOrderNumber(),
          idempotencyKey,
          userId: authUser?.uid ?? null,
          customerEmail: cleanEmail,
          customerName: cleanName,
          customerPhone: normalizedPhone,
          subtotal: roundMoney(totals.subtotal),
          discount: roundMoney(totals.discountAmount),
          deliveryCharge: roundMoney(totals.shippingAmount),
          taxAmount: roundMoney(totals.taxAmount),
          total: roundMoney(totals.total),
          refundedAmount: 0,
          paymentMethod: normalizedPayload.paymentMethod,
          paymentStatus: initialPaymentStatus,
          orderStatus: 'PENDING',
          couponId: claimedCouponId ?? null,
          couponCode: couponDto?.code ?? null,
          shippingAddressSnapshot: {
            ...normalizedPayload.shippingAddress,
            country: FIXED_CHECKOUT_COUNTRY,
          } as unknown as Prisma.InputJsonValue,
          items: {
            create: resolvedItems.map((it) => ({
              productId: it.productId,
              variantId: it.variantId ?? null,
              variantName: it.variantName ?? null,
              productName: it.title,
              productSku: it.sku,
              productImage: it.image,
              unitPrice: roundMoney(it.price),
              quantity: it.quantity,
              lineTotal: roundMoney(it.price * it.quantity),
            })),
          },
          payments: {
            create: {
              method: normalizedPayload.paymentMethod,
              provider: normalizedPayload.paymentMethod === 'COD' ? 'COD' : 'BKASH_SEND_MONEY',
              senderPhone: bkashNum ?? null,
              transactionId: bkashTrx ?? null,
              amount: roundMoney(totals.total),
              status: initialPaymentStatus,
            },
          },
          statusHistory: {
            create: {
              nextFulfillmentStatus: 'PENDING',
              nextPaymentStatus: initialPaymentStatus,
              note: 'Order created at checkout.',
            },
          },
          ...(couponDto && claimedCouponId
            ? {
                couponRedemption: {
                  create: {
                    couponId: claimedCouponId,
                    code: couponDto.code,
                    discount: roundMoney(totals.discountAmount),
                  },
                },
              }
            : {}),
        },
        include: {
          items: true,
          payments: { orderBy: { createdAt: 'desc' } },
        },
      });

      return { order: mapOrderToDto(created), idempotentReplay: false };
      }, { isolationLevel: 'ReadCommitted', maxWait: 5000, timeout: 15000 });
    } catch (error) {
      if (idempotencyKey && typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        const replay = await this.prisma.order.findUnique({
          where: { idempotencyKey },
          include: { items: true, payments: { orderBy: { createdAt: 'desc' } } },
        });
        if (replay) return { order: mapOrderToDto(replay), idempotentReplay: true };
      }
      throw error;
    }
  }

  async trackOrdersByPhone(input: { phone?: string; otp?: string }): Promise<Order[]> {
    const cleanPhone = normalizePhoneNumber(String(input.phone || ''));
    if (!isValidBangladeshPhoneNumber(input.phone)) {
      throw new AppError(400, 'Enter a valid Bangladesh mobile number used when ordering.');
    }
    if (!verifyOrderTrackingOtp(String(input.otp || ''), process.env.ORDER_TRACKING_OTP?.trim() || undefined)) {
      throw new AppError(401, 'Invalid verification code. Please check the code and try again.');
    }
    const candidates = await this.prisma.order.findMany({
      where: { customerPhone: cleanPhone },
      include: { items: true, payments: { orderBy: { createdAt: 'desc' } } },
      orderBy: { createdAt: 'desc' },
    });
    const matched = candidates
      .map(mapOrderToDto)
      .filter((ord) => phoneNumbersMatch(ord.shippingAddress.phone, cleanPhone));

    if (matched.length === 0) {
      throw new AppError(404, 'No orders found for this phone number.');
    }
    return matched;
  }

  async lookupOrderForViewer(input: {
    orderNumber: string;
    authUser?: UserProfile | null;
    phone?: string;
    otp?: string;
  }): Promise<Order> {
    const cleanOrderNumber = input.orderNumber.trim().toUpperCase();
    if (!cleanOrderNumber) {
      throw new AppError(400, 'Order number is required.');
    }
    const found = await this.prisma.order.findFirst({
      where: { orderNumber: cleanOrderNumber },
      include: { items: true, payments: { orderBy: { createdAt: 'desc' } } },
    });
    if (!found) {
      throw new AppError(404, 'Order not found.');
    }
    const dto = mapOrderToDto(found);

    if (input.authUser) {
      const isAdmin = input.authUser.role === 'ADMIN';
      const isOwner =
        dto.userId === input.authUser.uid ||
        dto.customerEmail.toLowerCase() === input.authUser.email.toLowerCase();
      if (isAdmin || isOwner) {
        return dto;
      }
      throw new AppError(403, 'You do not have permission to view this order.');
    }

    if (
      input.phone &&
      input.otp &&
      isValidBangladeshPhoneNumber(input.phone) &&
      verifyOrderTrackingOtp(input.otp, process.env.ORDER_TRACKING_OTP?.trim() || undefined) &&
      phoneNumbersMatch(dto.shippingAddress.phone, input.phone)
    ) {
      return dto;
    }

    throw new AppError(
      401,
      'Sign in or verify your phone number and OTP to view this order.',
    );
  }

  async getAccountOrders(user: UserProfile): Promise<Order[]> {
    const orders = await this.prisma.order.findMany({
      where: {
        OR: [{ userId: user.uid }, { customerEmail: user.email.toLowerCase() }],
      },
      include: { items: true, payments: { orderBy: { createdAt: 'desc' } } },
      orderBy: { createdAt: 'desc' },
    });
    return orders.map(mapOrderToDto);
  }

  async getAccountAddresses(userId: string): Promise<Address[]> {
    const rows = await this.prisma.address.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map(mapAddressToDto);
  }

  async createAccountAddress(
    userId: string,
    input: {
      label?: string;
      fullName?: string;
      phone?: string;
      line1?: string;
      line2?: string;
      city?: string;
      state?: string;
      postalCode?: string;
    },
  ): Promise<Address[]> {
    if (
      !input.fullName?.trim() ||
      !input.phone?.trim() ||
      !input.line1?.trim() ||
      !input.city?.trim() ||
      !input.state?.trim() ||
      !input.postalCode?.trim()
    ) {
      throw new AppError(400, 'Complete all required address fields.');
    }

    await this.prisma.$transaction(async (tx) => {
      const existingCount = await tx.address.count({ where: { userId } });
      await tx.address.create({
        data: {
          userId,
          label: input.label?.trim().slice(0, 60) || 'Home',
          recipientName: input.fullName!.trim().slice(0, 120),
          phone: input.phone!.trim().slice(0, 32),
          addressLine: input.line1!.trim().slice(0, 255),
          addressLine2: input.line2?.trim().slice(0, 255) || null,
          city: input.city!.trim().slice(0, 100),
          area: input.state!.trim().slice(0, 100),
          postalCode: input.postalCode!.trim().slice(0, 32),
          country: FIXED_CHECKOUT_COUNTRY,
          isDefault: existingCount === 0,
        },
      });
    });

    return this.getAccountAddresses(userId);
  }

  async deleteAccountAddress(userId: string, addressId: string): Promise<Address[]> {
    const deleted = await this.prisma.address.deleteMany({
      where: { id: addressId, userId },
    });
    if (deleted.count === 0) {
      throw new AppError(404, 'Address not found.');
    }
    return this.getAccountAddresses(userId);
  }

  async updateAccountProfile(
    userId: string,
    input: { displayName?: string; phone?: string },
  ): Promise<UserProfile> {
    const trimmedName = String(input.displayName || '').trim();
    if (trimmedName.length < 2) {
      throw new AppError(400, 'Display name must be at least 2 characters.');
    }
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        fullName: trimmedName.slice(0, 120),
        phone:
          input.phone !== undefined ? input.phone.trim().slice(0, 32) || null : undefined,
      },
      include: { adminPermissions: true },
    });
    return mapUserToProfile(updated);
  }

  private sanitizeMediaList(rawMedia: unknown): ReviewMediaItem[] {
    const list: ReviewMediaItem[] = [];
    if (!Array.isArray(rawMedia)) return list;
    for (const rawItem of rawMedia) {
      if (list.length >= 4) break;
      if (typeof rawItem === 'string') {
        const clean = rawItem.trim();
        if (clean.startsWith('https://') && isSafeReviewImageSource(clean)) {
          list.push({
            id: `med-${crypto.randomBytes(4).toString('hex')}`,
            type: 'image',
            url: clean,
          });
        }
        continue;
      }
      if (rawItem && typeof rawItem === 'object') {
        const candidate = rawItem as { id?: unknown; type?: unknown; url?: unknown };
        const cleanUrl = typeof candidate.url === 'string' ? candidate.url.trim() : '';
        const type = candidate.type === 'video' ? 'video' : 'image';
        const isHostingerReviewUpload = getStorageKeyFromUrl(cleanUrl)?.startsWith('reviews/') ?? false;
        const valid =
          (/^https:\/\//i.test(cleanUrl) || isHostingerReviewUpload) &&
          (type === 'video' ? isSafeReviewVideoSource(cleanUrl) : isSafeReviewImageSource(cleanUrl));
        if (valid) {
          list.push({
            id:
              typeof candidate.id === 'string' && candidate.id.trim()
                ? candidate.id.trim().slice(0, 48)
                : `med-${crypto.randomBytes(4).toString('hex')}`,
            type,
            url: cleanUrl,
          });
        }
      }
    }
    return list;
  }

  async createCustomerReview(
    user: UserProfile,
    input: {
      productId?: string;
      authorName?: string;
      rating?: number;
      comment?: string;
      media?: unknown;
    },
  ): Promise<Review> {
    const productId = String(input.productId || '').trim();
    const comment = String(input.comment || '').trim();
    const ratingNum = Math.min(5, Math.max(1, Math.round(Number(input.rating) || 5)));

    if (!productId || !comment) {
      throw new AppError(400, 'Product ID and comment are required.');
    }

    const userOrders = await this.prisma.order.findMany({
      where: {
        orderStatus: { not: 'CANCELLED' },
        OR: [{ userId: user.uid }, { customerEmail: user.email.toLowerCase() }],
      },
      include: { items: true },
    });

    const hasPurchased = userOrders.some((ord) =>
      ord.items.some((item) => item.productId === productId),
    );
    if (!hasPurchased) {
      throw new AppError(403, 'Only verified buyers who purchased this object can post a review.');
    }

    const sanitizedMedia = this.sanitizeMediaList(input.media);

    const created = await this.prisma.$transaction(async (tx) => {
      const product = await tx.product.findUnique({ where: { id: productId }, select: { id: true } });
      if (!product) {
        throw new AppError(404, 'Product not found.');
      }
      const reviewRow = await tx.review.create({
        data: {
          productId,
          userId: user.uid,
          authorName: (input.authorName || user.displayName || 'Verified Buyer').trim().slice(0, 120),
          rating: ratingNum,
          comment,
          media: {
            create: sanitizedMedia.map((item, sortOrder) => ({
              type: item.type === 'video' ? 'VIDEO' : 'IMAGE',
              url: item.url,
              storageKey: getStorageKeyFromUrl(item.url) ?? null,
              sortOrder,
            })),
          },
          verifiedPurchase: true,
          featuredOnHome: false,
          status: 'PENDING',
        },
        include: { media: { orderBy: { sortOrder: 'asc' } } },
      });
      await this.recomputeProductRatingTx(tx, productId);
      return reviewRow;
    });

    return mapReviewToDto(created);
  }

  async getAdminOverview(): Promise<{
    products: Product[];
    categories: Category[];
    orders: Order[];
    customers: CustomerSummary[];
    coupons: Coupon[];
    reviews: Review[];
    settings: StoreSettings;
  }> {
    const [products, categories, orders, users, coupons, reviews, settings] = await Promise.all([
      this.prisma.product.findMany({ orderBy: { createdAt: 'desc' }, include: PRODUCT_RELATIONS }),
      this.prisma.category.findMany({ orderBy: { sortOrder: 'asc' } }),
      this.prisma.order.findMany({
        include: {
          items: true,
          payments: { orderBy: { createdAt: 'desc' } },
          statusHistory: { orderBy: { createdAt: 'asc' } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.user.findMany({
        where: { role: 'CUSTOMER' },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.coupon.findMany({ orderBy: { createdAt: 'desc' } }),
      this.prisma.review.findMany({
        orderBy: { createdAt: 'desc' },
        include: { media: { orderBy: { sortOrder: 'asc' } } },
      }),
      this.loadSettingsFromDb(),
    ]);

    const mappedOrders = orders.map(mapOrderToDto);
    const customerMap = new Map<string, CustomerSummary>();

    for (const u of users) {
      customerMap.set(u.email.toLowerCase(), {
        uid: u.id,
        email: u.email,
        displayName: u.fullName,
        totalOrders: 0,
        lifetimeSpend: 0,
        joinedAt: u.createdAt.toISOString(),
      });
    }

    for (const ord of mappedOrders) {
      const key = ord.customerEmail.toLowerCase();
      const existing = customerMap.get(key) ?? {
        uid: ord.userId,
        email: ord.customerEmail,
        displayName: ord.customerName,
        totalOrders: 0,
        lifetimeSpend: 0,
        joinedAt: ord.createdAt,
      };
      if (ord.fulfillmentStatus !== 'CANCELLED') {
        existing.totalOrders += 1;
        existing.lifetimeSpend = roundMoney(
          existing.lifetimeSpend + Math.max(0, ord.total - ord.refundedAmount),
        );
      }
      customerMap.set(key, existing);
    }

    const mappedProducts = products.map((p) => {
      const dto = mapProductToDto(p);
      return {
        ...dto,
        badge: resolveProductBadge(dto, settings),
      };
    });

    return {
      products: mappedProducts,
      categories: categories.map(mapCategoryToDto),
      orders: mappedOrders,
      customers: Array.from(customerMap.values()),
      coupons: coupons.map(mapCouponToDto),
      reviews: reviews.map(mapReviewToDto),
      settings,
    };
  }

  private normalizeImageList(rawImages: unknown): string[] {
    if (!Array.isArray(rawImages)) return [];
    return rawImages
      .filter((u): u is string => typeof u === 'string' && isSafeProductImageSource(u))
      .map((u) => u.trim())
      .filter(isPersistableProductMediaUrl)
      .filter((url, index, urls) => urls.indexOf(url) === index);
  }

  private normalizeImageNames(rawNames: unknown, validImages: string[]): Record<string, string> {
    const out: Record<string, string> = {};
    if (!rawNames || typeof rawNames !== 'object' || Array.isArray(rawNames)) return out;
    const validSet = new Set(validImages);
    for (const [k, v] of Object.entries(rawNames as Record<string, unknown>)) {
      if (validSet.has(k) && typeof v === 'string' && v.trim()) {
        out[k] = v.trim().slice(0, 80);
      }
    }
    return out;
  }

  private normalizeVariants(rawVariants: unknown): ProductVariant[] {
    if (!Array.isArray(rawVariants)) return [];
    return rawVariants.map((v, idx) => {
      const item = v as Partial<ProductVariant>;
      const imageUrl =
        typeof item.imageUrl === 'string' && isSafeProductImageSource(item.imageUrl) &&
        isPersistableProductMediaUrl(item.imageUrl.trim())
          ? item.imageUrl.trim()
          : undefined;
      return {
        id: String(item.id || `var-${Date.now()}-${idx}`),
        name: String(item.name || 'Standard Option'),
        colorOption: String(item.colorOption || 'Default'),
        plugOption: String(item.plugOption || 'None'),
        sku: String(item.sku || `SKU-${idx + 1}`),
        price: roundMoney(Number(item.price || 0)),
        stock: Math.max(0, Math.floor(Number(item.stock || 0))),
        imageUrl,
      };
    });
  }

  async createProduct(input: Record<string, unknown>, actorUserId?: string): Promise<Product> {
    const title = String(input.title || '').trim();
    const sku = String(input.sku || '').trim();
    const categoryId = String(input.categoryId || '').trim();
    if (!title || !sku || !categoryId) {
      throw new AppError(400, 'Product title, SKU, and category are required.');
    }

    const category = await this.prisma.category.findUnique({ where: { id: categoryId } });
    if (!category) {
      throw new AppError(400, 'Selected category does not exist.');
    }

    const settings = await this.loadSettingsFromDb();
    const variants = this.normalizeVariants(input.variants);
    const images = this.normalizeImageList(input.images);
    const finalImages = images.length > 0 ? images : ['svg:moon-lamp'];
    const imageNames = this.normalizeImageNames(input.imageNames, finalImages);
    const totalStock = computeTotalStock(Number(input.stock ?? 0), variants);

    const tags = Array.isArray(input.tags)
      ? Array.from(
          new Set(input.tags.map((t) => String(t).trim().slice(0, 40)).filter(Boolean)),
        )
      : [];

    const badgeMode =
      input.badgeMode === 'manual' || input.badgeMode === 'none' || input.badgeMode === 'auto'
        ? input.badgeMode
        : 'auto';
    const rawBadge =
      typeof input.badge === 'string' && input.badge.trim() ? input.badge.trim().slice(0, 40) : undefined;
    const badge = resolveProductBadge({ badge: rawBadge, badgeMode, salesCount: 0 }, settings);

    let candidateSlug = slugify(String(input.slug || title));
    if (!candidateSlug) candidateSlug = `product-${Date.now()}`;
    const existingSlug = await this.prisma.product.findUnique({ where: { slug: candidateSlug } });
    if (existingSlug) {
      candidateSlug = `${candidateSlug}-${crypto.randomBytes(2).toString('hex')}`;
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.product.create({
        data: {
        name: title.slice(0, 200),
        slug: candidateSlug.slice(0, 200),
        description: String(input.description || ''),
        shortDescription: String(input.description || '').slice(0, 480) || null,
        price: roundMoney(Number(input.basePrice || 0)),
        compareAtPrice:
          input.compareAtPrice !== undefined && input.compareAtPrice !== null && input.compareAtPrice !== ''
            ? roundMoney(Number(input.compareAtPrice))
            : null,
        costPerItem: roundMoney(Number(input.costPerItem || 0)),
        categoryId,
        stock: totalStock,
        sku: sku.slice(0, 100),
        status: input.status === 'draft' ? 'DRAFT' : 'ACTIVE',
        featured: Boolean(badge),
        dimensions: String(input.dimensions || 'Standard Studio Size').slice(0, 255),
        specifications: (Array.isArray(input.specs) ? input.specs.map((s) => String(s)) : []) as unknown as Prisma.InputJsonValue,
        badge: badge ?? null,
        badgeMode: badgeMode === 'manual' ? 'MANUAL' : badgeMode === 'none' ? 'NONE' : 'AUTO',
        rating: 0.0,
        reviewCount: 0,
        salesCount: 0,
      },
      });
      await this.persistProductRelationsTx(tx, row.id, finalImages, imageNames, variants, tags);
      await this.recordAdminMutationTx(tx, actorUserId, 'PRODUCT_CREATED', 'product', row.id, {
        title: row.name,
        sku: row.sku,
      });
      return tx.product.findUniqueOrThrow({ where: { id: row.id }, include: PRODUCT_RELATIONS });
    });

    return mapProductToDto(created);
  }

  async updateProduct(id: string, input: Record<string, unknown>, actorUserId?: string): Promise<Product> {
    const existing = await this.prisma.product.findUnique({ where: { id }, include: PRODUCT_RELATIONS });
    if (!existing) {
      throw new AppError(404, 'Product not found.');
    }

    const existingDto = mapProductToDto(existing);
    const settings = await this.loadSettingsFromDb();

    const nextVariants =
      input.variants !== undefined ? this.normalizeVariants(input.variants) : existingDto.variants;
    const nextImages =
      input.images !== undefined ? this.normalizeImageList(input.images) : existingDto.images;
    const finalImages = nextImages.length > 0 ? nextImages : existingDto.images;
    const nextImageNames =
      input.imageNames !== undefined
        ? this.normalizeImageNames(input.imageNames, finalImages)
        : this.normalizeImageNames(existingDto.imageNames, finalImages);

    const requestedStock =
      input.stock !== undefined ? Math.max(0, Math.floor(Number(input.stock))) : existingDto.stock;
    const totalStock = computeTotalStock(requestedStock, nextVariants);

    const nextTags =
      input.tags !== undefined && Array.isArray(input.tags)
        ? Array.from(
            new Set(input.tags.map((t) => String(t).trim().slice(0, 40)).filter(Boolean)),
          )
        : existingDto.tags;

    const nextBadgeMode =
      input.badgeMode === 'auto' || input.badgeMode === 'manual' || input.badgeMode === 'none'
        ? input.badgeMode
        : existingDto.badgeMode ?? 'auto';
    const rawBadge =
      input.badge !== undefined
        ? typeof input.badge === 'string' && input.badge.trim()
          ? input.badge.trim().slice(0, 40)
          : undefined
        : existingDto.badge;
    const resolvedBadge = resolveProductBadge(
      { badge: rawBadge, badgeMode: nextBadgeMode, salesCount: existingDto.salesCount },
      settings,
    );

    const nextSlug = input.slug !== undefined ? slugify(String(input.slug)) : existingDto.slug;

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.product.update({
        where: { id },
        data: {
        name: input.title !== undefined ? String(input.title).trim().slice(0, 200) : existing.name,
        slug: nextSlug || existing.slug,
        description:
          input.description !== undefined ? String(input.description) : existing.description,
        shortDescription:
          input.description !== undefined
            ? String(input.description).slice(0, 480) || null
            : existing.shortDescription,
        price:
          input.basePrice !== undefined
            ? roundMoney(Number(input.basePrice))
            : decimalToNumber(existing.price),
        compareAtPrice:
          input.compareAtPrice === null || input.compareAtPrice === ''
            ? null
            : input.compareAtPrice !== undefined
              ? roundMoney(Number(input.compareAtPrice))
              : existing.compareAtPrice,
        costPerItem:
          input.costPerItem !== undefined
            ? roundMoney(Number(input.costPerItem))
            : decimalToNumber(existing.costPerItem),
        categoryId:
          input.categoryId !== undefined ? String(input.categoryId) : existing.categoryId,
        stock: totalStock,
        sku: input.sku !== undefined ? String(input.sku).trim().slice(0, 100) : existing.sku,
        status:
          input.status === 'draft'
            ? 'DRAFT'
            : input.status === 'active'
              ? 'ACTIVE'
              : existing.status,
        featured: Boolean(resolvedBadge),
        specifications: (input.specs !== undefined && Array.isArray(input.specs)
          ? input.specs.map((s) => String(s))
          : existingDto.specs) as unknown as Prisma.InputJsonValue,
        dimensions: input.dimensions !== undefined
          ? String(input.dimensions).slice(0, 255)
          : existing.dimensions,
        badge: resolvedBadge ?? null,
        badgeMode: nextBadgeMode === 'manual' ? 'MANUAL' : nextBadgeMode === 'none' ? 'NONE' : 'AUTO',
        },
      });
      await this.persistProductRelationsTx(tx, id, finalImages, nextImageNames, nextVariants, nextTags);
      await this.recordAdminMutationTx(tx, actorUserId, 'PRODUCT_UPDATED', 'product', id, {
        fields: Object.keys(input),
      });
      return tx.product.findUniqueOrThrow({ where: { id }, include: PRODUCT_RELATIONS });
    });

    return mapProductToDto(updated);
  }

  async updateProductStock(
    id: string,
    input: { stock?: number; variantId?: string },
    actorUserId?: string,
  ): Promise<Product> {
    const existing = await this.prisma.product.findUnique({ where: { id }, include: PRODUCT_RELATIONS });
    if (!existing) {
      throw new AppError(404, 'Product not found.');
    }
    const dto = mapProductToDto(existing);
    const variants = dto.variants.map((v) => ({ ...v }));

    if (typeof input.variantId === 'string' && variants.length > 0) {
      const idx = variants.findIndex((v) => v.id === input.variantId);
      if (idx === -1) {
        throw new AppError(404, 'Variant not found.');
      }
      variants[idx].stock = Math.max(0, Math.floor(Number(input.stock ?? 0)));
    } else if (variants.length > 0) {
      const target = Math.max(0, Math.floor(Number(input.stock ?? 0)));
      const current = computeTotalStock(dto.stock, variants);
      const delta = target - current;
      if (delta >= 0) {
        variants[0].stock += delta;
      } else {
        let remaining = -delta;
        for (const v of variants) {
          if (remaining <= 0) break;
          const cut = Math.min(v.stock, remaining);
          v.stock -= cut;
          remaining -= cut;
        }
      }
    }

    const finalStock = computeTotalStock(
      Math.max(0, Math.floor(Number(input.stock ?? dto.stock))),
      variants,
    );

    const updated = await this.prisma.$transaction(async (tx) => {
      for (const variant of variants) {
        await tx.productVariant.update({ where: { id: variant.id }, data: { stock: variant.stock } });
      }
      await tx.product.update({ where: { id }, data: { stock: finalStock } });
      await this.recordAdminMutationTx(tx, actorUserId, 'PRODUCT_STOCK_UPDATED', 'product', id, {
        stock: finalStock,
        variantId: input.variantId ?? null,
      });
      return tx.product.findUniqueOrThrow({ where: { id }, include: PRODUCT_RELATIONS });
    });

    return mapProductToDto(updated);
  }

  async deleteProduct(id: string, actorUserId?: string): Promise<void> {
    const existing = await this.prisma.product.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      throw new AppError(404, 'Product not found.');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.product.delete({ where: { id } });
      await this.recordAdminMutationTx(tx, actorUserId, 'PRODUCT_DELETED', 'product', id);
    });
  }

  async bulkUpdateProducts(input: {
    ids?: string[];
    action?: string;
    tag?: string;
  }, actorUserId?: string): Promise<void> {
    const ids = Array.isArray(input.ids) ? input.ids.map(String) : [];
    const action = String(input.action || '');
    if (ids.length === 0) return;

    if (action === 'delete') {
      await this.prisma.$transaction(async (tx) => {
        const deleted = await tx.product.deleteMany({ where: { id: { in: ids } } });
        await this.recordAdminMutationTx(tx, actorUserId, 'PRODUCTS_BULK_DELETED', 'product', undefined, {
          ids,
          deletedCount: deleted.count,
        });
      });
      return;
    }

    const settings = await this.loadSettingsFromDb();
    const cleanTag = typeof input.tag === 'string' ? input.tag.trim().slice(0, 40) : '';

    await this.prisma.$transaction(async (tx) => {
      const targets = await tx.product.findMany({ where: { id: { in: ids } }, include: PRODUCT_RELATIONS });
      for (const row of targets) {
        const product = mapProductToDto(row);
        let nextStatus = row.status;
        let nextBadge = row.badge ?? undefined;
        let nextBadgeMode = row.badgeMode.toLowerCase() as 'auto' | 'manual' | 'none';
        let nextTags = [...product.tags];

        if (action === 'active') nextStatus = 'ACTIVE';
        else if (action === 'draft') nextStatus = 'DRAFT';
        else if (action === 'badge-auto') {
          nextBadgeMode = 'auto';
          nextBadge = resolveProductBadge(
            { badge: row.badge ?? undefined, badgeMode: 'auto', salesCount: row.salesCount },
            settings,
          );
        } else if (action === 'badge-trending') {
          nextBadgeMode = 'manual';
          nextBadge = 'Trending';
        } else if (action === 'badge-viral') {
          nextBadgeMode = 'manual';
          nextBadge = 'Viral';
        } else if (action === 'badge-limited') {
          nextBadgeMode = 'manual';
          nextBadge = 'Limited Run';
        } else if (action === 'badge-none') {
          nextBadgeMode = 'none';
          nextBadge = undefined;
        } else if (action === 'add-tag' && cleanTag) {
          if (!nextTags.some((t) => t.toLowerCase() === cleanTag.toLowerCase())) {
            nextTags = [...nextTags, cleanTag];
          }
        } else if (action === 'remove-tag' && cleanTag) {
          nextTags = nextTags.filter(
            (t) => t.toLowerCase() !== cleanTag.toLowerCase(),
          );
        }

        await tx.product.update({
          where: { id: row.id },
          data: {
            status: nextStatus,
            badge: nextBadge ?? null,
            badgeMode: nextBadgeMode === 'manual' ? 'MANUAL' : nextBadgeMode === 'none' ? 'NONE' : 'AUTO',
            featured: Boolean(nextBadge),
          },
        });
        if (action === 'add-tag' || action === 'remove-tag') {
          await this.persistProductRelationsTx(tx, row.id, product.images, product.imageNames ?? {}, product.variants, nextTags);
        }
      }
      await this.recordAdminMutationTx(tx, actorUserId, 'PRODUCTS_BULK_UPDATED', 'product', undefined, {
        ids,
        action,
        tag: cleanTag || null,
      });
    });
  }

  async renameProductMediaLabel(input: {
    currentUrl: string;
    newName: string;
    newUrl?: string;
    actorUserId?: string;
  }): Promise<{ oldUrl: string; newUrl: string; fileName: string }> {
    const cleanUrl = input.currentUrl.trim();
    const nextUrl = (input.newUrl || cleanUrl).trim();
    const cleanName = input.newName.trim().slice(0, 80);
    if (!cleanUrl || !cleanName) {
      throw new AppError(400, 'Current image URL and new name are required.');
    }

    if (!cleanUrl || !cleanName) throw new AppError(400, 'Current image URL and new name are required.');
    await this.prisma.$transaction(async (tx) => {
      const media = await tx.productMedia.findMany({ where: { url: cleanUrl } });
      if (media.length === 0) throw new AppError(404, 'Product media not found.');
      if (nextUrl !== cleanUrl) {
        await tx.productMedia.updateMany({ where: { url: cleanUrl }, data: { url: nextUrl, storageKey: getStorageKeyFromUrl(nextUrl) ?? null } });
        await tx.category.updateMany({ where: { image: cleanUrl }, data: { image: nextUrl } });
      }
      await tx.productMedia.updateMany({ where: { url: nextUrl }, data: { displayName: cleanName } });
      await this.recordAdminMutationTx(tx, input.actorUserId, 'PRODUCT_MEDIA_RENAMED', 'product_media', media[0].id, {
        displayName: cleanName,
      });
    });

    return {
      oldUrl: cleanUrl,
      newUrl: nextUrl,
      fileName: cleanName,
    };
  }

  async getProductMediaByUrl(url: string): Promise<{ id: string; storageKey: string | null; mediaType: 'IMAGE' | 'VIDEO'; referenceCount: number }> {
    const media = await this.prisma.productMedia.findFirst({ where: { url } });
    if (!media) throw new AppError(404, 'Product media not found.');
    const [productRefs, reviewRefs, categoryRefs] = await Promise.all([
      media.storageKey
        ? this.prisma.productMedia.count({ where: { storageKey: media.storageKey } })
        : this.prisma.productMedia.count({ where: { url } }),
      media.storageKey
        ? this.prisma.reviewMedia.count({ where: { storageKey: media.storageKey } })
        : this.prisma.reviewMedia.count({ where: { url } }),
      this.prisma.category.count({ where: { image: url } }),
    ]);
    return {
      id: media.id,
      storageKey: getStorageKeyFromUrl(media.url) ? media.storageKey : null,
      mediaType: media.mediaType,
      referenceCount: productRefs + reviewRefs + categoryRefs,
    };
  }

  async deleteProductMediaById(id: string, actorUserId?: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.productMedia.delete({ where: { id } });
      await this.recordAdminMutationTx(tx, actorUserId, 'PRODUCT_MEDIA_DELETED', 'product_media', id);
    });
  }

  async createCategory(input: {
    name?: string;
    slug?: string;
    description?: string;
    coverImage?: string;
    seoDescription?: string;
    featured?: boolean;
  }, actorUserId?: string): Promise<Category> {
    const name = String(input.name || '').trim();
    if (!name) {
      throw new AppError(400, 'Category name is required.');
    }
    const maxSort = await this.prisma.category.aggregate({ _max: { sortOrder: true } });
    let slug = slugify(String(input.slug || name));
    const dup = await this.prisma.category.findUnique({ where: { slug } });
    if (dup) slug = `${slug}-${crypto.randomBytes(2).toString('hex')}`;

    const coverImage =
      typeof input.coverImage === 'string' && isSafeProductImageSource(input.coverImage)
        ? input.coverImage.trim()
        : '/products/product_sunset_lamp_1797063300076.jpg';

    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.category.create({
        data: {
        name: name.slice(0, 120),
        slug: slug.slice(0, 160),
        description: String(input.description || ''),
        image: coverImage,
        seoDescription: input.seoDescription ? String(input.seoDescription).slice(0, 512) : null,
        featured: input.featured ?? true,
        status: input.featured === false ? 'HIDDEN' : 'ACTIVE',
        sortOrder: (maxSort._max.sortOrder ?? 0) + 1,
      },
      });
      await this.recordAdminMutationTx(tx, actorUserId, 'CATEGORY_CREATED', 'category', row.id, {
        name: row.name,
        slug: row.slug,
      });
      return row;
    });
    return mapCategoryToDto(created);
  }

  async updateCategory(
    id: string,
    input: {
      name?: string;
      slug?: string;
      description?: string;
      coverImage?: string;
      seoDescription?: string;
      featured?: boolean;
    },
    actorUserId?: string,
  ): Promise<Category> {
    const existing = await this.prisma.category.findUnique({ where: { id } });
    if (!existing) {
      throw new AppError(404, 'Category not found.');
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.category.update({
        where: { id },
        data: {
        name: input.name !== undefined ? String(input.name).trim().slice(0, 120) : existing.name,
        slug: input.slug !== undefined ? slugify(String(input.slug)) : existing.slug,
        description:
          input.description !== undefined ? String(input.description) : existing.description,
        image:
          input.coverImage !== undefined && isSafeProductImageSource(input.coverImage)
            ? input.coverImage.trim()
            : existing.image,
        seoDescription:
          input.seoDescription !== undefined
            ? String(input.seoDescription).slice(0, 512)
            : existing.seoDescription,
        featured: input.featured !== undefined ? Boolean(input.featured) : existing.featured,
        status:
          input.featured !== undefined
            ? input.featured
              ? 'ACTIVE'
              : 'HIDDEN'
            : existing.status,
        },
      });
      await this.recordAdminMutationTx(tx, actorUserId, 'CATEGORY_UPDATED', 'category', id, {
        fields: Object.keys(input),
      });
      return row;
    });
    return mapCategoryToDto(updated);
  }

  async deleteCategory(id: string, actorUserId?: string): Promise<void> {
    const count = await this.prisma.product.count({ where: { categoryId: id } });
    if (count > 0) {
      throw new AppError(409, 'Move or delete products in this category before deleting it.');
    }
    await this.prisma.$transaction(async (tx) => {
      const deleted = await tx.category.deleteMany({ where: { id } });
      if (deleted.count === 0) throw new AppError(404, 'Category not found.');
      await this.recordAdminMutationTx(tx, actorUserId, 'CATEGORY_DELETED', 'category', id);
    });
  }

  async updateAdminOrder(
    orderId: string,
    adminUserId: string,
    input: {
      fulfillmentStatus?: FulfillmentStatus;
      trackingCarrier?: string;
      trackingNumber?: string;
      refundAmount?: number;
      paymentStatus?: PaymentStatus;
      paymentNotes?: string;
    },
  ): Promise<Order> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe('SELECT id FROM orders WHERE id = ? FOR UPDATE', orderId);
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: { items: true, payments: { orderBy: { createdAt: 'desc' } } },
      });
      if (!order) {
        throw new AppError(404, 'Order not found.');
      }

      const previousFulfillment = order.orderStatus;
      let nextFulfillment = order.orderStatus;
      if (
        input.fulfillmentStatus &&
        ['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED'].includes(
          input.fulfillmentStatus,
        )
      ) {
        nextFulfillment = input.fulfillmentStatus;
      }

      // Restore inventory if cancelling an active order
      if (previousFulfillment !== 'CANCELLED' && nextFulfillment === 'CANCELLED') {
        const settings = await this.loadSettingsFromDb(tx);
        const rules = normalizeTagRules(settings.tagRules);
        for (const item of order.items) {
          if (!item.productId) continue;
          await tx.$queryRawUnsafe('SELECT id FROM products WHERE id = ? FOR UPDATE', item.productId);
          if (item.variantId) {
            await tx.$queryRawUnsafe('SELECT id FROM product_variants WHERE id = ? FOR UPDATE', item.variantId);
          }
          const prod = await tx.product.findUnique({ where: { id: item.productId } });
          if (!prod) continue;
          let nextStock = prod.stock;
          if (item.variantId) {
            const variant = await tx.productVariant.findUnique({ where: { id: item.variantId } });
            if (variant && variant.productId === prod.id) {
              await tx.productVariant.update({
                where: { id: variant.id },
                data: { stock: { increment: item.quantity } },
              });
              const aggregate = await tx.productVariant.aggregate({
                where: { productId: prod.id },
                _sum: { stock: true },
              });
              nextStock = aggregate._sum.stock ?? 0;
            }
          } else {
            nextStock += item.quantity;
          }
          const nextSales = Math.max(0, prod.salesCount - item.quantity);
          const nextBadge = resolveProductBadge(
            { badge: prod.badge ?? undefined, badgeMode: prod.badgeMode.toLowerCase() as 'auto' | 'manual' | 'none', salesCount: nextSales },
            rules,
          );
          await tx.product.update({
            where: { id: prod.id },
            data: {
              stock: nextStock,
              salesCount: nextSales,
              badge: nextBadge ?? null,
              featured: Boolean(nextBadge),
            },
          });
        }
      }

      const orderTotal = decimalToNumber(order.total);
      let nextRefunded = decimalToNumber(order.refundedAmount);
      let nextPaymentStatus = order.paymentStatus as PaymentStatus;

      if (
        nextFulfillment === 'DELIVERED' &&
        order.paymentMethod === 'COD' &&
        (nextPaymentStatus === 'PENDING' || nextPaymentStatus === 'UNPAID')
      ) {
        nextPaymentStatus = 'PAID';
      }

      const validPaymentStatuses: PaymentStatus[] = [
        'PENDING',
        'PENDING_VERIFICATION',
        'UNPAID',
        'PAID',
        'REJECTED',
        'PARTIAL_REFUND',
        'REFUNDED',
      ];
      if (input.paymentStatus && validPaymentStatuses.includes(input.paymentStatus)) {
        nextPaymentStatus = input.paymentStatus;
      }

      if (typeof input.refundAmount === 'number' && !Number.isNaN(input.refundAmount) && input.refundAmount > 0) {
        const remainingRefundable = Math.max(0, roundMoney(orderTotal - nextRefunded));
        if (input.refundAmount > remainingRefundable + 0.001) {
          throw new AppError(
            400,
            `Refund cannot exceed remaining paid balance (${remainingRefundable.toFixed(2)}).`,
          );
        }
        nextRefunded = roundMoney(nextRefunded + input.refundAmount);
        nextPaymentStatus = nextRefunded >= orderTotal - 0.01 ? 'REFUNDED' : 'PARTIAL_REFUND';
      }

      const latestPayment = order.payments[0];
      const markVerified =
        nextPaymentStatus !== order.paymentStatus &&
        (nextPaymentStatus === 'PAID' || nextPaymentStatus === 'REJECTED');

      if (latestPayment && (nextPaymentStatus !== order.paymentStatus || input.paymentNotes !== undefined)) {
        await tx.payment.update({
          where: { id: latestPayment.id },
          data: {
            status: nextPaymentStatus,
            verifiedBy: markVerified ? adminUserId : latestPayment.verifiedBy,
            verifiedAt: markVerified ? new Date() : latestPayment.verifiedAt,
            transactionId: nextPaymentStatus === 'REJECTED' ? null : latestPayment.transactionId,
            notes: nextPaymentStatus === 'REJECTED' && latestPayment.transactionId
              ? `Rejected TrxID ${latestPayment.transactionId}${input.paymentNotes ? `; ${input.paymentNotes}` : ''}`.slice(0, 255)
              : input.paymentNotes !== undefined ? input.paymentNotes.slice(0, 255) : latestPayment.notes,
          },
        });
      }

      const updated = await tx.order.update({
        where: { id: orderId },
        data: {
          orderStatus: nextFulfillment,
          paymentStatus: nextPaymentStatus,
          refundedAmount: nextRefunded,
          trackingCarrier:
            input.trackingCarrier !== undefined
              ? input.trackingCarrier.trim().slice(0, 100) || null
              : order.trackingCarrier,
          trackingNumber:
            input.trackingNumber !== undefined
              ? input.trackingNumber.trim().slice(0, 120) || null
              : order.trackingNumber,
        },
        include: {
          items: true,
          payments: { orderBy: { createdAt: 'desc' } },
          statusHistory: { orderBy: { createdAt: 'asc' } },
        },
      });

      const fulfillmentChanged = previousFulfillment !== nextFulfillment;
      const paymentChanged = order.paymentStatus !== nextPaymentStatus;
      if (fulfillmentChanged || paymentChanged) {
        await tx.orderStatusHistory.create({
          data: {
            orderId,
            actorUserId: adminUserId,
            previousFulfillmentStatus: order.orderStatus,
            nextFulfillmentStatus: nextFulfillment,
            previousPaymentStatus: order.paymentStatus,
            nextPaymentStatus,
            note: input.paymentNotes?.trim().slice(0, 500) || null,
          },
        });
      }
      if (fulfillmentChanged || paymentChanged || nextRefunded !== decimalToNumber(order.refundedAmount) ||
          input.trackingCarrier !== undefined || input.trackingNumber !== undefined) {
        const action = nextPaymentStatus === 'PAID' && order.paymentStatus !== 'PAID'
          ? 'PAYMENT_VERIFIED'
          : nextPaymentStatus === 'REJECTED' && order.paymentStatus !== 'REJECTED'
            ? 'PAYMENT_REJECTED'
            : nextFulfillment === 'CANCELLED' && order.orderStatus !== 'CANCELLED'
              ? 'ORDER_CANCELLED'
              : 'ORDER_UPDATED';
        await tx.auditLog.create({
          data: {
            actorUserId: adminUserId,
            action,
            entityType: 'order',
            entityId: orderId,
            metadata: {
              previousFulfillment,
              nextFulfillment,
              previousPayment: order.paymentStatus,
              nextPayment: nextPaymentStatus,
              refundedAmount: nextRefunded,
              transactionId: latestPayment?.transactionId ?? null,
            } as unknown as Prisma.InputJsonValue,
          },
        });
      }

      return mapOrderToDto(updated);
    }, { isolationLevel: 'ReadCommitted', maxWait: 5000, timeout: 15000 });
  }

  async verifyOrRejectPayment(input: {
    orderId: string;
    adminUserId: string;
    decision: 'PAID' | 'REJECTED';
    notes?: string;
  }): Promise<Order> {
    return this.updateAdminOrder(input.orderId, input.adminUserId, {
      paymentStatus: input.decision,
      paymentNotes: input.notes,
    });
  }

  async createCoupon(input: {
    code?: string;
    type?: 'PERCENT' | 'FIXED';
    value?: number;
    minOrderValue?: number;
    maximumDiscount?: number;
    usageLimit?: number;
    expiresAt?: string;
    active?: boolean;
  }, actorUserId?: string): Promise<Coupon> {
    const cleanCode = String(input.code || '').trim().toUpperCase().slice(0, 60);
    if (!cleanCode) {
      throw new AppError(400, 'Promo code is required.');
    }
    const existing = await this.prisma.coupon.findUnique({ where: { code: cleanCode } });
    if (existing) {
      throw new AppError(409, 'Promo code already exists.');
    }
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.coupon.create({
        data: {
        code: cleanCode,
        discountType: input.type === 'FIXED' ? 'FIXED' : 'PERCENT',
        discountValue: roundMoney(Number(input.value || 10)),
        minimumOrderValue: roundMoney(Math.max(0, Number(input.minOrderValue || 0))),
        maximumDiscount:
          input.maximumDiscount !== undefined && input.maximumDiscount !== null
            ? roundMoney(Math.max(0, Number(input.maximumDiscount)))
            : null,
        usageLimit: Math.max(1, Math.floor(Number(input.usageLimit || 100))),
        usageCount: 0,
        expiryDate: input.expiresAt ? new Date(input.expiresAt) : null,
        active: input.active ?? true,
        },
      });
      await this.recordAdminMutationTx(tx, actorUserId, 'COUPON_CREATED', 'coupon', row.id, {
        code: row.code,
        type: row.discountType,
      });
      return row;
    });
    return mapCouponToDto(created);
  }

  async updateCoupon(
    id: string,
    input: { active?: boolean; usageLimit?: number; value?: number },
    actorUserId?: string,
  ): Promise<Coupon> {
    const existing = await this.prisma.coupon.findUnique({ where: { id } });
    if (!existing) throw new AppError(404, 'Promo code not found.');
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.coupon.update({
        where: { id },
        data: {
        active: input.active !== undefined ? Boolean(input.active) : existing.active,
        usageLimit:
          input.usageLimit !== undefined
            ? Math.max(1, Math.floor(Number(input.usageLimit)))
            : existing.usageLimit,
        discountValue:
          input.value !== undefined
            ? roundMoney(Number(input.value))
            : decimalToNumber(existing.discountValue),
        },
      });
      await this.recordAdminMutationTx(tx, actorUserId, 'COUPON_UPDATED', 'coupon', id, {
        fields: Object.keys(input),
      });
      return row;
    });
    return mapCouponToDto(updated);
  }

  async deleteCoupon(id: string, actorUserId?: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const deleted = await tx.coupon.deleteMany({ where: { id } });
      if (deleted.count === 0) throw new AppError(404, 'Promo code not found.');
      await this.recordAdminMutationTx(tx, actorUserId, 'COUPON_DELETED', 'coupon', id);
    });
  }

  async createAdminReview(
    adminUser: UserProfile,
    input: {
      productId?: string;
      authorName?: string;
      rating?: number;
      comment?: string;
      status?: 'approved' | 'pending' | 'hidden';
      featuredOnHome?: boolean;
      verifiedPurchase?: boolean;
      media?: unknown;
    },
  ): Promise<Review> {
    const productId = String(input.productId || '').trim();
    const authorName = String(input.authorName || '').trim();
    const comment = String(input.comment || '').trim();
    if (!productId || !authorName || !comment) {
      throw new AppError(400, 'Product, reviewer name, and review comment are required.');
    }

    const ratingNum = Math.min(5, Math.max(1, Math.round(Number(input.rating) || 5)));
    const statusPrisma =
      input.status === 'pending' ? 'PENDING' : input.status === 'hidden' ? 'HIDDEN' : 'APPROVED';
    const sanitizedMedia = this.sanitizeMediaList(input.media);

    const created = await this.prisma.$transaction(async (tx) => {
      const prod = await tx.product.findUnique({ where: { id: productId }, select: { id: true } });
      if (!prod) throw new AppError(404, 'Product not found.');
      const reviewRow = await tx.review.create({
        data: {
          productId,
          userId: adminUser.uid,
          authorName: authorName.slice(0, 120),
          rating: ratingNum,
          comment,
          featuredOnHome: input.featuredOnHome ?? sanitizedMedia.length > 0,
          verifiedPurchase: input.verifiedPurchase ?? true,
          status: statusPrisma,
          media: {
            create: sanitizedMedia.map((item, sortOrder) => ({
              type: item.type === 'video' ? 'VIDEO' : 'IMAGE',
              url: item.url,
              storageKey: getStorageKeyFromUrl(item.url) ?? null,
              sortOrder,
            })),
          },
        },
        include: { media: { orderBy: { sortOrder: 'asc' } } },
      });
      await this.recomputeProductRatingTx(tx, productId);
      await this.recordAdminMutationTx(tx, adminUser.uid, 'REVIEW_CREATED', 'review', reviewRow.id, {
        productId,
        status: statusPrisma,
        mediaCount: sanitizedMedia.length,
      });
      return reviewRow;
    });

    return mapReviewToDto(created);
  }

  async updateAdminReview(
    id: string,
    input: { status?: 'approved' | 'pending' | 'hidden'; featuredOnHome?: boolean },
    actorUserId?: string,
  ): Promise<Review> {
    const updated = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.review.findUnique({ where: { id } });
      if (!existing) throw new AppError(404, 'Review not found.');

      const statusPrisma =
        input.status === 'approved'
          ? 'APPROVED'
          : input.status === 'pending'
            ? 'PENDING'
            : input.status === 'hidden'
              ? 'HIDDEN'
              : existing.status;

      const row = await tx.review.update({
        where: { id },
        data: {
          status: statusPrisma,
          featuredOnHome:
            typeof input.featuredOnHome === 'boolean'
              ? input.featuredOnHome
              : existing.featuredOnHome,
        },
        include: { media: { orderBy: { sortOrder: 'asc' } } },
      });
      await this.recomputeProductRatingTx(tx, existing.productId);
      await this.recordAdminMutationTx(tx, actorUserId, 'REVIEW_UPDATED', 'review', id, {
        fields: Object.keys(input),
      });
      return row;
    });

    return mapReviewToDto(updated);
  }

  async deleteAdminReview(id: string, actorUserId?: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.review.findUnique({ where: { id } });
      if (!existing) throw new AppError(404, 'Review not found.');
      await tx.review.delete({ where: { id } });
      await this.recomputeProductRatingTx(tx, existing.productId);
      await this.recordAdminMutationTx(tx, actorUserId, 'REVIEW_DELETED', 'review', id, {
        productId: existing.productId,
      });
    });
  }

  async updateTagRules(input: Partial<TagRulesSettings>, actorUserId?: string): Promise<StoreSettings> {
    return this.prisma.$transaction(async (tx) => {
      const current = await this.loadSettingsFromDb(tx);
      const nextTagRules = normalizeTagRules(input, current.tagRules);
      const nextSettings: StoreSettings = {
        ...current,
        tagRules: nextTagRules,
        updatedAt: new Date().toISOString(),
      };
      await tx.storeSetting.upsert({
        where: { key: STORE_SETTINGS_KEY },
        create: {
          key: STORE_SETTINGS_KEY,
          value: nextSettings as unknown as Prisma.InputJsonValue,
        },
        update: {
          value: nextSettings as unknown as Prisma.InputJsonValue,
        },
      });
      await this.syncProductBadgesWithRulesTx(tx, nextTagRules);
      await this.recordAdminMutationTx(tx, actorUserId, 'TAG_RULES_CHANGED', 'store_settings', STORE_SETTINGS_KEY, {
        thresholds: nextTagRules,
      });
      return nextSettings;
    });
  }

  async updateStoreSettings(input: Partial<StoreSettings>, actorUserId?: string): Promise<StoreSettings> {
    return this.prisma.$transaction(async (tx) => {
      const current = await this.loadSettingsFromDb(tx);
      const nextSettings = normalizeStoreSettings(
        {
          ...current,
          ...input,
          updatedAt: new Date().toISOString(),
        },
        INITIAL_STORE_SETTINGS,
      );
      await tx.storeSetting.upsert({
        where: { key: STORE_SETTINGS_KEY },
        create: {
          key: STORE_SETTINGS_KEY,
          value: nextSettings as unknown as Prisma.InputJsonValue,
        },
        update: {
          value: nextSettings as unknown as Prisma.InputJsonValue,
        },
      });
      await this.syncProductBadgesWithRulesTx(tx, normalizeTagRules(nextSettings.tagRules));
      await this.recordAdminMutationTx(tx, actorUserId, 'STORE_SETTINGS_UPDATED', 'store_settings', STORE_SETTINGS_KEY, {
        fields: Object.keys(input),
      });
      return nextSettings;
    });
  }
}
