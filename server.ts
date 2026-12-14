import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  createSessionToken,
  parseCookies,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from './server/auth.ts';
import {
  deleteLocalProductMediaFile,
  getMediaStorageProvider,
  getSafeContentTypeForUpload,
  getUploadRootDir,
  renameLocalProductMediaFile,
  uploadMediaAsset,
} from './server/media-storage.ts';
import { checkDatabaseHealth, DatabaseUnavailableError, getPrisma } from './server/prisma.ts';
import { AppError, StoreRepository } from './server/store-repository.ts';
import type {
  CheckoutPayload,
  FulfillmentStatus,
  PaymentStatus,
  StoreSettings,
  TagRulesSettings,
  UserProfile,
} from './src/lib/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const port = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

interface AuthedRequest extends Request {
  authUser?: UserProfile;
  authViaCookie?: boolean;
}

function getRepo(): StoreRepository {
  return new StoreRepository(getPrisma());
}

function asyncHandler(
  fn: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<void>,
) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    void fn(req, res, next).catch(next);
  };
}

function isSecureRequestContext(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  if (proto.includes('https')) return true;
  return IS_PRODUCTION && (process.env.APP_URL || '').startsWith('https://');
}

function buildAllowedOrigins(): Set<string> {
  const allowed = new Set<string>();
  const rawCors = process.env.CORS_ORIGINS || '';
  for (const item of rawCors.split(',')) {
    const clean = item.trim().replace(/\/+$/, '');
    if (clean) allowed.add(clean);
  }
  const appUrl = process.env.APP_URL?.trim().replace(/\/+$/, '');
  if (appUrl && appUrl !== 'MY_APP_URL') {
    allowed.add(appUrl);
  }
  if (!IS_PRODUCTION) {
    allowed.add(`http://localhost:${port}`);
    allowed.add(`http://127.0.0.1:${port}`);
    allowed.add('http://localhost:3000');
    allowed.add('http://127.0.0.1:3000');
  }
  return allowed;
}

function extractTokenFromRequest(req: AuthedRequest): { token: string; viaCookie: boolean } | null {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const bearer = header.slice('Bearer '.length).trim();
    if (bearer) {
      return { token: bearer, viaCookie: false };
    }
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    return { token: cookieToken, viaCookie: true };
  }
  return null;
}

async function resolveAuthUserFromRequest(req: AuthedRequest): Promise<UserProfile | undefined> {
  const extracted = extractTokenFromRequest(req);
  if (!extracted) return undefined;

  const claims = verifySessionToken(extracted.token);
  if (!claims) return undefined;

  req.authViaCookie = extracted.viaCookie;
  const repo = getRepo();
  const user = await repo.getUserById(claims.sub);
  if (!user) return undefined;
  return user;
}

async function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  try {
    req.authUser = await resolveAuthUserFromRequest(req);
  } catch {
    req.authUser = undefined;
  }
  next();
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const user = await resolveAuthUserFromRequest(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    // Lightweight CSRF check if a state-changing request relies solely on the session cookie
    if (
      req.authViaCookie &&
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())
    ) {
      const origin = String(req.headers.origin || '').replace(/\/+$/, '');
      const xrw = String(req.headers['x-requested-with'] || '');
      const allowedOrigins = buildAllowedOrigins();
      const originAllowed = !origin || !IS_PRODUCTION || allowedOrigins.has(origin);
      if (!originAllowed && xrw !== 'fetch') {
        res.status(403).json({ error: 'Cross-origin session mutation blocked.' });
        return;
      }
    }
    req.authUser = user;
    next();
  } catch (err) {
    if (err instanceof DatabaseUnavailableError) {
      res.status(503).json({ error: err.message });
      return;
    }
    if (err instanceof AppError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    res.status(401).json({ error: 'Invalid or expired session.' });
  }
}

async function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  await requireAuth(req, res, () => {
    if (req.authUser?.role !== 'ADMIN') {
      res.status(403).json({ error: 'Administrator permissions required.' });
      return;
    }
    next();
  });
}

function issueSessionResponse(
  req: Request,
  res: Response,
  user: UserProfile,
  statusCode = 200,
) {
  const token = createSessionToken({ uid: user.uid, role: user.role });
  const cookieHeader = buildSessionCookieHeader(token, {
    secureContext: isSecureRequestContext(req),
  });
  res.setHeader('Set-Cookie', cookieHeader);
  res.status(statusCode).json({ user, token });
}

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      // Allow embedded preview iframe while keeping core HTTP hardening enabled
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  const allowedOrigins = buildAllowedOrigins();
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        const normalized = origin.replace(/\/+$/, '');
        if (!IS_PRODUCTION || allowedOrigins.has(normalized)) {
          callback(null, true);
          return;
        }
        callback(new AppError(403, 'Origin not permitted by CORS policy.'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    }),
  );

  app.use(express.json({ limit: '15mb' }));

  // Serve locally uploaded Hostinger storage files (/uploads/products/*, /uploads/reviews/*) safely
  const uploadRootDir = getUploadRootDir();
  fs.mkdirSync(path.join(uploadRootDir, 'products'), { recursive: true });
  fs.mkdirSync(path.join(uploadRootDir, 'reviews'), { recursive: true });
  app.use(
    '/uploads',
    express.static(uploadRootDir, {
      dotfiles: 'deny',
      index: false,
      fallthrough: true,
      maxAge: '30d',
      setHeaders: (res, filePath) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        const mime = getSafeContentTypeForUpload(filePath);
        if (mime) {
          res.setHeader('Content-Type', mime);
        }
      },
    }),
  );

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication requests. Please wait a few minutes.' },
  });

  const checkoutLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many checkout attempts. Please wait before trying again.' },
  });

  const trackLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 25,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many tracking attempts. Please try again shortly.' },
  });

  const uploadLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Upload rate limit reached. Please wait a few minutes.' },
  });

  // Health check verifying MySQL readiness and local Hostinger storage without exposing secrets
  app.get(
    '/api/health',
    asyncHandler(async (_req, res) => {
      const dbHealth = await checkDatabaseHealth();
      const statusCode = dbHealth.ok ? 200 : 503;
      res.status(statusCode).json({
        status: dbHealth.ok ? 'ok' : 'degraded',
        timestamp: new Date().toISOString(),
        database: {
          ok: dbHealth.ok,
          configured: dbHealth.configured,
          latencyMs: dbHealth.latencyMs,
          ...(dbHealth.ok ? {} : { error: dbHealth.error }),
        },
        storageProvider: getMediaStorageProvider(),
      });
    }),
  );

  // Native Email/Password Authentication backed by Hostinger MySQL
  app.post(
    '/api/auth/register',
    authLimiter,
    asyncHandler(async (req, res) => {
      const user = await getRepo().registerUser({
        email: req.body?.email,
        password: req.body?.password,
        fullName: req.body?.displayName ?? req.body?.fullName,
        phone: req.body?.phone,
      });
      issueSessionResponse(req, res, user, 201);
    }),
  );

  app.post(
    '/api/auth/login',
    authLimiter,
    asyncHandler(async (req, res) => {
      const user = await getRepo().authenticateUser({
        email: req.body?.email,
        password: req.body?.password,
      });
      issueSessionResponse(req, res, user, 200);
    }),
  );

  app.post('/api/auth/logout', (req, res) => {
    res.setHeader(
      'Set-Cookie',
      buildClearSessionCookieHeader(isSecureRequestContext(req)),
    );
    res.json({ ok: true });
  });

  app.get(
    '/api/auth/session',
    asyncHandler(async (req: AuthedRequest, res) => {
      try {
        const user = await resolveAuthUserFromRequest(req);
        if (!user) {
          res.json({ user: null, token: null });
          return;
        }
        const token = createSessionToken({ uid: user.uid, role: user.role });
        res.json({ user, token });
      } catch {
        res.json({ user: null, token: null });
      }
    }),
  );

  app.get(
    '/api/auth/admin-bootstrap-status',
    asyncHandler(async (_req, res) => {
      try {
        const hasAdmin = await getRepo().hasAnyAdminUser();
        res.json({ bootstrapAvailable: !hasAdmin });
      } catch {
        res.json({ bootstrapAvailable: false });
      }
    }),
  );

  app.post(
    '/api/auth/claim-admin',
    authLimiter,
    asyncHandler(async (req, res) => {
      const user = await getRepo().claimInitialAdmin({
        email: req.body?.email,
        password: req.body?.password,
        fullName: req.body?.displayName ?? req.body?.fullName,
        phone: req.body?.phone,
      });
      issueSessionResponse(req, res, user, 201);
    }),
  );

  app.post(
    '/api/auth/check-registration',
    authLimiter,
    asyncHandler(async (req, res) => {
      const result = await getRepo().checkRegistration({
        email: req.body?.email,
        phone: req.body?.phone,
      });
      res.json(result);
    }),
  );

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.authUser });
  });

  // Public Storefront Catalog & Settings from MySQL
  app.get(
    '/api/storefront',
    asyncHandler(async (_req, res) => {
      const data = await getRepo().getStorefrontData();
      res.json(data);
    }),
  );

  app.post(
    '/api/coupons/validate',
    checkoutLimiter,
    asyncHandler(async (req, res) => {
      const coupon = await getRepo().validateCoupon({
        code: req.body?.code,
        subtotal: Number(req.body?.subtotal || 0),
      });
      res.json({ coupon });
    }),
  );

  // Checkout inside atomic MySQL Prisma $transaction
  app.post(
    '/api/checkout',
    checkoutLimiter,
    optionalAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      const payload = req.body as CheckoutPayload;
      const result = await getRepo().createOrderCheckout({
        payload,
        authUser: req.authUser,
      });
      res.status(result.idempotentReplay ? 200 : 201).json(result);
    }),
  );

  // Guest / Customer Order Tracking (Phone + OTP 111)
  app.post(
    '/api/orders/track',
    trackLimiter,
    asyncHandler(async (req, res) => {
      const orders = await getRepo().trackOrdersByPhone({
        phone: req.body?.phone,
        otp: req.body?.otp,
      });
      res.json({ orders });
    }),
  );

  app.get(
    '/api/orders/lookup',
    trackLimiter,
    optionalAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      const order = await getRepo().lookupOrderForViewer({
        orderNumber: String(req.query.orderNumber || ''),
        authUser: req.authUser,
        phone: typeof req.query.phone === 'string' ? req.query.phone : undefined,
        otp: typeof req.query.otp === 'string' ? req.query.otp : undefined,
      });
      res.json({ order });
    }),
  );

  // Authenticated Customer Account Routes
  app.get(
    '/api/account/orders',
    requireAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      const orders = await getRepo().getAccountOrders(req.authUser!);
      res.json({ orders });
    }),
  );

  app.get(
    '/api/account/addresses',
    requireAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      const addresses = await getRepo().getAccountAddresses(req.authUser!.uid);
      res.json({ addresses });
    }),
  );

  app.post(
    '/api/account/addresses',
    requireAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      const addresses = await getRepo().createAccountAddress(req.authUser!.uid, req.body || {});
      res.status(201).json({ addresses });
    }),
  );

  app.delete(
    '/api/account/addresses/:id',
    requireAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      const addresses = await getRepo().deleteAccountAddress(req.authUser!.uid, req.params.id);
      res.json({ addresses });
    }),
  );

  app.put(
    '/api/account/profile',
    requireAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = await getRepo().updateAccountProfile(req.authUser!.uid, req.body || {});
      res.json({ user });
    }),
  );

  app.put(
    '/api/account/password',
    requireAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      await getRepo().changeUserPassword(req.authUser!.uid, req.body || {});
      res.json({ ok: true });
    }),
  );

  // Verified Buyer Reviews & Hostinger Disk Media Upload
  app.post(
    '/api/reviews',
    requireAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      const review = await getRepo().createCustomerReview(req.authUser!, req.body || {});
      res.status(201).json({ review });
    }),
  );

  app.post(
    '/api/uploads/review-media',
    uploadLimiter,
    requireAuth,
    asyncHandler(async (req, res) => {
      const dataUrl = String(req.body?.dataUrl || '');
      const uploaded = await uploadMediaAsset({
        dataUrl,
        folder: 'reviews',
        allowedKind: 'image-or-video',
      });
      res.status(201).json({
        media: {
          id: `med-${Date.now()}`,
          type: uploaded.mediaType,
          url: uploaded.url,
        },
      });
    }),
  );

  // Admin Workspace Routes (Strictly authenticated via signed session + MySQL ADMIN role)
  app.get(
    '/api/admin/overview',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const overview = await getRepo().getAdminOverview();
      res.json(overview);
    }),
  );

  app.post(
    '/api/admin/uploads/product-media',
    uploadLimiter,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const uploaded = await uploadMediaAsset({
        dataUrl: String(req.body?.dataUrl || ''),
        folder: 'products',
        desiredName: typeof req.body?.fileName === 'string' ? req.body.fileName : undefined,
        allowedKind: 'image',
      });
      res.status(201).json({ url: uploaded.url, fileName: uploaded.fileName });
    }),
  );

  app.post(
    '/api/admin/media/rename',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const currentUrl = String(req.body?.currentUrl || '').trim();
      const newName = String(req.body?.newName || '').trim();
      if (!currentUrl || !newName) {
        throw new AppError(400, 'Current image URL and new name are required.');
      }

      const diskResult = await renameLocalProductMediaFile(currentUrl, newName);
      const result = await getRepo().renameProductMediaLabel({
        currentUrl: diskResult.oldUrl,
        newUrl: diskResult.newUrl,
        newName: diskResult.fileName,
      });
      res.json(result);
    }),
  );

  app.delete(
    '/api/admin/media',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const targetUrl = String(req.body?.url || '').trim();
      if (!targetUrl) {
        throw new AppError(400, 'Image URL is required.');
      }
      const deleted = await deleteLocalProductMediaFile(targetUrl);
      res.json({ ok: true, deleted });
    }),
  );

  app.post(
    '/api/admin/products',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const product = await getRepo().createProduct((req.body || {}) as Record<string, unknown>);
      res.status(201).json({ product });
    }),
  );

  app.put(
    '/api/admin/products/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const product = await getRepo().updateProduct(
        req.params.id,
        (req.body || {}) as Record<string, unknown>,
      );
      res.json({ product });
    }),
  );

  app.patch(
    '/api/admin/products/:id/stock',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const product = await getRepo().updateProductStock(req.params.id, req.body || {});
      res.json({ product });
    }),
  );

  app.delete(
    '/api/admin/products/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      await getRepo().deleteProduct(req.params.id);
      res.json({ ok: true });
    }),
  );

  app.post(
    '/api/admin/products/bulk',
    requireAdmin,
    asyncHandler(async (req, res) => {
      await getRepo().bulkUpdateProducts(req.body || {});
      res.json({ ok: true });
    }),
  );

  app.post(
    '/api/admin/categories',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const category = await getRepo().createCategory(req.body || {});
      res.status(201).json({ category });
    }),
  );

  app.put(
    '/api/admin/categories/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const category = await getRepo().updateCategory(req.params.id, req.body || {});
      res.json({ category });
    }),
  );

  app.delete(
    '/api/admin/categories/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      await getRepo().deleteCategory(req.params.id);
      res.json({ ok: true });
    }),
  );

  app.put(
    '/api/admin/orders/:id',
    requireAdmin,
    asyncHandler(async (req: AuthedRequest, res) => {
      const order = await getRepo().updateAdminOrder(req.params.id, req.authUser!.uid, {
        fulfillmentStatus: req.body?.fulfillmentStatus as FulfillmentStatus | undefined,
        trackingCarrier: req.body?.trackingCarrier,
        trackingNumber: req.body?.trackingNumber,
        refundAmount:
          req.body?.refundAmount !== undefined ? Number(req.body.refundAmount) : undefined,
        paymentStatus: req.body?.paymentStatus as PaymentStatus | undefined,
        paymentNotes: req.body?.paymentNotes,
      });
      res.json({ order });
    }),
  );

  app.post(
    '/api/admin/payments/:orderId/verify',
    requireAdmin,
    asyncHandler(async (req: AuthedRequest, res) => {
      const decision = req.body?.decision === 'REJECTED' ? 'REJECTED' : 'PAID';
      const order = await getRepo().verifyOrRejectPayment({
        orderId: req.params.orderId,
        adminUserId: req.authUser!.uid,
        decision,
        notes: typeof req.body?.notes === 'string' ? req.body.notes : undefined,
      });
      res.json({ order });
    }),
  );

  app.post(
    '/api/admin/coupons',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const coupon = await getRepo().createCoupon(req.body || {});
      res.status(201).json({ coupon });
    }),
  );

  app.put(
    '/api/admin/coupons/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const coupon = await getRepo().updateCoupon(req.params.id, req.body || {});
      res.json({ coupon });
    }),
  );

  app.delete(
    '/api/admin/coupons/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      await getRepo().deleteCoupon(req.params.id);
      res.json({ ok: true });
    }),
  );

  app.post(
    '/api/admin/reviews',
    requireAdmin,
    asyncHandler(async (req: AuthedRequest, res) => {
      const review = await getRepo().createAdminReview(req.authUser!, req.body || {});
      res.status(201).json({ review });
    }),
  );

  app.put(
    '/api/admin/reviews/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const review = await getRepo().updateAdminReview(req.params.id, req.body || {});
      res.json({ review });
    }),
  );

  app.delete(
    '/api/admin/reviews/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      await getRepo().deleteAdminReview(req.params.id);
      res.json({ ok: true });
    }),
  );

  app.put(
    '/api/admin/tag-rules',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const settings = await getRepo().updateTagRules(
        (req.body || {}) as Partial<TagRulesSettings>,
      );
      res.json({ settings });
    }),
  );

  app.put(
    '/api/admin/settings',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const settings = await getRepo().updateStoreSettings(
        (req.body || {}) as Partial<StoreSettings>,
      );
      res.json({ settings });
    }),
  );

  // Unknown API endpoints return JSON 404 instead of SPA index.html
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Centralized error handler mapping Prisma / Validation / DB unavailability cleanly
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        error: err.message,
        ...(err.fieldErrors ? { fieldErrors: err.fieldErrors } : {}),
      });
      return;
    }

    if (err instanceof DatabaseUnavailableError) {
      res.status(503).json({ error: err.message });
      return;
    }

    const prismaErr = err as { code?: string; message?: string };
    if (prismaErr?.code === 'P2002') {
      res.status(409).json({ error: 'A record with that unique value already exists.' });
      return;
    }
    if (prismaErr?.code === 'P2025') {
      res.status(404).json({ error: 'Requested record was not found.' });
      return;
    }
    if (
      prismaErr?.code === 'P1001' ||
      prismaErr?.code === 'P1002' ||
      prismaErr?.code === 'P1017'
    ) {
      res.status(503).json({
        error: 'Unable to reach Hostinger MySQL database. Verify database credentials and status.',
      });
      return;
    }

    if (!IS_PRODUCTION) {
      console.error('Unhandled server error:', err);
    } else {
      console.error('Unhandled server error:', err instanceof Error ? err.message : 'Unknown error');
    }

    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}

function attachFrontendRoutes(app: express.Express) {
  const distDir = fs.existsSync(path.resolve(__dirname, 'dist'))
    ? path.resolve(__dirname, 'dist')
    : path.resolve(__dirname, '..', 'dist');

  const serveBuiltDist = (res: Response) => {
    const indexFile = path.join(distDir, 'index.html');
    if (fs.existsSync(indexFile)) {
      res.sendFile(indexFile);
    } else {
      res.status(500).send('Production build missing dist/index.html. Run npm run build.');
    }
  };

  if (IS_PRODUCTION) {
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => serveBuiltDist(res));
    return;
  }

  let viteMiddleware: express.RequestHandler | null = null;
  let viteFailed = false;
  const viteReady = import('vite')
    .then(({ createServer: createViteServer }) =>
      createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      }),
    )
    .then((vite) => {
      viteMiddleware = vite.middlewares;
      return vite;
    })
    .catch(() => {
      viteFailed = true;
      return null;
    });

  const staticFallback = express.static(distDir, { index: false });

  app.use((req, res, next) => {
    if (viteMiddleware) {
      viteMiddleware(req, res, next);
      return;
    }
    if (viteFailed) {
      staticFallback(req, res, () => serveBuiltDist(res));
      return;
    }
    void viteReady
      .then((vite) => {
        if (vite) {
          vite.middlewares(req, res, next);
        } else {
          staticFallback(req, res, () => serveBuiltDist(res));
        }
      })
      .catch(next);
  });
}

const app = createApp();
attachFrontendRoutes(app);

app.listen(port, '0.0.0.0', () => {
  console.log(`Server listening on port ${port} (${IS_PRODUCTION ? 'production' : 'development'})`);
});
