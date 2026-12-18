import { validLocation } from '../src/lib/bangladesh-districts.ts';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { isValidBangladeshPhoneNumber } from '../src/lib/catalog-utils.ts';

const id = z.string().trim().min(1).max(191).regex(/^[A-Za-z0-9_-]+$/, 'Invalid identifier.');
const phone = z.string().trim().min(6).max(32).refine(isValidBangladeshPhoneNumber, 'Enter a valid Bangladesh mobile number.');
const email = z.string().trim().email().max(191);
const localUploadMediaUrl = /^\/uploads\/(?:products|reviews)\/[A-Za-z0-9][A-Za-z0-9._-]{0,159}\.(png|jpe?g|webp|gif|mp4|webm|ogg|mov)$/i;
const mediaUrl = z.string().trim().max(512).refine((value) => {
  if (/^https:\/\//i.test(value)) {
    try {
      return new URL(value).protocol === 'https:';
    } catch {
      return false;
    }
  }
  return localUploadMediaUrl.test(value) && !value.includes('..');
}, 'Media must use HTTPS or a valid Hostinger uploads path.');
const productMediaUrl = z.string().trim().max(512).refine(
  (value) => /^https:\/\//i.test(value) || /^\/products\/[a-z0-9._/-]+$/i.test(value) && !value.includes('..') || /^svg:[a-z0-9-]+$/i.test(value),
  'Use HTTPS, a public product image path, or a studio graphic token.',
);

const productVariant = z.object({
  id: z.string().trim().min(1).max(191).optional(),
  name: z.string().trim().min(1).max(160),
  colorOption: z.string().max(100).default('Default'),
  plugOption: z.string().max(100).default('None'),
  sku: z.string().trim().min(1).max(100),
  price: z.coerce.number().finite().nonnegative().max(9999999999),
  stock: z.coerce.number().int().nonnegative().max(2147483647),
  imageUrl: productMediaUrl.optional(),
});

const productFields = {
  title: z.string().trim().min(1).max(200),
  slug: z.string().trim().max(200).optional(),
  description: z.string().max(30000),
  basePrice: z.coerce.number().finite().nonnegative().max(9999999999),
  compareAtPrice: z.coerce.number().finite().nonnegative().max(9999999999).nullable().optional(),
  costPerItem: z.coerce.number().finite().nonnegative().max(9999999999).optional(),
  categoryId: id,
  stock: z.coerce.number().int().nonnegative().max(2147483647).optional(),
  sku: z.string().trim().min(1).max(100),
  status: z.enum(['active', 'draft']).optional(),
  dimensions: z.string().max(255).optional(),
  specs: z.array(z.string().max(500)).max(100).optional(),
  badge: z.string().max(80).nullable().optional(),
  badgeMode: z.enum(['auto', 'manual', 'none']).optional(),
  images: z.array(productMediaUrl).max(30).optional(),
  imageNames: z.record(z.string(), z.string().max(120)).optional(),
  variants: z.array(productVariant).max(100).optional(),
  tags: z.array(z.string().trim().min(1).max(60)).max(100).optional(),
};

const productCreate = z.object(productFields);
const productUpdate = z.object(Object.fromEntries(
  Object.entries(productFields).map(([key, value]) => [key, value.optional()]),
));

export const bodySchemas = {

  checkout: z.object({
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
    customerEmail: email,
    customerName: z.string().trim().min(2).max(120),
    shippingAddress: z.object({
      fullName: z.string().trim().min(2).max(120),
      phone,
      line1: z.string().trim().min(4).max(255),
      line2: z.string().max(255).optional(),
      city: z.string().trim().min(2).max(100),
      state: z.string().trim().min(2).max(100),
      district: z.string().trim().min(2).max(100),
      postalCode: z.string().trim().min(3).max(32),
      country: z.string().max(80).optional(),
    }).refine(validLocation,'Choose a valid division, district and thana.'),
    shippingMethod: z.enum(['STANDARD', 'EXPRESS']).optional(),
    paymentMethod: z.enum(['ONLINE', 'COD']),
    bkashNumber: phone.optional(),
    bkashTransactionId: z.string().trim().min(4).max(40).regex(/^[A-Za-z0-9_-]+$/).optional(),
    couponCode: z.string().trim().max(60).optional(),
    marketingAttribution: z.object({
      source: z.string().trim().max(160).optional(), medium: z.string().trim().max(160).optional(),
      campaign: z.string().trim().max(200).optional(), term: z.string().trim().max(200).optional(),
      content: z.string().trim().max(200).optional(), landingPage: z.string().trim().max(512).optional(),
      referrer: z.string().trim().max(512).optional(),
    }).optional(),
    items: z.array(z.object({
      productId: id,
      variantId: id.optional(),
      quantity: z.coerce.number().int().min(1).max(99),
    })).min(1).max(50),
  }),
  tracking: z.object({ phone, otp: z.string().trim().min(1).max(32) }),
  cartSession: z.object({
    items: z.array(z.object({ productId: id, variantId: id.optional(), quantity: z.coerce.number().int().min(1).max(99) })).max(50),
    customerName: z.string().trim().min(2).max(120).optional(),
    customerEmail: email.optional(),
    customerPhone: phone.optional(),
  }),
  cartEvent: z.object({
    eventKey: z.string().trim().min(8).max(80).regex(/^[A-Za-z0-9_-]+$/),
    type: z.enum(['SEARCH_PERFORMED', 'SEARCH_PRODUCT_OPENED', 'WISHLIST_ADDED', 'PRODUCT_VIEWED', 'CART_VIEWED', 'ITEM_ADDED', 'QUANTITY_CHANGED', 'ITEM_REMOVED', 'CHECKOUT_STARTED', 'CHECKOUT_DETAILS_UPDATED', 'SHIPPING_INFO_ADDED', 'PAYMENT_METHOD_SELECTED']),
    searchTerm: z.string().trim().min(2).max(100).regex(/^[\p{L}\p{M} \-]+$/u).optional(),
    resultCount: z.number().int().min(0).max(100000).optional(),
    traffic: z.object({ source: z.string().trim().max(160).optional(), medium: z.string().trim().max(160).optional(), campaign: z.string().trim().max(200).optional(), device: z.enum(['mobile', 'desktop', 'tablet']).optional() }).optional(),
    productId: id.optional(),
    variantId: id.optional(),
    quantity: z.coerce.number().int().min(0).max(99).optional(),
    customerName: z.string().trim().min(2).max(120).optional(),
    customerEmail: email.optional(),
    customerPhone: phone.optional(),
  }).superRefine((event, ctx) => {
    if (['ITEM_ADDED', 'QUANTITY_CHANGED', 'ITEM_REMOVED', 'PRODUCT_VIEWED', 'SEARCH_PRODUCT_OPENED', 'WISHLIST_ADDED'].includes(event.type) && !event.productId) {
      ctx.addIssue({ code: 'custom', path: ['productId'], message: 'A product is required for this cart event.' });
    }
    if (event.type === 'SEARCH_PERFORMED' && (!event.searchTerm || event.resultCount === undefined)) {
      ctx.addIssue({ code: 'custom', path: ['searchTerm'], message: 'Search analytics requires the term and result count.' });
    }
    if (event.type === 'ITEM_ADDED' && (!event.quantity || event.quantity < 1)) {
      ctx.addIssue({ code: 'custom', path: ['quantity'], message: 'Added quantity must be at least one.' });
    }
    if (event.type === 'QUANTITY_CHANGED' && event.quantity === undefined) {
      ctx.addIssue({ code: 'custom', path: ['quantity'], message: 'A new quantity is required.' });
    }
  }),
  cartAbandonmentSettings: z.object({ abandonedAfterMinutes: z.coerce.number().int().min(10).max(10080) }),
  expenseCategory: z.object({ name: z.string().trim().min(2).max(100), slug: z.string().trim().min(2).max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), description: z.string().trim().max(255).optional(), isActive: z.boolean().optional() }),
  expenseCategoryUpdate: z.object({ name: z.string().trim().min(2).max(100).optional(), slug: z.string().trim().min(2).max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).optional(), description: z.string().trim().max(255).nullable().optional(), isActive: z.boolean().optional() }).refine((value) => Object.keys(value).length > 0, 'At least one field must be supplied.'),
  businessExpense: z.object({ categoryId: id, amount: z.coerce.number().finite().positive().max(9999999999), description: z.string().trim().min(2).max(500), vendor: z.string().trim().max(160).optional(), reference: z.string().trim().max(120).optional(), incurredAt: z.string().datetime() }),
  businessExpenseUpdate: z.object({ categoryId: id.optional(), amount: z.coerce.number().finite().positive().max(9999999999).optional(), description: z.string().trim().min(2).max(500).optional(), vendor: z.string().trim().max(160).nullable().optional(), reference: z.string().trim().max(120).nullable().optional(), incurredAt: z.string().datetime().optional() }).refine((value) => Object.keys(value).length > 0, 'At least one field must be supplied.'),
  couponValidation: z.object({ code: z.string().trim().min(1).max(60), subtotal: z.coerce.number().finite().nonnegative().max(9999999999) }),
  address: z.object({
    label: z.string().max(60).optional(),
    fullName: z.string().trim().min(2).max(120),
    phone,
    line1: z.string().trim().min(4).max(255),
    line2: z.string().max(255).optional(),
    district: z.string().trim().min(2).max(100),
    city: z.string().trim().min(2).max(100),
    state: z.string().trim().min(2).max(100),
    postalCode: z.string().trim().min(3).max(32),
    country: z.literal('Bangladesh').optional(),
  }).refine(validLocation,'Choose a valid division, district and thana.'),
  profile: z.object({ displayName: z.string().trim().min(2).max(120), phone: phone.optional() }),
  review: z.object({
    productId: id,
    authorName: z.string().max(120).optional(),
    rating: z.coerce.number().int().min(1).max(5),
    comment: z.string().trim().min(1).max(10000),
    media: z.array(z.object({ type: z.enum(['image', 'video']), url: mediaUrl })).max(4).optional(),
  }),
  upload: z.object({ dataUrl: z.string().min(30).max(12_000_000), fileName: z.string().max(120).optional() }),
  mediaRename: z.object({ currentUrl: mediaUrl, newName: z.string().trim().min(1).max(80) }),
  mediaDelete: z.object({ url: mediaUrl }),
  productCreate,
  productUpdate,
  productStock: z.object({ stock: z.coerce.number().int().nonnegative().max(2147483647), variantId: id.optional() }),
  productBulk: z.object({ ids: z.array(id).min(1).max(500), action: z.enum(['delete', 'active', 'draft', 'badge-auto', 'badge-trending', 'badge-viral', 'badge-limited', 'badge-none', 'add-tag', 'remove-tag']), tag: z.string().trim().max(60).optional() }),
  category: z.object({ name: z.string().trim().min(1).max(120), slug: z.string().max(160).optional(), description: z.string().max(10000).optional(), coverImage: productMediaUrl.optional(), seoDescription: z.string().max(512).optional(), featured: z.boolean().optional() }),
  categoryUpdate: z.object({ name: z.string().trim().min(1).max(120).optional(), slug: z.string().max(160).optional(), description: z.string().max(10000).optional(), coverImage: productMediaUrl.optional(), seoDescription: z.string().max(512).optional(), featured: z.boolean().optional() }),
  orderUpdate: z.object({ fulfillmentStatus: z.enum(['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED']).optional(), trackingCarrier: z.string().max(100).optional(), trackingNumber: z.string().max(120).optional(), refundAmount: z.number().finite().positive().optional(), expectedRefundedAmount: z.number().finite().nonnegative().optional(), paymentStatus: z.enum(['PENDING', 'PENDING_VERIFICATION', 'UNPAID', 'PAID', 'REJECTED', 'PARTIAL_REFUND', 'REFUNDED']).optional(), paymentNotes: z.string().max(255).optional() }).refine((value) => value.refundAmount === undefined || value.expectedRefundedAmount !== undefined, 'Supply the current refunded amount when recording a refund.'),
  paymentDecision: z.object({ decision: z.enum(['PAID', 'REJECTED']), notes: z.string().max(255).optional() }),
  couponCreate: z.object({ code: z.string().trim().min(1).max(60), type: z.enum(['PERCENT', 'FIXED']), value: z.coerce.number().finite().positive().max(9999999999), minOrderValue: z.coerce.number().finite().nonnegative().max(9999999999).optional(), maximumDiscount: z.coerce.number().finite().nonnegative().max(9999999999).optional(), usageLimit: z.coerce.number().int().positive().max(2147483647).optional(), expiresAt: z.string().datetime().optional(), active: z.boolean().optional() }),
  couponUpdate: z.object({ code: z.string().trim().min(1).max(60).optional(), type: z.enum(['PERCENT', 'FIXED']).optional(), value: z.coerce.number().finite().positive().max(9999999999).optional(), minOrderValue: z.coerce.number().finite().nonnegative().max(9999999999).optional(), maximumDiscount: z.coerce.number().finite().nonnegative().max(9999999999).nullable().optional(), usageLimit: z.coerce.number().int().positive().max(2147483647).optional(), expiresAt: z.string().datetime().nullable().optional(), active: z.boolean().optional() }),
  adminReview: z.object({ productId: id, authorName: z.string().trim().min(1).max(120), rating: z.coerce.number().int().min(1).max(5), comment: z.string().trim().min(1).max(10000), status: z.enum(['approved', 'pending', 'hidden']).optional(), featuredOnHome: z.boolean().optional(), verifiedPurchase: z.boolean().optional(), media: z.array(z.object({ type: z.enum(['image', 'video']), url: mediaUrl })).max(4).optional() }),
  reviewUpdate: z.object({ status: z.enum(['approved', 'pending', 'hidden']).optional(), featuredOnHome: z.boolean().optional() }),
  settings: z.record(z.string(), z.unknown()),
  tagRules: z.record(z.string(), z.unknown()),
} as const;

export const querySchemas = {
  orderLookup: z.strictObject({ orderNumber: z.string().trim().min(1).max(40) }),
  cartAnalytics: z.object({
    view: z.enum(['overview', 'carts', 'products', 'customers', 'abandoned']).default('overview'),
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional(),
    search: z.string().trim().max(120).optional(),
    status: z.enum(['ACTIVE', 'ABANDONED', 'CONVERTED']).optional(),
    sort: z.enum(['uniqueCustomers', 'quantity', 'activeCarts', 'abandonedCarts', 'potentialRevenue', 'conversionRate']).default('uniqueCustomers'),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
  }),
  cartExport: z.object({ type: z.enum(['carts', 'customers']), from: z.string().datetime().optional(), to: z.string().datetime().optional(), status: z.enum(['ACTIVE', 'ABANDONED', 'CONVERTED']).optional() }),
  cartCustomerHistory: z.object({ key: z.string().trim().min(3).max(210).regex(/^(u|e|g):[A-Za-z0-9@._+\-]+$/) }),
  analyticsRange: z.object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
    sort: z.enum(['spent', 'orders', 'lastPurchase', 'revenue', 'units', 'cartAdds', 'conversion', 'customers', 'profit', 'stock']).optional(),
    categoryId: id.optional(),
  }),
  expenses: z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), page: z.coerce.number().int().min(1).max(100000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25), categoryId: id.optional() }),
  salesOrders: z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), page: z.coerce.number().int().min(1).max(100000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25), status: z.enum(['PENDING','PROCESSING','SHIPPED','DELIVERED','CANCELLED']).optional(), paymentMethod: z.enum(['ONLINE','COD']).optional(), sort: z.enum(['newest','oldest','amount']).default('newest'), search: z.string().trim().max(120).optional(), customerKey: z.string().max(260).regex(/^(u|e):[^\s]+$/).optional() }),
  analyticsCart: z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), view: z.enum(['overview','carts','products','customers','abandoned']).default('overview'), search: z.string().trim().max(120).optional(), status: z.enum(['ACTIVE','ABANDONED','CONVERTED']).optional(), sort: z.enum(['uniqueCustomers','quantity','activeCarts','abandonedCarts','potentialRevenue','conversionRate']).default('uniqueCustomers'), page: z.coerce.number().int().min(1).max(100000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25) }),
} as const;

export const paramSchemas = {
  id: z.object({ id }),
  orderId: z.object({ orderId: id }),
  cartId: z.object({ cartId: id }),
  expenseId: z.object({ id }),
} as const;

export function validateBody(schema: z.ZodType) {
  return (req: Request, res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Request body is invalid.', issues: parsed.error.issues });
      return;
    }
    req.body = parsed.data;
    next();
  };
}

export function validateQuery(schema: z.ZodType) {
  return (req: Request, res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: 'Query parameters are invalid.', issues: parsed.error.issues });
      return;
    }
    req.query = parsed.data as Request['query'];
    next();
  };
}

export function validateParams(schema: z.ZodType) {
  return (req: Request, res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: 'Path parameters are invalid.', issues: parsed.error.issues });
      return;
    }
    req.params = parsed.data as Request['params'];
    next();
  };
}
