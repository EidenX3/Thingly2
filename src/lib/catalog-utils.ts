import {validLocation} from './bangladesh-districts.ts';
import type {
  AnalyticsSummary,
  CartItem,
  Category,
  CheckoutPayload,
  Coupon,
  HeroSlide,
  HomeSectionKey,
  Order,
  Product,
  ProductFilterState,
  ProductVariant,
  Review,
  ReviewMediaItem,
  ShippingMethod,
  StoreSettings,
  TagRulesSettings,
} from './types.ts';

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const bdtNumberFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatCurrency(amount: number): string {
  const num = Number(amount) || 0;
  const formatted = bdtNumberFormatter.format(Math.abs(num));
  return num < 0 ? `-৳${formatted}` : `৳${formatted}`;
}

export function normalizePhoneNumber(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '';
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('8801') && digits.length === 13) {
    digits = `0${digits.slice(3)}`;
  }
  return digits;
}

export function isValidBangladeshPhoneNumber(raw: string | undefined | null): boolean {
  return /^01[3-9]\d{8}$/.test(normalizePhoneNumber(raw));
}

export function phoneNumbersMatch(
  a: string | undefined | null,
  b: string | undefined | null,
): boolean {
  const normA = normalizePhoneNumber(a);
  const normB = normalizePhoneNumber(b);
  if (normA.length < 6 || normB.length < 6) return false;
  return normA === normB;
}

export const FIXED_CHECKOUT_COUNTRY = 'Bangladesh';
export const BKASH_SEND_MONEY_NUMBER = '01798086775';
export const ORDER_TRACKING_OTP = '111';

export function verifyOrderTrackingOtp(
  otp: string | undefined | null,
  expectedOtp: string = ORDER_TRACKING_OTP,
): boolean {
  return String(otp ?? '').trim() === expectedOtp;
}

export function findOrdersByPhone(
  orders: Order[],
  phone: string,
  extraUserIds: string[] = [],
  extraEmails: string[] = [],
): Order[] {
  const normPhone = normalizePhoneNumber(phone);
  if (normPhone.length < 6) return [];
  const uidSet = new Set(extraUserIds);
  const emailSet = new Set(extraEmails.map((e) => e.trim().toLowerCase()));
  return orders
    .filter(
      (ord) =>
        phoneNumbersMatch(ord.shippingAddress?.phone, normPhone) ||
        (ord.userId && uidSet.has(ord.userId)) ||
        (ord.customerEmail && emailSet.has(ord.customerEmail.trim().toLowerCase())),
    )
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export function calculateProfitMargin(basePrice: number, costPerItem?: number): number {
  if (!basePrice || basePrice <= 0 || costPerItem === undefined || costPerItem < 0) {
    return 0;
  }
  return Math.round(((basePrice - costPerItem) / basePrice) * 1000) / 10;
}

export function getEffectiveUnitPrice(product: Product, variantId?: string): number {
  if (variantId && product.variants.length > 0) {
    const match = product.variants.find((v) => v.id === variantId);
    if (match) return match.price;
  }
  return product.basePrice;
}

export function getEffectiveStock(product: Product, variantId?: string): number {
  if (variantId && product.variants.length > 0) {
    const match = product.variants.find((v) => v.id === variantId);
    if (match) return match.stock;
  }
  return product.stock;
}

export function computeTotalStock(
  baseStock: number,
  variants?: { stock: number }[],
): number {
  if (variants && variants.length > 0) {
    return variants.reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0);
  }
  return Math.max(0, Number(baseStock) || 0);
}

export function filterAndSortProducts(
  products: Product[],
  filters: ProductFilterState,
  categories: Category[] = [],
  includeDrafts = false,
): Product[] {
  const categoryBySlug = new Map(categories.map((c) => [c.slug, c.id]));
  const targetCategoryId =
    filters.categorySlug && filters.categorySlug !== 'all'
      ? categoryBySlug.get(filters.categorySlug) ?? filters.categorySlug
      : null;

  const query = filters.search.trim().toLowerCase();

  const filtered = products.filter((product) => {
    if (!includeDrafts && product.status !== 'active') return false;
    if (targetCategoryId && product.categoryId !== targetCategoryId) return false;
    if (filters.inStockOnly && product.stock <= 0) return false;
    if (filters.maxPrice > 0 && product.basePrice > filters.maxPrice) return false;
    if (filters.minRating > 0 && product.rating < filters.minRating) return false;

    if (filters.tags.length > 0) {
      const normalizedTags = new Set(
        [...product.tags, ...(product.badge ? [product.badge] : [])].map((t) =>
          t.trim().toLowerCase(),
        ),
      );
      const hasAllTags = filters.tags.every((tag) => normalizedTags.has(tag.trim().toLowerCase()));
      if (!hasAllTags) return false;
    }

    if (query) {
      const hay = `${product.title} ${product.description} ${product.tags.join(' ')} ${product.badge || ''} ${product.sku}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }

    return true;
  });

  const sorted = [...filtered];
  switch (filters.sort) {
    case 'best-selling':
      sorted.sort((a, b) => b.salesCount - a.salesCount);
      break;
    case 'price-asc':
      sorted.sort((a, b) => a.basePrice - b.basePrice);
      break;
    case 'price-desc':
      sorted.sort((a, b) => b.basePrice - a.basePrice);
      break;
    case 'newest':
      sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      break;
    case 'featured':
    default:
      sorted.sort((a, b) => {
        const aBoost = a.badge ? 1 : 0;
        const bBoost = b.badge ? 1 : 0;
        if (bBoost !== aBoost) return bBoost - aBoost;
        return b.salesCount - a.salesCount;
      });
      break;
  }

  return sorted;
}

export function validateCouponForSubtotal(
  coupon: Coupon | null | undefined,
  subtotal: number,
  nowIso = new Date().toISOString(),
): { valid: boolean; discountAmount: number; error?: string } {
  if (!coupon) {
    return { valid: false, discountAmount: 0, error: 'Promo code not found.' };
  }
  if (!coupon.active) {
    return { valid: false, discountAmount: 0, error: 'This promo code is inactive.' };
  }
  if (coupon.expiresAt && coupon.expiresAt < nowIso.slice(0, 10)) {
    return { valid: false, discountAmount: 0, error: 'This promo code has expired.' };
  }
  if (coupon.usageLimit > 0 && coupon.usedCount >= coupon.usageLimit) {
    return { valid: false, discountAmount: 0, error: 'This promo code has reached its usage limit.' };
  }
  if (subtotal < coupon.minOrderValue) {
    return {
      valid: false,
      discountAmount: 0,
      error: `Minimum order of ${formatCurrency(coupon.minOrderValue)} required for ${coupon.code}.`,
    };
  }

  const rawDiscount =
    coupon.type === 'PERCENT' ? (subtotal * coupon.value) / 100 : coupon.value;
  const cappedDiscount =
    coupon.maximumDiscount && coupon.maximumDiscount > 0
      ? Math.min(rawDiscount, coupon.maximumDiscount)
      : rawDiscount;
  const discountAmount = Math.min(subtotal, Math.round(cappedDiscount * 100) / 100);
  return { valid: true, discountAmount };
}

export function calculateCartTotals(
  items: CartItem[],
  products: Product[],
  settings: StoreSettings,
  shippingMethod: ShippingMethod = 'STANDARD',
  coupon?: Coupon | null,
  nowIso?: string,
): {
  subtotal: number;
  discountAmount: number;
  shippingAmount: number;
  taxAmount: number;
  total: number;
  freeShippingRemaining: number;
  couponError?: string;
} {
  const productMap = new Map(products.map((p) => [p.id, p]));
  let subtotal = 0;

  for (const item of items) {
    if (item.quantity <= 0) continue;
    const product = productMap.get(item.productId);
    if (!product) continue;
    const unitPrice = getEffectiveUnitPrice(product, item.variantId);
    subtotal += unitPrice * item.quantity;
  }

  subtotal = Math.round(subtotal * 100) / 100;

  let discountAmount = 0;
  let couponError: string | undefined;
  if (coupon) {
    const check = validateCouponForSubtotal(coupon, subtotal, nowIso);
    if (check.valid) {
      discountAmount = check.discountAmount;
    } else {
      couponError = check.error;
    }
  }

  const discountedSubtotal = Math.max(0, subtotal - discountAmount);
  const qualifiesFreeStandard = discountedSubtotal >= settings.freeShippingThreshold;
  const freeShippingRemaining = Math.max(
    0,
    Math.round((settings.freeShippingThreshold - discountedSubtotal) * 100) / 100,
  );

  let shippingAmount = 0;
  if (subtotal > 0) {
    if (shippingMethod === 'EXPRESS') {
      shippingAmount = qualifiesFreeStandard ? 9.99 : Math.round((settings.shippingRate + 10) * 100) / 100;
    } else {
      shippingAmount = qualifiesFreeStandard ? 0 : settings.shippingRate;
    }
  }

  const taxAmount = Math.round(discountedSubtotal * settings.taxRate * 100) / 100;
  const total = Math.round((discountedSubtotal + shippingAmount + taxAmount) * 100) / 100;

  return {
    subtotal,
    discountAmount,
    shippingAmount,
    taxAmount,
    total,
    freeShippingRemaining,
    couponError,
  };
}

export function validateCheckoutInput(payload: CheckoutPayload): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!payload.customerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.customerEmail.trim())) {
    errors.customerEmail = 'Enter a valid email address.';
  }
  if (!payload.customerName || payload.customerName.trim().length < 2) {
    errors.customerName = 'Enter your full name.';
  }

  const addr = payload.shippingAddress;
  if (!addr.fullName || addr.fullName.trim().length < 2) {
    errors.fullName = 'Recipient full name is required.';
  }
  if (!isValidBangladeshPhoneNumber(addr.phone)) {
    errors.phone = 'Enter a valid Bangladesh mobile number.';
  }
  if (!addr.line1 || addr.line1.trim().length < 4) {
    errors.line1 = 'Street address is required.';
  }
  if (!validLocation(addr)) {
    errors.city = 'Select a division, district and thana.';
  }
  if (!addr.state || addr.state.trim().length < 2) {
    errors.state = 'Division or area is required.';
  }
  if (!addr.postalCode || addr.postalCode.trim().length < 3) {
    errors.postalCode = 'Postal code is required.';
  }
  if (!addr.country || addr.country.trim().toLowerCase() !== FIXED_CHECKOUT_COUNTRY.toLowerCase()) {
    errors.country = `Delivery country is fixed to ${FIXED_CHECKOUT_COUNTRY}.`;
  }
  if (payload.paymentMethod === 'ONLINE') {
    if (!isValidBangladeshPhoneNumber(payload.bkashNumber)) {
      errors.bkashNumber = 'Enter the bKash sender number used for Send Money.';
    }
    const trx = (payload.bkashTransactionId || '').trim();
    if (trx.length < 4 || !/^[A-Za-z0-9_-]{4,40}$/.test(trx)) {
      errors.bkashTransactionId = 'Enter a valid bKash Transaction ID (TrxID).';
    }
  }
  if (!payload.items || payload.items.length === 0) {
    errors.items = 'Your bag is empty.';
  }

  return errors;
}

export function computeAdminAnalytics(
  orders: Order[],
  products: Product[],
  customersCount: number,
  range: '7d' | '30d' | '12m' = '30d',
  nowIso: string = new Date().toISOString(),
): AnalyticsSummary {
  const validOrders = orders.filter((o) => o.fulfillmentStatus !== 'CANCELLED');
  const netOrderValue = (o: Order) => Math.max(0, Math.round((o.total - o.refundedAmount) * 100) / 100);

  const totalRevenue =
    Math.round(validOrders.reduce((acc, o) => acc + netOrderValue(o), 0) * 100) / 100;
  const totalOrders = orders.length;
  const averageOrderValue =
    validOrders.length > 0 ? Math.round((totalRevenue / validOrders.length) * 100) / 100 : 0;

  const lowStockProducts = products
    .filter((p) => computeTotalStock(p.stock, p.variants) <= 6)
    .sort((a, b) => computeTotalStock(a.stock, a.variants) - computeTotalStock(b.stock, b.variants));

  const statusCounts = new Map<string, number>();
  for (const order of orders) {
    statusCounts.set(order.fulfillmentStatus, (statusCounts.get(order.fulfillmentStatus) ?? 0) + 1);
  }
  const ordersByStatus = ['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED'].map(
    (status) => ({
      status,
      count: statusCounts.get(status) ?? 0,
    }),
  );

  // Compute Top-Selling Products strictly from actual non-cancelled orders
  const productSalesMap = new Map<string, { title: string; sales: number; revenue: number }>();
  for (const order of validOrders) {
    const orderGrossRatio =
      order.total > 0 ? Math.max(0, (order.total - order.refundedAmount) / order.total) : 1;
    for (const item of order.items) {
      const existing = productSalesMap.get(item.productId) ?? {
        title: item.title,
        sales: 0,
        revenue: 0,
      };
      existing.sales += item.quantity;
      existing.revenue =
        Math.round((existing.revenue + item.price * item.quantity * orderGrossRatio) * 100) / 100;
      productSalesMap.set(item.productId, existing);
    }
  }
  const topSellingProducts = Array.from(productSalesMap.entries())
    .map(([id, data]) => ({ id, ...data }))
    .sort((a, b) => b.revenue - a.revenue || b.sales - a.sales)
    .slice(0, 5);

  // Build real time-series buckets anchored to nowIso using actual order timestamps
  const anchor = new Date(nowIso);
  const anchorUtcDay = Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), anchor.getUTCDate());
  const MS_PER_DAY = 86_400_000;
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  let bucketRevenue: { label: string; revenue: number; orders: number }[] = [];

  if (range === '7d') {
    bucketRevenue = Array.from({ length: 7 }, (_, i) => {
      const dayStart = anchorUtcDay - (6 - i) * MS_PER_DAY;
      const dayEnd = dayStart + MS_PER_DAY;
      const dt = new Date(dayStart);
      const label = `${monthNames[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
      const matching = validOrders.filter((o) => {
        const ts = Date.parse(o.createdAt);
        return !Number.isNaN(ts) && ts >= dayStart && ts < dayEnd;
      });
      return {
        label,
        revenue: Math.round(matching.reduce((sum, o) => sum + netOrderValue(o), 0) * 100) / 100,
        orders: matching.length,
      };
    });
  } else if (range === '30d') {
    const windowDefs = [
      { label: 'Days 1-7', startOffset: 29, endOffset: 22 },
      { label: 'Days 8-15', startOffset: 22, endOffset: 14 },
      { label: 'Days 16-23', startOffset: 14, endOffset: 7 },
      { label: 'Last 7d', startOffset: 7, endOffset: -1 },
    ];
    bucketRevenue = windowDefs.map((w) => {
      const startTs = anchorUtcDay - w.startOffset * MS_PER_DAY;
      const endTs = anchorUtcDay - w.endOffset * MS_PER_DAY;
      const matching = validOrders.filter((o) => {
        const ts = Date.parse(o.createdAt);
        return !Number.isNaN(ts) && ts >= startTs && ts < endTs;
      });
      return {
        label: w.label,
        revenue: Math.round(matching.reduce((sum, o) => sum + netOrderValue(o), 0) * 100) / 100,
        orders: matching.length,
      };
    });
  } else {
    // 12m rolling monthly buckets ending in anchor's month
    bucketRevenue = Array.from({ length: 12 }, (_, i) => {
      const offsetMonths = 11 - i;
      const d = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() - offsetMonths, 1));
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth();
      const label = `${monthNames[m]} '${String(y).slice(-2)}`;
      const matching = validOrders.filter((o) => {
        const od = new Date(o.createdAt);
        return !Number.isNaN(od.getTime()) && od.getUTCFullYear() === y && od.getUTCMonth() === m;
      });
      return {
        label,
        revenue: Math.round(matching.reduce((sum, o) => sum + netOrderValue(o), 0) * 100) / 100,
        orders: matching.length,
      };
    });
  }

  return {
    totalRevenue,
    totalOrders,
    averageOrderValue,
    totalCustomers: customersCount,
    lowStockProducts,
    revenueSeries: bucketRevenue,
    ordersByStatus,
    topSellingProducts,
  };
}

const RASTER_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const SAFE_VIDEO_DATA_URL_RE = /^data:video\/(mp4|webm|ogg);base64,[A-Za-z0-9+/=]+$/i;
const SAFE_PUBLIC_IMAGE_PATH_RE = /^\/products\/[A-Za-z0-9._-]+\.(png|jpe?g|webp|gif)$/i;
const SAFE_LOCAL_UPLOAD_IMAGE_RE = /^\/uploads\/(?:products|reviews)\/[A-Za-z0-9][A-Za-z0-9._-]{0,159}\.(png|jpe?g|webp|gif)$/i;
const SAFE_LOCAL_UPLOAD_VIDEO_RE = /^\/uploads\/reviews\/[A-Za-z0-9][A-Za-z0-9._-]{0,159}\.(mp4|webm|mov|ogg)$/i;

export function isSafeReviewImageSource(src: string | undefined | null): boolean {
  if (!src || typeof src !== 'string') return false;
  const trimmed = src.trim();
  if (!trimmed || trimmed.length > 2_000_000) return false;
  if (RASTER_DATA_URL_RE.test(trimmed)) return true;
  if (SAFE_PUBLIC_IMAGE_PATH_RE.test(trimmed)) return true;
  if (SAFE_LOCAL_UPLOAD_IMAGE_RE.test(trimmed)) return true;
  if (/^https:\/\//i.test(trimmed)) return true;
  return false;
}

export function isSafeUploadedImageDataUrl(src: string | undefined | null): boolean {
  if (!src || typeof src !== 'string') return false;
  const trimmed = src.trim();
  // A 5MB raster image is about 6.7MB after base64 encoding.
  if (!trimmed || trimmed.length > 7_000_000) return false;
  return RASTER_DATA_URL_RE.test(trimmed);
}

export function isSafeReviewVideoSource(src: string | undefined | null): boolean {
  if (!src || typeof src !== 'string') return false;
  const trimmed = src.trim();
  if (!trimmed || trimmed.length > 12_000_000) return false;
  if (SAFE_VIDEO_DATA_URL_RE.test(trimmed)) return true;
  if (SAFE_LOCAL_UPLOAD_VIDEO_RE.test(trimmed)) return true;
  if (/^https:\/\//i.test(trimmed) && /\.(mp4|webm|mov|ogg)(?:[?#].*)?$/i.test(trimmed)) {
    return true;
  }
  return false;
}

export function getReviewMediaItems(review: Review): ReviewMediaItem[] {
  const items: ReviewMediaItem[] = [];
  const seenUrls = new Set<string>();

  if (Array.isArray(review.media)) {
    for (let i = 0; i < review.media.length; i++) {
      const m = review.media[i];
      if (!m || typeof m.url !== 'string') continue;
      const url = m.url.trim();
      if (seenUrls.has(url)) continue;
      if (m.type === 'video' && isSafeReviewVideoSource(url)) {
        seenUrls.add(url);
        items.push({ id: m.id || `${review.id}-vid-${i}`, type: 'video', url });
      } else if (m.type === 'image' && isSafeReviewImageSource(url)) {
        seenUrls.add(url);
        items.push({ id: m.id || `${review.id}-img-${i}`, type: 'image', url });
      }
    }
  }

  const legacyUrls = [
    ...(Array.isArray(review.photos) ? review.photos : []),
    ...(review.photoUrl ? [review.photoUrl] : []),
  ];
  for (let i = 0; i < legacyUrls.length; i++) {
    const url = typeof legacyUrls[i] === 'string' ? legacyUrls[i].trim() : '';
    if (!url || seenUrls.has(url)) continue;
    if (isSafeReviewVideoSource(url)) {
      seenUrls.add(url);
      items.push({ id: `${review.id}-legacy-vid-${i}`, type: 'video', url });
    } else if (isSafeReviewImageSource(url)) {
      seenUrls.add(url);
      items.push({ id: `${review.id}-legacy-img-${i}`, type: 'image', url });
    }
  }

  return items;
}

export function pushRecentlyViewedProduct(
  currentIds: string[],
  productId: string,
  maxItems = 12,
): string[] {
  if (!productId || typeof productId !== 'string') return currentIds;
  const trimmed = productId.trim();
  if (!trimmed) return currentIds;
  const deduped = [trimmed, ...currentIds.filter((id) => id !== trimmed)];
  return deduped.slice(0, Math.max(1, maxItems));
}

export function getRecentlyViewedProducts(
  products: Product[],
  viewedIds: string[],
  excludeProductId?: string,
  maxItems = 6,
): Product[] {
  if (!Array.isArray(viewedIds) || viewedIds.length === 0) return [];
  const activeById = new Map(
    products.filter((p) => p.status === 'active').map((p) => [p.id, p]),
  );
  const result: Product[] = [];
  const seen = new Set<string>();
  const limit = Math.max(1, Math.min(12, Math.floor(maxItems || 6)));

  for (const id of viewedIds) {
    if (id === excludeProductId || seen.has(id)) continue;
    const prod = activeById.get(id);
    if (prod) {
      seen.add(id);
      result.push(prod);
      if (result.length >= limit) break;
    }
  }
  return result;
}

export function clampShowcaseMaxCards(val: number | undefined | null): number {
  const n = Number(val);
  if (Number.isNaN(n)) return 6;
  return Math.max(1, Math.min(10, Math.floor(n)));
}

export function selectShowcaseReviews(
  reviews: Review[],
  maxCards = 10,
  featuredReviewIds?: string[],
): Review[] {
  const limit = clampShowcaseMaxCards(maxCards);
  const approved = reviews.filter((r) => r.status === 'approved');
  if (approved.length === 0) return [];

  const byId = new Map(approved.map((r) => [r.id, r]));
  const chosen: Review[] = [];
  const pickedIds = new Set<string>();

  if (Array.isArray(featuredReviewIds) && featuredReviewIds.length > 0) {
    for (const id of featuredReviewIds) {
      const match = byId.get(id);
      if (match && !pickedIds.has(match.id)) {
        pickedIds.add(match.id);
        chosen.push(match);
        if (chosen.length >= limit) return chosen;
      }
    }
  }

  for (const r of approved) {
    if (r.featuredOnHome && !pickedIds.has(r.id)) {
      pickedIds.add(r.id);
      chosen.push(r);
      if (chosen.length >= limit) return chosen;
    }
  }

  for (const r of approved) {
    if (!pickedIds.has(r.id) && getReviewMediaItems(r).length > 0) {
      pickedIds.add(r.id);
      chosen.push(r);
      if (chosen.length >= limit) return chosen;
    }
  }

  for (const r of approved) {
    if (!pickedIds.has(r.id)) {
      pickedIds.add(r.id);
      chosen.push(r);
      if (chosen.length >= limit) return chosen;
    }
  }

  return chosen;
}

export const DEFAULT_HOME_SECTION_ORDER: HomeSectionKey[] = [
  'hero',
  'shopByVibe',
  'trending',
  'reviewsCarousel',
  'recentlyViewed',
  'trustBar',
];

export function normalizeStoreSettings(raw: Partial<StoreSettings> | null | undefined, fallback: StoreSettings): StoreSettings {
  const baseHeroSlide: HeroSlide = {
    id: fallback.heroSection?.slides[0]?.id || 'slide-1',
    badgeText: fallback.heroSection?.slides[0]?.badgeText || 'Flagship Edition · Now Shipping',
    title: raw?.heroTitle ?? fallback.heroTitle,
    subtitle: raw?.heroSubtitle ?? fallback.heroSubtitle,
    image: raw?.heroImage ?? fallback.heroImage,
    ctaText: raw?.heroCtaText ?? fallback.heroCtaText,
    ctaLink: raw?.heroCtaLink ?? fallback.heroCtaLink,
  };

  const incomingSlides = raw?.heroSection?.slides;
  const heroSlides: HeroSlide[] =
    Array.isArray(incomingSlides) && incomingSlides.length > 0
      ? incomingSlides.map((s, idx) => ({
          id: String(s.id || `slide-${idx + 1}`),
          badgeText: String(s.badgeText || 'Live Spotlight'),
          title: String(s.title || fallback.heroTitle),
          subtitle: String(s.subtitle || fallback.heroSubtitle),
          image: String(s.image || fallback.heroImage),
          ctaText: String(s.ctaText || 'Shop Collection'),
          ctaLink: String(s.ctaLink || '/shop'),
        }))
      : fallback.heroSection?.slides && fallback.heroSection.slides.length > 0
        ? [baseHeroSlide, ...fallback.heroSection.slides.slice(1)]
        : [baseHeroSlide];

  const primarySlide = heroSlides[0];

  const rawOrder = Array.isArray(raw?.sectionOrder) ? raw.sectionOrder : [];
  const validKeys = new Set<HomeSectionKey>(DEFAULT_HOME_SECTION_ORDER);
  const cleanedOrder: HomeSectionKey[] = [];
  for (const key of rawOrder) {
    if (validKeys.has(key) && !cleanedOrder.includes(key)) {
      cleanedOrder.push(key);
    }
  }
  for (const defKey of DEFAULT_HOME_SECTION_ORDER) {
    if (!cleanedOrder.includes(defKey)) cleanedOrder.push(defKey);
  }

  return {
    announcementEnabled: raw?.announcementEnabled ?? fallback.announcementEnabled ?? true,
    announcementText: raw?.announcementText ?? fallback.announcementText,
    heroTitle: primarySlide.title,
    heroSubtitle: primarySlide.subtitle,
    heroImage: primarySlide.image,
    heroCtaText: primarySlide.ctaText,
    heroCtaLink: primarySlide.ctaLink,
    heroSection: {
      enabled: raw?.heroSection?.enabled ?? fallback.heroSection?.enabled ?? true,
      autoplay: raw?.heroSection?.autoplay ?? fallback.heroSection?.autoplay ?? true,
      intervalMs: Math.max(2500, Math.min(20000, Number(raw?.heroSection?.intervalMs ?? fallback.heroSection?.intervalMs ?? 5500))),
      slides: heroSlides,
    },
    shopByVibeSection: {
      enabled: raw?.shopByVibeSection?.enabled ?? fallback.shopByVibeSection?.enabled ?? true,
      title: raw?.shopByVibeSection?.title ?? fallback.shopByVibeSection?.title ?? 'Shop by Vibe',
      subtitle:
        raw?.shopByVibeSection?.subtitle ??
        fallback.shopByVibeSection?.subtitle ??
        'Sculptural lighting, desk kinetics, and conversation-starting room accents.',
      autoplay: raw?.shopByVibeSection?.autoplay ?? fallback.shopByVibeSection?.autoplay ?? true,
      intervalMs: Math.max(2000, Math.min(15000, Number(raw?.shopByVibeSection?.intervalMs ?? fallback.shopByVibeSection?.intervalMs ?? 3800))),
    },
    trendingSection: {
      enabled: raw?.trendingSection?.enabled ?? fallback.trendingSection?.enabled ?? true,
      title: raw?.trendingSection?.title ?? fallback.trendingSection?.title ?? 'Trending Now',
      subtitle:
        raw?.trendingSection?.subtitle ??
        fallback.trendingSection?.subtitle ??
        'Most-loved objects from bedrooms, studios, and workspaces this week.',
      maxItems: Math.max(3, Math.min(12, Math.floor(Number(raw?.trendingSection?.maxItems ?? fallback.trendingSection?.maxItems ?? 6)))),
      sortBy:
        raw?.trendingSection?.sortBy === 'featured' || raw?.trendingSection?.sortBy === 'newest'
          ? raw.trendingSection.sortBy
          : fallback.trendingSection?.sortBy ?? 'best-selling',
    },
    reviewsSection: {
      enabled: raw?.reviewsSection?.enabled ?? fallback.reviewsSection?.enabled ?? true,
      title: raw?.reviewsSection?.title ?? fallback.reviewsSection?.title ?? 'Customer Setups & Reviews',
      subtitle:
        raw?.reviewsSection?.subtitle ??
        fallback.reviewsSection?.subtitle ??
        'Photos and videos uploaded by verified Thingly buyers.',
      maxCards: clampShowcaseMaxCards(raw?.reviewsSection?.maxCards ?? fallback.reviewsSection?.maxCards ?? 6),
      autoplay: raw?.reviewsSection?.autoplay ?? fallback.reviewsSection?.autoplay ?? true,
      intervalMs: Math.max(2500, Math.min(15000, Number(raw?.reviewsSection?.intervalMs ?? fallback.reviewsSection?.intervalMs ?? 4500))),
      featuredReviewIds: Array.isArray(raw?.reviewsSection?.featuredReviewIds)
        ? raw.reviewsSection.featuredReviewIds.slice(0, 10)
        : fallback.reviewsSection?.featuredReviewIds ?? [],
    },
    recentlyViewedSection: {
      enabled: raw?.recentlyViewedSection?.enabled ?? fallback.recentlyViewedSection?.enabled ?? true,
      showOnHome: raw?.recentlyViewedSection?.showOnHome ?? fallback.recentlyViewedSection?.showOnHome ?? true,
      showOnPdp: raw?.recentlyViewedSection?.showOnPdp ?? fallback.recentlyViewedSection?.showOnPdp ?? true,
      title: raw?.recentlyViewedSection?.title ?? fallback.recentlyViewedSection?.title ?? 'Recently Viewed',
      subtitle:
        raw?.recentlyViewedSection?.subtitle ??
        fallback.recentlyViewedSection?.subtitle ??
        'Pick up right where you left off across rooms and objects.',
      maxItems: Math.max(2, Math.min(8, Math.floor(Number(raw?.recentlyViewedSection?.maxItems ?? fallback.recentlyViewedSection?.maxItems ?? 4)))),
    },
    trustBarSection: {
      enabled: raw?.trustBarSection?.enabled ?? fallback.trustBarSection?.enabled ?? true,
      items:
        Array.isArray(raw?.trustBarSection?.items) && raw.trustBarSection.items.length > 0
          ? raw.trustBarSection.items
          : fallback.trustBarSection?.items ?? [],
    },
    sectionOrder: cleanedOrder,
    tagRules: normalizeTagRules(raw?.tagRules, fallback.tagRules),
    shippingRate: Math.max(0, Number(raw?.shippingRate ?? fallback.shippingRate)),
    freeShippingThreshold: Math.max(0, Number(raw?.freeShippingThreshold ?? fallback.freeShippingThreshold)),
    taxRate: Math.max(0, Number(raw?.taxRate ?? fallback.taxRate)),
    contactEmail: String(raw?.contactEmail ?? fallback.contactEmail),
    updatedAt: String(raw?.updatedAt ?? fallback.updatedAt),
  };
}

export function hasPurchasedProduct(
  orders: Order[],
  userUid: string | undefined,
  userEmail: string | undefined,
  productId: string,
  requireDelivered = false,
): boolean {
  if (!productId || (!userUid && !userEmail)) return false;
  const normalizedEmail = userEmail?.trim().toLowerCase();
  return orders.some((order) => {
    if (order.fulfillmentStatus === 'CANCELLED') return false;
    if (requireDelivered && order.fulfillmentStatus !== 'DELIVERED') return false;
    const matchesUser =
      (userUid && order.userId === userUid) ||
      (normalizedEmail && order.customerEmail.toLowerCase() === normalizedEmail);
    if (!matchesUser) return false;
    return order.items.some((item) => item.productId === productId);
  });
}

const SAFE_PUBLIC_PRODUCT_PATH_RE =
  /^\/products\/[A-Za-z0-9._-]+\.(png|jpe?g|webp|gif)$/i;
const SAFE_SVG_TOKEN_RE = /^svg:[a-z0-9-]+$/i;

export function sanitizeUploadStem(input: string): string {
  const withoutDirs = input.trim().replace(/^.*[\\/]/, '');
  const withoutExt = withoutDirs.replace(/\.(png|jpe?g|webp|gif)$/i, '');
  const cleaned = withoutExt
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^[-_.]+|[-_.]+$/g, '')
    .slice(0, 64);
  return cleaned || 'product-image';
}

export function isSafeProductImageSource(src: string | undefined | null): boolean {
  if (!src || typeof src !== 'string') return false;
  const trimmed = src.trim();
  if (!trimmed || trimmed.length > 2_000_000) return false;
  if (RASTER_DATA_URL_RE.test(trimmed)) return true;
  if (SAFE_PUBLIC_PRODUCT_PATH_RE.test(trimmed)) return true;
  if (SAFE_LOCAL_UPLOAD_IMAGE_RE.test(trimmed)) return true;
  if (SAFE_SVG_TOKEN_RE.test(trimmed)) return true;
  if (/^https:\/\//i.test(trimmed)) return true;
  return false;
}

export function getMediaDisplayLabel(
  url: string,
  imageNames?: Record<string, string>,
): string {
  const custom = imageNames?.[url]?.trim();
  if (custom) return custom;
  const clean = url.split('?')[0].split('#')[0];
  if (clean.startsWith('svg:')) {
    return `${clean.slice(4)} (Studio Graphic)`;
  }
  const segment = clean.split('/').pop();
  return segment || url;
}

export function resolveVariantImageIndex(
  product: Pick<Product, 'images'>,
  variant?: Pick<ProductVariant, 'imageUrl'> | null,
): number {
  if (!variant?.imageUrl || !Array.isArray(product.images) || product.images.length === 0) {
    return 0;
  }
  const idx = product.images.indexOf(variant.imageUrl);
  return idx >= 0 ? idx : 0;
}

export function getVariantImageSource(
  product: Pick<Product, 'images'>,
  variant?: Pick<ProductVariant, 'imageUrl'> | null,
): string {
  if (variant?.imageUrl && isSafeProductImageSource(variant.imageUrl)) {
    return variant.imageUrl;
  }
  return product.images[0] || '';
}

export const DEFAULT_TAG_RULES: TagRulesSettings = {
  autoBadgesEnabled: true,
  trendingMinOrders: 180,
  viralMinOrders: 320,
  customTagPresets: ['Trending', 'Viral', 'Limited Run', 'Giftable', 'RGB', 'Wireless'],
};

export function normalizeTagRules(
  raw?: Partial<TagRulesSettings> | null,
  fallback?: TagRulesSettings | null,
): TagRulesSettings {
  const base = fallback ?? DEFAULT_TAG_RULES;
  const rawTrending = Number(raw?.trendingMinOrders ?? base.trendingMinOrders ?? 180);
  const trendingMinOrders = Number.isNaN(rawTrending)
    ? 180
    : Math.max(1, Math.floor(rawTrending));
  const rawViral = Number(raw?.viralMinOrders ?? base.viralMinOrders ?? 320);
  const viralMinOrders = Number.isNaN(rawViral)
    ? Math.max(trendingMinOrders, 320)
    : Math.max(trendingMinOrders, Math.floor(rawViral));

  const incomingPresets = Array.isArray(raw?.customTagPresets)
    ? raw.customTagPresets
    : base.customTagPresets;
  const seen = new Set<string>();
  const customTagPresets: string[] = [];
  for (const tag of incomingPresets) {
    const cleaned = String(tag || '').trim().slice(0, 40);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      customTagPresets.push(cleaned);
    }
  }

  return {
    autoBadgesEnabled: raw?.autoBadgesEnabled ?? base.autoBadgesEnabled ?? true,
    trendingMinOrders,
    viralMinOrders,
    customTagPresets,
  };
}

export function resolveProductBadge(
  product: Pick<Product, 'badge' | 'badgeMode' | 'salesCount'>,
  settingsOrRules?: StoreSettings | TagRulesSettings | null,
): string | undefined {
  const rules =
    settingsOrRules && 'trendingMinOrders' in settingsOrRules
      ? settingsOrRules
      : settingsOrRules && 'tagRules' in settingsOrRules
        ? normalizeTagRules(settingsOrRules.tagRules)
        : DEFAULT_TAG_RULES;

  const inferredMode =
    product.badgeMode ??
    (product.badge && product.badge !== 'Trending' && product.badge !== 'Viral' ? 'manual' : 'auto');

  if (inferredMode === 'none') {
    return undefined;
  }
  if (inferredMode === 'manual') {
    const manual = product.badge?.trim();
    return manual || undefined;
  }

  // Auto mode driven by order volume
  const orderCount = Math.max(0, Number(product.salesCount) || 0);
  if (rules.autoBadgesEnabled) {
    if (orderCount >= rules.viralMinOrders) return 'Viral';
    if (orderCount >= rules.trendingMinOrders) return 'Trending';
  }

  const existing = product.badge?.trim();
  if (!existing || existing === 'Trending' || existing === 'Viral') {
    return undefined;
  }
  return existing;
}

export function syncProductBadgesWithTagRules(
  products: Product[],
  settingsOrRules?: StoreSettings | TagRulesSettings | null,
): Product[] {
  return products.map((product) => {
    const resolved = resolveProductBadge(product, settingsOrRules);
    const mode =
      product.badgeMode ??
      (product.badge && product.badge !== 'Trending' && product.badge !== 'Viral' ? 'manual' : 'auto');
    if (resolved === product.badge && mode === product.badgeMode) {
      return product;
    }
    return {
      ...product,
      badge: resolved,
      badgeMode: mode,
    };
  });
}

export function getEffectiveProductTags(
  product: Pick<Product, 'tags' | 'badge' | 'badgeMode' | 'salesCount'>,
  settingsOrRules?: StoreSettings | TagRulesSettings | null,
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const resolvedBadge = resolveProductBadge(product, settingsOrRules);

  const pushTag = (raw: string | undefined) => {
    const trimmed = raw?.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  };

  if (resolvedBadge && resolvedBadge !== 'Low Stock') {
    pushTag(resolvedBadge);
  }
  for (const t of product.tags || []) {
    pushTag(t);
  }
  return result;
}

export function collectAvailableCatalogTags(
  products: Product[],
  settingsOrRules?: StoreSettings | TagRulesSettings | null,
): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  const priorityOrder = ['Trending', 'Viral', 'Limited Run', 'Giftable', 'RGB', 'Wireless'];

  const activeProducts = products.filter((p) => p.status === 'active');
  const rawPool: string[] = [];
  for (const p of activeProducts) {
    rawPool.push(...getEffectiveProductTags(p, settingsOrRules));
  }

  for (const pTag of priorityOrder) {
    const match = rawPool.find((t) => t.toLowerCase() === pTag.toLowerCase());
    if (match && !seen.has(match.toLowerCase())) {
      seen.add(match.toLowerCase());
      tags.push(match);
    }
  }
  for (const tag of rawPool) {
    const key = tag.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      tags.push(tag);
    }
  }
  return tags;
}

