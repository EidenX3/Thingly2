import { publicProduct, publicReview } from './storefront-privacy.ts';
import {mailReady} from './receipts.ts';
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

  resolveProductBadge,
  slugify,
  validateCheckoutInput,
  validateCouponForSubtotal,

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
import { hasAdminPermission } from './auth.ts';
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

function createInventoryEventKey(scope: string, referenceId: string, lineId: string): string {
  return crypto.createHash('sha256').update(`${scope}:${referenceId}:${lineId}`).digest('hex');
}

function csvValue(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export class StoreRepository {
  private readonly prisma: StoreDbClient;

  constructor(prisma: StoreDbClient) {
    this.prisma = prisma;
  }

  async ensureCartSession(sessionHash: string, userId?: string): Promise<boolean> {
    const cart = await this.prisma.shoppingCart.findUnique({ where: { sessionHash } });
    if (cart) {
      if (cart.status === 'CONVERTED') return false;
      if (cart.userId && cart.userId !== userId) return false;
      if (userId && !cart.userId) {
        const linked = await this.prisma.shoppingCart.updateMany({ where: { id: cart.id, userId: null }, data: { userId } });
        if (linked.count === 0) {
          const current = await this.prisma.shoppingCart.findUnique({ where: { id: cart.id }, select: { userId: true } });
          return Boolean(current && current.userId === userId);
        }
      }
      return true;
    }
    try {
      await this.prisma.shoppingCart.create({ data: { sessionHash, userId: userId ?? null } });
      return true;
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        const raced = await this.prisma.shoppingCart.findUnique({ where: { sessionHash } });
        return Boolean(raced && (!raced.userId || raced.userId === userId));
      }
      throw error;
    }
  }

  async syncShoppingCart(input: {
    sessionHash: string;
    userId?: string;
    items: { productId: string; variantId?: string; quantity: number }[];
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string;
  }): Promise<void> {
    const ok = await this.ensureCartSession(input.sessionHash, input.userId);
    if (!ok) throw new AppError(409, 'Cart session changed. Please refresh the page and try again.');
    await this.prisma.$transaction(async (tx) => {
      const cart = await tx.shoppingCart.findUnique({ where: { sessionHash: input.sessionHash } });
      if (!cart) throw new AppError(404, 'Cart session was not found.');
      let importedLegacyItem = false;
      for (const item of input.items) {
        const row = await tx.product.findUnique({ where: { id: item.productId }, include: PRODUCT_RELATIONS });
        if (!row || row.status !== 'ACTIVE') continue;
        const product = mapProductToDto(row);
        const variant = item.variantId ? product.variants.find((candidate) => candidate.id === item.variantId) : undefined;
        if (item.variantId && !variant) continue;
        const key = `${item.productId}:${item.variantId || 'base'}`;
        const existing = await tx.cartLine.findUnique({ where: { cartId_lineKey: { cartId: cart.id, lineKey: key } }, select: { id: true } });
        if (existing) continue;
        const maxStock = variant?.stock ?? product.stock;
        const quantity = Math.min(item.quantity, maxStock);
        if (quantity <= 0) continue;
        const now = new Date();
        await tx.cartLine.create({
          data: {
            cartId: cart.id,
            lineKey: key,
            productId: product.id,
            variantId: variant?.id ?? null,
            productName: product.title,
            variantName: variant?.name ?? null,
            productSku: variant?.sku ?? product.sku,
            productImage: getVariantImageSource(product, variant),
            unitPrice: roundMoney(variant?.price ?? product.basePrice),
            quantity,
            isActive: true,
            firstAddedAt: now,
            lastAddedAt: now,
          },
        });
        importedLegacyItem = true;
      }
      await tx.shoppingCart.update({
        where: { id: cart.id },
        data: {
          ...(importedLegacyItem ? { status: 'ACTIVE' as const, abandonedAt: null, lastActivityAt: new Date() } : {}),
          ...(input.userId ? { userId: input.userId } : {}),
          ...(input.customerName ? { customerName: input.customerName } : {}),
          ...(input.customerEmail ? { customerEmail: input.customerEmail.toLowerCase() } : {}),
          ...(input.customerPhone ? { customerPhone: normalizePhoneNumber(input.customerPhone) } : {}),
        },
      });
    });
  }

  async recordCartActivity(input: {
    sessionHash: string;
    userId?: string;
    eventKey: string;
    searchTerm?: string;
    resultCount?: number;
    traffic?: { source?: string; medium?: string; campaign?: string; device?: string };
    type: 'SEARCH_PERFORMED' | 'SEARCH_PRODUCT_OPENED' | 'WISHLIST_ADDED' | 'PRODUCT_VIEWED' | 'CART_VIEWED' | 'ITEM_ADDED' | 'QUANTITY_CHANGED' | 'ITEM_REMOVED' | 'CHECKOUT_STARTED' | 'CHECKOUT_DETAILS_UPDATED' | 'SHIPPING_INFO_ADDED' | 'PAYMENT_METHOD_SELECTED';
    productId?: string;
    variantId?: string;
    quantity?: number;
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string;
  }): Promise<void> {
    const ok = await this.ensureCartSession(input.sessionHash, input.userId);
    if (!ok) throw new AppError(409, 'Cart session changed. Please refresh the page and try again.');
    try {
      await this.prisma.$transaction(async (tx) => {
        if (await tx.cartActivity.findUnique({ where: { eventKey: input.eventKey }, select: { id: true } })) return;
        const cart = await tx.shoppingCart.findUnique({ where: { sessionHash: input.sessionHash } });
        if (!cart) throw new AppError(404, 'Cart session was not found.');
        const now = new Date();
        const data = {
          status: 'ACTIVE' as const,
          abandonedAt: null,
          lastActivityAt: now,
          ...(input.userId ? { userId: input.userId } : {}),
          ...(input.customerName ? { customerName: input.customerName } : {}),
          ...(input.customerEmail ? { customerEmail: input.customerEmail.toLowerCase() } : {}),
          ...(input.customerPhone ? { customerPhone: normalizePhoneNumber(input.customerPhone) } : {}),
        };

        let product: Product | undefined;
        let variant: ProductVariant | undefined;
        if (input.productId) {
          const row = await tx.product.findUnique({ where: { id: input.productId }, include: PRODUCT_RELATIONS });
          if (!row || row.status !== 'ACTIVE') throw new AppError(404, 'This product is no longer available.');
          product = mapProductToDto(row);
          variant = input.variantId ? product.variants.find((candidate) => candidate.id === input.variantId) : undefined;
          if (['ITEM_ADDED', 'QUANTITY_CHANGED', 'ITEM_REMOVED'].includes(input.type) && product.variants.length > 0 && !variant) {
            throw new AppError(400, 'Choose a valid product option.');
          }
          if (input.variantId && !variant) throw new AppError(404, 'This product option is no longer available.');
        }

        if (product && input.type === 'ITEM_ADDED') {
          const quantity = Math.max(1, Math.min(99, input.quantity || 1));
          const stock = variant?.stock ?? product.stock;
          if (stock <= 0) throw new AppError(409, 'This product option is out of stock.');
          const lineKey = `${product.id}:${variant?.id || 'base'}`;
          const existing = await tx.cartLine.findUnique({ where: { cartId_lineKey: { cartId: cart.id, lineKey } } });
          await tx.cartLine.upsert({
            where: { cartId_lineKey: { cartId: cart.id, lineKey } },
            create: {
              cartId: cart.id,
              lineKey,
              productId: product.id,
              variantId: variant?.id ?? null,
              productName: product.title,
              variantName: variant?.name ?? null,
              productSku: variant?.sku ?? product.sku,
              productImage: getVariantImageSource(product, variant),
              unitPrice: roundMoney(variant?.price ?? product.basePrice),
              quantity: Math.min(stock, quantity),
              firstAddedAt: now,
              lastAddedAt: now,
            },
            update: {
              productId: product.id,
              variantId: variant?.id ?? null,
              productName: product.title,
              variantName: variant?.name ?? null,
              productSku: variant?.sku ?? product.sku,
              productImage: getVariantImageSource(product, variant),
              unitPrice: roundMoney(variant?.price ?? product.basePrice),
              quantity: existing?.isActive ? Math.min(stock, existing.quantity + quantity) : Math.min(stock, quantity),
              isActive: true,
              lastAddedAt: now,
            },
          });
        } else if (product && input.type === 'QUANTITY_CHANGED') {
          const lineKey = `${product.id}:${variant?.id || 'base'}`;
          const line = await tx.cartLine.findUnique({ where: { cartId_lineKey: { cartId: cart.id, lineKey } } });
          if (line) {
            const stock = variant?.stock ?? product.stock;
            const quantity = Math.max(0, Math.min(stock, input.quantity || 0));
            await tx.cartLine.update({ where: { id: line.id }, data: { quantity, isActive: quantity > 0 } });
          }
        } else if (product && input.type === 'ITEM_REMOVED') {
          const lineKey = `${product.id}:${variant?.id || 'base'}`;
          await tx.cartLine.updateMany({ where: { cartId: cart.id, lineKey }, data: { isActive: false, quantity: 0 } });
        }

        const discovery = ['SEARCH_PERFORMED', 'SEARCH_PRODUCT_OPENED', 'WISHLIST_ADDED', 'PRODUCT_VIEWED'].includes(input.type);
        const firstCampaign = !cart.trafficSource && !cart.trafficMedium && !cart.trafficCampaign;
        await tx.shoppingCart.update({ where: { id: cart.id }, data: {
          ...(!discovery && cart.status !== 'CONVERTED' ? data : {}),
          ...(firstCampaign ? { trafficSource: input.traffic?.source, trafficMedium: input.traffic?.medium, trafficCampaign: input.traffic?.campaign } : {}),
          ...(!cart.deviceCategory ? { deviceCategory: input.traffic?.device } : {}),
        } });
        await tx.cartActivity.create({
          data: {
            cartId: cart.id,
            eventKey: input.eventKey,
            type: input.type,
            productId: product?.id ?? null,
            variantId: variant?.id ?? null,
            productName: product?.title ?? null,
            variantName: variant?.name ?? null,
            productSku: variant?.sku ?? product?.sku ?? null,
            productImage: product ? getVariantImageSource(product, variant) : null,
            unitPrice: product ? roundMoney(variant?.price ?? product.basePrice) : null,
            quantity: input.quantity ?? 0,
            searchTerm: input.type === 'SEARCH_PERFORMED' ? input.searchTerm?.toLocaleLowerCase() : undefined,
            resultCount: input.type === 'SEARCH_PERFORMED' ? input.resultCount : undefined,
          },
        });
      });
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        const duplicate = await this.prisma.cartActivity.findUnique({ where: { eventKey: input.eventKey }, select: { id: true } });
        if (duplicate) return;
      }
      throw error;
    }
  }

  private async getCartCustomerRows(input: {
    from: Date;
    to: Date;
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<{ rows: Record<string, unknown>[]; total: number }> {
    const pattern = `%${(input.search || '').replace(/[\\%_]/g, '\\$&')}%`;
    const cte = `
      WITH base AS (
        SELECT c.id, c.userId, c.customerName, c.customerEmail, c.customerPhone, c.createdAt, c.lastActivityAt,
          u.fullName AS registeredName, u.email AS registeredEmail, u.phone AS registeredPhone,
          CASE WHEN c.userId IS NOT NULL THEN CONCAT('u:', c.userId)
            WHEN c.customerEmail IS NOT NULL THEN CONCAT('e:', LOWER(c.customerEmail))
            ELSE CONCAT('g:', c.id) END AS customerKey
        FROM shopping_carts c LEFT JOIN users u ON u.id = c.userId
        WHERE c.createdAt >= ? AND c.createdAt <= ?
          AND (EXISTS (SELECT 1 FROM cart_activities seen WHERE seen.cartId = c.id AND seen.type = 'ITEM_ADDED')
            OR EXISTS (SELECT 1 FROM cart_lines seenLine WHERE seenLine.cartId = c.id))
      ),
      activity_stats AS (
        SELECT b.customerKey, COALESCE(SUM(a.quantity), 0) AS productsAdded,
          COUNT(DISTINCT a.productId) AS uniqueProducts, MIN(a.createdAt) AS firstActivityAt
        FROM base b LEFT JOIN cart_activities a ON a.cartId = b.id AND a.type = 'ITEM_ADDED'
          AND a.createdAt >= ? AND a.createdAt <= ?
        GROUP BY b.customerKey
      ),
      cart_stats AS (
        SELECT b.customerKey,
          COALESCE(SUM(CASE WHEN c.status IN ('ACTIVE', 'ABANDONED') AND l.isActive = 1
            THEN l.unitPrice * l.quantity ELSE 0 END), 0) AS currentCartValue
        FROM base b JOIN shopping_carts c ON c.id = b.id
          LEFT JOIN cart_lines l ON l.cartId = c.id
        GROUP BY b.customerKey
      ),
      people AS (
        SELECT b.customerKey, MAX(b.userId) AS customerId,
          COALESCE(MAX(b.registeredName), MAX(b.customerName), 'Guest shopper') AS name,
          COALESCE(MAX(b.registeredEmail), MAX(b.customerEmail)) AS email,
          COALESCE(MAX(b.registeredPhone), MAX(b.customerPhone)) AS phone,
          MIN(b.createdAt) AS firstActivityAt, MAX(b.lastActivityAt) AS lastActivityAt
        FROM base b GROUP BY b.customerKey
      ),
      order_stats AS (
        SELECT CASE WHEN COALESCE(o.userId, eu.id) IS NOT NULL
            THEN CONCAT('u:', COALESCE(o.userId, eu.id))
            ELSE CONCAT('e:', LOWER(o.customerEmail)) END AS customerKey,
          COUNT(DISTINCT CASE WHEN o.orderStatus <> 'CANCELLED' THEN o.id END) AS totalOrders,
          COALESCE(SUM(CASE WHEN o.orderStatus <> 'CANCELLED'
            THEN GREATEST(o.total - o.refundedAmount, 0) ELSE 0 END), 0) AS totalSpent
        FROM orders o LEFT JOIN users eu ON LOWER(eu.email) = LOWER(o.customerEmail)
        GROUP BY customerKey
      )`;
    const detail = `SELECT p.customerKey, p.customerId, p.name, p.email, p.phone,
        COALESCE(a.productsAdded, 0) AS productsAdded,
        COALESCE(a.uniqueProducts, 0) AS uniqueProducts,
        COALESCE(c.currentCartValue, 0) AS currentCartValue,
        COALESCE(o.totalOrders, 0) AS totalOrders,
        COALESCE(o.totalSpent, 0) AS totalSpent,
        COALESCE(a.firstActivityAt, p.firstActivityAt) AS firstActivityAt, p.lastActivityAt,
        CASE WHEN COALESCE(o.totalOrders, 0) > 0 THEN 'EXISTING_CUSTOMER'
          WHEN p.customerId IS NOT NULL THEN 'REGISTERED' ELSE 'GUEST' END AS status
      FROM people p LEFT JOIN activity_stats a ON a.customerKey = p.customerKey
        LEFT JOIN cart_stats c ON c.customerKey = p.customerKey
        LEFT JOIN order_stats o ON o.customerKey = p.customerKey`;
    const where = ` WHERE p.name LIKE ? OR p.email LIKE ? OR p.phone LIKE ? OR p.customerKey LIKE ? OR p.customerId LIKE ?`;
    const [countRows, rows] = await Promise.all([
      this.prisma.$queryRawUnsafe<Array<{ total: bigint | number }>>(
        `${cte} SELECT COUNT(*) AS total FROM people p${where}`,
        input.from, input.to, input.from, input.to,
        pattern, pattern, pattern, pattern, pattern,
      ),
      this.prisma.$queryRawUnsafe<Record<string, unknown>[]>(
        `${cte} ${detail}${where} ORDER BY p.lastActivityAt DESC,p.customerKey LIMIT ? OFFSET ?`,
        input.from, input.to, input.from, input.to,
        pattern, pattern, pattern, pattern, pattern, input.pageSize, (input.page - 1) * input.pageSize,
      ),
    ]);
    return { rows, total: Number(countRows[0]?.total || 0) };
  }

  async getCartAnalytics(input: {
    view: 'overview' | 'carts' | 'products' | 'customers' | 'abandoned';
    from: Date;
    to: Date;
    search?: string;
    status?: 'ACTIVE' | 'ABANDONED' | 'CONVERTED';
    sort: 'uniqueCustomers' | 'quantity' | 'activeCarts' | 'abandonedCarts' | 'potentialRevenue' | 'conversionRate';
    page: number;
    pageSize: number;
  }) {
    if (input.from > input.to) throw new AppError(400, 'The date range is invalid.');
    const config = await this.prisma.cartAnalyticsSetting.upsert({
      where: { id: 'default' },
      create: { id: 'default', abandonedAfterMinutes: 60 },
      update: {},
    });
    const cutoff = new Date(Date.now() - config.abandonedAfterMinutes * 60_000);
    await this.prisma.shoppingCart.updateMany({
      where: {
        status: 'ABANDONED',
        lastActivityAt: { gt: cutoff },
        items: { some: { isActive: true } },
      },
      data: { status: 'ACTIVE', abandonedAt: null },
    });
    await this.prisma.shoppingCart.updateMany({
      where: {
        status: 'ACTIVE',
        lastActivityAt: { lte: cutoff },
        items: { some: { isActive: true } },
      },
      data: { status: 'ABANDONED', abandonedAt: cutoff },
    });

    const rangeWhere = { createdAt: { gte: input.from, lte: input.to }, items: { some: { isActive: true } } };
    const [activeCarts, abandonedCarts, convertedCarts, shoppers, additions, cartQuantities, potentialRows, statusRows, trendRows, valueRows] = await Promise.all([
      this.prisma.shoppingCart.count({ where: { ...rangeWhere, status: 'ACTIVE' } }),
      this.prisma.shoppingCart.count({ where: { ...rangeWhere, status: 'ABANDONED' } }),
      this.prisma.shoppingCart.count({ where: { ...rangeWhere, status: 'CONVERTED' } }),
      this.prisma.$queryRawUnsafe<Array<{ total: bigint | number }>>(
        `SELECT COUNT(DISTINCT CASE WHEN c.userId IS NOT NULL THEN CONCAT('u:', c.userId)
          WHEN c.customerEmail IS NOT NULL THEN CONCAT('e:', LOWER(c.customerEmail)) ELSE CONCAT('g:', c.id) END) AS total
         FROM shopping_carts c WHERE c.createdAt >= ? AND c.createdAt <= ? AND EXISTS
          (SELECT 1 FROM cart_lines l WHERE l.cartId = c.id AND l.isActive = 1)`, input.from, input.to,
      ),
      this.prisma.cartActivity.aggregate({ where: { type: 'ITEM_ADDED', createdAt: { gte: input.from, lte: input.to } }, _count: { _all: true }, _sum: { quantity: true } }),
      this.prisma.$queryRawUnsafe<Array<{ activeQuantity: number | string; abandonedQuantity: number | string }>>(
        `SELECT COALESCE(SUM(CASE WHEN c.status = 'ACTIVE' THEN l.quantity ELSE 0 END), 0) AS activeQuantity,
          COALESCE(SUM(CASE WHEN c.status = 'ABANDONED' THEN l.quantity ELSE 0 END), 0) AS abandonedQuantity
         FROM cart_lines l JOIN shopping_carts c ON c.id = l.cartId
         WHERE l.isActive = 1 AND c.createdAt >= ? AND c.createdAt <= ? AND c.status IN ('ACTIVE', 'ABANDONED')`,
        input.from, input.to,
      ),
      this.prisma.$queryRawUnsafe<Array<{ total: number | string | null }>>(
        `SELECT COALESCE(SUM(l.unitPrice * l.quantity), 0) AS total FROM cart_lines l
          JOIN shopping_carts c ON c.id = l.cartId
          WHERE l.isActive = 1 AND c.status IN ('ACTIVE', 'ABANDONED')
            AND c.createdAt >= ? AND c.createdAt <= ?`, input.from, input.to,
      ),
      this.prisma.shoppingCart.groupBy({ by: ['status'], where: { ...rangeWhere }, _count: { _all: true } }),
      this.prisma.$queryRawUnsafe<Array<{ date: string; additions: bigint | number; conversions: bigint | number }>>(
        `SELECT DATE_FORMAT(DATE_ADD(createdAt, INTERVAL 6 HOUR), '%Y-%m-%d') AS date,
          SUM(CASE WHEN type = 'ITEM_ADDED' THEN quantity ELSE 0 END) AS additions,
          SUM(CASE WHEN type = 'ORDER_CONVERTED' THEN 1 ELSE 0 END) AS conversions
         FROM cart_activities WHERE createdAt >= ? AND createdAt <= ?
         GROUP BY DATE_FORMAT(DATE_ADD(createdAt, INTERVAL 6 HOUR), '%Y-%m-%d') ORDER BY date`, input.from, input.to,
      ),
      this.prisma.$queryRawUnsafe<Array<{ band: string; count: bigint | number }>>(
        `SELECT CASE WHEN totals.value < 1000 THEN 'Under ৳1,000'
          WHEN totals.value < 5000 THEN '৳1,000–৳4,999'
          WHEN totals.value < 10000 THEN '৳5,000–৳9,999' ELSE '৳10,000+' END AS band,
          COUNT(*) AS count FROM (
            SELECT c.id, COALESCE(SUM(l.unitPrice * l.quantity), 0) AS value
            FROM shopping_carts c LEFT JOIN cart_lines l ON l.cartId = c.id AND l.isActive = 1
            WHERE c.status IN ('ACTIVE', 'ABANDONED') AND c.createdAt >= ? AND c.createdAt <= ?
            GROUP BY c.id
          ) totals GROUP BY band ORDER BY MIN(totals.value)`, input.from, input.to,
      ),
    ]);

    const sortSql: Record<typeof input.sort, string> = {
      uniqueCustomers: 'uniqueCustomers DESC, totalQuantityAdded DESC',
      quantity: 'totalQuantityAdded DESC, uniqueCustomers DESC',
      activeCarts: 'activeCarts DESC, uniqueCustomers DESC',
      abandonedCarts: 'abandonedCarts DESC, uniqueCustomers DESC',
      potentialRevenue: 'potentialRevenue DESC, uniqueCustomers DESC',
      conversionRate: 'conversionRate DESC, uniqueCustomers DESC',
    };
    const productLimit = input.view === 'products' ? input.pageSize : 10;
    const productOffset = input.view === 'products' ? (input.page - 1) * input.pageSize : 0;
    const productRows = await this.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT d.productId, COALESCE(MAX(p.name), MAX(d.productName)) AS productName,
        COALESCE(MAX(d.productImage), '') AS productImage,
        COUNT(DISTINCT CASE WHEN c.userId IS NOT NULL THEN CONCAT('u:', c.userId)
          WHEN c.customerEmail IS NOT NULL THEN CONCAT('e:', LOWER(c.customerEmail)) ELSE CONCAT('g:', c.id) END) AS uniqueCustomers,
        SUM(d.quantity) AS totalQuantityAdded,
        COALESCE(MAX(currentCounts.activeCarts), 0) AS activeCarts,
        COALESCE(MAX(currentCounts.abandonedCarts), 0) AS abandonedCarts,
        COALESCE(MAX(currentCounts.activeQuantity), 0) AS activeQuantity,
        COALESCE(MAX(currentCounts.abandonedQuantity), 0) AS abandonedQuantity,
        COUNT(DISTINCT CASE WHEN c.status = 'CONVERTED'
          AND convertedItem.id IS NOT NULL AND convertedOrder.paymentStatus IN ('PAID', 'PARTIAL_REFUND', 'REFUNDED')
          THEN c.id END) AS convertedCarts,
        COUNT(DISTINCT c.id) AS cartsWithAdditions,
        COALESCE(MAX(purchaseStats.successfulPurchases), 0) AS successfulPurchases,
        COALESCE(MAX(purchaseStats.purchasedQuantity), 0) AS purchasedQuantity,
        SUM(COALESCE(d.unitPrice, 0) * d.quantity) AS potentialRevenue
      FROM (
        SELECT a.productId, a.cartId, MAX(a.productName) AS productName,
          MAX(a.productImage) AS productImage, a.unitPrice, SUM(a.quantity) AS quantity
        FROM cart_activities a WHERE a.type = 'ITEM_ADDED' AND a.productId IS NOT NULL
          AND a.createdAt >= ? AND a.createdAt <= ? GROUP BY a.productId, a.cartId, a.unitPrice
      ) d
      JOIN shopping_carts c ON c.id = d.cartId
      LEFT JOIN products p ON p.id = d.productId
      LEFT JOIN (
        SELECT l.productId,
          COUNT(DISTINCT CASE WHEN c.status = 'ACTIVE' THEN c.id END) AS activeCarts,
          COUNT(DISTINCT CASE WHEN c.status = 'ABANDONED' THEN c.id END) AS abandonedCarts,
          SUM(CASE WHEN c.status = 'ACTIVE' THEN l.quantity ELSE 0 END) AS activeQuantity,
          SUM(CASE WHEN c.status = 'ABANDONED' THEN l.quantity ELSE 0 END) AS abandonedQuantity
        FROM cart_lines l JOIN shopping_carts c ON c.id = l.cartId
        WHERE l.isActive = 1 AND c.createdAt >= ? AND c.createdAt <= ? GROUP BY l.productId
      ) currentCounts ON currentCounts.productId = d.productId
      LEFT JOIN orders convertedOrder ON convertedOrder.id = c.orderId AND convertedOrder.orderStatus <> 'CANCELLED'
      LEFT JOIN order_items convertedItem ON convertedItem.orderId = convertedOrder.id AND convertedItem.productId = d.productId
      LEFT JOIN (
        SELECT oi.productId, COUNT(DISTINCT oi.orderId) AS successfulPurchases, SUM(oi.quantity) AS purchasedQuantity
        FROM order_items oi JOIN orders o ON o.id = oi.orderId
        WHERE oi.productId IS NOT NULL AND o.orderStatus <> 'CANCELLED'
          AND o.paymentStatus IN ('PAID', 'PARTIAL_REFUND', 'REFUNDED') AND o.createdAt >= ? AND o.createdAt <= ?
        GROUP BY oi.productId
      ) purchaseStats ON purchaseStats.productId = d.productId
      GROUP BY d.productId ORDER BY ${sortSql[input.sort]} LIMIT ? OFFSET ?`,
      input.from, input.to, input.from, input.to, input.from, input.to, productLimit, productOffset,
    );
    const productCountRows = input.view === 'products'
      ? await this.prisma.$queryRawUnsafe<Array<{ total: bigint | number }>>(
          `SELECT COUNT(DISTINCT productId) AS total FROM cart_activities
           WHERE type = 'ITEM_ADDED' AND productId IS NOT NULL AND createdAt >= ? AND createdAt <= ?`, input.from, input.to,
        )
      : [];
    const products = productRows.map((row) => {
      const converted = Number(row.convertedCarts || 0);
      const total = Number(row.cartsWithAdditions || 0);
      return {
        productId: String(row.productId),
        productName: String(row.productName || 'Removed product'),
        productImage: String(row.productImage || ''),
        uniqueCustomers: Number(row.uniqueCustomers || 0),
        totalQuantityAdded: Number(row.totalQuantityAdded || 0),
        activeCarts: Number(row.activeCarts || 0),
        abandonedCarts: Number(row.abandonedCarts || 0),
        activeQuantity: Number(row.activeQuantity || 0),
        abandonedQuantity: Number(row.abandonedQuantity || 0),
        successfulPurchases: Number(row.successfulPurchases || 0),
        purchasedQuantity: Number(row.purchasedQuantity || 0),
        conversionRate: total > 0 ? Math.round((converted / total) * 1000) / 10 : 0,
        potentialRevenue: Number(row.potentialRevenue || 0),
      };
    });

    let carts: Record<string, unknown>[] = [];
    let customers: Record<string, unknown>[] = [];
    let total = 0;
    const pageSize = input.pageSize;
    if (input.view === 'customers') {
      const result = await this.getCartCustomerRows({ from: input.from, to: input.to, search: input.search, page: input.page, pageSize });
      customers = result.rows;
      total = result.total;
    } else if (input.view === 'carts' || input.view === 'abandoned') {
      const status = input.view === 'abandoned' ? 'ABANDONED' : input.status;
      const search = input.search?.trim();
      const where: Prisma.ShoppingCartWhereInput = {
        createdAt: { gte: input.from, lte: input.to },
        AND: [{ OR: [
          { activities: { some: { type: 'ITEM_ADDED' } } },
          { items: { some: { isActive: true } } },
        ] }],
        ...(status ? { status } : {}),
        ...(search ? {
          OR: [
            { id: { contains: search } },
            { userId: { contains: search } },
            { customerName: { contains: search } },
            { customerEmail: { contains: search } },
            { customerPhone: { contains: search } },
            { user: { is: { fullName: { contains: search } } } },
            { user: { is: { email: { contains: search } } } },
            { user: { is: { phone: { contains: search } } } },
          ],
        } : {}),
      };
      const [count, rows] = await Promise.all([
        this.prisma.shoppingCart.count({ where }),
        this.prisma.shoppingCart.findMany({
          where,
          include: { user: { select: { fullName: true, email: true, phone: true } }, order: { select: { orderNumber: true } }, items: { orderBy: { firstAddedAt: 'asc' } } },
          orderBy: { lastActivityAt: 'desc' },
          skip: (input.page - 1) * pageSize,
          take: pageSize,
        }),
      ]);
      total = count;
      const emails = rows.map((row) => row.customerEmail || row.user?.email).filter((value): value is string => Boolean(value));
      const userIds = rows.map((row) => row.userId).filter((value): value is string => Boolean(value));
      const priorOrders = await this.prisma.order.findMany({
        where: {
          orderStatus: { not: 'CANCELLED' },
          OR: [
            ...(userIds.length ? [{ userId: { in: userIds } }] : []),
            ...(emails.length ? [{ customerEmail: { in: emails } }] : []),
          ],
        },
        select: { id: true, userId: true, customerEmail: true, createdAt: true },
      });
      carts = rows.map((row) => {
        const email = row.customerEmail || row.user?.email;
        const hasPreviousPurchase = priorOrders.some((order) => order.id !== row.orderId && order.createdAt < row.createdAt && (
          (row.userId && order.userId === row.userId) ||
          (email && order.customerEmail.toLowerCase() === email.toLowerCase())
        ));
        const items = row.items.map((item) => ({
          id: item.id,
          productId: item.productId || undefined,
          variantId: item.variantId || undefined,
          productName: item.productName,
          variantName: item.variantName || undefined,
          productSku: item.productSku,
          productImage: item.productImage,
          unitPrice: decimalToNumber(item.unitPrice),
          quantity: item.quantity,
          isActive: item.isActive,
          firstAddedAt: item.firstAddedAt.toISOString(),
          lastAddedAt: item.lastAddedAt.toISOString(),
        }));
        return {
          id: row.id,
          userId: row.userId || undefined,
          customerName: row.customerName || row.user?.fullName || undefined,
          customerEmail: email || undefined,
          customerPhone: row.customerPhone || row.user?.phone || undefined,
          customerType: row.userId ? 'REGISTERED' : 'GUEST',
          status: row.status,
          orderId: row.orderId || undefined,
          orderNumber: row.order?.orderNumber || undefined,
          createdAt: row.createdAt.toISOString(),
          lastActivityAt: row.lastActivityAt.toISOString(),
          abandonedAt: row.abandonedAt?.toISOString(),
          totalValue: items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0),
          items,
          hasPreviousPurchase,
        };
      });
    } else if (input.view === 'products') {
      total = Number(productCountRows[0]?.total || 0);
    } else {
      total = products.length;
    }

    return {
      generatedAt: new Date().toISOString(),
      abandonedAfterMinutes: config.abandonedAfterMinutes,
      summary: {
        activeCarts,
        abandonedCarts,
        uniqueCustomers: Number(shoppers[0]?.total || 0),
        addToCartEvents: additions._count._all,
        productsAdded: Number(additions._sum.quantity || 0),
        activeCartQuantity: Number(cartQuantities[0]?.activeQuantity || 0),
        abandonedCartQuantity: Number(cartQuantities[0]?.abandonedQuantity || 0),
        potentialRevenue: Number(potentialRows[0]?.total || 0),
        conversionRate: activeCarts + abandonedCarts + convertedCarts > 0
          ? Math.round((convertedCarts / (activeCarts + abandonedCarts + convertedCarts)) * 1000) / 10
          : 0,
      },
      additionsOverTime: trendRows.map((row) => ({ date: String(row.date), additions: Number(row.additions || 0), conversions: Number(row.conversions || 0) })),
      cartStatusBreakdown: statusRows.map((row) => ({ status: row.status, count: row._count._all })),
      cartValueDistribution: valueRows.map((row) => ({ label: String(row.band), count: Number(row.count || 0) })),
      products,
      carts,
      customers: customers.map((row) => ({
        customerKey: String(row.customerKey),
        customerId: row.customerId ? String(row.customerId) : undefined,
        name: String(row.name || 'Guest shopper'),
        email: row.email ? String(row.email) : undefined,
        phone: row.phone ? String(row.phone) : undefined,
        productsAdded: Number(row.productsAdded || 0),
        uniqueProducts: Number(row.uniqueProducts || 0),
        currentCartValue: Number(row.currentCartValue || 0),
        totalOrders: Number(row.totalOrders || 0),
        totalSpent: Number(row.totalSpent || 0),
        firstActivityAt: new Date(String(row.firstActivityAt)).toISOString(),
        lastActivityAt: new Date(String(row.lastActivityAt)).toISOString(),
        status: String(row.status) as 'GUEST' | 'REGISTERED' | 'EXISTING_CUSTOMER',
      })),
      pagination: { page: input.page, pageSize, total },
    };
  }

  async getCartAnalyticsCartDetail(cartId: string) {
    const row = await this.prisma.shoppingCart.findUnique({
      where: { id: cartId },
      include: {
        user: { select: { fullName: true, email: true, phone: true } },
        order: { select: { orderNumber: true } },
        items: { orderBy: { firstAddedAt: 'asc' } },
        activities: { orderBy: { createdAt: 'desc' }, take: 100 },
      },
    });
    if (!row) throw new AppError(404, 'Cart not found.');
    const email = row.customerEmail || row.user?.email;
    const previousOrder = await this.prisma.order.findFirst({
      where: {
        id: { not: row.orderId || '' },
        orderStatus: { not: 'CANCELLED' },
        createdAt: { lt: row.createdAt },
        OR: [
          ...(row.userId ? [{ userId: row.userId }] : []),
          ...(email ? [{ customerEmail: email }] : []),
        ],
      },
      select: { id: true },
    });
    const items = row.items.map((item) => ({
      id: item.id, productId: item.productId || undefined, variantId: item.variantId || undefined,
      productName: item.productName, variantName: item.variantName || undefined, productSku: item.productSku,
      productImage: item.productImage, unitPrice: decimalToNumber(item.unitPrice), quantity: item.quantity,
      isActive: item.isActive, firstAddedAt: item.firstAddedAt.toISOString(), lastAddedAt: item.lastAddedAt.toISOString(),
    }));
    return {
      id: row.id, userId: row.userId || undefined, customerName: row.customerName || row.user?.fullName || undefined,
      customerEmail: email || undefined, customerPhone: row.customerPhone || row.user?.phone || undefined,
      customerType: row.userId ? 'REGISTERED' : 'GUEST', status: row.status, orderId: row.orderId || undefined,
      orderNumber: row.order?.orderNumber || undefined, createdAt: row.createdAt.toISOString(),
      lastActivityAt: row.lastActivityAt.toISOString(), abandonedAt: row.abandonedAt?.toISOString(),
      totalValue: items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0), items,
      hasPreviousPurchase: Boolean(previousOrder),
      activities: row.activities.map((event) => ({ id: event.id, type: event.type,
        productName: event.productName || undefined, variantName: event.variantName || undefined,
        quantity: event.quantity, unitPrice: event.unitPrice ? decimalToNumber(event.unitPrice) : undefined,
        createdAt: event.createdAt.toISOString() })),
    };
  }

  async getCustomerCartHistory(customerKey: string) {
    const [kind, value] = customerKey.split(':', 2);
    const where = kind === 'u'
      ? { userId: value }
      : kind === 'e'
        ? { customerEmail: value }
        : { id: value };
    const rows = await this.prisma.shoppingCart.findMany({
      where,
      orderBy: { lastActivityAt: 'desc' },
      take: 100,
      select: { id: true },
    });
    const carts = await Promise.all(rows.map((row) => this.getCartAnalyticsCartDetail(row.id)));
    return { carts, truncated: rows.length === 100 };
  }

  async updateCartAbandonmentThreshold(minutes: number, actorUserId: string): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const config = await tx.cartAnalyticsSetting.upsert({
        where: { id: 'default' }, create: { id: 'default', abandonedAfterMinutes: minutes },
        update: { abandonedAfterMinutes: minutes },
      });
      await this.recordAdminMutationTx(tx, actorUserId, 'CART_ABANDONMENT_THRESHOLD_UPDATED', 'CART_ANALYTICS_SETTINGS', 'default', { abandonedAfterMinutes: minutes });
      return config.abandonedAfterMinutes;
    });
  }

  async exportCartAnalytics(input: {
    type: 'carts' | 'customers';
    from: Date;
    to: Date;
    status?: 'ACTIVE' | 'ABANDONED' | 'CONVERTED';
  }): Promise<string> {
    if (input.from > input.to) throw new AppError(400, 'The date range is invalid.');
    if (input.type === 'customers') {
      const { rows } = await this.getCartCustomerRows({ from: input.from, to: input.to, page: 1, pageSize: 10000 });
      const columns = ['Customer ID', 'Customer Name', 'Email', 'Phone', 'Products Added', 'Unique Products', 'Current Cart Value (BDT)', 'Total Orders', 'Total Spent (BDT)', 'First Activity', 'Last Activity', 'Customer Status'];
      return [columns, ...rows.map((row) => [row.customerId, row.name, row.email, row.phone, row.productsAdded, row.uniqueProducts, row.currentCartValue, row.totalOrders, row.totalSpent, row.firstActivityAt, row.lastActivityAt, row.status])]
        .map((line) => line.map(csvValue).join(',')).join('\r\n');
    }
    const rows = await this.prisma.shoppingCart.findMany({
      where: {
        createdAt: { gte: input.from, lte: input.to },
        OR: [
          { activities: { some: { type: 'ITEM_ADDED' } } },
          { items: { some: { isActive: true } } },
        ],
        ...(input.status ? { status: input.status } : {}),
      },
      include: { user: { select: { fullName: true, email: true, phone: true } }, order: { select: { orderNumber: true } }, items: { orderBy: { firstAddedAt: 'asc' } } },
      orderBy: { lastActivityAt: 'desc' },
      take: 10000,
    });
    const columns = ['Cart ID', 'Customer ID', 'Customer Name', 'Email', 'Phone', 'Status', 'Cart Value (BDT)', 'Products', 'Created At', 'Last Activity', 'Abandoned At', 'Order Number'];
    return [columns, ...rows.map((row) => {
      const email = row.customerEmail || row.user?.email;
      const items = row.items.map((item) => `${item.productName}${item.variantName ? ` (${item.variantName})` : ''} x${item.quantity} @ ${decimalToNumber(item.unitPrice)}`).join('; ');
      const value = row.items.reduce((sum, item) => sum + decimalToNumber(item.unitPrice) * item.quantity, 0);
      return [row.id, row.userId, row.customerName || row.user?.fullName, email, row.customerPhone || row.user?.phone, row.status, value.toFixed(2), items, row.createdAt.toISOString(), row.lastActivityAt.toISOString(), row.abandonedAt?.toISOString(), row.order?.orderNumber];
    })].map((line) => line.map(csvValue).join(',')).join('\r\n');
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
    authProvider?: 'password' | 'google.com';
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

    if (existing) {
      const linked = await this.prisma.user.updateMany({
        where: {
          id: existing.id,
          accountStatus: 'ACTIVE',
          OR: [{ firebaseUid }, { firebaseUid: null, role: 'CUSTOMER' }],
        },
        data: profileFields,
      });
      if (!linked.count) throw new AppError(409, 'This verified email is already linked or requires administrator recovery.');
      if (input.authProvider) await this.prisma.user.updateMany({
        where: { id: existing.id, firebaseUid, authProvider: null },
        data: { authProvider: input.authProvider },
      });
      const user = await this.getUserByFirebaseUid(firebaseUid);
      if (!user) throw new AppError(403, 'This account is suspended or disabled.');
      return user;
    }

    const user = await this.prisma.user.create({
      data: {
        ...profileFields,
        authProvider: input.authProvider,
        fullName: fullName || email.split('@')[0].slice(0, 120),
        role: 'CUSTOMER',
        accountStatus: 'ACTIVE',
      },
      include: { adminPermissions: true },
    });
    return mapUserToProfile(user);
  }

  async deleteCustomerAccount(userId: string, firebaseUid: string): Promise<void> {
    await this.prisma.$transaction(async tx => {
      const owner = await tx.user.findFirst({ where: { id: userId, firebaseUid, role: 'CUSTOMER' }, select: { id: true } });
      if (!owner) throw new AppError(403, 'Only customer accounts can be deleted from this page.');
      const reviews = await tx.review.findMany({ where: { userId, customerSubmission: true }, select: { productId: true } });
      await tx.review.deleteMany({ where: { userId, customerSubmission: true } });
      for (const id of new Set(reviews.map(review => review.productId))) await this.recomputeProductRatingTx(tx, id);
      await tx.shoppingCart.deleteMany({ where: { userId, orderId: null } });
      await tx.shoppingCart.updateMany({ where: { userId }, data: {
        customerName: null, customerEmail: null, customerPhone: null, sessionHash: null,
      } });
      const deleted = await tx.user.deleteMany({ where: { id: userId, firebaseUid, role: 'CUSTOMER' } });
      if (deleted.count !== 1) throw new AppError(409, 'The account changed. Please try again.');
    });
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

  async getStorefrontData() {
    const [categories, products, reviews, settings] = await Promise.all([
      this.prisma.category.findMany({
        where: { status: 'ACTIVE' },
        orderBy: { sortOrder: 'asc' },
      }),
      this.prisma.product.findMany({
        where: { status: 'ACTIVE', category:{status:'ACTIVE'} },
        orderBy: { createdAt: 'desc' },
        include: PRODUCT_RELATIONS,
      }),
      this.prisma.review.findMany({
        where: { status: 'APPROVED', product:{status:'ACTIVE',category:{status:'ACTIVE'}} },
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
      products: mappedProducts.map(publicProduct),
      reviews: reviews.map(mapReviewToDto).map(publicReview),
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
    invoiceHash?: string;
    payload: CheckoutPayload;
    authUser?: UserProfile | null;
    cartSessionHash?: string;
  }): Promise<{ order: Order; idempotentReplay: boolean }> {
    const { payload, authUser, cartSessionHash } = input;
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

    const replayResult = (order: Parameters<typeof mapOrderToDto>[0]) => {
      if (order.userId !== (authUser?.uid ?? null) ||
          order.customerEmail.toLowerCase() !== cleanEmail || order.customerPhone !== normalizedPhone) {
        throw new AppError(409, 'This checkout key has already been used.');
      }
      return { order: mapOrderToDto(order), idempotentReplay: true };
    };

    try {
      return await this.prisma.$transaction(async (tx) => {
      if (idempotencyKey) {
        const existing = await tx.order.findUnique({
          where: { idempotencyKey },
          include: { items: true, payments: { orderBy: { createdAt: 'desc' } } },
        });
        if (existing) {
          return replayResult(existing);
        }
      }

      if (input.invoiceHash) {
        const recent=await tx.order.count({where:{createdAt:{gte:new Date(Date.now()-15*60000)},
          OR:[{customerPhone:normalizedPhone},{customerEmail:cleanEmail}]}});
        if(recent>=4) throw new AppError(429,'Too many recent orders. Please wait before placing another.');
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
        unitCostSnapshot?: number;
        preorder: boolean;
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
        if (prod.preorder && !normalizedPayload.acceptedPreorderProductIds?.includes(prod.id)) {
          throw new AppError(409, 'Your bag includes a preorder item. Refresh the page and confirm that it will ship later.');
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
        const productRecord = productRows.find((row) => row.id === prod.id)!;
        const variantRecord = variant ? productRecord.variants.find((row) => row.id === variant.id) : undefined;
        const currentUnitCost = Number(variantRecord?.costPerItem ?? productRecord.costPerItem);
        resolvedItems.push({
          productId: prod.id,
          variantId: variant?.id,
          variantName: variant?.name,
          title: prod.title,
          preorder: Boolean(prod.preorder),
          sku: variant ? variant.sku : prod.sku,
          price: unitPrice,
          ...(Number.isFinite(currentUnitCost) && currentUnitCost > 0 ? { unitCostSnapshot: roundMoney(currentUnitCost) } : {}),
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
          invoiceHash: authUser ? null : input.invoiceHash,
          mailDue: mailReady() ? new Date() : null,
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
          ...(normalizedPayload.marketingAttribution && Object.values(normalizedPayload.marketingAttribution).some(Boolean)
            ? { attribution: { create: normalizedPayload.marketingAttribution } }
            : {}),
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
              unitCostSnapshot: it.unitCostSnapshot ?? null,
              preorder: it.preorder,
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

      const inventoryByLine = new Map<string, { productId: string; variantId?: string; quantity: number }>();
      for (const item of resolvedItems) {
        const lineKey = `${item.productId}:${item.variantId ?? 'base'}`;
        const movement = inventoryByLine.get(lineKey);
        if (movement) movement.quantity += item.quantity;
        else inventoryByLine.set(lineKey, { productId: item.productId, variantId: item.variantId, quantity: item.quantity });
      }
      for (const [lineKey, movement] of inventoryByLine) {
        const stockRow = movement.variantId
          ? await tx.productVariant.findUnique({ where: { id: movement.variantId }, select: { stock: true } })
          : await tx.product.findUnique({ where: { id: movement.productId }, select: { stock: true } });
        const stockAfter = stockRow?.stock ?? 0;
        await tx.inventoryMovement.create({ data: {
          eventKey: createInventoryEventKey('sale', created.id, lineKey),
          productId: movement.productId,
          variantId: movement.variantId ?? null,
          actorUserId: authUser?.uid ?? null,
          type: 'ORDER_SALE',
          quantityChange: -movement.quantity,
          stockBefore: stockAfter + movement.quantity,
          stockAfter,
          referenceType: 'ORDER',
          referenceId: created.id,
          note: 'Inventory deducted at checkout.',
        } });
      }

      if (cartSessionHash) {
        const cart = await tx.shoppingCart.findUnique({ where: { sessionHash: cartSessionHash } });
        if (cart) {
          const lineKeys = resolvedItems.map((item) => `${item.productId}:${item.variantId || 'base'}`);
          await tx.cartLine.updateMany({
            where: { cartId: cart.id, isActive: true, ...(lineKeys.length ? { lineKey: { notIn: lineKeys } } : {}) },
            data: { isActive: false, quantity: 0 },
          });
          for (const item of resolvedItems) {
            const lineKey = `${item.productId}:${item.variantId || 'base'}`;
            await tx.cartLine.upsert({
              where: { cartId_lineKey: { cartId: cart.id, lineKey } },
              create: {
                cartId: cart.id,
                lineKey,
                productId: item.productId,
                variantId: item.variantId ?? null,
                productName: item.title,
                variantName: item.variantName ?? null,
                productSku: item.sku,
                productImage: item.image,
                unitPrice: roundMoney(item.price),
                quantity: item.quantity,
                isActive: true,
              },
              update: {
                productId: item.productId,
                variantId: item.variantId ?? null,
                productName: item.title,
                variantName: item.variantName ?? null,
                productSku: item.sku,
                productImage: item.image,
                unitPrice: roundMoney(item.price),
                quantity: item.quantity,
                isActive: true,
              },
            });
          }
          await tx.shoppingCart.update({
            where: { id: cart.id },
            data: {
              userId: authUser?.uid ?? cart.userId,
              customerName: cleanName,
              customerEmail: cleanEmail,
              customerPhone: normalizedPhone,
              status: 'CONVERTED',
              orderId: created.id,
              lastActivityAt: created.createdAt,
              abandonedAt: null,
            },
          });
          await tx.cartActivity.create({
            data: {
              cartId: cart.id,
              eventKey: `order_${crypto.createHash('sha256').update(created.id).digest('hex').slice(0, 64)}`,
              type: 'ORDER_CONVERTED',
              quantity: resolvedItems.reduce((sum, item) => sum + item.quantity, 0),
            },
          });
        }
      }

      return { order: mapOrderToDto(created), idempotentReplay: false };
      }, { isolationLevel: 'ReadCommitted', maxWait: 5000, timeout: 15000 });
    } catch (error) {
      if (idempotencyKey && typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        const replay = await this.prisma.order.findUnique({
          where: { idempotencyKey },
          include: { items: true, payments: { orderBy: { createdAt: 'desc' } } },
        });
        if (replay) return replayResult(replay);
      }
      throw error;
    }
  }

  async lookupOrderForViewer(input: {
    orderNumber: string;
    authUser?: UserProfile | null;
  }): Promise<Order> {
    const cleanOrderNumber = input.orderNumber.trim().toUpperCase();
    if (!cleanOrderNumber) {
      throw new AppError(400, 'Order number is required.');
    }
    if (!input.authUser) throw new AppError(401, 'Sign in to view this order.');
    const found = await this.prisma.order.findFirst({
      where: { orderNumber: cleanOrderNumber },
      include: { items: true, payments: { orderBy: { createdAt: 'desc' } } },
    });
    if (!found) {
      throw new AppError(404, 'Order not found.');
    }
    const dto = mapOrderToDto(found);

    const isOwner = found.userId === input.authUser.uid ||
      (found.userId === null && dto.customerEmail.toLowerCase() === input.authUser.email.toLowerCase());
    if (isOwner || hasAdminPermission(input.authUser, 'manage_orders')) return dto;
    throw new AppError(403, 'You do not have permission to view this order.');
  }

  async getAccountOrders(user: UserProfile, activeOnly = false): Promise<Order[]> {
    const orders = await this.prisma.order.findMany({
      where: {
        OR: [{ userId: user.uid }, { userId: null, customerEmail: user.email.toLowerCase() }],
        orderStatus: activeOnly ? { in: ['PENDING', 'PROCESSING', 'SHIPPED'] } : undefined,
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
      district?: string;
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
          district: input.district,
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

  async customerReviews(userId:string) {
    const rows = await this.prisma.review.findMany({
      where: { userId, customerSubmission: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: { product: { select: { name: true } }, media: { orderBy: { sortOrder: 'asc' } } },
    });
    return rows.map(row => ({ ...mapReviewToDto(row), productTitle: row.product.name }));
  }

  async createCustomerReview(
    user: UserProfile,
    input: {
      productId?: string;
      anonymous?: boolean;
      authorName?: string;
      rating?: number;
      comment?: string;
      media?: unknown;
    },
    editId?: string,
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
        OR: [{ userId: user.uid }, { userId: null, customerEmail: user.email.toLowerCase() }],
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

      const locked=await tx.$queryRaw<{id:string}[]>`SELECT id FROM products WHERE id=${productId} FOR UPDATE`;
      if(!locked.length) throw new AppError(404,'Product not found.');
      const existing=await tx.review.findFirst({where:{productId,userId:user.uid,customerSubmission:true}});
      if(editId && existing?.id!==editId) throw new AppError(404,'Review not found.');
      if(!editId && existing) throw new AppError(409,'You already reviewed this product. Edit your existing review.');
      if(Array.isArray(input.media)&&sanitizedMedia.length!==input.media.length) throw new AppError(400,'Invalid review attachment.');
      const media=sanitizedMedia.map((item,sortOrder)=>({
        type:item.type==='video'?'VIDEO' as const:'IMAGE' as const,url:item.url,
        storageKey:getStorageKeyFromUrl(item.url)??null,sortOrder,
      }));
      const fields={
        anonymous:input.anonymous ?? existing?.anonymous ?? false,
        authorName:(input.authorName||existing?.authorName||user.displayName||'Verified Buyer').trim().slice(0,120),
        rating:ratingNum,comment,featuredOnHome:false,status:'PENDING' as const,
      };
      const include={media:{orderBy:{sortOrder:'asc' as const}}};
      const reviewRow=existing
        ? await tx.review.update({where:{id:existing.id},data:{...fields,
            ...(input.media===undefined?{}:{media:{deleteMany:{},create:media}})},include})
        : await tx.review.create({data:{...fields,productId,userId:user.uid,customerSubmission:true,
            verifiedPurchase:true,media:{create:media}},include});
      await this.recomputeProductRatingTx(tx, productId);
      return reviewRow;
    });

    return mapReviewToDto(created);
  }

  async deleteCustomerReview(userId: string, id: string): Promise<void> {
    const where = { id, userId, customerSubmission: true };
    const review = await this.prisma.review.findFirst({ where, select: { productId: true } });
    if (!review) throw new AppError(404, 'Review not found.');
    await this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM products WHERE id=${review.productId} FOR UPDATE`;
      const deleted = await tx.review.deleteMany({ where });
      if (!deleted.count) throw new AppError(404, 'Review not found.');
      await this.recomputeProductRatingTx(tx, review.productId);
    });
  }

  async getAdminOverview(actor: UserProfile): Promise<{
    products: Product[];
    categories: Category[];
    orders: Order[];
    customers: CustomerSummary[];
    coupons: Coupon[];
    reviews: Review[];
    settings: StoreSettings;
  }> {
    const canSeeOrders = hasAdminPermission(actor, 'manage_orders');
    const canSeeCustomers = hasAdminPermission(actor, 'manage_customers');
    const [products, categories, orders, users, coupons, reviews, settings] = await Promise.all([
      this.prisma.product.findMany({ orderBy: { createdAt: 'desc' }, include: PRODUCT_RELATIONS }),
      this.prisma.category.findMany({ orderBy: { sortOrder: 'asc' } }),
      canSeeOrders || canSeeCustomers ? this.prisma.order.findMany({
        include: {
          items: canSeeOrders,
          payments: canSeeOrders ? { orderBy: { createdAt: 'desc' } } : false,
          statusHistory: canSeeOrders ? { orderBy: { createdAt: 'asc' } } : false,
        },
        orderBy: { createdAt: 'desc' },
      }) : [],
      canSeeCustomers ? this.prisma.user.findMany({
        where: { role: 'CUSTOMER' },
        orderBy: { createdAt: 'desc' },
      }) : [],
      hasAdminPermission(actor, 'manage_coupons') ? this.prisma.coupon.findMany({ orderBy: { createdAt: 'desc' } }) : [],
      hasAdminPermission(actor, 'manage_reviews') ? this.prisma.review.findMany({
        orderBy: { createdAt: 'desc' },
        include: { media: { orderBy: { sortOrder: 'asc' } } },
      }) : [],
      this.loadSettingsFromDb(),
    ]);

    const mappedOrders = orders.map((order) => mapOrderToDto({ ...order, items: order.items ?? [] }));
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
      orders: canSeeOrders ? mappedOrders : [],
      customers: canSeeCustomers ? Array.from(customerMap.values()) : [],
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
        preorder: input.preorder === true,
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
      if (variants.length > 0) {
        for (const variant of variants) {
          if (variant.stock <= 0) continue;
          await tx.inventoryMovement.create({ data: {
            eventKey: createInventoryEventKey('initial', row.id, variant.id),
            productId: row.id, variantId: variant.id, actorUserId: actorUserId ?? null,
            type: 'INITIAL_STOCK', quantityChange: variant.stock, stockBefore: 0, stockAfter: variant.stock,
            referenceType: 'PRODUCT', referenceId: row.id, note: 'Opening stock entered when product was created.',
          } });
        }
      } else if (row.stock > 0) {
        await tx.inventoryMovement.create({ data: {
          eventKey: createInventoryEventKey('initial', row.id, 'base'),
          productId: row.id, actorUserId: actorUserId ?? null,
          type: 'INITIAL_STOCK', quantityChange: row.stock, stockBefore: 0, stockAfter: row.stock,
          referenceType: 'PRODUCT', referenceId: row.id, note: 'Opening stock entered when product was created.',
        } });
      }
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
      await tx.$queryRawUnsafe('SELECT id FROM products WHERE id = ? FOR UPDATE', id);
      const lockedProduct = await tx.product.findUnique({ where: { id }, include: PRODUCT_RELATIONS });
      if (!lockedProduct) throw new AppError(404, 'Product not found.');
      const lockedDto = mapProductToDto(lockedProduct);
      const transactionVariants = input.variants !== undefined ? nextVariants : lockedDto.variants;
      const transactionStockBefore = lockedDto.stock;
      const transactionStockTarget = input.stock !== undefined ? requestedStock : transactionStockBefore;
      const transactionTotalStock = computeTotalStock(transactionStockTarget, transactionVariants);
      const beforeVariants = new Map(lockedDto.variants.map((variant) => [variant.id, variant.stock]));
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
        stock: transactionTotalStock,
        preorder: typeof input.preorder === 'boolean' ? input.preorder : lockedProduct.preorder,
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
      await this.persistProductRelationsTx(tx, id, finalImages, nextImageNames, transactionVariants, nextTags);
      const nextVariantIds = new Set(transactionVariants.map((variant) => variant.id));
      for (const previous of lockedDto.variants) {
        if (nextVariantIds.has(previous.id) || previous.stock === 0) continue;
        await tx.inventoryMovement.create({ data: {
          productId: id, actorUserId: actorUserId ?? null, type: 'MANUAL_ADJUSTMENT',
          quantityChange: -previous.stock, stockBefore: previous.stock, stockAfter: 0,
          referenceType: 'PRODUCT', referenceId: id, note: 'Variant removed while editing product inventory.',
        } });
      }
      for (const next of transactionVariants) {
        const before = beforeVariants.get(next.id) ?? 0;
        if (before === next.stock) continue;
        await tx.inventoryMovement.create({ data: {
          productId: id, variantId: next.id, actorUserId: actorUserId ?? null,
          type: next.stock > before ? 'RESTOCK' : 'MANUAL_ADJUSTMENT',
          quantityChange: next.stock - before, stockBefore: before, stockAfter: next.stock,
          referenceType: 'PRODUCT', referenceId: id, note: 'Variant inventory changed while editing product.',
        } });
      }
      if (lockedDto.variants.length === 0 && transactionVariants.length === 0 && transactionStockBefore !== transactionTotalStock) {
        await tx.inventoryMovement.create({ data: {
          productId: id, actorUserId: actorUserId ?? null,
          type: transactionTotalStock > transactionStockBefore ? 'RESTOCK' : 'MANUAL_ADJUSTMENT',
          quantityChange: transactionTotalStock - transactionStockBefore,
          stockBefore: transactionStockBefore, stockAfter: transactionTotalStock,
          referenceType: 'PRODUCT', referenceId: id, note: 'Product inventory changed while editing product.',
        } });
      }
      if (lockedDto.variants.length > 0 && transactionVariants.length === 0 && transactionTotalStock > 0) {
        await tx.inventoryMovement.create({ data: {
          productId: id, actorUserId: actorUserId ?? null, type: 'RESTOCK',
          quantityChange: transactionTotalStock, stockBefore: 0, stockAfter: transactionTotalStock,
          referenceType: 'PRODUCT', referenceId: id, note: 'Stock transferred from variants to base product inventory.',
        } });
      }
      if (lockedDto.variants.length === 0 && transactionVariants.length > 0 && transactionStockBefore > 0) {
        await tx.inventoryMovement.create({ data: {
          productId: id, actorUserId: actorUserId ?? null, type: 'MANUAL_ADJUSTMENT',
          quantityChange: -transactionStockBefore, stockBefore: transactionStockBefore, stockAfter: 0,
          referenceType: 'PRODUCT', referenceId: id, note: 'Base product stock transferred to variants.',
        } });
      }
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
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe('SELECT id FROM products WHERE id = ? FOR UPDATE', id);
      const existing = await tx.product.findUnique({ where: { id }, include: PRODUCT_RELATIONS });
      if (!existing) throw new AppError(404, 'Product not found.');
      const dto = mapProductToDto(existing);
      const variants = dto.variants.map((v) => ({ ...v }));
      if (variants.length > 0) {
        const variantIds = variants.map((variant) => variant.id).sort();
        const placeholders = variantIds.map(() => '?').join(',');
        await tx.$queryRawUnsafe(`SELECT id FROM product_variants WHERE id IN (${placeholders}) ORDER BY id FOR UPDATE`, ...variantIds);
      }

      if (typeof input.variantId === 'string' && variants.length > 0) {
        const idx = variants.findIndex((v) => v.id === input.variantId);
        if (idx === -1) throw new AppError(404, 'Variant not found.');
        variants[idx].stock = Math.max(0, Math.floor(Number(input.stock ?? 0)));
      } else if (variants.length > 0) {
        const target = Math.max(0, Math.floor(Number(input.stock ?? 0)));
        const current = computeTotalStock(dto.stock, variants);
        const delta = target - current;
        if (delta >= 0) {
          variants[0].stock += delta;
        } else {
          let remaining = -delta;
          for (const variant of variants) {
            if (remaining <= 0) break;
            const cut = Math.min(variant.stock, remaining);
            variant.stock -= cut;
            remaining -= cut;
          }
        }
      }

      const finalStock = computeTotalStock(Math.max(0, Math.floor(Number(input.stock ?? dto.stock))), variants);
      const oldVariants = new Map(dto.variants.map((variant) => [variant.id, variant.stock]));
      for (const variant of variants) {
        await tx.productVariant.update({ where: { id: variant.id }, data: { stock: variant.stock } });
        const before = oldVariants.get(variant.id) ?? variant.stock;
        if (before !== variant.stock) {
          await tx.inventoryMovement.create({ data: {
            productId: id, variantId: variant.id, actorUserId: actorUserId ?? null,
            type: variant.stock > before ? 'RESTOCK' : 'MANUAL_ADJUSTMENT',
            quantityChange: variant.stock - before, stockBefore: before, stockAfter: variant.stock,
            referenceType: 'PRODUCT', referenceId: id, note: 'Admin inventory adjustment.',
          } });
        }
      }
      await tx.product.update({ where: { id }, data: { stock: finalStock } });
      if (variants.length === 0 && dto.stock !== finalStock) {
        await tx.inventoryMovement.create({ data: {
          productId: id, actorUserId: actorUserId ?? null,
          type: finalStock > dto.stock ? 'RESTOCK' : 'MANUAL_ADJUSTMENT',
          quantityChange: finalStock - dto.stock, stockBefore: dto.stock, stockAfter: finalStock,
          referenceType: 'PRODUCT', referenceId: id, note: 'Admin inventory adjustment.',
        } });
      }
      await this.recordAdminMutationTx(tx, actorUserId, 'PRODUCT_STOCK_UPDATED', 'product', id, {
        stock: finalStock,
        variantId: input.variantId ?? null,
      });
      return tx.product.findUniqueOrThrow({ where: { id }, include: PRODUCT_RELATIONS });
    }, { isolationLevel: 'ReadCommitted', maxWait: 5000, timeout: 15000 });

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
      expectedRefundedAmount?: number;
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

      if (nextFulfillment !== previousFulfillment && ['CANCELLED', 'DELIVERED'].includes(previousFulfillment)) {
        throw new AppError(409, 'Cancelled and delivered orders cannot change fulfillment status. Use a return for delivered items.');
      }

      if (input.paymentStatus === 'PAID' && nextFulfillment === 'CANCELLED') {
        throw new AppError(409,'Cannot approve a cancelled order.');
      }
      if (input.paymentStatus === 'REJECTED' && ['SHIPPED','DELIVERED'].includes(previousFulfillment)) {
        throw new AppError(409,'Resolve dispatched orders manually before rejecting a payment.');
      }
      if (input.paymentStatus === 'REJECTED' && ['PENDING','PROCESSING'].includes(previousFulfillment)) {
        nextFulfillment='CANCELLED';
      }
      if (order.paymentMethod==='ONLINE' && ['SHIPPED','DELIVERED'].includes(nextFulfillment)
        && nextFulfillment!==previousFulfillment && (input.paymentStatus ?? order.paymentStatus)!=='PAID') {
        throw new AppError(409,'Verify bKash payment before dispatch or delivery.');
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
              const stockBefore = variant.stock;
              await tx.productVariant.update({
                where: { id: variant.id },
                data: { stock: { increment: item.quantity } },
              });
              await tx.inventoryMovement.create({ data: {
                eventKey: createInventoryEventKey('cancel', order.id, item.id),
                productId: prod.id, variantId: variant.id, actorUserId: adminUserId, type: 'ORDER_CANCELLED',
                quantityChange: item.quantity, stockBefore, stockAfter: stockBefore + item.quantity,
                referenceType: 'ORDER', referenceId: order.id, note: 'Inventory restored after order cancellation.',
              } });
              const aggregate = await tx.productVariant.aggregate({
                where: { productId: prod.id },
                _sum: { stock: true },
              });
              nextStock = aggregate._sum.stock ?? 0;
            }
          } else {
            const stockBefore = prod.stock;
            nextStock += item.quantity;
            await tx.inventoryMovement.create({ data: {
              eventKey: createInventoryEventKey('cancel', order.id, item.id),
              productId: prod.id, actorUserId: adminUserId, type: 'ORDER_CANCELLED',
              quantityChange: item.quantity, stockBefore, stockAfter: nextStock,
              referenceType: 'ORDER', referenceId: order.id, note: 'Inventory restored after order cancellation.',
            } });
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

      const latestPayment = order.payments[0];
      const settledPayment = latestPayment && ['PAID', 'PARTIAL_REFUND', 'REFUNDED'].includes(latestPayment.status);
      if (input.paymentStatus && input.paymentStatus !== order.paymentStatus) {
        if (order.paymentMethod !== 'ONLINE' || !latestPayment || latestPayment.status !== 'PENDING_VERIFICATION' ||
            !['PAID', 'REJECTED'].includes(input.paymentStatus)) {
          throw new AppError(409, 'Only a pending bKash payment can be marked paid or rejected.');
        }
        nextPaymentStatus = input.paymentStatus;
      }

      if (input.refundAmount !== undefined) {
        if (input.expectedRefundedAmount !== nextRefunded) {
          throw new AppError(409, 'Refund balance changed. Reload the order before recording a refund.');
        }
        if (!settledPayment || input.paymentStatus) {
          throw new AppError(409, 'Record a refund only against a previously collected payment.');
        }
        if (!Number.isFinite(input.refundAmount) || input.refundAmount <= 0 ||
            roundMoney(input.refundAmount) !== input.refundAmount) {
          throw new AppError(400, 'Enter a positive refund amount with up to two decimal places.');
        }
        const collectedAmount = Math.min(orderTotal, decimalToNumber(latestPayment.amount));
        const remainingRefundable = Math.max(0, roundMoney(collectedAmount - nextRefunded));
        if (input.refundAmount > remainingRefundable) {
          throw new AppError(
            400,
            `Refund cannot exceed remaining paid balance (${remainingRefundable.toFixed(2)}).`,
          );
        }
        nextRefunded = roundMoney(nextRefunded + input.refundAmount);
        nextPaymentStatus = nextRefunded >= collectedAmount ? 'REFUNDED' : 'PARTIAL_REFUND';
      }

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

      if (typeof input.refundAmount === 'number' && input.refundAmount > 0) {
        await tx.refundRecord.create({ data: {
          orderId,
          recordedById: adminUserId,
          amount: input.refundAmount.toFixed(2),
          status: 'RECORDED',
          note: input.paymentNotes?.trim().slice(0, 500) || 'Refund recorded by an administrator; payment provider settlement was not verified.',
        } });
      }

      const fulfillmentChanged = previousFulfillment !== nextFulfillment;
      const paymentChanged = order.paymentStatus !== nextPaymentStatus;
      if (fulfillmentChanged && (nextFulfillment === 'SHIPPED' || nextFulfillment === 'DELIVERED')) {
        await tx.orderFulfillmentEmail.upsert({
          where: { orderId_kind: { orderId, kind: nextFulfillment } },
          create: {
            orderId,
            kind: nextFulfillment,
            carrier: nextFulfillment === 'SHIPPED' ? updated.trackingCarrier : null,
            trackingNumber: nextFulfillment === 'SHIPPED' ? updated.trackingNumber : null,
          },
          update: {},
        });
      }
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
          verifiedPurchase: false,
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
