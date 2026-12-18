import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCartTotals,
  calculateProfitMargin,
  clampShowcaseMaxCards,
  collectAvailableCatalogTags,
  computeAdminAnalytics,
  computeTotalStock,
  filterAndSortProducts,
  findOrdersByPhone,
  formatCurrency,
  getEffectiveProductTags,
  getMediaDisplayLabel,
  getRecentlyViewedProducts,
  getReviewMediaItems,
  getVariantImageSource,
  hasPurchasedProduct,
  isValidBangladeshPhoneNumber,
  isSafeProductImageSource,
  isSafeReviewImageSource,
  isSafeReviewVideoSource,
  isSafeUploadedImageDataUrl,
  normalizePhoneNumber,
  normalizeStoreSettings,
  normalizeTagRules,
  phoneNumbersMatch,
  pushRecentlyViewedProduct,
  resolveProductBadge,
  resolveVariantImageIndex,
  sanitizeUploadStem,
  selectShowcaseReviews,
  slugify,
  syncProductBadgesWithTagRules,
  validateCheckoutInput,
  validateCouponForSubtotal,
  verifyOrderTrackingOtp,
} from './catalog-utils.ts';
import type { Category, Coupon, Order, Product, Review, StoreSettings } from './types.ts';

const sampleCategories: Category[] = [
  {
    id: 'cat-lighting',
    name: 'Ambient Lighting',
    slug: 'ambient-lighting',
    description: 'Lamps',
    coverImage: '',
    seoDescription: '',
    featured: true,
    sortOrder: 1,
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-10-01T00:00:00Z',
  },
  {
    id: 'cat-desk',
    name: 'Desk & Tech',
    slug: 'desk-tech',
    description: 'Desk items',
    coverImage: '',
    seoDescription: '',
    featured: true,
    sortOrder: 2,
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-10-01T00:00:00Z',
  },
];

const sampleProducts: Product[] = [
  {
    id: 'p1',
    title: 'Starry Night Galaxy Projector Lamp',
    slug: 'starry-night-galaxy-projector-lamp',
    description: 'Nebula lamp',
    specs: [],
    dimensions: '15cm',
    categoryId: 'cat-lighting',
    tags: ['RGB', 'Giftable'],
    basePrice: 80,
    compareAtPrice: 100,
    costPerItem: 28,
    sku: 'TH-STAR-01',
    stock: 4,
    images: [],
    variants: [
      {
        id: 'v1',
        name: 'Warm Aurora / USB-C',
        colorOption: 'Warm Aurora',
        plugOption: 'USB-C',
        sku: 'TH-STAR-01-WA',
        price: 85,
        stock: 4,
      },
    ],
    status: 'active',
    rating: 4.9,
    reviewCount: 42,
    salesCount: 150,
    badge: 'Flagship',
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
  },
  {
    id: 'p2',
    title: 'Equilibrium Kinetic Brass Pendulum',
    slug: 'equilibrium-kinetic-brass-pendulum',
    description: 'Kinetic desk toy',
    specs: [],
    dimensions: '22cm',
    categoryId: 'cat-desk',
    tags: ['Kinetic'],
    basePrice: 50,
    costPerItem: 20,
    sku: 'TH-KIN-02',
    stock: 0,
    images: [],
    variants: [],
    status: 'active',
    rating: 4.5,
    reviewCount: 18,
    salesCount: 90,
    createdAt: '2026-11-05T00:00:00Z',
    updatedAt: '2026-11-05T00:00:00Z',
  },
  {
    id: 'p3',
    title: 'Draft Prototype Lamp',
    slug: 'draft-prototype-lamp',
    description: 'Hidden draft',
    specs: [],
    dimensions: '10cm',
    categoryId: 'cat-lighting',
    tags: ['RGB'],
    basePrice: 40,
    costPerItem: 15,
    sku: 'TH-DRF-03',
    stock: 10,
    images: [],
    variants: [],
    status: 'draft',
    rating: 5,
    reviewCount: 1,
    salesCount: 0,
    createdAt: '2026-11-10T00:00:00Z',
    updatedAt: '2026-11-10T00:00:00Z',
  },
];

const settings: StoreSettings = {
  announcementText: 'Free shipping over ৳75',
  heroTitle: 'Hero',
  heroSubtitle: 'Sub',
  heroImage: '',
  heroCtaText: 'Shop',
  heroCtaLink: '/shop',
  shippingRate: 10,
  freeShippingThreshold: 75,
  taxRate: 0.1,
  contactEmail: 'concierge@thingly.store',
  updatedAt: '2026-11-01T00:00:00Z',
};

test('slugify and formatCurrency format catalog values cleanly with BDT symbol', () => {
  assert.equal(slugify('Starry Night Galaxy Projector Lamp!'), 'starry-night-galaxy-projector-lamp');
  assert.equal(formatCurrency(32627), '৳32,627.00');
  assert.equal(formatCurrency(-15), '-৳15.00');
});

test('calculateProfitMargin returns accurate percentage', () => {
  assert.equal(calculateProfitMargin(80, 28), 65);
  assert.equal(calculateProfitMargin(0, 10), 0);
});

test('filterAndSortProducts hides drafts by default and filters by category, stock, and tags', () => {
  const active = filterAndSortProducts(
    sampleProducts,
    {
      search: '',
      categorySlug: 'all',
      maxPrice: 200,
      inStockOnly: false,
      minRating: 0,
      tags: [],
      sort: 'featured',
    },
    sampleCategories,
  );
  assert.equal(active.length, 2);

  const lightingInStock = filterAndSortProducts(
    sampleProducts,
    {
      search: '',
      categorySlug: 'ambient-lighting',
      maxPrice: 200,
      inStockOnly: true,
      minRating: 4.5,
      tags: ['rgb'],
      sort: 'price-asc',
    },
    sampleCategories,
  );
  assert.equal(lightingInStock.length, 1);
  assert.equal(lightingInStock[0].id, 'p1');
});

test('validateCouponForSubtotal enforces active, minOrderValue, and percentage math', () => {
  const coupon: Coupon = {
    id: 'c1',
    code: 'THINGLY15',
    type: 'PERCENT',
    value: 15,
    minOrderValue: 60,
    usageLimit: 100,
    usedCount: 5,
    expiresAt: '2027-12-31',
    active: true,
    createdAt: '2026-10-01T00:00:00Z',
  };

  const tooLow = validateCouponForSubtotal(coupon, 50, '2026-12-01T00:00:00Z');
  assert.equal(tooLow.valid, false);

  const valid = validateCouponForSubtotal(coupon, 100, '2026-12-01T00:00:00Z');
  assert.equal(valid.valid, true);
  assert.equal(valid.discountAmount, 15);
});

test('calculateCartTotals computes variant prices, free shipping threshold, coupon, and tax', () => {
  const coupon: Coupon = {
    id: 'c1',
    code: 'SAVE10',
    type: 'FIXED',
    value: 10,
    minOrderValue: 50,
    usageLimit: 10,
    usedCount: 0,
    active: true,
    createdAt: '2026-10-01T00:00:00Z',
  };

  // Variant v1 price is 85. 85 - 10 = 75 -> meets freeShippingThreshold (75)
  const totals = calculateCartTotals(
    [{ productId: 'p1', variantId: 'v1', quantity: 1 }],
    sampleProducts,
    settings,
    'STANDARD',
    coupon,
  );
  assert.equal(totals.subtotal, 85);
  assert.equal(totals.discountAmount, 10);
  assert.equal(totals.shippingAmount, 0);
  assert.equal(totals.taxAmount, 7.5);
  assert.equal(totals.total, 82.5);
  assert.equal(totals.freeShippingRemaining, 0);
});

test('validateCheckoutInput enforces Bangladesh, bKash details for ONLINE payment, and accepts valid COD/bKash', () => {
  const invalid = validateCheckoutInput({
    customerEmail: 'bad',
    customerName: 'A',
    shippingAddress: {
      fullName: '',
      phone: '',
      line1: '',
      city: '',
      state: '',
      postalCode: '',
      country: 'United States',
    },
    shippingMethod: 'STANDARD',
    paymentMethod: 'ONLINE',
    items: [],
  });
  assert.ok(invalid.customerEmail);
  assert.ok(invalid.line1);
  assert.ok(invalid.country);
  assert.ok(invalid.bkashNumber);
  assert.ok(invalid.bkashTransactionId);
  assert.ok(invalid.items);

  const validOnline = validateCheckoutInput({
    customerEmail: 'alex@thingly.com',
    customerName: 'Alex Mercer',
    shippingAddress: {
      fullName: 'Alex Mercer',
      phone: '01712345678',
      line1: 'House 14, Road 6, Dhanmondi',
      city: 'Dhanmondi', district: 'Dhaka',
      state: 'Dhaka',
      postalCode: '1205',
      country: 'Bangladesh',
    },
    shippingMethod: 'STANDARD',
    paymentMethod: 'ONLINE',
    bkashNumber: '01712345678',
    bkashTransactionId: 'BL87K92M1P',
    items: [{ productId: 'p1', quantity: 1 }],
  });
  assert.equal(Object.keys(validOnline).length, 0);

  const validCod = validateCheckoutInput({
    customerEmail: 'alex@thingly.com',
    customerName: 'Alex Mercer',
    shippingAddress: {
      fullName: 'Alex Mercer',
      phone: '01712345678',
      line1: 'House 14, Road 6, Dhanmondi',
      city: 'Dhanmondi', district: 'Dhaka',
      state: 'Dhaka',
      postalCode: '1205',
      country: 'Bangladesh',
    },
    shippingMethod: 'STANDARD',
    paymentMethod: 'COD',
    items: [{ productId: 'p1', quantity: 1 }],
  });
  assert.equal(Object.keys(validCod).length, 0);
});

test('computeTotalStock sums variant stock when variants exist', () => {
  assert.equal(computeTotalStock(99, [{ stock: 2 }, { stock: 4 }]), 6);
  assert.equal(computeTotalStock(12, []), 12);
});

test('computeAdminAnalytics computes revenue, AOV, real top sellers, time buckets, and low stock from real orders', () => {
  const orders: Order[] = [
    {
      id: 'o1',
      orderNumber: 'TH-1001',
      userId: 'u1',
      customerEmail: 'a@b.com',
      customerName: 'Alex',
      shippingAddress: {
        fullName: 'Alex',
        phone: '555-1234',
        line1: '10 Main St',
        city: 'NYC',
        state: 'NY',
        postalCode: '10001',
        country: 'US',
      },
      shippingMethod: 'STANDARD',
      paymentMethod: 'ONLINE',
      paymentStatus: 'PAID',
      fulfillmentStatus: 'DELIVERED',
      subtotal: 100,
      discountAmount: 0,
      shippingAmount: 0,
      taxAmount: 8,
      total: 108,
      refundedAmount: 8,
      items: [
        {
          productId: 'p1',
          title: 'Starry Night Galaxy Projector Lamp',
          sku: 'TH-STAR-01',
          price: 50,
          quantity: 2,
          image: '',
        },
      ],
      createdAt: '2026-12-11T10:00:00Z',
      updatedAt: '2026-12-11T10:00:00Z',
    },
    {
      id: 'o2',
      orderNumber: 'TH-1002',
      userId: 'u2',
      customerEmail: 'c@d.com',
      customerName: 'Sam',
      shippingAddress: {
        fullName: 'Sam',
        phone: '555-5678',
        line1: '20 Oak St',
        city: 'LA',
        state: 'CA',
        postalCode: '90001',
        country: 'US',
      },
      shippingMethod: 'STANDARD',
      paymentMethod: 'COD',
      paymentStatus: 'PENDING',
      fulfillmentStatus: 'CANCELLED',
      subtotal: 50,
      discountAmount: 0,
      shippingAmount: 10,
      taxAmount: 4,
      total: 64,
      refundedAmount: 0,
      items: [
        {
          productId: 'p2',
          title: 'Equilibrium Kinetic Brass Pendulum',
          sku: 'TH-KIN-02',
          price: 50,
          quantity: 1,
          image: '',
        },
      ],
      createdAt: '2026-12-12T00:00:00Z',
      updatedAt: '2026-12-12T00:00:00Z',
    },
  ];

  const summary = computeAdminAnalytics(orders, sampleProducts, 12, '7d', '2026-12-12T12:00:00Z');
  assert.equal(summary.totalRevenue, 100);
  assert.equal(summary.totalOrders, 2);
  assert.equal(summary.averageOrderValue, 100);
  assert.equal(summary.lowStockProducts.length, 2);
  assert.equal(summary.topSellingProducts.length, 1);
  assert.equal(summary.topSellingProducts[0].id, 'p1');
  assert.equal(summary.topSellingProducts[0].sales, 2);
  assert.equal(summary.revenueSeries.reduce((s, b) => s + b.revenue, 0), 100);
  assert.equal(summary.revenueSeries.reduce((s, b) => s + b.orders, 0), 1);
});

test('hasPurchasedProduct verifies buyer eligibility across active vs cancelled and delivered orders', () => {
  const orders: Order[] = [
    {
      id: 'ord-1',
      orderNumber: 'TH-1',
      userId: 'u-buyer',
      customerEmail: 'buyer@example.com',
      customerName: 'Buyer',
      shippingAddress: {
        fullName: 'Buyer',
        phone: '555-0000',
        line1: '1 Main',
        city: 'Seattle',
        state: 'WA',
        postalCode: '98101',
        country: 'US',
      },
      shippingMethod: 'STANDARD',
      paymentMethod: 'ONLINE',
      paymentStatus: 'PAID',
      fulfillmentStatus: 'DELIVERED',
      subtotal: 79,
      discountAmount: 0,
      shippingAmount: 0,
      taxAmount: 6,
      total: 85,
      refundedAmount: 0,
      items: [
        {
          productId: 'p1',
          title: 'Galaxy Lamp',
          sku: 'TH-1',
          price: 79,
          quantity: 1,
          image: '',
        },
      ],
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-02T00:00:00Z',
    },
    {
      id: 'ord-2',
      orderNumber: 'TH-2',
      userId: 'u-buyer',
      customerEmail: 'buyer@example.com',
      customerName: 'Buyer',
      shippingAddress: {
        fullName: 'Buyer',
        phone: '555-0000',
        line1: '1 Main',
        city: 'Seattle',
        state: 'WA',
        postalCode: '98101',
        country: 'US',
      },
      shippingMethod: 'STANDARD',
      paymentMethod: 'COD',
      paymentStatus: 'PENDING',
      fulfillmentStatus: 'CANCELLED',
      subtotal: 50,
      discountAmount: 0,
      shippingAmount: 0,
      taxAmount: 4,
      total: 54,
      refundedAmount: 0,
      items: [
        {
          productId: 'p2',
          title: 'Pendulum',
          sku: 'TH-2',
          price: 50,
          quantity: 1,
          image: '',
        },
      ],
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-02T00:00:00Z',
    },
  ];

  assert.equal(hasPurchasedProduct(orders, 'u-buyer', 'buyer@example.com', 'p1'), true);
  assert.equal(hasPurchasedProduct(orders, 'u-other', 'buyer@example.com', 'p1', true), true);
  assert.equal(hasPurchasedProduct(orders, 'u-buyer', 'buyer@example.com', 'p2'), false);
  assert.equal(hasPurchasedProduct(orders, 'u-stranger', 'stranger@example.com', 'p1'), false);
});

test('isSafeUploadedImageDataUrl and isSafeReviewImageSource allow safe raster images and block SVG/script URIs', () => {
  const validJpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
  const unsafeSvg = 'data:image/svg+xml;base64,PHN2Zz4=';
  const unsafeJs = 'javascript:alert(1)';

  assert.equal(isSafeUploadedImageDataUrl(validJpeg), true);
  assert.equal(isSafeUploadedImageDataUrl(unsafeSvg), false);
  assert.equal(isSafeUploadedImageDataUrl('https://example.com/photo.jpg'), false);

  assert.equal(isSafeReviewImageSource(validJpeg), true);
  assert.equal(isSafeReviewImageSource('/products/test.jpg'), true);
  assert.equal(isSafeReviewImageSource('/uploads/reviews/clip.jpg'), true);
  assert.equal(isSafeReviewImageSource('/uploads/reviews/../private.jpg'), false);
  assert.equal(isSafeReviewImageSource(unsafeSvg), false);
  assert.equal(isSafeReviewImageSource(unsafeJs), false);

  assert.equal(isSafeReviewVideoSource('data:video/mp4;base64,AAAAIGZ0eXBpc29t'), true);
  assert.equal(isSafeReviewVideoSource('/uploads/reviews/setup-demo.webm'), true);
  assert.equal(isSafeReviewVideoSource('/uploads/products/setup-demo.webm'), false);
  assert.equal(isSafeReviewVideoSource('data:text/html;base64,PHNjcmlwdD4='), false);
  assert.equal(isSafeReviewVideoSource('javascript:alert(1)'), false);
});

test('pushRecentlyViewedProduct and getRecentlyViewedProducts dedupe, exclude current product, and skip drafts', () => {
  let viewed: string[] = [];
  viewed = pushRecentlyViewedProduct(viewed, 'p1', 4);
  viewed = pushRecentlyViewedProduct(viewed, 'p2', 4);
  viewed = pushRecentlyViewedProduct(viewed, 'p3', 4); // draft
  viewed = pushRecentlyViewedProduct(viewed, 'p1', 4); // move p1 to front

  assert.deepEqual(viewed, ['p1', 'p3', 'p2']);
  const pdpList = getRecentlyViewedProducts(sampleProducts, viewed, 'p1', 4);
  assert.deepEqual(
    pdpList.map((p) => p.id),
    ['p2'],
  );

  const homeList = getRecentlyViewedProducts(sampleProducts, viewed, undefined, 4);
  assert.deepEqual(
    homeList.map((p) => p.id),
    ['p1', 'p2'],
  );
});

test('selectShowcaseReviews clamps maxCards to 1..10, filters non-approved, and prioritizes featured/media', () => {
  assert.equal(clampShowcaseMaxCards(25), 10);
  assert.equal(clampShowcaseMaxCards(0), 1);

  const mockReviews: Review[] = Array.from({ length: 14 }, (_, i) => ({
    id: `r-${i + 1}`,
    productId: 'p1',
    userId: `u-${i + 1}`,
    authorName: `Buyer ${i + 1}`,
    rating: 5,
    comment: 'Looks clean in my studio setup.',
    photos: i % 2 === 0 ? ['/products/product_sunset_lamp_1797063300076.jpg'] : undefined,
    media:
      i === 11
        ? [{ id: 'm1', type: 'video', url: 'https://cdn.example.com/room-tour.mp4' }]
        : undefined,
    verifiedPurchase: true,
    status: i === 2 ? 'hidden' : 'approved',
    createdAt: '2026-12-01T00:00:00Z',
  }));

  const selectedMax = selectShowcaseReviews(mockReviews, 99, ['r-12', 'r-3']);
  assert.equal(selectedMax.length, 10);
  assert.equal(selectedMax[0].id, 'r-12');
  assert.equal(selectedMax.some((r) => r.id === 'r-3'), false);

  const media = getReviewMediaItems(mockReviews[11]);
  assert.equal(media.length, 1);
  assert.equal(media[0].type, 'video');
});

test('normalizeStoreSettings syncs hero slides, clamps limits, and preserves full sectionOrder', () => {
  const normalized = normalizeStoreSettings(
    {
      reviewsSection: {
        enabled: true,
        title: 'Verified Looks',
        subtitle: 'Video and image reviews',
        maxCards: 42,
        autoplay: false,
        intervalMs: 5000,
        featuredReviewIds: ['rev-1'],
      },
      sectionOrder: ['trending', 'hero'],
    },
    settings,
  );
  assert.equal(normalized.reviewsSection?.maxCards, 10);
  assert.deepEqual(normalized.sectionOrder?.slice(0, 2), ['trending', 'hero']);
  assert.equal(normalized.sectionOrder?.length, 6);
  assert.equal(normalized.heroSection?.slides[0].title, settings.heroTitle);
});

test('sanitizeUploadStem and isSafeProductImageSource sanitize filenames and guard media URLs', () => {
  assert.equal(sanitizeUploadStem('../../My Galaxy Lamp!.JPG'), 'my-galaxy-lamp');
  assert.equal(sanitizeUploadStem('___'), 'product-image');

  assert.equal(isSafeProductImageSource('https://cdn.example.com/lamp.png'), true);
  assert.equal(isSafeProductImageSource('/products/galaxy-warm.webp'), true);
  assert.equal(isSafeProductImageSource('/uploads/products/galaxy-warm.webp'), true);
  assert.equal(isSafeProductImageSource('/uploads/products/../private.webp'), false);
  assert.equal(isSafeProductImageSource('svg:starry-blueprint'), true);
  assert.equal(isSafeProductImageSource('javascript:alert(1)'), false);
  assert.equal(isSafeProductImageSource('data:image/svg+xml;base64,PHN2Zz4='), false);
});

test('resolveVariantImageIndex, getVariantImageSource, and getMediaDisplayLabel resolve mapped variant images cleanly', () => {
  const images = [
    '/products/galaxy-rgb.jpg',
    '/products/galaxy-warm-aurora.jpg',
    'https://cdn.example.com/galaxy-detail.png',
  ];
  const imageNames = {
    'https://cdn.example.com/galaxy-detail.png': 'Warm Lens Detail',
  };

  assert.equal(
    resolveVariantImageIndex({ images }, { imageUrl: '/products/galaxy-warm-aurora.jpg' }),
    1,
  );
  assert.equal(
    resolveVariantImageIndex({ images }, { imageUrl: '/products/missing.jpg' }),
    0,
  );
  assert.equal(
    getVariantImageSource({ images }, { imageUrl: 'https://cdn.example.com/galaxy-detail.png' }),
    'https://cdn.example.com/galaxy-detail.png',
  );
  assert.equal(
    getMediaDisplayLabel('/products/galaxy-warm-aurora.jpg', imageNames),
    'galaxy-warm-aurora.jpg',
  );
  assert.equal(
    getMediaDisplayLabel('https://cdn.example.com/galaxy-detail.png', imageNames),
    'Warm Lens Detail',
  );
});

test('resolveProductBadge and syncProductBadgesWithTagRules automatically drive Trending/Viral from order counts while respecting manual Limited Run & none modes', () => {
  const rules = normalizeTagRules({
    autoBadgesEnabled: true,
    trendingMinOrders: 100,
    viralMinOrders: 250,
    customTagPresets: ['Trending', 'Viral', 'Limited Run', 'Studio Pick'],
  });

  // Auto mode climbs from none -> Trending -> Viral by salesCount
  assert.equal(resolveProductBadge({ salesCount: 40, badgeMode: 'auto', badge: 'Trending' }, rules), undefined);
  assert.equal(resolveProductBadge({ salesCount: 120, badgeMode: 'auto', badge: undefined }, rules), 'Trending');
  assert.equal(resolveProductBadge({ salesCount: 300, badgeMode: 'auto', badge: 'Trending' }, rules), 'Viral');

  // Manual mode preserves Limited Run / custom badge regardless of order count
  assert.equal(resolveProductBadge({ salesCount: 500, badgeMode: 'manual', badge: 'Limited Run' }, rules), 'Limited Run');
  assert.equal(resolveProductBadge({ salesCount: 10, badgeMode: 'manual', badge: 'Studio Pick' }, rules), 'Studio Pick');

  // None mode suppresses badge
  assert.equal(resolveProductBadge({ salesCount: 500, badgeMode: 'none', badge: 'Viral' }, rules), undefined);

  // Syncing updates products in place immutably
  const synced = syncProductBadgesWithTagRules(
    [
      { ...sampleProducts[0], salesCount: 300, badgeMode: 'auto', badge: 'Trending' },
      { ...sampleProducts[1], salesCount: 90, badgeMode: 'manual', badge: 'Limited Run' },
    ],
    rules,
  );
  assert.equal(synced[0].badge, 'Viral');
  assert.equal(synced[1].badge, 'Limited Run');
});

test('getEffectiveProductTags, collectAvailableCatalogTags, and filterAndSortProducts support custom tags and status badges', () => {
  const customProducts: Product[] = [
    {
      ...sampleProducts[0],
      tags: ['RGB', 'Desk Hero'],
      badge: 'Viral',
      badgeMode: 'auto',
      salesCount: 400,
    },
    {
      ...sampleProducts[1],
      tags: ['Minimalist'],
      badge: 'Limited Run',
      badgeMode: 'manual',
      salesCount: 40,
    },
  ];

  const effectiveP1 = getEffectiveProductTags(customProducts[0]);
  assert.deepEqual(effectiveP1, ['Viral', 'RGB', 'Desk Hero']);

  const catalogTags = collectAvailableCatalogTags(customProducts);
  assert.ok(catalogTags.includes('Viral'));
  assert.ok(catalogTags.includes('Limited Run'));
  assert.ok(catalogTags.includes('Desk Hero'));
  assert.ok(catalogTags.includes('Minimalist'));

  const viralFiltered = filterAndSortProducts(
    customProducts,
    {
      search: '',
      categorySlug: 'all',
      maxPrice: 250,
      inStockOnly: false,
      minRating: 0,
      tags: ['Viral'],
      sort: 'featured',
    },
    sampleCategories,
  );
  assert.equal(viralFiltered.length, 1);
  assert.equal(viralFiltered[0].id, customProducts[0].id);

  const customTagFiltered = filterAndSortProducts(
    customProducts,
    {
      search: '',
      categorySlug: 'all',
      maxPrice: 250,
      inStockOnly: false,
      minRating: 0,
      tags: ['Desk Hero'],
      sort: 'featured',
    },
    sampleCategories,
  );
  assert.equal(customTagFiltered.length, 1);
  assert.equal(customTagFiltered[0].id, customProducts[0].id);
});

test('phone normalization, tracking OTP 111 check, and findOrdersByPhone match BD/formatted phone numbers accurately', () => {
  assert.equal(normalizePhoneNumber('+880 1711-000148'), '01711000148');
  assert.equal(normalizePhoneNumber('01711 000 148'), '01711000148');
  assert.equal(phoneNumbersMatch('+8801711000148', '01711-000148'), true);
  assert.equal(phoneNumbersMatch('01711000148', '01819000188'), false);
  assert.equal(isValidBangladeshPhoneNumber('+880 1711-000148'), true);
  assert.equal(isValidBangladeshPhoneNumber('123456'), false);

  assert.equal(verifyOrderTrackingOtp('111'), true);
  assert.equal(verifyOrderTrackingOtp(' 111 '), true);
  assert.equal(verifyOrderTrackingOtp('999'), false);
  assert.equal(verifyOrderTrackingOtp(''), false);
  assert.equal(verifyOrderTrackingOtp('834921', '834921'), true);

  const sampleOrders: Order[] = [
    {
      id: 'o1',
      orderNumber: 'TH-2001',
      userId: 'u1',
      customerEmail: 'maya@example.com',
      customerName: 'Maya',
      shippingAddress: {
        fullName: 'Maya',
        phone: '01711000148',
        line1: 'Dhanmondi',
        city: 'Dhanmondi', district: 'Dhaka',
        state: 'Dhaka',
        postalCode: '1205',
        country: 'Bangladesh',
      },
      shippingMethod: 'STANDARD',
      paymentMethod: 'ONLINE',
      paymentStatus: 'PENDING',
      fulfillmentStatus: 'PENDING',
      bkashNumber: '01711000148',
      bkashTransactionId: 'TRX9988',
      subtotal: 79,
      discountAmount: 0,
      shippingAmount: 8.99,
      taxAmount: 6.32,
      total: 94.31,
      refundedAmount: 0,
      items: [],
      createdAt: '2026-12-10T10:00:00Z',
      updatedAt: '2026-12-10T10:00:00Z',
    },
    {
      id: 'o2',
      orderNumber: 'TH-2002',
      userId: 'u2',
      customerEmail: 'other@example.com',
      customerName: 'Devon',
      shippingAddress: {
        fullName: 'Devon',
        phone: '01819000188',
        line1: 'Banani',
        city: 'Dhanmondi', district: 'Dhaka',
        state: 'Dhaka',
        postalCode: '1213',
        country: 'Bangladesh',
      },
      shippingMethod: 'STANDARD',
      paymentMethod: 'COD',
      paymentStatus: 'PENDING',
      fulfillmentStatus: 'PROCESSING',
      subtotal: 50,
      discountAmount: 0,
      shippingAmount: 0,
      taxAmount: 4,
      total: 54,
      refundedAmount: 0,
      items: [],
      createdAt: '2026-12-11T10:00:00Z',
      updatedAt: '2026-12-11T10:00:00Z',
    },
  ];

  const matched = findOrdersByPhone(sampleOrders, '+880 1711-000148');
  assert.equal(matched.length, 1);
  assert.equal(matched[0].orderNumber, 'TH-2001');
});
