import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCartTotals,
  calculateProfitMargin,
  computeAdminAnalytics,
  computeTotalStock,
  filterAndSortProducts,
  formatCurrency,
  slugify,
  validateCheckoutInput,
  validateCouponForSubtotal,
} from './catalog-utils.ts';
import type { Category, Coupon, Order, Product, StoreSettings } from './types.ts';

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
  announcementText: 'Free shipping over $75',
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

test('slugify and formatCurrency format catalog values cleanly', () => {
  assert.equal(slugify('Starry Night Galaxy Projector Lamp!'), 'starry-night-galaxy-projector-lamp');
  assert.equal(formatCurrency(32627), '$32,627.00');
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

test('validateCheckoutInput rejects missing fields and accepts valid address', () => {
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
      country: '',
    },
    shippingMethod: 'STANDARD',
    paymentMethod: 'COD',
    items: [],
  });
  assert.ok(invalid.customerEmail);
  assert.ok(invalid.line1);
  assert.ok(invalid.items);

  const valid = validateCheckoutInput({
    customerEmail: 'alex@thingly.com',
    customerName: 'Alex Mercer',
    shippingAddress: {
      fullName: 'Alex Mercer',
      phone: '555-0192',
      line1: '412 Elm Studio Way',
      city: 'Portland',
      state: 'OR',
      postalCode: '97205',
      country: 'United States',
    },
    shippingMethod: 'STANDARD',
    paymentMethod: 'ONLINE',
    items: [{ productId: 'p1', quantity: 1 }],
  });
  assert.equal(Object.keys(valid).length, 0);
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
