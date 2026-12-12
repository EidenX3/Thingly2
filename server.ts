import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import {
  calculateCartTotals,
  computeTotalStock,
  slugify,
  validateCheckoutInput,
  validateCouponForSubtotal,
} from './src/lib/catalog-utils.ts';
import {
  INITIAL_STORE_SETTINGS,
  SEED_CATEGORIES,
  SEED_COUPONS,
  SEED_ORDERS,
  SEED_PRODUCTS,
  SEED_REVIEWS,
} from './src/lib/seed-data.ts';
import type {
  Address,
  Category,
  CheckoutPayload,
  Coupon,
  CustomerSummary,
  FulfillmentStatus,
  Order,
  OrderItem,
  PaymentStatus,
  Product,
  Review,
  StoreSettings,
  UserProfile,
  UserRole,
} from './src/lib/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

interface StoredUser extends UserProfile {
  passwordHash: string;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  const originalBuf = Buffer.from(originalHex, 'hex');
  if (derivedBuf.length !== originalBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, originalBuf);
}

interface SessionPayload {
  uid: string;
  email: string;
  role: UserRole;
  exp: number;
}

function signToken(payload: SessionPayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.uid || !parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

// In-memory stateful store seeded deterministically
const store = {
  categories: structuredClone(SEED_CATEGORIES) as Category[],
  products: structuredClone(SEED_PRODUCTS) as Product[],
  reviews: structuredClone(SEED_REVIEWS) as Review[],
  coupons: structuredClone(SEED_COUPONS) as Coupon[],
  orders: structuredClone(SEED_ORDERS) as Order[],
  settings: structuredClone(INITIAL_STORE_SETTINGS) as StoreSettings,
  users: new Map<string, StoredUser>(),
  addresses: new Map<string, Address[]>(),
};

function seedUsers() {
  const now = new Date().toISOString();
  const adminUsers: StoredUser[] = [
    {
      uid: 'user-admin-1',
      email: 'admin@thingly.com',
      displayName: 'Thingly Studio Admin',
      role: 'ADMIN',
      passwordHash: hashPassword('Admin123!'),
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: now,
    },
    {
      uid: 'user-customer-1',
      email: 'customer@thingly.com',
      displayName: 'Maya Linwood',
      role: 'CUSTOMER',
      passwordHash: hashPassword('Customer123!'),
      createdAt: '2026-10-12T00:00:00.000Z',
      updatedAt: now,
    },
    {
      uid: 'user-customer-2',
      email: 'devon.brooks@example.com',
      displayName: 'Devon Brooks',
      role: 'CUSTOMER',
      passwordHash: hashPassword('Customer123!'),
      createdAt: '2026-11-04T00:00:00.000Z',
      updatedAt: now,
    },
    {
      uid: 'user-customer-3',
      email: 'sora.takahashi@example.com',
      displayName: 'Sora Takahashi',
      role: 'CUSTOMER',
      passwordHash: hashPassword('Customer123!'),
      createdAt: '2026-11-19T00:00:00.000Z',
      updatedAt: now,
    },
  ];
  for (const u of adminUsers) {
    store.users.set(u.uid, u);
  }
  store.addresses.set('user-customer-1', [
    {
      id: 'addr-1',
      label: 'Studio Loft',
      fullName: 'Maya Linwood',
      phone: '206-555-0148',
      line1: '1420 Pinewood Terrace',
      line2: 'Suite 302',
      city: 'Seattle',
      state: 'WA',
      postalCode: '98101',
      country: 'United States',
      isDefault: true,
      createdAt: '2026-10-12T00:00:00.000Z',
    },
  ]);
}
seedUsers();

function toPublicUser(user: StoredUser): UserProfile {
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

interface AuthedRequest extends Request {
  authUser?: StoredUser;
}

function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const token = header.slice('Bearer '.length).trim();
    const verified = verifyToken(token);
    if (verified) {
      const user = store.users.get(verified.uid);
      if (user) req.authUser = user;
    }
  }
  next();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  optionalAuth(req, res, () => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    next();
  });
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  requireAuth(req, res, () => {
    if (req.authUser?.role !== 'ADMIN') {
      res.status(403).json({ error: 'Administrator permissions required.' });
      return;
    }
    next();
  });
}

function recomputeProductRatings(productId: string) {
  const approved = store.reviews.filter((r) => r.productId === productId && r.status === 'approved');
  const product = store.products.find((p) => p.id === productId);
  if (!product) return;
  if (approved.length === 0) {
    product.reviewCount = 0;
    return;
  }
  const avg = approved.reduce((sum, r) => sum + r.rating, 0) / approved.length;
  product.rating = Math.round(avg * 10) / 10;
  product.reviewCount = approved.length;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Health
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Auth routes
  app.post('/api/auth/login', (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const found = Array.from(store.users.values()).find((u) => u.email.toLowerCase() === email);
    if (!found || !verifyPassword(password, found.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const token = signToken({
      uid: found.uid,
      email: found.email,
      role: found.role,
      exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
    });
    res.json({ token, user: toPublicUser(found) });
  });

  app.post('/api/auth/firebase', async (req, res) => {
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
    if (!idToken) {
      res.status(400).json({ error: 'Firebase ID token is required.' });
      return;
    }
    let firebaseApiKey = '';
    try {
      const cfg = JSON.parse(
        fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8'),
      ) as { apiKey?: string };
      firebaseApiKey = cfg.apiKey || '';
    } catch {
      firebaseApiKey = '';
    }
    if (!firebaseApiKey) {
      res.status(500).json({ error: 'Firebase configuration missing on server.' });
      return;
    }

    try {
      const lookupRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        },
      );
      if (!lookupRes.ok) {
        res.status(401).json({ error: 'Invalid Firebase session token.' });
        return;
      }
      const lookupData = (await lookupRes.json()) as {
        users?: { localId?: string; email?: string; displayName?: string; emailVerified?: boolean }[];
      };
      const fbRecord = lookupData.users?.[0];
      if (!fbRecord?.localId || !fbRecord.email) {
        res.status(401).json({ error: 'Unable to verify Firebase user.' });
        return;
      }

      const now = new Date().toISOString();
      const email = fbRecord.email.trim();
      const isOwnerAdmin = email.toLowerCase() === 'rashidfahim33@gmail.com';
      const existing = store.users.get(fbRecord.localId);
      const displayName =
        existing?.displayName ||
        (fbRecord.displayName || email.split('@')[0] || 'Customer').trim().slice(0, 100);

      const storedUser: StoredUser = existing
        ? {
            ...existing,
            email,
            role: isOwnerAdmin ? 'ADMIN' : existing.role,
            updatedAt: now,
          }
        : {
            uid: fbRecord.localId,
            email,
            displayName,
            role: isOwnerAdmin ? 'ADMIN' : 'CUSTOMER',
            passwordHash: hashPassword(crypto.randomBytes(16).toString('hex')),
            createdAt: now,
            updatedAt: now,
          };
      store.users.set(storedUser.uid, storedUser);

      const token = signToken({
        uid: storedUser.uid,
        email: storedUser.email,
        role: storedUser.role,
        exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
      });
      res.json({ token, user: toPublicUser(storedUser) });
    } catch {
      res.status(502).json({ error: 'Failed to verify Firebase authentication.' });
    }
  });

  app.post('/api/auth/register', (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const displayName = String(req.body?.displayName ?? '').trim();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }
    if (displayName.length < 2 || displayName.length > 80) {
      res.status(400).json({ error: 'Display name must be between 2 and 80 characters.' });
      return;
    }
    const exists = Array.from(store.users.values()).some((u) => u.email.toLowerCase() === email);
    if (exists) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const now = new Date().toISOString();
    const uid = `user-${crypto.randomUUID().slice(0, 8)}`;
    const created: StoredUser = {
      uid,
      email,
      displayName,
      role: 'CUSTOMER',
      passwordHash: hashPassword(password),
      createdAt: now,
      updatedAt: now,
    };
    store.users.set(uid, created);
    const token = signToken({
      uid: created.uid,
      email: created.email,
      role: created.role,
      exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
    });
    res.status(201).json({ token, user: toPublicUser(created) });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: toPublicUser(req.authUser!) });
  });

  // Public Storefront Read
  app.get('/api/storefront', (_req, res) => {
    const activeProducts = store.products.filter((p) => p.status === 'active');
    const approvedReviews = store.reviews.filter((r) => r.status === 'approved');
    res.json({
      categories: [...store.categories].sort((a, b) => a.sortOrder - b.sortOrder),
      products: activeProducts,
      reviews: approvedReviews,
      settings: store.settings,
    });
  });

  // Validate Single Promo Code
  app.post('/api/coupons/validate', (req, res) => {
    const code = String(req.body?.code ?? '').trim().toUpperCase();
    const subtotal = Number(req.body?.subtotal ?? 0);
    if (!code) {
      res.status(400).json({ error: 'Enter a promo code.' });
      return;
    }
    const coupon = store.coupons.find((c) => c.code.toUpperCase() === code);
    const result = validateCouponForSubtotal(coupon, subtotal);
    if (!result.valid) {
      res.status(400).json({ error: result.error || 'Invalid promo code.' });
      return;
    }
    res.json({ coupon, discountAmount: result.discountAmount });
  });

  // Checkout & Order Creation (supports Online Payment + COD)
  app.post('/api/checkout', optionalAuth, (req: AuthedRequest, res) => {
    const payload = req.body as CheckoutPayload;
    if (payload.paymentMethod !== 'ONLINE' && payload.paymentMethod !== 'COD') {
      res.status(400).json({ error: 'Select a valid payment method (Online Payment or Cash on Delivery).' });
      return;
    }
    const errors = validateCheckoutInput(payload);
    if (Object.keys(errors).length > 0) {
      res.status(400).json({ error: 'Please correct the highlighted checkout fields.', fieldErrors: errors });
      return;
    }

    const orderItems: OrderItem[] = [];
    for (const cartItem of payload.items) {
      const product = store.products.find((p) => p.id === cartItem.productId && p.status === 'active');
      if (!product) {
        res.status(400).json({ error: 'One or more products in your bag are unavailable.' });
        return;
      }
      const variant = cartItem.variantId
        ? product.variants.find((v) => v.id === cartItem.variantId)
        : product.variants[0];
      const availableStock = variant ? variant.stock : product.stock;
      if (cartItem.quantity < 1 || cartItem.quantity > availableStock) {
        res.status(400).json({ error: `Insufficient stock for ${product.title}.` });
        return;
      }
      orderItems.push({
        productId: product.id,
        variantId: variant?.id,
        variantName: variant?.name,
        title: product.title,
        sku: variant?.sku ?? product.sku,
        price: variant ? variant.price : product.basePrice,
        quantity: cartItem.quantity,
        image: product.images[0] || '',
      });
    }

    const couponCode = payload.couponCode?.trim().toUpperCase();
    const matchedCoupon = couponCode
      ? store.coupons.find((c) => c.code.toUpperCase() === couponCode)
      : null;

    const totals = calculateCartTotals(
      payload.items,
      store.products,
      store.settings,
      payload.shippingMethod,
      matchedCoupon,
    );

    if (matchedCoupon && totals.couponError) {
      res.status(400).json({ error: totals.couponError });
      return;
    }

    // Deduct stock and increment salesCount
    const now = new Date().toISOString();
    for (const item of orderItems) {
      const product = store.products.find((p) => p.id === item.productId);
      if (product) {
        product.salesCount += item.quantity;
        if (item.variantId && product.variants.length > 0) {
          const variant = product.variants.find((v) => v.id === item.variantId);
          if (variant) variant.stock = Math.max(0, variant.stock - item.quantity);
          product.stock = computeTotalStock(product.stock, product.variants);
        } else {
          product.stock = Math.max(0, product.stock - item.quantity);
        }
        product.updatedAt = now;
      }
    }
    if (matchedCoupon && totals.discountAmount > 0) {
      matchedCoupon.usedCount += 1;
    }

    const orderNumber = `TH-${1045 + store.orders.length}`;
    const orderId = `ord-${crypto.randomUUID().slice(0, 8)}`;

    const createdOrder: Order = {
      id: orderId,
      orderNumber,
      userId: req.authUser?.uid ?? `guest-${crypto.randomUUID().slice(0, 8)}`,
      customerEmail: payload.customerEmail.trim(),
      customerName: payload.customerName.trim(),
      shippingAddress: {
        fullName: payload.shippingAddress.fullName.trim(),
        phone: payload.shippingAddress.phone.trim(),
        line1: payload.shippingAddress.line1.trim(),
        line2: payload.shippingAddress.line2?.trim() || undefined,
        city: payload.shippingAddress.city.trim(),
        state: payload.shippingAddress.state.trim(),
        postalCode: payload.shippingAddress.postalCode.trim(),
        country: payload.shippingAddress.country.trim(),
      },
      shippingMethod: payload.shippingMethod,
      paymentMethod: payload.paymentMethod,
      paymentStatus: payload.paymentMethod === 'ONLINE' ? 'PAID' : 'PENDING',
      fulfillmentStatus: 'PENDING',
      couponCode: matchedCoupon && totals.discountAmount > 0 ? matchedCoupon.code : undefined,
      subtotal: totals.subtotal,
      discountAmount: totals.discountAmount,
      shippingAmount: totals.shippingAmount,
      taxAmount: totals.taxAmount,
      total: totals.total,
      refundedAmount: 0,
      items: orderItems,
      createdAt: now,
      updatedAt: now,
    };

    store.orders.unshift(createdOrder);
    res.status(201).json({ order: createdOrder });
  });

  // Order lookup
  app.get('/api/orders/lookup', optionalAuth, (req: AuthedRequest, res) => {
    const orderNumber = String(req.query.orderNumber ?? '').trim().toUpperCase();
    const email = String(req.query.email ?? '').trim().toLowerCase();
    const found = store.orders.find((o) => o.orderNumber.toUpperCase() === orderNumber);
    if (!found) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const isOwnerOrAdmin =
      req.authUser && (req.authUser.role === 'ADMIN' || req.authUser.uid === found.userId);
    if (!isOwnerOrAdmin && found.customerEmail.toLowerCase() !== email) {
      res.status(403).json({ error: 'Email verification required to inspect this order.' });
      return;
    }
    res.json({ order: found });
  });

  // Customer Account Routes
  app.get('/api/account/orders', requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const orders = store.orders.filter(
      (o) => o.userId === user.uid || o.customerEmail.toLowerCase() === user.email.toLowerCase(),
    );
    res.json({ orders });
  });

  app.get('/api/account/addresses', requireAuth, (req: AuthedRequest, res) => {
    const list = store.addresses.get(req.authUser!.uid) ?? [];
    res.json({ addresses: list });
  });

  app.post('/api/account/addresses', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.authUser!.uid;
    const body = req.body as Partial<Address>;
    if (!body.fullName || !body.line1 || !body.city || !body.state || !body.postalCode || !body.country || !body.phone) {
      res.status(400).json({ error: 'All required shipping address fields must be provided.' });
      return;
    }
    const current = store.addresses.get(uid) ?? [];
    const addr: Address = {
      id: `addr-${crypto.randomUUID().slice(0, 8)}`,
      label: String(body.label || 'Home').slice(0, 40),
      fullName: String(body.fullName).slice(0, 100),
      phone: String(body.phone).slice(0, 30),
      line1: String(body.line1).slice(0, 200),
      line2: body.line2 ? String(body.line2).slice(0, 200) : undefined,
      city: String(body.city).slice(0, 80),
      state: String(body.state).slice(0, 80),
      postalCode: String(body.postalCode).slice(0, 24),
      country: String(body.country).slice(0, 80),
      isDefault: Boolean(body.isDefault) || current.length === 0,
      createdAt: new Date().toISOString(),
    };
    const next = addr.isDefault
      ? [...current.map((a) => ({ ...a, isDefault: false })), addr]
      : [...current, addr];
    store.addresses.set(uid, next);
    res.status(201).json({ address: addr, addresses: next });
  });

  app.delete('/api/account/addresses/:id', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.authUser!.uid;
    const current = store.addresses.get(uid) ?? [];
    const next = current.filter((a) => a.id !== req.params.id);
    store.addresses.set(uid, next);
    res.json({ addresses: next });
  });

  app.put('/api/account/profile', requireAuth, (req: AuthedRequest, res) => {
    const displayName = String(req.body?.displayName ?? '').trim();
    if (displayName.length < 2 || displayName.length > 80) {
      res.status(400).json({ error: 'Display name must be 2 to 80 characters.' });
      return;
    }
    req.authUser!.displayName = displayName;
    req.authUser!.updatedAt = new Date().toISOString();
    res.json({ user: toPublicUser(req.authUser!) });
  });

  // Reviews submission
  app.post('/api/reviews', optionalAuth, (req: AuthedRequest, res) => {
    const productId = String(req.body?.productId ?? '');
    const authorName = String(req.body?.authorName ?? req.authUser?.displayName ?? '').trim();
    const rating = Number(req.body?.rating ?? 0);
    const comment = String(req.body?.comment ?? '').trim();
    const photoUrl = req.body?.photoUrl ? String(req.body.photoUrl).trim() : undefined;

    const product = store.products.find((p) => p.id === productId);
    if (!product) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    if (!authorName || comment.length < 4 || rating < 1 || rating > 5) {
      res.status(400).json({ error: 'Provide your name, a 1-5 rating, and review details.' });
      return;
    }
    if (photoUrl && !/^https?:\/\//i.test(photoUrl) && !photoUrl.startsWith('/src/assets/')) {
      res.status(400).json({ error: 'Photo URL must be a valid HTTP/HTTPS link.' });
      return;
    }

    const userOrders = req.authUser
      ? store.orders.filter(
          (o) =>
            o.userId === req.authUser!.uid &&
            o.items.some((item) => item.productId === productId),
        )
      : [];

    const review: Review = {
      id: `rev-${crypto.randomUUID().slice(0, 8)}`,
      productId,
      userId: req.authUser?.uid ?? 'guest',
      authorName: authorName.slice(0, 80),
      rating,
      comment: comment.slice(0, 1500),
      photoUrl,
      verifiedPurchase: userOrders.length > 0,
      status: 'approved', // Immediately visible in storefront and manageable in Admin Review Moderation
      createdAt: new Date().toISOString(),
    };
    store.reviews.unshift(review);
    recomputeProductRatings(productId);
    res.status(201).json({ review });
  });

  // Admin Overview & Management
  app.get('/api/admin/overview', requireAdmin, (_req, res) => {
    const customerMap = new Map<string, CustomerSummary>();
    for (const u of store.users.values()) {
      if (u.role === 'CUSTOMER') {
        customerMap.set(u.email.toLowerCase(), {
          uid: u.uid,
          email: u.email,
          displayName: u.displayName,
          totalOrders: 0,
          lifetimeSpend: 0,
          joinedAt: u.createdAt,
        });
      }
    }
    for (const order of store.orders) {
      const key = order.customerEmail.toLowerCase();
      const existing = customerMap.get(key) ?? {
        uid: order.userId,
        email: order.customerEmail,
        displayName: order.customerName,
        totalOrders: 0,
        lifetimeSpend: 0,
        joinedAt: order.createdAt,
      };
      existing.totalOrders += 1;
      if (order.fulfillmentStatus !== 'CANCELLED') {
        existing.lifetimeSpend = Math.round((existing.lifetimeSpend + order.total - order.refundedAmount) * 100) / 100;
      }
      customerMap.set(key, existing);
    }

    res.json({
      products: store.products,
      categories: [...store.categories].sort((a, b) => a.sortOrder - b.sortOrder),
      orders: store.orders,
      customers: Array.from(customerMap.values()),
      coupons: store.coupons,
      reviews: store.reviews,
      settings: store.settings,
    });
  });

  // Admin Product CRUD
  app.post('/api/admin/products', requireAdmin, (req, res) => {
    const body = req.body as Partial<Product>;
    if (!body.title || !body.categoryId || body.basePrice === undefined || !body.sku) {
      res.status(400).json({ error: 'Title, category, base price, and SKU are required.' });
      return;
    }
    const now = new Date().toISOString();
    const id = `prod-${crypto.randomUUID().slice(0, 8)}`;
    const variants = Array.isArray(body.variants)
      ? body.variants.map((v) => ({
          ...v,
          price: Math.max(0, Number(v.price ?? body.basePrice)),
          stock: Math.max(0, Math.floor(Number(v.stock ?? 0))),
        }))
      : [];
    const totalStock = computeTotalStock(Math.max(0, Math.floor(Number(body.stock ?? 0))), variants);
    const product: Product = {
      id,
      title: String(body.title).trim(),
      slug: body.slug ? slugify(body.slug) : slugify(body.title),
      description: String(body.description || '').trim(),
      specs: Array.isArray(body.specs) ? body.specs : [],
      dimensions: String(body.dimensions || 'Standard Studio Size'),
      categoryId: String(body.categoryId),
      tags: Array.isArray(body.tags) ? body.tags : [],
      basePrice: Number(body.basePrice),
      compareAtPrice: body.compareAtPrice ? Number(body.compareAtPrice) : undefined,
      costPerItem: Number(body.costPerItem ?? 0),
      sku: String(body.sku).trim(),
      stock: totalStock,
      images: Array.isArray(body.images) && body.images.length > 0 ? body.images : ['svg:moon-lamp'],
      variants,
      status: body.status === 'draft' ? 'draft' : 'active',
      rating: 5.0,
      reviewCount: 0,
      salesCount: 0,
      badge: body.badge || undefined,
      createdAt: now,
      updatedAt: now,
    };
    store.products.unshift(product);
    res.status(201).json({ product });
  });

  app.put('/api/admin/products/:id', requireAdmin, (req, res) => {
    const idx = store.products.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    const current = store.products[idx];
    const body = req.body as Partial<Product>;
    const nextVariants = Array.isArray(body.variants)
      ? body.variants.map((v) => ({
          ...v,
          price: Math.max(0, Number(v.price ?? current.basePrice)),
          stock: Math.max(0, Math.floor(Number(v.stock ?? 0))),
        }))
      : current.variants;
    const rawStock = body.stock !== undefined ? Math.max(0, Math.floor(Number(body.stock))) : current.stock;
    const nextStock = computeTotalStock(rawStock, nextVariants);
    const updated: Product = {
      ...current,
      ...body,
      id: current.id,
      slug: body.slug ? slugify(body.slug) : current.slug,
      variants: nextVariants,
      stock: nextStock,
      updatedAt: new Date().toISOString(),
    };
    store.products[idx] = updated;
    res.json({ product: updated });
  });

  app.patch('/api/admin/products/:id/stock', requireAdmin, (req, res) => {
    const idx = store.products.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    const product = store.products[idx];
    const variantId = req.body?.variantId ? String(req.body.variantId) : undefined;
    const stockVal = Math.max(0, Math.floor(Number(req.body?.stock)));
    if (Number.isNaN(stockVal)) {
      res.status(400).json({ error: 'Provide a valid non-negative stock quantity.' });
      return;
    }
    if (variantId && product.variants.length > 0) {
      const variant = product.variants.find((v) => v.id === variantId);
      if (!variant) {
        res.status(404).json({ error: 'Variant not found.' });
        return;
      }
      variant.stock = stockVal;
      product.stock = computeTotalStock(product.stock, product.variants);
    } else if (product.variants.length > 0) {
      // Adjust primary variant or distribute delta if direct stock is set on a variant product
      const delta = stockVal - product.stock;
      product.variants[0].stock = Math.max(0, product.variants[0].stock + delta);
      product.stock = computeTotalStock(product.stock, product.variants);
    } else {
      product.stock = stockVal;
    }
    product.updatedAt = new Date().toISOString();
    res.json({ product });
  });

  app.delete('/api/admin/products/:id', requireAdmin, (req, res) => {
    store.products = store.products.filter((p) => p.id !== req.params.id);
    res.json({ deleted: true });
  });

  app.post('/api/admin/products/bulk', requireAdmin, (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? (req.body.ids as string[]) : [];
    const action = String(req.body?.action ?? '');
    if (ids.length === 0) {
      res.status(400).json({ error: 'Select at least one product.' });
      return;
    }
    if (action === 'delete') {
      store.products = store.products.filter((p) => !ids.includes(p.id));
    } else if (action === 'active' || action === 'draft') {
      const now = new Date().toISOString();
      store.products = store.products.map((p) =>
        ids.includes(p.id) ? { ...p, status: action, updatedAt: now } : p,
      );
    } else {
      res.status(400).json({ error: 'Unsupported bulk action.' });
      return;
    }
    res.json({ products: store.products });
  });

  // Admin Categories CRUD
  app.post('/api/admin/categories', requireAdmin, (req, res) => {
    const body = req.body as Partial<Category>;
    if (!body.name) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const now = new Date().toISOString();
    const cat: Category = {
      id: `cat-${crypto.randomUUID().slice(0, 8)}`,
      name: String(body.name).trim(),
      slug: body.slug ? slugify(body.slug) : slugify(body.name),
      description: String(body.description || ''),
      coverImage: String(body.coverImage || '/src/assets/images/product_sunset_lamp_1797063300076.jpg'),
      seoDescription: String(body.seoDescription || ''),
      featured: Boolean(body.featured ?? true),
      sortOrder: Number(body.sortOrder ?? store.categories.length + 1),
      createdAt: now,
      updatedAt: now,
    };
    store.categories.push(cat);
    res.status(201).json({ category: cat });
  });

  app.put('/api/admin/categories/:id', requireAdmin, (req, res) => {
    const idx = store.categories.findIndex((c) => c.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }
    const current = store.categories[idx];
    const body = req.body as Partial<Category>;
    store.categories[idx] = {
      ...current,
      ...body,
      id: current.id,
      slug: body.slug ? slugify(body.slug) : current.slug,
      updatedAt: new Date().toISOString(),
    };
    res.json({ category: store.categories[idx] });
  });

  app.delete('/api/admin/categories/:id', requireAdmin, (req, res) => {
    store.categories = store.categories.filter((c) => c.id !== req.params.id);
    res.json({ deleted: true });
  });

  // Admin Orders Management
  app.put('/api/admin/orders/:id', requireAdmin, (req, res) => {
    const order = store.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const {
      fulfillmentStatus,
      paymentStatus,
      trackingCarrier,
      trackingNumber,
      refundAmount,
    } = req.body as {
      fulfillmentStatus?: FulfillmentStatus;
      paymentStatus?: PaymentStatus;
      trackingCarrier?: string;
      trackingNumber?: string;
      refundAmount?: number;
    };

    const previousStatus = order.fulfillmentStatus;
    if (fulfillmentStatus && fulfillmentStatus !== previousStatus) {
      // Restore stock when cancelling an active order
      if (fulfillmentStatus === 'CANCELLED' && previousStatus !== 'CANCELLED') {
        for (const item of order.items) {
          const product = store.products.find((p) => p.id === item.productId);
          if (product) {
            product.salesCount = Math.max(0, product.salesCount - item.quantity);
            if (item.variantId && product.variants.length > 0) {
              const variant = product.variants.find((v) => v.id === item.variantId);
              if (variant) variant.stock += item.quantity;
              product.stock = computeTotalStock(product.stock, product.variants);
            } else {
              product.stock += item.quantity;
            }
            product.updatedAt = new Date().toISOString();
          }
        }
      } else if (previousStatus === 'CANCELLED' && fulfillmentStatus !== 'CANCELLED') {
        // Re-deduct stock if un-cancelling
        for (const item of order.items) {
          const product = store.products.find((p) => p.id === item.productId);
          if (product) {
            const avail = item.variantId
              ? (product.variants.find((v) => v.id === item.variantId)?.stock ?? 0)
              : product.stock;
            if (item.quantity > avail) {
              res.status(400).json({ error: `Insufficient stock to reactivate ${item.title}.` });
              return;
            }
          }
        }
        for (const item of order.items) {
          const product = store.products.find((p) => p.id === item.productId);
          if (product) {
            product.salesCount += item.quantity;
            if (item.variantId && product.variants.length > 0) {
              const variant = product.variants.find((v) => v.id === item.variantId);
              if (variant) variant.stock = Math.max(0, variant.stock - item.quantity);
              product.stock = computeTotalStock(product.stock, product.variants);
            } else {
              product.stock = Math.max(0, product.stock - item.quantity);
            }
            product.updatedAt = new Date().toISOString();
          }
        }
      }
      order.fulfillmentStatus = fulfillmentStatus;
      if (fulfillmentStatus === 'DELIVERED' && order.paymentMethod === 'COD' && order.paymentStatus === 'PENDING') {
        order.paymentStatus = 'PAID';
      }
    }

    if (paymentStatus && ['PAID', 'PENDING', 'REFUNDED', 'PARTIAL_REFUND'].includes(paymentStatus)) {
      order.paymentStatus = paymentStatus;
    }
    if (trackingCarrier !== undefined) order.trackingCarrier = trackingCarrier.trim() || undefined;
    if (trackingNumber !== undefined) order.trackingNumber = trackingNumber.trim() || undefined;

    if (typeof refundAmount === 'number' && !Number.isNaN(refundAmount) && refundAmount > 0) {
      const remainingRefundable = Math.max(0, Math.round((order.total - order.refundedAmount) * 100) / 100);
      if (refundAmount > remainingRefundable + 0.001) {
        res.status(400).json({ error: `Refund amount cannot exceed remaining balance (${remainingRefundable.toFixed(2)}).` });
        return;
      }
      const nextRefund = Math.min(order.total, order.refundedAmount + refundAmount);
      order.refundedAmount = Math.round(nextRefund * 100) / 100;
      const nextPayment: PaymentStatus =
        order.refundedAmount >= order.total ? 'REFUNDED' : 'PARTIAL_REFUND';
      order.paymentStatus = nextPayment;
    }
    order.updatedAt = new Date().toISOString();
    res.json({ order });
  });

  // Admin Coupons CRUD
  app.post('/api/admin/coupons', requireAdmin, (req, res) => {
    const body = req.body as Partial<Coupon>;
    const code = String(body.code || '').trim().toUpperCase();
    if (!code || body.value === undefined) {
      res.status(400).json({ error: 'Promo code and discount value are required.' });
      return;
    }
    const coupon: Coupon = {
      id: `coup-${crypto.randomUUID().slice(0, 8)}`,
      code,
      type: body.type === 'FIXED' ? 'FIXED' : 'PERCENT',
      value: Number(body.value),
      minOrderValue: Number(body.minOrderValue ?? 0),
      usageLimit: Number(body.usageLimit ?? 100),
      usedCount: 0,
      expiresAt: body.expiresAt || undefined,
      active: Boolean(body.active ?? true),
      createdAt: new Date().toISOString(),
    };
    store.coupons.unshift(coupon);
    res.status(201).json({ coupon });
  });

  app.put('/api/admin/coupons/:id', requireAdmin, (req, res) => {
    const idx = store.coupons.findIndex((c) => c.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Coupon not found.' });
      return;
    }
    store.coupons[idx] = { ...store.coupons[idx], ...req.body, id: store.coupons[idx].id };
    res.json({ coupon: store.coupons[idx] });
  });

  app.delete('/api/admin/coupons/:id', requireAdmin, (req, res) => {
    store.coupons = store.coupons.filter((c) => c.id !== req.params.id);
    res.json({ deleted: true });
  });

  // Admin Reviews Moderation
  app.put('/api/admin/reviews/:id', requireAdmin, (req, res) => {
    const review = store.reviews.find((r) => r.id === req.params.id);
    if (!review) {
      res.status(404).json({ error: 'Review not found.' });
      return;
    }
    if (req.body?.status && ['pending', 'approved', 'hidden'].includes(req.body.status)) {
      review.status = req.body.status;
      recomputeProductRatings(review.productId);
    }
    res.json({ review });
  });

  app.delete('/api/admin/reviews/:id', requireAdmin, (req, res) => {
    const target = store.reviews.find((r) => r.id === req.params.id);
    store.reviews = store.reviews.filter((r) => r.id !== req.params.id);
    if (target) recomputeProductRatings(target.productId);
    res.json({ deleted: true });
  });

  // Admin Settings
  app.put('/api/admin/settings', requireAdmin, (req, res) => {
    const body = req.body as Partial<StoreSettings>;
    store.settings = {
      ...store.settings,
      ...body,
      shippingRate: Number(body.shippingRate ?? store.settings.shippingRate),
      freeShippingThreshold: Number(body.freeShippingThreshold ?? store.settings.freeShippingThreshold),
      taxRate: Number(body.taxRate ?? store.settings.taxRate),
      updatedAt: new Date().toISOString(),
    };
    res.json({ settings: store.settings });
  });

  // Vite / Static Asset Mounting
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output missing.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Thingly server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Thingly server:', err);
  process.exit(1);
});
