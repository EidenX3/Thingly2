import type {
  Address as PrismaAddress,
  AdminPermission as PrismaAdminPermission,
  Category as PrismaCategory,
  Coupon as PrismaCoupon,
  Order as PrismaOrder,
  OrderItem as PrismaOrderItem,
  OrderStatusHistory as PrismaOrderStatusHistory,
  Payment as PrismaPayment,
  Prisma,
  Product as PrismaProduct,
  ProductMedia as PrismaProductMedia,
  ProductTag as PrismaProductTag,
  ProductVariant as PrismaProductVariant,
  Review as PrismaReview,
  ReviewMedia as PrismaReviewMedia,
  User as PrismaUser,
} from '@prisma/client';
import { FIXED_CHECKOUT_COUNTRY, normalizeStoreSettings } from '../src/lib/catalog-utils.ts';
import { INITIAL_STORE_SETTINGS } from '../src/lib/seed-data.ts';
import type {
  Address,
  Category,
  Coupon,
  Order,
  OrderItem,
  OrderStatusHistoryItem,
  OrderShippingAddress,
  PaymentMethod,
  PaymentStatus,
  Product,
  ProductVariant,
  Review,
  ReviewMediaItem,
  StoreSettings,
  UserProfile,
} from '../src/lib/types.ts';

export interface ProductSpecsJson {
  specs?: string[];
}

export interface ProductImageMetadataJson {
  imageNames?: Record<string, string>;
}

export function decimalToNumber(value: Prisma.Decimal | number | string | null | undefined): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  return Number(value.toString());
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function mapUserToProfile(
  user: PrismaUser & { adminPermissions?: PrismaAdminPermission[] },
): UserProfile {
  return {
    uid: user.id,
    email: user.email,
    displayName: user.fullName,
    phone: user.phone ?? undefined,
    photoURL: user.photoURL ?? undefined,
    role: user.role,
    authProvider: user.authProvider === 'google.com' || user.authProvider === 'password' ? user.authProvider : undefined,
    accountStatus: user.accountStatus,
    permissions: user.adminPermissions?.map((p) => p.permission),
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

export function mapAddressToDto(addr: PrismaAddress): Address {
  return {
    id: addr.id,
    label: addr.label,
    fullName: addr.recipientName,
    phone: addr.phone,
    line1: addr.addressLine,
    line2: addr.addressLine2 ?? undefined,
    district: addr.district ?? undefined,
    city: addr.city,
    state: addr.area,
    postalCode: addr.postalCode,
    country: addr.country || FIXED_CHECKOUT_COUNTRY,
    isDefault: addr.isDefault,
    createdAt: addr.createdAt.toISOString(),
  };
}

export function mapCategoryToDto(cat: PrismaCategory): Category {
  return {
    id: cat.id,
    name: cat.name,
    slug: cat.slug,
    description: cat.description,
    coverImage: cat.image,
    seoDescription: cat.seoDescription ?? '',
    featured: cat.featured && cat.status === 'ACTIVE',
    sortOrder: cat.sortOrder,
    createdAt: cat.createdAt.toISOString(),
    updatedAt: cat.updatedAt.toISOString(),
  };
}

export function parseProductSpecs(raw: Prisma.JsonValue): ProductSpecsJson {
  if (Array.isArray(raw)) {
    return { specs: raw.map((s) => String(s)) };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const obj = raw as Record<string, unknown>;
  return {
    specs: Array.isArray(obj.specs) ? obj.specs.map((s) => String(s)) : [],
  };
}

export function parseProductImageNames(
  raw: Prisma.JsonValue | null | undefined,
): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const map = obj.imageNames;
  if (!map || typeof map !== 'object' || Array.isArray(map)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(map as Record<string, unknown>)) {
    if (typeof v === 'string' && v.trim()) {
      out[k] = v.trim();
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export type ProductWithRelations = PrismaProduct & {
  variants?: (PrismaProductVariant & { media?: PrismaProductMedia | null })[];
  media?: PrismaProductMedia[];
  productTags?: (PrismaProductTag & { tag: { name: string } })[];
};

export function mapProductToDto(product: ProductWithRelations): Product {
  const specsJson = parseProductSpecs(product.specifications);
  const media = [...(product.media ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
  const images = media.map((item) => item.url);
  const imageNames = Object.fromEntries(
    media.filter((item) => item.displayName.trim()).map((item) => [item.url, item.displayName]),
  );

  return {
    id: product.id,
    title: product.name,
    preorder: product.preorder,
    slug: product.slug,
    description: product.description,
    specs: specsJson.specs ?? [],
    dimensions: product.dimensions,
    categoryId: product.categoryId,
    tags: (product.productTags ?? []).map((item) => item.tag.name),
    basePrice: decimalToNumber(product.price),
    compareAtPrice:
      product.compareAtPrice !== null && product.compareAtPrice !== undefined
        ? decimalToNumber(product.compareAtPrice)
        : undefined,
    costPerItem: decimalToNumber(product.costPerItem),
    sku: product.sku,
    stock: product.stock,
    images,
    imageNames,
    variants: [...(product.variants ?? [])]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((variant) => ({
        id: variant.id,
        name: variant.name,
        colorOption: variant.colorOption,
        plugOption: variant.plugOption,
        sku: variant.sku,
        price: decimalToNumber(variant.price),
        stock: variant.stock,
        imageUrl: variant.media?.url ?? undefined,
      })),
    status: product.status === 'ACTIVE' ? 'active' : 'draft',
    rating: decimalToNumber(product.rating),
    reviewCount: product.reviewCount,
    salesCount: product.salesCount,
    badge: product.badge ?? undefined,
    badgeMode: product.badgeMode.toLowerCase() as 'auto' | 'manual' | 'none',
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
  };
}

export function mapReviewToDto(review: PrismaReview & { media?: PrismaReviewMedia[] }): Review {
  const rawMedia: ReviewMediaItem[] = [...(review.media ?? [])]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((item) => ({
      id: item.id,
      type: item.type === 'VIDEO' ? 'video' : 'image',
      url: item.url,
    }));
  const imageUrls = rawMedia.filter((m) => m.type === 'image').map((m) => m.url);

  return {
    id: review.id,
    productId: review.productId,
    userId: review.userId ?? 'curated-admin',
    anonymous: review.anonymous,
    authorName: review.authorName,
    rating: review.rating,
    comment: review.comment,
    photoUrl: imageUrls[0],
    photos: imageUrls.length > 0 ? imageUrls : undefined,
    media: rawMedia.length > 0 ? rawMedia : undefined,
    featuredOnHome: review.featuredOnHome,
    verifiedPurchase: review.customerSubmission === true && review.verifiedPurchase,
    status:
      review.status === 'APPROVED'
        ? 'approved'
        : review.status === 'HIDDEN'
          ? 'hidden'
          : 'pending',
    createdAt: review.createdAt.toISOString(),
  };
}

export function mapCouponToDto(coupon: PrismaCoupon): Coupon {
  return {
    id: coupon.id,
    code: coupon.code,
    type: coupon.discountType,
    value: decimalToNumber(coupon.discountValue),
    minOrderValue: decimalToNumber(coupon.minimumOrderValue),
    maximumDiscount:
      coupon.maximumDiscount !== null && coupon.maximumDiscount !== undefined
        ? decimalToNumber(coupon.maximumDiscount)
        : undefined,
    usageLimit: coupon.usageLimit,
    usedCount: coupon.usageCount,
    expiresAt: coupon.expiryDate ? coupon.expiryDate.toISOString().slice(0, 10) : undefined,
    active: coupon.active,
    createdAt: coupon.createdAt.toISOString(),
  };
}

export function mapOrderItemToDto(item: PrismaOrderItem): OrderItem {
  return {
    productId: item.productId ?? '',
    variantId: item.variantId ?? undefined,
    variantName: item.variantName ?? undefined,
    title: item.productName,
    sku: item.productSku,
    preorder: item.preorder,
    price: decimalToNumber(item.unitPrice),
    quantity: item.quantity,
    image: item.productImage,
  };
}

export function mapOrderToDto(
  order: PrismaOrder & {
    items: PrismaOrderItem[];
    payments?: PrismaPayment[];
    statusHistory?: PrismaOrderStatusHistory[];
  },
): Order {
  const snapshot =
    order.shippingAddressSnapshot &&
    typeof order.shippingAddressSnapshot === 'object' &&
    !Array.isArray(order.shippingAddressSnapshot)
      ? (order.shippingAddressSnapshot as unknown as OrderShippingAddress)
      : {
          fullName: order.customerName,
          phone: order.customerPhone,
          line1: '',
          city: '',
          state: '',
          postalCode: '',
          country: FIXED_CHECKOUT_COUNTRY,
        };

  const latestPayment = order.payments && order.payments.length > 0 ? order.payments[0] : undefined;

  return {
    id: order.id,
    orderNumber: order.orderNumber,
    userId: order.userId ?? 'guest',
    customerEmail: order.customerEmail,
    customerName: order.customerName,
    shippingAddress: {
      fullName: snapshot.fullName || order.customerName,
      phone: snapshot.phone || order.customerPhone,
      line1: snapshot.line1 || '',
      line2: snapshot.line2 || undefined,
      district: snapshot.district,
      city: snapshot.city || '',
      state: snapshot.state || '',
      postalCode: snapshot.postalCode || '',
      country: snapshot.country || FIXED_CHECKOUT_COUNTRY,
    },
    shippingMethod: 'STANDARD',
    paymentMethod: order.paymentMethod as PaymentMethod,
    paymentStatus: order.paymentStatus as PaymentStatus,
    fulfillmentStatus: order.orderStatus,
    bkashNumber: latestPayment?.senderPhone ?? undefined,
    bkashTransactionId: latestPayment?.transactionId ?? undefined,
    paymentVerifiedAt: latestPayment?.verifiedAt?.toISOString(),
    paymentVerifiedBy: latestPayment?.verifiedBy ?? undefined,
    paymentNotes: latestPayment?.notes ?? undefined,
    trackingCarrier: order.trackingCarrier ?? undefined,
    trackingNumber: order.trackingNumber ?? undefined,
    couponCode: order.couponCode ?? undefined,
    subtotal: decimalToNumber(order.subtotal),
    discountAmount: decimalToNumber(order.discount),
    shippingAmount: decimalToNumber(order.deliveryCharge),
    taxAmount: decimalToNumber(order.taxAmount),
    total: decimalToNumber(order.total),
    refundedAmount: decimalToNumber(order.refundedAmount),
    items: order.items.map(mapOrderItemToDto),
    statusHistory: order.statusHistory?.map((item): OrderStatusHistoryItem => ({
      id: item.id,
      actorUserId: item.actorUserId ?? undefined,
      previousFulfillmentStatus: item.previousFulfillmentStatus ?? undefined,
      nextFulfillmentStatus: item.nextFulfillmentStatus ?? undefined,
      previousPaymentStatus: item.previousPaymentStatus ?? undefined,
      nextPaymentStatus: item.nextPaymentStatus ?? undefined,
      note: item.note ?? undefined,
      createdAt: item.createdAt.toISOString(),
    })),
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
  };
}

export function mapSettingValueToDto(rawValue: Prisma.JsonValue | null | undefined): StoreSettings {
  if (!rawValue || typeof rawValue !== 'object' || Array.isArray(rawValue)) {
    return INITIAL_STORE_SETTINGS;
  }
  return normalizeStoreSettings(rawValue as Partial<StoreSettings>, INITIAL_STORE_SETTINGS);
}
