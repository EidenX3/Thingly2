import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import {
  FIXED_CHECKOUT_COUNTRY,
  calculateCartTotals,
  computeTotalStock,
  findOrdersByPhone,
  getVariantImageSource,
  hasPurchasedProduct,
  isSafeProductImageSource,
  isSafeReviewImageSource,
  isSafeReviewVideoSource,
  isSafeUploadedImageDataUrl,
  normalizePhoneNumber,
  normalizeStoreSettings,
  normalizeTagRules,
  phoneNumbersMatch,
  resolveProductBadge,
  sanitizeUploadStem,
  slugify,
  syncProductBadgesWithTagRules,
  validateCheckoutInput,
  validateCouponForSubtotal,
  verifyOrderTrackingOtp,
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
  ReviewMediaItem,
  StoreSettings,
  TagRulesSettings,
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
      phone: '01711000148',
      role: 'CUSTOMER',
      passwordHash: hashPassword('Customer123!'),
      createdAt: '2026-10-12T00:00:00.000Z',
      updatedAt: now,
    },
    {
      uid: 'user-customer-2',
      email: 'devon.brooks@example.com',
      displayName: 'Devon Brooks',
      phone: '01819000188',
      role: 'CUSTOMER',
      passwordHash: hashPassword('Customer123!'),
      createdAt: '2026-11-04T00:00:00.000Z',
      updatedAt: now,
    },
    {
      uid: 'user-customer-3',
      email: 'sora.takahashi@example.com',
      displayName: 'Sora Takahashi',
      phone: '01912000133',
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
      phone: '01711000148',
      line1: 'House 14, Road 6, Dhanmondi',
      line2: 'Apt 3B',
      city: 'Dhaka',
      state: 'Dhaka',
      postalCode: '1205',
      country: FIXED_CHECKOUT_COUNTRY,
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
    phone: user.phone,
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

function applyTagRulesToStore() {
  store.products = syncProductBadgesWithTagRules(store.products, store.settings);
}

applyTagRulesToStore();

function parseSafeReviewMedia(
  rawMedia: unknown[],
  rawPhotos: unknown[],
): { error?: string; media: ReviewMediaItem[]; photos: string[] } {
  const safeMedia: ReviewMediaItem[] = [];
  const safePhotos: string[] = [];

  if (rawMedia.length > 0) {
    if (rawMedia.length > 4) {
      return { error: 'You can attach up to 4 pictures or videos per review.', media: [], photos: [] };
    }
    for (let i = 0; i < rawMedia.length; i++) {
      const entry = rawMedia[i] as { id?: unknown; type?: unknown; url?: unknown };
      const url = typeof entry?.url === 'string' ? entry.url.trim() : '';
      const type = entry?.type === 'video' ? 'video' : 'image';
      if (type === 'video') {
        if (!isSafeReviewVideoSource(url)) {
          return { error: 'Uploaded video must be a valid MP4, WebM, or MOV file.', media: [], photos: [] };
        }
        safeMedia.push({
          id: typeof entry?.id === 'string' && entry.id ? entry.id : `vid-${Date.now()}-${i}`,
          type: 'video',
          url,
        });
      } else {
        if (!isSafeReviewImageSource(url)) {
          return {
            error: 'Uploaded pictures must be valid PNG, JPG, GIF, or WebP images.',
            media: [],
            photos: [],
          };
        }
        safeMedia.push({
          id: typeof entry?.id === 'string' && entry.id ? entry.id : `img-${Date.now()}-${i}`,
          type: 'image',
          url,
        });
        safePhotos.push(url);
      }
    }
  } else if (rawPhotos.length > 0) {
    if (rawPhotos.length > 3) {
      return { error: 'You can attach up to 3 pictures per review.', media: [], photos: [] };
    }
    for (let i = 0; i < rawPhotos.length; i++) {
      const str = typeof rawPhotos[i] === 'string' ? (rawPhotos[i] as string).trim() : '';
      if (!isSafeUploadedImageDataUrl(str) && !isSafeReviewImageSource(str)) {
        return {
          error: 'Uploaded pictures must be valid PNG, JPG, GIF, or WebP images under 2MB.',
          media: [],
          photos: [],
        };
      }
      safePhotos.push(str);
      safeMedia.push({ id: `img-${Date.now()}-${i}`, type: 'image', url: str });
    }
  }

  return { media: safeMedia, photos: safePhotos };
}

function detectSafeMediaExtension(
  mimeType: string,
  buffer: Buffer,
): { ext: string; type: 'image' | 'video'; contentType: string } | null {
  const mime = mimeType.toLowerCase();
  if (buffer.length < 4) return null;

  if (mime === 'image/png' && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return { ext: 'png', type: 'image', contentType: 'image/png' };
  }
  if ((mime === 'image/jpeg' || mime === 'image/jpg') && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', type: 'image', contentType: 'image/jpeg' };
  }
  if (mime === 'image/gif' && buffer.subarray(0, 3).toString('ascii') === 'GIF') {
    return { ext: 'gif', type: 'image', contentType: 'image/gif' };
  }
  if (
    mime === 'image/webp' &&
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', type: 'image', contentType: 'image/webp' };
  }
  if (mime === 'video/webm' && buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return { ext: 'webm', type: 'video', contentType: 'video/webm' };
  }
  if (mime === 'video/ogg' && buffer.subarray(0, 4).toString('ascii') === 'OggS') {
    return { ext: 'ogg', type: 'video', contentType: 'video/ogg' };
  }
  if (
    (mime === 'video/mp4' || mime === 'video/quicktime') &&
    buffer.length >= 12 &&
    buffer.subarray(4, 8).toString('ascii') === 'ftyp'
  ) {
    const ext = mime === 'video/quicktime' ? 'mov' : 'mp4';
    return { ext, type: 'video', contentType: mime === 'video/quicktime' ? 'video/quicktime' : 'video/mp4' };
  }
  return null;
}

const UPLOAD_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.ogg': 'video/ogg',
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  const uploadsDir = path.resolve(__dirname, 'uploads', 'reviews');
  fs.mkdirSync(uploadsDir, { recursive: true });
  const productUploadsDir = path.resolve(__dirname, 'uploads', 'products');
  fs.mkdirSync(productUploadsDir, { recursive: true });

  // Serve validated review uploads with nosniff and range support
  app.get('/uploads/reviews/:filename', (req, res) => {
    const rawName = path.basename(String(req.params.filename || ''));
    if (!/^[a-f0-9-]+\.(png|jpe?g|webp|gif|mp4|webm|mov|ogg)$/i.test(rawName)) {
      res.status(404).end();
      return;
    }
    const resolved = path.resolve(uploadsDir, rawName);
    if (!resolved.startsWith(uploadsDir + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).end();
      return;
    }
    const ext = path.extname(rawName).toLowerCase();
    const contentType = UPLOAD_MIME_BY_EXT[ext] || 'application/octet-stream';
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(resolved);
  });

  // Serve validated product uploads with nosniff
  app.get('/uploads/products/:filename', (req, res) => {
    const rawName = path.basename(String(req.params.filename || ''));
    if (!/^[A-Za-z0-9._-]+\.(png|jpe?g|webp|gif)$/i.test(rawName)) {
      res.status(404).end();
      return;
    }
    const resolved = path.resolve(productUploadsDir, rawName);
    if (!resolved.startsWith(productUploadsDir + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).end();
      return;
    }
    const ext = path.extname(rawName).toLowerCase();
    const contentType = UPLOAD_MIME_BY_EXT[ext] || 'application/octet-stream';
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(resolved);
  });

  // Upload authenticated product image (admin only, preserves sanitized filename)
  app.post('/api/admin/uploads/product-media', requireAdmin, (req, res) => {
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';
    const match = /^data:([a-zA-Z0-9/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!match) {
      res.status(400).json({ error: 'Invalid image payload.' });
      return;
    }
    const mimeType = (req.body?.mimeType ? String(req.body.mimeType) : match[1]).toLowerCase();
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length > 4 * 1024 * 1024) {
      res.status(400).json({ error: 'Product image must be 4MB or smaller.' });
      return;
    }
    const detected = detectSafeMediaExtension(mimeType, buffer);
    if (!detected || detected.type !== 'image') {
      res.status(400).json({ error: 'Unsupported file. Upload PNG, JPG, WebP, or GIF.' });
      return;
    }

    const stem = sanitizeUploadStem(String(req.body?.fileName || 'product-image'));
    let filename = `${stem}.${detected.ext}`;
    let dest = path.resolve(productUploadsDir, filename);
    if (fs.existsSync(dest)) {
      filename = `${stem}-${crypto.randomUUID().slice(0, 4)}.${detected.ext}`;
      dest = path.resolve(productUploadsDir, filename);
    }
    if (!dest.startsWith(productUploadsDir + path.sep)) {
      res.status(400).json({ error: 'Invalid upload destination.' });
      return;
    }
    fs.writeFileSync(dest, buffer);
    res.status(201).json({ url: `/uploads/products/${filename}`, fileName: filename });
  });

  // Rename an uploaded product image safely on disk (admin only)
  app.post('/api/admin/media/rename', requireAdmin, (req, res) => {
    const currentUrl = typeof req.body?.currentUrl === 'string' ? req.body.currentUrl.trim() : '';
    const newNameRaw = typeof req.body?.newName === 'string' ? req.body.newName.trim() : '';
    if (!currentUrl.startsWith('/uploads/products/')) {
      res.status(400).json({ error: 'Only uploaded product files can be renamed on disk.' });
      return;
    }
    const currentBasename = path.basename(currentUrl.slice('/uploads/products/'.length));
    if (!/^[A-Za-z0-9._-]+\.(png|jpe?g|webp|gif)$/i.test(currentBasename)) {
      res.status(400).json({ error: 'Invalid media filename.' });
      return;
    }
    const srcResolved = path.resolve(productUploadsDir, currentBasename);
    if (!srcResolved.startsWith(productUploadsDir + path.sep) || !fs.existsSync(srcResolved)) {
      res.status(404).json({ error: 'Uploaded image file not found.' });
      return;
    }
    if (!newNameRaw) {
      res.status(400).json({ error: 'Enter a new filename.' });
      return;
    }
    const ext = path.extname(currentBasename).toLowerCase();
    const stem = sanitizeUploadStem(newNameRaw);
    let finalFilename = `${stem}${ext}`;
    let destResolved = path.resolve(productUploadsDir, finalFilename);

    if (destResolved !== srcResolved && fs.existsSync(destResolved)) {
      finalFilename = `${stem}-${crypto.randomUUID().slice(0, 4)}${ext}`;
      destResolved = path.resolve(productUploadsDir, finalFilename);
    }
    if (!destResolved.startsWith(productUploadsDir + path.sep)) {
      res.status(400).json({ error: 'Invalid target filename.' });
      return;
    }

    if (destResolved !== srcResolved) {
      fs.renameSync(srcResolved, destResolved);
    }
    const newUrl = `/uploads/products/${finalFilename}`;

    // Keep any saved store.products references synchronized
    for (const prod of store.products) {
      let touched = false;
      if (prod.images.includes(currentUrl)) {
        prod.images = prod.images.map((u) => (u === currentUrl ? newUrl : u));
        touched = true;
      }
      if (prod.imageNames && prod.imageNames[currentUrl]) {
        const label = prod.imageNames[currentUrl];
        delete prod.imageNames[currentUrl];
        prod.imageNames[newUrl] = label;
        touched = true;
      }
      for (const v of prod.variants) {
        if (v.imageUrl === currentUrl) {
          v.imageUrl = newUrl;
          touched = true;
        }
      }
      if (touched) prod.updatedAt = new Date().toISOString();
    }

    res.json({ oldUrl: currentUrl, newUrl, fileName: finalFilename });
  });

  // Upload authenticated image or video review media
  app.post('/api/uploads/review-media', requireAuth, (req, res) => {
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';
    const match = /^data:([a-zA-Z0-9/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!match) {
      res.status(400).json({ error: 'Invalid media payload.' });
      return;
    }
    const mimeType = (req.body?.mimeType ? String(req.body.mimeType) : match[1]).toLowerCase();
    const buffer = Buffer.from(match[2], 'base64');

    const isVideoMime = mimeType.startsWith('video/');
    const maxBytes = isVideoMime ? 8 * 1024 * 1024 : 3 * 1024 * 1024;
    if (buffer.length > maxBytes) {
      res.status(400).json({
        error: isVideoMime ? 'Video must be 8MB or smaller.' : 'Image must be 3MB or smaller.',
      });
      return;
    }

    const detected = detectSafeMediaExtension(mimeType, buffer);
    if (!detected) {
      res.status(400).json({
        error: 'Unsupported or corrupted file. Upload PNG, JPG, WebP, GIF pictures or MP4/WebM/MOV videos.',
      });
      return;
    }

    const id = crypto.randomUUID();
    const filename = `${id}.${detected.ext}`;
    const dest = path.resolve(uploadsDir, filename);
    if (!dest.startsWith(uploadsDir + path.sep)) {
      res.status(400).json({ error: 'Invalid upload destination.' });
      return;
    }
    fs.writeFileSync(dest, buffer);

    const media: ReviewMediaItem = {
      id: `med-${id.slice(0, 8)}`,
      type: detected.type,
      url: `/uploads/reviews/${filename}`,
    };
    res.status(201).json({ media });
  });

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

  app.post('/api/auth/check-registration', (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const phone = String(req.body?.phone ?? '').trim();

    const emailRegistered = Boolean(
      email &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
        Array.from(store.users.values()).some((u) => u.email.toLowerCase() === email),
    );
    const phoneRegistered = Boolean(
      normalizePhoneNumber(phone).length >= 6 &&
        Array.from(store.users.values()).some((u) => phoneNumbersMatch(u.phone, phone)),
    );

    res.json({ emailRegistered, phoneRegistered });
  });

  app.post('/api/auth/register', (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const displayName = String(req.body?.displayName ?? '').trim();
    const rawPhone = String(req.body?.phone ?? '').trim().slice(0, 30);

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
      phone: normalizePhoneNumber(rawPhone).length >= 6 ? rawPhone : undefined,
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

  // Checkout & Order Creation (supports Online Payment via bKash Send Money + COD)
  app.post('/api/checkout', optionalAuth, (req: AuthedRequest, res) => {
    const rawPayload = req.body as CheckoutPayload;
    if (rawPayload.paymentMethod !== 'ONLINE' && rawPayload.paymentMethod !== 'COD') {
      res.status(400).json({ error: 'Select a valid payment method (Online Payment or Cash on Delivery).' });
      return;
    }
    const payload: CheckoutPayload = {
      ...rawPayload,
      shippingMethod: 'STANDARD',
      shippingAddress: {
        ...rawPayload.shippingAddress,
        country: FIXED_CHECKOUT_COUNTRY,
      },
    };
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
        image: getVariantImageSource(product, variant),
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
      'STANDARD',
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
    applyTagRulesToStore();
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
        country: FIXED_CHECKOUT_COUNTRY,
      },
      shippingMethod: 'STANDARD',
      paymentMethod: payload.paymentMethod,
      paymentStatus: 'PENDING',
      bkashNumber:
        payload.paymentMethod === 'ONLINE'
          ? String(payload.bkashNumber ?? '').trim().slice(0, 30)
          : undefined,
      bkashTransactionId:
        payload.paymentMethod === 'ONLINE'
          ? String(payload.bkashTransactionId ?? '').trim().slice(0, 40)
          : undefined,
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

  // Track Orders via Phone Number + OTP (111)
  app.post('/api/orders/track', (req, res) => {
    const phone = String(req.body?.phone ?? '').trim();
    const otp = String(req.body?.otp ?? '').trim();

    if (normalizePhoneNumber(phone).length < 6) {
      res.status(400).json({ error: 'Enter a valid phone number used on your order.' });
      return;
    }
    if (!verifyOrderTrackingOtp(otp)) {
      res.status(401).json({ error: 'Invalid OTP. Enter 111 to verify and track your orders.' });
      return;
    }

    const matchedUsers = Array.from(store.users.values()).filter((u) =>
      phoneNumbersMatch(u.phone, phone),
    );
    const matchedUids = matchedUsers.map((u) => u.uid);
    const matchedEmails = matchedUsers.map((u) => u.email);
    const orders = findOrdersByPhone(store.orders, phone, matchedUids, matchedEmails);

    if (orders.length === 0) {
      res.status(404).json({ error: 'No orders found for this phone number.' });
      return;
    }
    res.json({ orders });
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

  app.put('/api/account/profile', requireAuth, (req, res) => {
    const authedReq = req as AuthedRequest;
    const displayName = String(req.body?.displayName ?? '').trim();
    if (displayName.length < 2 || displayName.length > 80) {
      res.status(400).json({ error: 'Display name must be 2 to 80 characters.' });
      return;
    }
    if (req.body?.phone !== undefined) {
      const rawPhone = String(req.body.phone ?? '').trim().slice(0, 30);
      authedReq.authUser!.phone = normalizePhoneNumber(rawPhone).length >= 6 ? rawPhone : undefined;
    }
    authedReq.authUser!.displayName = displayName;
    authedReq.authUser!.updatedAt = new Date().toISOString();
    res.json({ user: toPublicUser(authedReq.authUser!) });
  });

  // Reviews submission (verified purchasers only, direct picture or video uploads)
  app.post('/api/reviews', requireAuth, (req: AuthedRequest, res) => {
    const productId = String(req.body?.productId ?? '');
    const authorName = String(req.body?.authorName ?? req.authUser?.displayName ?? '').trim();
    const rating = Number(req.body?.rating ?? 0);
    const comment = String(req.body?.comment ?? '').trim();
    const rawMedia = Array.isArray(req.body?.media) ? (req.body.media as unknown[]) : [];
    const rawPhotos = Array.isArray(req.body?.photos)
      ? (req.body.photos as unknown[])
      : req.body?.photoData
        ? [req.body.photoData]
        : [];

    const product = store.products.find((p) => p.id === productId);
    if (!product) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const eligibleBuyer = hasPurchasedProduct(
      store.orders,
      req.authUser!.uid,
      req.authUser!.email,
      productId,
    );
    if (!eligibleBuyer) {
      res.status(403).json({
        error: 'Only customers who purchased this product can write a review.',
      });
      return;
    }

    if (!authorName || comment.length < 4 || Number.isNaN(rating) || rating < 1 || rating > 5) {
      res.status(400).json({ error: 'Provide your name, a 1-5 rating, and review details.' });
      return;
    }

    const safeMedia: ReviewMediaItem[] = [];
    const safePhotos: string[] = [];

    if (rawMedia.length > 0) {
      if (rawMedia.length > 4) {
        res.status(400).json({ error: 'You can attach up to 4 pictures or videos per review.' });
        return;
      }
      for (let i = 0; i < rawMedia.length; i++) {
        const entry = rawMedia[i] as { id?: unknown; type?: unknown; url?: unknown };
        const url = typeof entry?.url === 'string' ? entry.url.trim() : '';
        const type = entry?.type === 'video' ? 'video' : 'image';
        if (type === 'video') {
          if (!isSafeReviewVideoSource(url)) {
            res.status(400).json({ error: 'Uploaded video must be a valid MP4, WebM, or MOV file.' });
            return;
          }
          safeMedia.push({
            id: typeof entry?.id === 'string' && entry.id ? entry.id : `vid-${Date.now()}-${i}`,
            type: 'video',
            url,
          });
        } else {
          if (!isSafeReviewImageSource(url)) {
            res.status(400).json({
              error: 'Uploaded pictures must be valid PNG, JPG, GIF, or WebP images.',
            });
            return;
          }
          safeMedia.push({
            id: typeof entry?.id === 'string' && entry.id ? entry.id : `img-${Date.now()}-${i}`,
            type: 'image',
            url,
          });
          safePhotos.push(url);
        }
      }
    } else if (rawPhotos.length > 0) {
      if (rawPhotos.length > 3) {
        res.status(400).json({ error: 'You can attach up to 3 pictures per review.' });
        return;
      }
      for (let i = 0; i < rawPhotos.length; i++) {
        const str = typeof rawPhotos[i] === 'string' ? (rawPhotos[i] as string).trim() : '';
        if (!isSafeUploadedImageDataUrl(str) && !isSafeReviewImageSource(str)) {
          res.status(400).json({
            error: 'Uploaded pictures must be valid PNG, JPG, GIF, or WebP images under 2MB.',
          });
          return;
        }
        safePhotos.push(str);
        safeMedia.push({ id: `img-${Date.now()}-${i}`, type: 'image', url: str });
      }
    }

    const reviewId = `rev-${crypto.randomUUID().slice(0, 8)}`;
    const review: Review = {
      id: reviewId,
      productId,
      userId: req.authUser!.uid,
      authorName: authorName.slice(0, 80),
      rating: Math.round(rating),
      comment: comment.slice(0, 1500),
      photoUrl: safePhotos[0],
      photos: safePhotos.length > 0 ? safePhotos : undefined,
      media: safeMedia.length > 0 ? safeMedia : undefined,
      featuredOnHome: safeMedia.length > 0,
      verifiedPurchase: true,
      status: 'approved',
      createdAt: new Date().toISOString(),
    };
    store.reviews.unshift(review);
    if (safeMedia.length > 0 && store.settings.reviewsSection) {
      store.settings.reviewsSection.featuredReviewIds = [
        reviewId,
        ...store.settings.reviewsSection.featuredReviewIds.filter((id) => id !== reviewId),
      ].slice(0, 10);
    }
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
    const safeImages = Array.isArray(body.images)
      ? body.images.map((u) => String(u || '').trim()).filter((u) => isSafeProductImageSource(u))
      : [];
    const safeImageNames: Record<string, string> = {};
    if (body.imageNames && typeof body.imageNames === 'object') {
      for (const [k, v] of Object.entries(body.imageNames)) {
        if (typeof v === 'string' && v.trim() && isSafeProductImageSource(k)) {
          safeImageNames[k] = v.trim().slice(0, 100);
        }
      }
    }
    const variants = Array.isArray(body.variants)
      ? body.variants.map((v) => ({
          ...v,
          price: Math.max(0, Number(v.price ?? body.basePrice)),
          stock: Math.max(0, Math.floor(Number(v.stock ?? 0))),
          imageUrl:
            typeof v.imageUrl === 'string' && isSafeProductImageSource(v.imageUrl.trim())
              ? v.imageUrl.trim()
              : undefined,
        }))
      : [];
    const totalStock = computeTotalStock(Math.max(0, Math.floor(Number(body.stock ?? 0))), variants);
    const badgeMode: Product['badgeMode'] =
      body.badgeMode === 'manual' || body.badgeMode === 'none' || body.badgeMode === 'auto'
        ? body.badgeMode
        : body.badge
          ? 'manual'
          : 'auto';
    const cleanTags = Array.isArray(body.tags)
      ? body.tags.map((t) => String(t || '').trim().slice(0, 40)).filter(Boolean)
      : [];
    const draftProduct: Product = {
      id,
      title: String(body.title).trim(),
      slug: body.slug ? slugify(body.slug) : slugify(body.title),
      description: String(body.description || '').trim(),
      specs: Array.isArray(body.specs) ? body.specs : [],
      dimensions: String(body.dimensions || 'Standard Studio Size'),
      categoryId: String(body.categoryId),
      tags: cleanTags,
      basePrice: Number(body.basePrice),
      compareAtPrice: body.compareAtPrice ? Number(body.compareAtPrice) : undefined,
      costPerItem: Number(body.costPerItem ?? 0),
      sku: String(body.sku).trim(),
      stock: totalStock,
      images: safeImages.length > 0 ? safeImages : ['svg:moon-lamp'],
      imageNames: Object.keys(safeImageNames).length > 0 ? safeImageNames : undefined,
      variants,
      status: body.status === 'draft' ? 'draft' : 'active',
      rating: 5.0,
      reviewCount: 0,
      salesCount: 0,
      badge: body.badge ? String(body.badge).trim().slice(0, 40) : undefined,
      badgeMode,
      createdAt: now,
      updatedAt: now,
    };
    draftProduct.badge = resolveProductBadge(draftProduct, store.settings);
    store.products.unshift(draftProduct);
    res.status(201).json({ product: draftProduct });
  });

  app.put('/api/admin/products/:id', requireAdmin, (req, res) => {
    const idx = store.products.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    const current = store.products[idx];
    const body = req.body as Partial<Product>;
    const safeImages = Array.isArray(body.images)
      ? body.images.map((u) => String(u || '').trim()).filter((u) => isSafeProductImageSource(u))
      : current.images;
    const safeImageNames: Record<string, string> = {};
    const rawNames = body.imageNames !== undefined ? body.imageNames : current.imageNames;
    if (rawNames && typeof rawNames === 'object') {
      for (const [k, v] of Object.entries(rawNames)) {
        if (typeof v === 'string' && v.trim() && isSafeProductImageSource(k)) {
          safeImageNames[k] = v.trim().slice(0, 100);
        }
      }
    }
    const nextVariants = Array.isArray(body.variants)
      ? body.variants.map((v) => ({
          ...v,
          price: Math.max(0, Number(v.price ?? current.basePrice)),
          stock: Math.max(0, Math.floor(Number(v.stock ?? 0))),
          imageUrl:
            typeof v.imageUrl === 'string' && isSafeProductImageSource(v.imageUrl.trim())
              ? v.imageUrl.trim()
              : undefined,
        }))
      : current.variants;
    const rawStock = body.stock !== undefined ? Math.max(0, Math.floor(Number(body.stock))) : current.stock;
    const nextStock = computeTotalStock(rawStock, nextVariants);
    const nextTags = Array.isArray(body.tags)
      ? body.tags.map((t) => String(t || '').trim().slice(0, 40)).filter(Boolean)
      : current.tags;
    const nextBadgeMode: Product['badgeMode'] =
      body.badgeMode === 'manual' || body.badgeMode === 'none' || body.badgeMode === 'auto'
        ? body.badgeMode
        : current.badgeMode;
    const nextBadgeRaw =
      body.badge !== undefined
        ? body.badge
          ? String(body.badge).trim().slice(0, 40)
          : undefined
        : current.badge;

    const updated: Product = {
      ...current,
      ...body,
      id: current.id,
      slug: body.slug ? slugify(body.slug) : current.slug,
      tags: nextTags,
      images: safeImages.length > 0 ? safeImages : current.images,
      imageNames: Object.keys(safeImageNames).length > 0 ? safeImageNames : undefined,
      variants: nextVariants,
      stock: nextStock,
      badge: nextBadgeRaw,
      badgeMode: nextBadgeMode,
      updatedAt: new Date().toISOString(),
    };
    updated.badge = resolveProductBadge(updated, store.settings);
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
    const now = new Date().toISOString();
    if (action === 'delete') {
      store.products = store.products.filter((p) => !ids.includes(p.id));
    } else if (action === 'active' || action === 'draft') {
      store.products = store.products.map((p) =>
        ids.includes(p.id) ? { ...p, status: action, updatedAt: now } : p,
      );
    } else if (
      action === 'badge-auto' ||
      action === 'badge-trending' ||
      action === 'badge-viral' ||
      action === 'badge-limited' ||
      action === 'badge-none'
    ) {
      store.products = store.products.map((p) => {
        if (!ids.includes(p.id)) return p;
        if (action === 'badge-auto') {
          const next: Product = { ...p, badgeMode: 'auto', updatedAt: now };
          return { ...next, badge: resolveProductBadge(next, store.settings) };
        }
        if (action === 'badge-none') {
          return { ...p, badgeMode: 'none', badge: undefined, updatedAt: now };
        }
        const badgeLabel =
          action === 'badge-trending'
            ? 'Trending'
            : action === 'badge-viral'
              ? 'Viral'
              : 'Limited Run';
        return { ...p, badgeMode: 'manual', badge: badgeLabel, updatedAt: now };
      });
    } else if (action === 'add-tag' || action === 'remove-tag') {
      const tag = String(req.body?.tag ?? '').trim().slice(0, 40);
      if (!tag) {
        res.status(400).json({ error: 'Provide a tag name.' });
        return;
      }
      store.products = store.products.map((p) => {
        if (!ids.includes(p.id)) return p;
        const lower = tag.toLowerCase();
        if (action === 'add-tag') {
          const exists = p.tags.some((t) => t.toLowerCase() === lower);
          return exists ? p : { ...p, tags: [...p.tags, tag], updatedAt: now };
        }
        return { ...p, tags: p.tags.filter((t) => t.toLowerCase() !== lower), updatedAt: now };
      });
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
      applyTagRulesToStore();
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

  // Admin Create Review
  app.post('/api/admin/reviews', requireAdmin, (req: AuthedRequest, res) => {
    const productId = String(req.body?.productId ?? '').trim();
    const authorName = String(req.body?.authorName ?? '').trim();
    const rating = Number(req.body?.rating ?? 0);
    const comment = String(req.body?.comment ?? '').trim();
    const statusRaw = String(req.body?.status ?? 'approved');
    const status: Review['status'] =
      statusRaw === 'pending' || statusRaw === 'hidden' ? statusRaw : 'approved';
    const verifiedPurchase = req.body?.verifiedPurchase !== false;
    const featuredOnHome = Boolean(req.body?.featuredOnHome);
    const rawMedia = Array.isArray(req.body?.media) ? (req.body.media as unknown[]) : [];
    const rawPhotos = Array.isArray(req.body?.photos) ? (req.body.photos as unknown[]) : [];

    const product = store.products.find((p) => p.id === productId);
    if (!product) {
      res.status(404).json({ error: 'Select a valid product for this review.' });
      return;
    }
    if (authorName.length < 2 || comment.length < 4 || Number.isNaN(rating) || rating < 1 || rating > 5) {
      res.status(400).json({ error: 'Provide reviewer name, 1-5 star rating, and comment (min 4 characters).' });
      return;
    }

    const parsedMedia = parseSafeReviewMedia(rawMedia, rawPhotos);
    if (parsedMedia.error) {
      res.status(400).json({ error: parsedMedia.error });
      return;
    }

    const reviewId = `rev-${crypto.randomUUID().slice(0, 8)}`;
    const review: Review = {
      id: reviewId,
      productId,
      userId: req.authUser?.uid || `admin-${reviewId}`,
      authorName: authorName.slice(0, 80),
      rating: Math.round(rating),
      comment: comment.slice(0, 1500),
      photoUrl: parsedMedia.photos[0],
      photos: parsedMedia.photos.length > 0 ? parsedMedia.photos : undefined,
      media: parsedMedia.media.length > 0 ? parsedMedia.media : undefined,
      featuredOnHome: featuredOnHome && status === 'approved',
      verifiedPurchase,
      status,
      createdAt: new Date().toISOString(),
    };

    store.reviews.unshift(review);
    if (review.featuredOnHome && store.settings.reviewsSection) {
      store.settings.reviewsSection.featuredReviewIds = [
        reviewId,
        ...store.settings.reviewsSection.featuredReviewIds.filter((id) => id !== reviewId),
      ].slice(0, 10);
    }
    recomputeProductRatings(productId);
    res.status(201).json({ review, settings: store.settings });
  });

  // Admin Reviews Moderation & Showcase Toggle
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
    if (typeof req.body?.featuredOnHome === 'boolean') {
      review.featuredOnHome = req.body.featuredOnHome;
      if (store.settings.reviewsSection) {
        const currentIds = store.settings.reviewsSection.featuredReviewIds || [];
        if (req.body.featuredOnHome) {
          store.settings.reviewsSection.featuredReviewIds = [
            review.id,
            ...currentIds.filter((id) => id !== review.id),
          ].slice(0, 10);
        } else {
          store.settings.reviewsSection.featuredReviewIds = currentIds.filter((id) => id !== review.id);
        }
      }
    }
    res.json({ review, settings: store.settings });
  });

  app.delete('/api/admin/reviews/:id', requireAdmin, (req, res) => {
    const target = store.reviews.find((r) => r.id === req.params.id);
    store.reviews = store.reviews.filter((r) => r.id !== req.params.id);
    if (store.settings.reviewsSection) {
      store.settings.reviewsSection.featuredReviewIds =
        store.settings.reviewsSection.featuredReviewIds.filter((id) => id !== req.params.id);
    }
    if (target) recomputeProductRatings(target.productId);
    res.json({ deleted: true });
  });

  // Admin Tag & Auto-Trending Rules
  app.put('/api/admin/tag-rules', requireAdmin, (req, res) => {
    const body = req.body as Partial<TagRulesSettings>;
    const normalizedRules = normalizeTagRules(body, store.settings.tagRules);
    store.settings = {
      ...store.settings,
      tagRules: normalizedRules,
      updatedAt: new Date().toISOString(),
    };
    applyTagRulesToStore();
    res.json({ settings: store.settings, products: store.products });
  });

  // Admin Settings
  app.put('/api/admin/settings', requireAdmin, (req, res) => {
    const body = req.body as Partial<StoreSettings>;
    const normalized = normalizeStoreSettings(
      {
        ...body,
        updatedAt: new Date().toISOString(),
      },
      store.settings,
    );
    // Keep featuredOnHome flags aligned with featuredReviewIds
    const featuredSet = new Set(normalized.reviewsSection?.featuredReviewIds || []);
    for (const r of store.reviews) {
      r.featuredOnHome = featuredSet.has(r.id);
    }
    store.settings = normalized;
    applyTagRulesToStore();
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
