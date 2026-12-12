import type {
  AnalyticsSummary,
  CartItem,
  Category,
  CheckoutPayload,
  Coupon,
  Order,
  Product,
  ProductFilterState,
  ShippingMethod,
  StoreSettings,
} from './types.ts';

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const usdFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatCurrency(amount: number): string {
  return usdFormatter.format(amount);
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
      const normalizedTags = product.tags.map((t) => t.toLowerCase());
      const hasAllTags = filters.tags.every((tag) => normalizedTags.includes(tag.toLowerCase()));
      if (!hasAllTags) return false;
    }

    if (query) {
      const hay = `${product.title} ${product.description} ${product.tags.join(' ')} ${product.sku}`.toLowerCase();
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
  const discountAmount = Math.min(subtotal, Math.round(rawDiscount * 100) / 100);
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
  if (!addr.phone || addr.phone.trim().length < 6) {
    errors.phone = 'Valid contact phone is required.';
  }
  if (!addr.line1 || addr.line1.trim().length < 4) {
    errors.line1 = 'Street address is required.';
  }
  if (!addr.city || addr.city.trim().length < 2) {
    errors.city = 'City is required.';
  }
  if (!addr.state || addr.state.trim().length < 2) {
    errors.state = 'State or region is required.';
  }
  if (!addr.postalCode || addr.postalCode.trim().length < 3) {
    errors.postalCode = 'Postal code is required.';
  }
  if (!addr.country || addr.country.trim().length < 2) {
    errors.country = 'Country is required.';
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
