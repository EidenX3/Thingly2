import {metaPurchase,pixelId} from './server/meta.ts';
import {registerCommerce} from './server/commerce.ts';
import {registerAgentServices,registerPublicDirectory,searchMetadata} from './server/agent-services.ts';
import {registerCatalogAgent,registerServerCard,visible} from './server/catalog-agent.ts';
import {escapeHtml,llms,publicCopy} from './server/public-pages.ts';
import {homeTitle,shopTitle,productSearchTitle,searchImage,productAvailability,infoPage,intro,storeGraph} from './src/lib/store-info.ts';
import {mapSettingValueToDto} from './server/mappers.ts';
import { invoicePdf, receiptHash, startReceiptWorker } from './server/receipts.ts';
import { startFulfillmentEmailWorker } from './server/fulfillment-emails.ts';
import { isReviewVideoEncoderReady, processReviewMedia } from './server/review-media.ts';
import { mapOrderToDto } from './server/mappers.ts';
function customerOrder(order:import('./src/lib/types.ts').Order) {
  const {paymentVerifiedBy,paymentNotes,statusHistory,...safe}=order;
  return safe;
}
const receiptCookie=(number:string)=>'thingly_invoice_'+receiptHash(number.toUpperCase()).slice(0,20);
import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { FirebaseConfigurationError, getFirebaseAdminAuth, hasAdminPermission, isFirebaseAdminConfigured, verifyFirebaseIdToken } from './server/auth.ts';
import { brandedAuthEmailConfigured, sendBrandedAuthEmail } from './server/auth-emails.ts';
import { authActionPath } from './src/lib/auth-action-link.ts';
import {
  deleteStoredMediaAsset,
  getMediaStorageProvider,
  getMediaStorageDirectory,
  getStorageKeyFromUrl,
  isMediaStorageConfigured,
  parseValidatedMediaDataUrl,
  uploadMediaAsset,
} from './server/media-storage.ts';
import { checkDatabaseHealth, DatabaseUnavailableError, getPrisma } from './server/prisma.ts';
import { AppError, StoreRepository } from './server/store-repository.ts';
import { AnalyticsServiceError, BusinessAnalyticsService, makeAnalyticsDateRange } from './server/business-analytics.ts';
import { registerAdvancedAnalytics } from './server/advanced-analytics-routes.ts';
import { registerExportCentre } from './server/business-export-routes.ts';
import { registerAnalyst } from './server/analyst-routes.ts';
import { startExportWorker } from './server/business-export-jobs.ts';
import { bodySchemas, paramSchemas, querySchemas, validateBody, validateParams, validateQuery } from './server/validation.ts';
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
}

function getRepo(): StoreRepository {
  return new StoreRepository(getPrisma());
}

function getBusinessAnalytics(): BusinessAnalyticsService {
  return new BusinessAnalyticsService(getPrisma());
}

function parseAnalyticsRange(input: { from?: unknown; to?: unknown }) {
  try {
    return makeAnalyticsDateRange({
      ...(typeof input.from === 'string' ? { from: input.from } : {}),
      ...(typeof input.to === 'string' ? { to: input.to } : {}),
    });
  } catch (error) {
    throw new AppError(400, error instanceof Error ? error.message : 'Invalid analytics date range.');
  }
}

const CART_SESSION_COOKIE = 'thingly_cart_session';

function newCartSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

function hashCartSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function readCartSessionToken(req: Request): string | undefined {
  const cookie = req.headers.cookie?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${CART_SESSION_COOKIE}=`));
  const token = cookie?.slice(CART_SESSION_COOKIE.length + 1);
  return token && /^[A-Za-z0-9_-]{40,64}$/.test(token) ? token : undefined;
}

function writeCartSessionCookie(req: Request, res: Response, token: string): void {
  const secure = IS_PRODUCTION || req.secure;
  res.append('Set-Cookie', `${CART_SESSION_COOKIE}=${token}; Path=/; Max-Age=15552000; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`);
}

async function ensureRequestCartSession(req: AuthedRequest, res: Response): Promise<string> {
  let token = readCartSessionToken(req);
  if (!token) {
    token = newCartSessionToken();
    writeCartSessionCookie(req, res, token);
  }
  let hash = hashCartSessionToken(token);
  const ownerId = req.authUser?.uid;
  if (!(await getRepo().ensureCartSession(hash, ownerId))) {
    token = newCartSessionToken();
    writeCartSessionCookie(req, res, token);
    hash = hashCartSessionToken(token);
    await getRepo().ensureCartSession(hash, ownerId);
  }
  return hash;
}

function asyncHandler(
  fn: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<void>,
) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    void fn(req, res, next).catch(next);
  };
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

function extractTokenFromRequest(req: AuthedRequest): string | null {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const bearer = header.slice('Bearer '.length).trim();
    if (bearer) return bearer;
  }
  return null;
}

async function resolveAuthUserFromRequest(req: AuthedRequest): Promise<UserProfile | undefined> {
  const token = extractTokenFromRequest(req);
  if (!token) return undefined;
  const claims = await verifyFirebaseIdToken(token);
  if (!claims.email_verified || !claims.email) {
    throw new AppError(403, 'Verify your email address before using your account.');
  }
  const repo = getRepo();
  const linkedUser = await repo.getUserByFirebaseUid(claims.uid);
  if(linkedUser?.role==='ADMIN' && process.env.ADMIN_REQUIRE_TOTP==='true' && claims.firebase?.sign_in_second_factor!=='totp') {
    throw new AppError(403,'Administrator authenticator verification required. Sign in again.');
  }
  const provider = claims.firebase?.sign_in_provider;
  if (provider !== 'password' && provider !== 'google.com') {
    throw new AppError(403, 'Sign in with Google or email and password.');
  }
  let required = linkedUser?.authProvider;
  if (!required) {
    const identity = await getFirebaseAdminAuth().getUser(claims.uid);
    // Existing Firebase accounts with both credentials keep their password sign-in.
    required = identity.providerData.some(method => method.providerId === 'password') ? 'password' : provider;
  }
  const providerError = () => new AppError(409, required === 'google.com'
    ? 'Email already registered. Sign in with Google.'
    : 'Email already registered. Sign in with email and password.');
  if (provider !== required) throw providerError();
  if (linkedUser?.authProvider && linkedUser.email.toLowerCase() === claims.email.trim().toLowerCase()) return linkedUser;
  const user = await repo.syncFirebaseUser({
    firebaseUid: claims.uid,
    authProvider: required,
    email: claims.email,
    fullName: typeof claims.name === 'string' ? claims.name : undefined,
    photoURL: typeof claims.picture === 'string' ? claims.picture : undefined,
  });
  if (user.authProvider !== provider) {
    required = user.authProvider;
    throw providerError();
  }
  return user;
}

function optionalAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  if (req.headers.authorization) return requireAuth(req, res, next);
  next();
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    const user = await resolveAuthUserFromRequest(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    req.authUser = user;
    next();
  } catch (err) {
    if (err instanceof FirebaseConfigurationError) {
      res.status(503).json({ error: err.message });
      return;
    }
    if (err instanceof DatabaseUnavailableError) {
      res.status(503).json({ error: err.message });
      return;
    }
    if (err instanceof AppError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    res.status(401).json({ error: 'Invalid or expired Firebase sign-in. Please sign in again.' });
  }
}

function requireAdmin(permission: string, ...additional: string[]) {
  return async (req: AuthedRequest, res: Response, next: NextFunction) => {
  await requireAuth(req, res, () => {
    if (![permission, ...additional].every((key) => hasAdminPermission(req.authUser, key))) {
      res.status(403).json({ error: 'Administrator permission required.' });
      return;
    }
    next();
  });
  };
}

function requireCartDetailAccess(req: AuthedRequest) {
  if (['carts', 'customers', 'abandoned'].includes(String(req.query.view)) &&
      (!hasAdminPermission(req.authUser, 'manage_orders') || !hasAdminPermission(req.authUser, 'manage_customers'))) {
    throw new AppError(403, 'Order and customer permissions are required to view cart details.');
  }
}

export function createApp() {
  const app = express();
  app.use((req, res, next) => {
    if (req.hostname === 'design1.thingly.store') res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    next();
  });
  app.set('trust proxy', 1);

  app.use(
    helmet({
      frameguard: {action:'deny'},
      contentSecurityPolicy: IS_PRODUCTION ? {directives:{
        defaultSrc:["'self'"], baseUri:["'none'"], frameAncestors:["'none'"], objectSrc:["'none'"],
        scriptSrc:["'self'",'https://apis.google.com','https://www.gstatic.com','https://www.googletagmanager.com','https://www.google-analytics.com'],
        styleSrc:["'self'","'unsafe-inline'"],
        fontSrc:["'self'",'data:'],
        imgSrc:["'self'",'https:','data:','blob:'],mediaSrc:["'self'",'https:','blob:','data:'],
        connectSrc:["'self'",'https://*.googleapis.com','https://*.google-analytics.com','https://*.analytics.google.com',
          'https://*.googletagmanager.com','https://*.firebaseapp.com','https://www.gstatic.com','https://accounts.google.com'],
        frameSrc:["'self'",'https://*.firebaseapp.com','https://accounts.google.com','https://www.googletagmanager.com'],
        formAction:["'self'"]
      }} : false,
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  const allowedOrigins = buildAllowedOrigins();
  registerServerCard(app);
  registerPublicDirectory(app);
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

  const smallJson=express.json({limit:'256kb'});
  app.use((req,res,next)=>{
    if(req.method==='POST' && ['/api/admin/uploads/product-media','/api/uploads/review-media'].includes(req.path)) return next();
    smallJson(req,res,next);
  });

  app.use((req, res, next) => {
    const requestId = crypto.randomUUID();
    const startedAt = Date.now();
    res.setHeader('X-Request-Id', requestId);
    res.on('finish', () => {
      if (req.path === '/api/health') return;
      if (res.statusCode===429 || (req.path.startsWith('/api/admin/') && [401,403].includes(res.statusCode))) {
        console.warn(JSON.stringify({event:'security_denial',requestId,status:res.statusCode,admin:req.path.startsWith('/api/admin/')}));
      }
      console.info(JSON.stringify({
        level: 'info',
        requestId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Date.now() - startedAt,
      }));
    });
    next();
  });

  registerCatalogAgent(app,getPrisma);
  registerAgentServices(app,getPrisma);
  registerCommerce(app,getPrisma);
  app.get('/api/meta/config',(req,res)=>res.set('Cache-Control','no-store').json({pixelId:req.get('Sec-GPC')==='1'?null:pixelId()}));
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication requests. Please wait a few minutes.' },
  });
  const authMailLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, max: 8, standardHeaders: true, legacyHeaders: false,
    message: { error: 'Too many email requests. Please wait a few minutes.' },
  });
  const authMailCooldown = new Map<string, number>();
  const claimAuthMail = (kind: string, email: string) => {
    const now = Date.now();
    for (const [key, expires] of authMailCooldown) {
      if (expires <= now) authMailCooldown.delete(key);
    }
    const key = kind + ':' + crypto.createHash('sha256').update(email.toLowerCase()).digest('hex');
    if (authMailCooldown.has(key) || authMailCooldown.size >= 10000) return false;
    authMailCooldown.set(key, now + 60000);
    return true;
  };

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

  const cartActivityLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Cart activity limit reached. Please wait a few minutes.' },
  });

  // Health/readiness information excludes database credentials and provider secrets.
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

        },
        storageProvider: getMediaStorageProvider(),
        mediaStorageConfigured: isMediaStorageConfigured(),
        reviewVideoEncoderReady: await isReviewVideoEncoderReady(),
        reviewVideoBrowserEncodingEnabled: true,
        firebaseAdminConfigured: isFirebaseAdminConfigured(),
      });
    }),
  );

  app.get(
    '/api/auth/session',
    authLimiter,
    optionalAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      if (!req.authUser) {
        res.status(401).json({ error: 'A verified Firebase sign-in is required.' });
        return;
      }
      res.json({ user: req.authUser });
    }),
  );

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.authUser });
  });

  app.post('/api/auth/email/verification', authMailLimiter, asyncHandler(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const token = extractTokenFromRequest(req);
    if (!token) throw new AppError(401, 'Sign in again to verify your email.');
    const claims = await verifyFirebaseIdToken(token).catch(() => null);
    if (!claims?.email || claims.firebase.sign_in_provider !== 'password') {
      throw new AppError(401, 'An email and password sign-in is required.');
    }
    if (claims.email_verified) { res.sendStatus(204); return; }
    if (!brandedAuthEmailConfigured()) { res.json({ firebaseFallback: true }); return; }
    if (!claimAuthMail('verify', claims.email)) { res.sendStatus(202); return; }
    try {
      const url = await getFirebaseAdminAuth().generateEmailVerificationLink(claims.email);
      await sendBrandedAuthEmail('verification', claims.email, url);
    } catch {
      console.error('Branded verification email delivery failed.');
      throw new AppError(503, 'Could not send the verification email. Wait a minute and sign in to try again.');
    }
    res.sendStatus(202);
  }));

  app.post('/api/auth/email/password-reset', authMailLimiter, validateBody(bodySchemas.authPasswordReset),
    asyncHandler(async (req, res) => {
      res.set('Cache-Control', 'no-store');
      if (!brandedAuthEmailConfigured()) { res.json({ firebaseFallback: true }); return; }
      const email = req.body.email.toLowerCase();
      // Every request returns the same response before any account lookup.
      res.sendStatus(202);
      if (!claimAuthMail('reset', email)) return;
      void (async () => {
        const firebase = getFirebaseAdminAuth();
        const identity = await firebase.getUserByEmail(email);
        if (identity.disabled || !identity.providerData.some(method => method.providerId === 'password')) return;
        const account = await getRepo().getUserByFirebaseUid(identity.uid);
        if (account?.authProvider === 'google.com') return;
        const url = await firebase.generatePasswordResetLink(email);
        await sendBrandedAuthEmail('password-reset', email, url);
      })().catch(error => {
        if ((error as { code?: string }).code !== 'auth/user-not-found') {
          console.error('Branded password reset email delivery failed.');
        }
      });
    }));

  app.delete('/api/account', authLimiter, requireAuth, asyncHandler(async (req, res) => {
    const user = req.authUser!;
    if (user.role !== 'CUSTOMER') throw new AppError(403, 'Administrator accounts cannot be deleted here.');
    const claims = await verifyFirebaseIdToken(extractTokenFromRequest(req)!);
    if (Date.now() / 1000 - claims.auth_time > 300) throw new AppError(403, 'Verify your sign-in again before deleting your account.');
    const firebase = getFirebaseAdminAuth();
    await firebase.updateUser(claims.uid, { disabled: true });
    try {
      await getRepo().deleteCustomerAccount(user.uid, claims.uid);
    } catch (error) {
      await firebase.updateUser(claims.uid, { disabled: false });
      throw error;
    }
    try {
      await firebase.deleteUser(claims.uid);
    } catch {
      console.error(JSON.stringify({ event: 'deleted_customer_firebase_cleanup_failed', uid: claims.uid }));
    }
    res.clearCookie(CART_SESSION_COOKIE, { path: '/', secure: IS_PRODUCTION || req.secure, httpOnly: true, sameSite: 'lax' });
    res.sendStatus(204);
  }));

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
    validateBody(bodySchemas.couponValidation),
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
    rateLimit({windowMs:15*60000,limit:8,standardHeaders:true,legacyHeaders:false,message:{error:'Too many order attempts. Try again later.'}}),
    optionalAuth,
    validateBody(bodySchemas.checkout),
    asyncHandler(async (req: AuthedRequest, res) => {
      const payload = req.body as CheckoutPayload;
      if(req.authUser && req.authUser.email.toLowerCase()!==payload.customerEmail.trim().toLowerCase()){
        throw new AppError(400,'Please use your verified account email for this invoice.');
      }
      const cartSessionHash = await ensureRequestCartSession(req, res);
      const token=crypto.randomBytes(32).toString('hex');
      const result = await getRepo().createOrderCheckout({
        invoiceHash: receiptHash(token),
        payload,
        authUser: req.authUser,
        cartSessionHash,
      });
      res.setHeader('Cache-Control', 'private, no-store');
      if(!req.authUser && !result.idempotentReplay) {
        res.cookie(receiptCookie(result.order.orderNumber),token,{path:'/api/orders/invoice',httpOnly:true,
          secure:IS_PRODUCTION,sameSite:'strict',maxAge:3600000});
      }
      const meta=metaPurchase(req,result.order.total,result.idempotentReplay);
      res.status(result.idempotentReplay ? 200 : 201).json({...result,meta,order:customerOrder(result.order)});
    }),
  );

  app.post(
    '/api/cart/session',
    cartActivityLimiter,
    optionalAuth,
    validateBody(bodySchemas.cartSession),
    asyncHandler(async (req: AuthedRequest, res) => {
      const sessionHash = await ensureRequestCartSession(req, res);
      await getRepo().syncShoppingCart({
        sessionHash,
        userId: req.authUser?.uid,
        items: req.body.items,
      });
      res.json({ ok: true });
    }),
  );

  app.post(
    '/api/cart/events',
    cartActivityLimiter,
    optionalAuth,
    validateBody(bodySchemas.cartEvent),
    asyncHandler(async (req: AuthedRequest, res) => {
      const sessionHash = await ensureRequestCartSession(req, res);
      await getRepo().recordCartActivity({
        sessionHash,
        userId: req.authUser?.uid,
        eventKey: req.body.eventKey,
        type: req.body.type,
        searchTerm: req.body.searchTerm,
        resultCount: req.body.resultCount,
        traffic: req.body.traffic,
        productId: req.body.productId,
        variantId: req.body.variantId,
        quantity: req.body.quantity,
      });
      res.status(202).json({ ok: true });
    }),
  );

  app.get('/api/orders/invoice', trackLimiter, optionalAuth, validateQuery(querySchemas.orderLookup),
    asyncHandler(async (req:AuthedRequest,res)=>{
      res.setHeader('Cache-Control','private, no-store');
      const orderNumber=String(req.query.orderNumber).toUpperCase();
      let order;
      if(req.authUser) {
        order=await getRepo().lookupOrderForViewer({orderNumber,authUser:req.authUser});
      } else {
        const key=receiptCookie(orderNumber);
        const token=req.headers.cookie?.split(';').map(c=>c.trim()).find(c=>c.startsWith(key+'='))?.slice(key.length+1);
        if(!token || !/^[a-f0-9]{64}$/.test(token)) throw new AppError(401,'Sign in using your verified checkout email.');
        const row=await getPrisma().order.findFirst({where:{orderNumber,userId:null,invoiceHash:receiptHash(token),
          createdAt:{gte:new Date(Date.now()-3600000)}},include:{items:true}});
        if(!row) throw new AppError(403,'Invoice access expired. Sign in with your checkout email.');
        order=mapOrderToDto(row);
      }
      const file=await invoicePdf(order);
      res.attachment('Thingly-'+order.orderNumber.replace(/[^a-zA-Z0-9-]/g,'')+'.pdf').type('application/pdf').send(file);
    }));

  app.get(
    '/api/orders/lookup',
    trackLimiter,
    requireAuth,
    validateQuery(querySchemas.orderLookup),
    asyncHandler(async (req: AuthedRequest, res) => {
      const order = await getRepo().lookupOrderForViewer({
        orderNumber: String(req.query.orderNumber || ''),
        authUser: req.authUser,
      });
      res.json({ order:customerOrder(order) });
    }),
  );

  // Authenticated Customer Account Routes
  app.get(
    '/api/account/orders',
    requireAuth,
    validateQuery(querySchemas.accountOrders),
    asyncHandler(async (req: AuthedRequest, res) => {
      const orders = await getRepo().getAccountOrders(req.authUser!, req.query.view === 'active');
      res.json({ orders:orders.map(customerOrder) });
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
    validateBody(bodySchemas.address),
    asyncHandler(async (req: AuthedRequest, res) => {
      const addresses = await getRepo().createAccountAddress(req.authUser!.uid, req.body || {});
      res.status(201).json({ addresses });
    }),
  );

  app.delete(
    '/api/account/addresses/:id',
    requireAuth,
    validateParams(paramSchemas.id),
    asyncHandler(async (req: AuthedRequest, res) => {
      const addresses = await getRepo().deleteAccountAddress(req.authUser!.uid, req.params.id);
      res.json({ addresses });
    }),
  );

  app.put(
    '/api/account/profile',
    requireAuth,
    validateBody(bodySchemas.profile),
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = await getRepo().updateAccountProfile(req.authUser!.uid, req.body || {});
      res.json({ user });
    }),
  );

  app.get('/api/account/reviews', requireAuth, asyncHandler(async (req: AuthedRequest,res)=>{
    res.setHeader('Cache-Control','private, no-store');
    res.json({reviews:await getRepo().customerReviews(req.authUser!.uid)});
  }));
  app.put('/api/reviews/:id', requireAuth, validateParams(paramSchemas.id), validateBody(bodySchemas.review),
    asyncHandler(async (req: AuthedRequest,res)=>{
      res.json({review:await getRepo().createCustomerReview(req.authUser!,req.body,req.params.id)});
    }));
  app.delete('/api/reviews/:id', requireAuth, validateParams(paramSchemas.id),
    asyncHandler(async (req: AuthedRequest, res) => {
      await getRepo().deleteCustomerReview(req.authUser!.uid, req.params.id);
      res.status(204).end();
    }));

  // Verified buyer reviews and Hostinger filesystem uploads.
  app.post(
    '/api/reviews',
    requireAuth,
    validateBody(bodySchemas.review),
    asyncHandler(async (req: AuthedRequest, res) => {
      const review = await getRepo().createCustomerReview(req.authUser!, req.body || {});
      res.status(201).json({ review });
    }),
  );

  app.post(
    '/api/uploads/review-media',
    uploadLimiter,
    requireAuth,
    express.raw({ type: ['application/octet-stream', 'video/mp4', 'video/webm'], limit: '8mb', inflate: false }),
    express.json({limit:'12mb'}),
    asyncHandler(async (req, res) => {
      let bytes: Buffer;
      if (Buffer.isBuffer(req.body)) {
        bytes = req.body;
      } else {
        const parsed = bodySchemas.upload.safeParse(req.body);
        if (!parsed.success) throw new AppError(400, 'Select a valid photo or video.');
        try { bytes = parseValidatedMediaDataUrl(parsed.data.dataUrl, 'image-or-video').buffer; }
        catch { throw new AppError(422, 'This media file is invalid or too large.'); }
      }
      const browserEncoding = req.is('video/mp4') ? 'mp4' : req.is('video/webm') ? 'webm' : undefined;
      const uploaded = await processReviewMedia(bytes, browserEncoding);
      res.status(201).json({
        media: {
          id: uploaded.fileName,
          type: uploaded.mediaType,
          url: uploaded.url,
        },
      });
    }),
  );

  // Admin Workspace Routes (Strictly authenticated via signed session + MySQL ADMIN role)
  app.get(
    '/api/admin/overview',
    requireAdmin('view_analytics'),
    asyncHandler(async (req, res) => {
      const overview = await getRepo().getAdminOverview(req.authUser!);
      res.json(overview);
    }),
  );

  registerAdvancedAnalytics(app, getPrisma, requireAdmin, rateLimit({ windowMs: 60000, limit: 30, standardHeaders: true, legacyHeaders: false }), asyncHandler);
  registerExportCentre(app, getPrisma, requireAdmin('view_analytics'), asyncHandler);
  registerAnalyst(app,getPrisma,requireAdmin('view_analytics'),rateLimit({windowMs:60000,limit:12,standardHeaders:true,legacyHeaders:false}),asyncHandler);

  app.get('/api/admin/analytics/sales', requireAdmin('view_analytics'), validateQuery(querySchemas.analyticsRange), asyncHandler(async (req, res) => {
    res.json(await getBusinessAnalytics().getSales(parseAnalyticsRange(req.query)));
  }));

  app.get('/api/admin/analytics/sales/orders', requireAdmin('view_analytics', 'manage_orders'), validateQuery(querySchemas.salesOrders), asyncHandler(async (req, res) => {
    res.json(await getBusinessAnalytics().getSalesOrders({
      range: parseAnalyticsRange(req.query), page: Number(req.query.page), pageSize: Number(req.query.pageSize),
      status: req.query.status as 'PENDING' | 'PROCESSING' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED' | undefined,
      paymentMethod: req.query.paymentMethod as 'ONLINE' | 'COD' | undefined,
      sort: req.query.sort as 'newest' | 'oldest' | 'amount',
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      customerKey: typeof req.query.customerKey === 'string' ? req.query.customerKey : undefined,
    }));
  }));

  app.get('/api/admin/analytics/customers', requireAdmin('view_analytics'), validateQuery(querySchemas.analyticsRange), asyncHandler(async (req, res) => {
    const sort = req.query.sort === 'orders' || req.query.sort === 'lastPurchase' ? req.query.sort : 'spent';
    res.json(await getBusinessAnalytics().getCustomers(parseAnalyticsRange(req.query), Number(req.query.page), Number(req.query.pageSize), sort, hasAdminPermission(req.authUser, 'manage_customers')));
  }));

  app.get('/api/admin/analytics/products', requireAdmin('view_analytics'), validateQuery(querySchemas.analyticsRange), asyncHandler(async (req, res) => {
    const sort = ['units', 'cartAdds', 'conversion', 'customers', 'profit', 'stock'].includes(String(req.query.sort)) ? req.query.sort as 'units' | 'cartAdds' | 'conversion' | 'customers' | 'profit' | 'stock' : 'revenue';
    const categoryId = typeof req.query.categoryId === 'string' ? req.query.categoryId : undefined;
    res.json(await getBusinessAnalytics().getProducts(parseAnalyticsRange(req.query), Number(req.query.page), Number(req.query.pageSize), sort, categoryId));
  }));

  app.get('/api/admin/analytics/profit', requireAdmin('view_analytics'), validateQuery(querySchemas.analyticsRange), asyncHandler(async (req, res) => {
    res.json(await getBusinessAnalytics().getProfit(parseAnalyticsRange(req.query)));
  }));

  app.get('/api/admin/analytics/product-categories', requireAdmin('view_analytics'), asyncHandler(async (_req, res) => {
    const categories = await getPrisma().category.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } });
    res.json({ categories });
  }));

  app.get('/api/admin/analytics/cart-funnel', requireAdmin('view_analytics'), validateQuery(querySchemas.analyticsRange), asyncHandler(async (req, res) => {
    res.json(await getBusinessAnalytics().getCartFunnel(parseAnalyticsRange(req.query)));
  }));

  app.get('/api/admin/analytics/cart', requireAdmin('view_analytics'), validateQuery(querySchemas.analyticsCart), asyncHandler(async (req, res) => {
    requireCartDetailAccess(req);
    const range = parseAnalyticsRange(req.query);
    res.json(await getRepo().getCartAnalytics({
      view: req.query.view as 'overview' | 'carts' | 'products' | 'customers' | 'abandoned',
      from: range.start,
      to: new Date(range.endExclusive.getTime() - 1),
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      status: req.query.status as 'ACTIVE' | 'ABANDONED' | 'CONVERTED' | undefined,
      sort: req.query.sort as 'uniqueCustomers' | 'quantity' | 'activeCarts' | 'abandonedCarts' | 'potentialRevenue' | 'conversionRate',
      page: Number(req.query.page),
      pageSize: Number(req.query.pageSize),
    }));
  }));

  app.get('/api/admin/expenses/categories', requireAdmin('view_analytics'), asyncHandler(async (_req, res) => {
    res.json({ categories: await getBusinessAnalytics().listExpenseCategories() });
  }));

  app.post('/api/admin/expenses/categories', requireAdmin('manage_settings'), validateBody(bodySchemas.expenseCategory), asyncHandler(async (req: AuthedRequest, res) => {
    res.status(201).json({ category: await getBusinessAnalytics().createExpenseCategory(req.body, req.authUser!.uid) });
  }));

  app.put('/api/admin/expenses/categories/:id', requireAdmin('manage_settings'), validateParams(paramSchemas.expenseId), validateBody(bodySchemas.expenseCategoryUpdate), asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ category: await getBusinessAnalytics().updateExpenseCategory(req.params.id, req.body, req.authUser!.uid) });
  }));

  app.get('/api/admin/expenses', requireAdmin('view_analytics'), validateQuery(querySchemas.expenses), asyncHandler(async (req, res) => {
    res.json(await getBusinessAnalytics().listExpenses({
      range: parseAnalyticsRange(req.query), page: Number(req.query.page), pageSize: Number(req.query.pageSize),
      ...(typeof req.query.categoryId === 'string' ? { categoryId: req.query.categoryId } : {}),
    }));
  }));

  app.post('/api/admin/expenses', requireAdmin('manage_settings'), validateBody(bodySchemas.businessExpense), asyncHandler(async (req: AuthedRequest, res) => {
    res.status(201).json({ expense: await getBusinessAnalytics().createExpense(req.body, req.authUser!.uid) });
  }));

  app.put('/api/admin/expenses/:id', requireAdmin('manage_settings'), validateParams(paramSchemas.expenseId), validateBody(bodySchemas.businessExpenseUpdate), asyncHandler(async (req: AuthedRequest, res) => {
    res.json({ expense: await getBusinessAnalytics().updateExpense(req.params.id, req.body, req.authUser!.uid) });
  }));

  app.delete('/api/admin/expenses/:id', requireAdmin('manage_settings'), validateParams(paramSchemas.expenseId), asyncHandler(async (req: AuthedRequest, res) => {
    await getBusinessAnalytics().deleteExpense(req.params.id, req.authUser!.uid);
    res.status(204).end();
  }));

  app.get(
    '/api/admin/cart-analytics/export.csv',
    requireAdmin('view_analytics'),
    validateQuery(querySchemas.cartExport),
    asyncHandler(async (req, res) => {
      if (!hasAdminPermission(req.authUser, 'manage_orders') || !hasAdminPermission(req.authUser, 'manage_customers')) {
        res.status(403).json({ error: 'Order and customer permissions are required to export cart contact details.' });
        return;
      }
      const from = req.query.from ? new Date(String(req.query.from)) : new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
      const to = req.query.to ? new Date(String(req.query.to)) : new Date();
      const csv = await getRepo().exportCartAnalytics({ type: req.query.type as 'carts' | 'customers', from, to, status: req.query.status as 'ACTIVE' | 'ABANDONED' | 'CONVERTED' | undefined });
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="thingly-cart-${req.query.type}-${new Date().toISOString().slice(0, 10)}.csv"`);
      res.send(csv);
    }),
  );

  app.get(
    '/api/admin/cart-analytics/customer-history',
    requireAdmin('view_analytics', 'manage_orders', 'manage_customers'),
    validateQuery(querySchemas.cartCustomerHistory),
    asyncHandler(async (req, res) => {
      const data = await getRepo().getCustomerCartHistory(String(req.query.key));
      res.json(data);
    }),
  );

  app.get(
    '/api/admin/cart-analytics/carts/:cartId',
    requireAdmin('view_analytics', 'manage_orders', 'manage_customers'),
    validateParams(paramSchemas.cartId),
    asyncHandler(async (req, res) => {
      res.json({ cart: await getRepo().getCartAnalyticsCartDetail(req.params.cartId) });
    }),
  );

  app.get(
    '/api/admin/cart-analytics',
    requireAdmin('view_analytics'),
    validateQuery(querySchemas.cartAnalytics),
    asyncHandler(async (req, res) => {
      requireCartDetailAccess(req);
      const from = req.query.from ? new Date(String(req.query.from)) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const to = req.query.to ? new Date(String(req.query.to)) : new Date();
      const data = await getRepo().getCartAnalytics({
        view: req.query.view as 'overview' | 'carts' | 'products' | 'customers' | 'abandoned',
        from,
        to,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        status: req.query.status as 'ACTIVE' | 'ABANDONED' | 'CONVERTED' | undefined,
        sort: req.query.sort as 'uniqueCustomers' | 'quantity' | 'activeCarts' | 'abandonedCarts' | 'potentialRevenue' | 'conversionRate',
        page: Number(req.query.page || 1),
        pageSize: Number(req.query.pageSize || 25),
      });
      res.json(data);
    }),
  );

  app.put(
    '/api/admin/cart-analytics/settings',
    requireAdmin('manage_settings'),
    validateBody(bodySchemas.cartAbandonmentSettings),
    asyncHandler(async (req: AuthedRequest, res) => {
      const minutes = await getRepo().updateCartAbandonmentThreshold(req.body.abandonedAfterMinutes, req.authUser!.uid);
      res.json({ abandonedAfterMinutes: minutes });
    }),
  );

  app.post(
    '/api/admin/uploads/product-media',
    uploadLimiter,
    requireAdmin('manage_products'),
    express.json({limit:'12mb'}),
    validateBody(bodySchemas.upload),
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
    requireAdmin('manage_products'),
    validateBody(bodySchemas.mediaRename),
    asyncHandler(async (req, res) => {
      const currentUrl = String(req.body?.currentUrl || '').trim();
      const newName = String(req.body?.newName || '').trim();
      if (!currentUrl || !newName) {
        throw new AppError(400, 'Current image URL and new name are required.');
      }

      const result = await getRepo().renameProductMediaLabel({ currentUrl, newName, actorUserId: req.authUser!.uid });
      res.json(result);
    }),
  );

  app.delete(
    '/api/admin/media',
    requireAdmin('manage_products'),
    validateBody(bodySchemas.mediaDelete),
    asyncHandler(async (req: AuthedRequest, res) => {
      const targetUrl = String(req.body?.url || '').trim();
      if (!targetUrl) throw new AppError(400, 'Image URL is required.');
      const media = await getRepo().getProductMediaByUrl(targetUrl);
      let assetDeleted = false;
      if (media.storageKey && media.referenceCount === 1) {
        assetDeleted = await deleteStoredMediaAsset(media.storageKey);
        if (!assetDeleted) throw new AppError(500, 'Hostinger could not remove this media file.');
      }
      await getRepo().deleteProductMediaById(media.id, req.authUser!.uid);
      res.json({ ok: true, unlinked: true, assetDeleted });
    }),
  );

  app.post(
    '/api/admin/products',
    requireAdmin('manage_products'),
    validateBody(bodySchemas.productCreate),
    asyncHandler(async (req: AuthedRequest, res) => {
      const product = await getRepo().createProduct((req.body || {}) as Record<string, unknown>, req.authUser!.uid);
      res.status(201).json({ product });
    }),
  );

  app.put(
    '/api/admin/products/:id',
    requireAdmin('manage_products'),
    validateParams(paramSchemas.id),
    validateBody(bodySchemas.productUpdate),
    asyncHandler(async (req: AuthedRequest, res) => {
      const product = await getRepo().updateProduct(
        req.params.id,
        (req.body || {}) as Record<string, unknown>,
        req.authUser!.uid,
      );
      res.json({ product });
    }),
  );

  app.patch(
    '/api/admin/products/:id/stock',
    requireAdmin('manage_products'),
    validateParams(paramSchemas.id),
    validateBody(bodySchemas.productStock),
    asyncHandler(async (req: AuthedRequest, res) => {
      const product = await getRepo().updateProductStock(req.params.id, req.body || {}, req.authUser!.uid);
      res.json({ product });
    }),
  );

  app.delete(
    '/api/admin/products/:id',
    requireAdmin('manage_products'),
    validateParams(paramSchemas.id),
    asyncHandler(async (req: AuthedRequest, res) => {
      await getRepo().deleteProduct(req.params.id, req.authUser!.uid);
      res.json({ ok: true });
    }),
  );

  app.post(
    '/api/admin/products/bulk',
    requireAdmin('manage_products'),
    validateBody(bodySchemas.productBulk),
    asyncHandler(async (req: AuthedRequest, res) => {
      await getRepo().bulkUpdateProducts(req.body || {}, req.authUser!.uid);
      res.json({ ok: true });
    }),
  );

  app.post(
    '/api/admin/categories',
    requireAdmin('manage_categories'),
    validateBody(bodySchemas.category),
    asyncHandler(async (req: AuthedRequest, res) => {
      const category = await getRepo().createCategory(req.body || {}, req.authUser!.uid);
      res.status(201).json({ category });
    }),
  );

  app.put(
    '/api/admin/categories/:id',
    requireAdmin('manage_categories'),
    validateParams(paramSchemas.id),
    validateBody(bodySchemas.categoryUpdate),
    asyncHandler(async (req: AuthedRequest, res) => {
      const category = await getRepo().updateCategory(req.params.id, req.body || {}, req.authUser!.uid);
      res.json({ category });
    }),
  );

  app.delete(
    '/api/admin/categories/:id',
    requireAdmin('manage_categories'),
    validateParams(paramSchemas.id),
    asyncHandler(async (req: AuthedRequest, res) => {
      await getRepo().deleteCategory(req.params.id, req.authUser!.uid);
      res.json({ ok: true });
    }),
  );

  app.put(
    '/api/admin/orders/:id',
    requireAdmin('manage_orders'),
    validateParams(paramSchemas.id),
    validateBody(bodySchemas.orderUpdate),
    asyncHandler(async (req: AuthedRequest, res) => {
      const changesPayment = ['paymentStatus', 'paymentNotes', 'refundAmount'].some((key) => req.body[key] !== undefined);
      if (changesPayment && !hasAdminPermission(req.authUser, 'verify_payments')) {
        throw new AppError(403, 'Payment verification permission required.');
      }
      const order = await getRepo().updateAdminOrder(req.params.id, req.authUser!.uid, {
        fulfillmentStatus: req.body?.fulfillmentStatus as FulfillmentStatus | undefined,
        trackingCarrier: req.body?.trackingCarrier,
        trackingNumber: req.body?.trackingNumber,
        refundAmount: req.body.refundAmount,
        expectedRefundedAmount: req.body.expectedRefundedAmount,
        paymentStatus: req.body?.paymentStatus as PaymentStatus | undefined,
        paymentNotes: req.body?.paymentNotes,
      });
      res.json({ order });
    }),
  );

  app.post(
    '/api/admin/payments/:orderId/verify',
    requireAdmin('verify_payments'),
    validateParams(paramSchemas.orderId),
    validateBody(bodySchemas.paymentDecision),
    asyncHandler(async (req: AuthedRequest, res) => {
      const decision = req.body?.decision === 'REJECTED' ? 'REJECTED' : 'PAID';
      if(decision==='REJECTED' && !hasAdminPermission(req.authUser,'manage_orders')) {
        throw new AppError(403,'Rejecting a payment also cancels the order. Order management permission required.');
      }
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
    requireAdmin('manage_coupons'),
    validateBody(bodySchemas.couponCreate),
    asyncHandler(async (req: AuthedRequest, res) => {
      const coupon = await getRepo().createCoupon(req.body || {}, req.authUser!.uid);
      res.status(201).json({ coupon });
    }),
  );

  app.put(
    '/api/admin/coupons/:id',
    requireAdmin('manage_coupons'),
    validateParams(paramSchemas.id),
    validateBody(bodySchemas.couponUpdate),
    asyncHandler(async (req: AuthedRequest, res) => {
      const coupon = await getRepo().updateCoupon(req.params.id, req.body || {}, req.authUser!.uid);
      res.json({ coupon });
    }),
  );

  app.delete(
    '/api/admin/coupons/:id',
    requireAdmin('manage_coupons'),
    validateParams(paramSchemas.id),
    asyncHandler(async (req: AuthedRequest, res) => {
      await getRepo().deleteCoupon(req.params.id, req.authUser!.uid);
      res.json({ ok: true });
    }),
  );

  app.post(
    '/api/admin/reviews',
    requireAdmin('manage_reviews'),
    validateBody(bodySchemas.adminReview),
    asyncHandler(async (req: AuthedRequest, res) => {
      const review = await getRepo().createAdminReview(req.authUser!, req.body || {});
      res.status(201).json({ review });
    }),
  );

  app.put(
    '/api/admin/reviews/:id',
    requireAdmin('manage_reviews'),
    validateParams(paramSchemas.id),
    validateBody(bodySchemas.reviewUpdate),
    asyncHandler(async (req: AuthedRequest, res) => {
      const review = await getRepo().updateAdminReview(req.params.id, req.body || {}, req.authUser!.uid);
      res.json({ review });
    }),
  );

  app.delete(
    '/api/admin/reviews/:id',
    requireAdmin('manage_reviews'),
    validateParams(paramSchemas.id),
    asyncHandler(async (req: AuthedRequest, res) => {
      await getRepo().deleteAdminReview(req.params.id, req.authUser!.uid);
      res.json({ ok: true });
    }),
  );

  app.put(
    '/api/admin/tag-rules',
    requireAdmin('manage_settings'),
    validateBody(bodySchemas.tagRules),
    asyncHandler(async (req: AuthedRequest, res) => {
      const settings = await getRepo().updateTagRules(
        (req.body || {}) as Partial<TagRulesSettings>,
        req.authUser!.uid,
      );
      res.json({ settings });
    }),
  );

  app.put(
    '/api/admin/settings',
    requireAdmin('manage_settings'),
    validateBody(bodySchemas.settings),
    asyncHandler(async (req: AuthedRequest, res) => {
      const settings = await getRepo().updateStoreSettings(
        (req.body || {}) as Partial<StoreSettings>,
        req.authUser!.uid,
      );
      res.json({ settings });
    }),
  );

  // Keep media requests out of the storefront's HTML fallback, including missing files.
  const storedMedia = express.static(getMediaStorageDirectory(), {
    dotfiles: 'deny', index: false, redirect: false, maxAge: IS_PRODUCTION ? '1d' : 0,
  });
  app.use('/uploads', (req, res, next) => {
    if (!getStorageKeyFromUrl('/uploads' + req.path)) {
      res.sendStatus(404);
      return;
    }
    storedMedia(req, res, next);
  }, (_req, res) => { res.sendStatus(404); });

  // Unknown API endpoints return JSON 404 instead of SPA index.html
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Centralized error handler mapping Prisma / Validation / DB unavailability cleanly
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const bodyError=(err as {type?:string})?.type;
    if(bodyError==='entity.too.large'||bodyError==='entity.parse.failed'){
      res.status(bodyError==='entity.too.large'?413:400).json({error:'Invalid or oversized request.'});
      return;
    }
    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        error: err.message,
        ...(err.fieldErrors ? { fieldErrors: err.fieldErrors } : {}),
      });
      return;
    }

    if (err instanceof AnalyticsServiceError) {
      res.status(err.statusCode).json({ error: err.message });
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
      console.error('Unhandled server error', {requestId:res.getHeader('X-Request-Id')});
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
      res.set('Cache-Control','no-cache').sendFile(indexFile);
    } else {
      res.status(500).send('Production build missing dist/index.html. Run npm run build.');
    }
  };

  const siteOrigin = (process.env.APP_URL || 'https://thingly.store').replace(/\/+$/, '');
  const htmlEscape = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const replaceHeadMeta = (html: string, attribute: 'name' | 'property', key: string, content: string) => {
    const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const expression = new RegExp(`<meta\\s+${attribute}=["']${escapedKey}["'][^>]*\\/?\\s*>`, 'i');
    const tag = `<meta ${attribute}="${key}" content="${htmlEscape(content)}" />`;
    return expression.test(html)
      ? html.replace(expression, ()=>tag)
      : html.replace('</head>', ()=>`  ${tag}\n  </head>`);
  };
  const renderSeoIndex = (input: {
    title: string;
    description: string;
    url: string;
    image: string;
    type: 'website' | 'product';
    indexable?: boolean;
    schema?: Record<string, unknown>;
    body?:string;
  }) => {
    const indexFile = path.join(distDir, 'index.html');
    if (!fs.existsSync(indexFile)) return null;
    let html = fs.readFileSync(indexFile, 'utf8');
    const description = input.description.slice(0, 300);
    html = html.replace(/<title>[\s\S]*?<\/title>/i, ()=>`<title>${htmlEscape(input.title)}</title>`);
    html = replaceHeadMeta(html, 'name', 'description', description);
    html = replaceHeadMeta(html, 'name', 'robots', input.indexable === false ? 'noindex,nofollow' : 'index,follow');
    html = replaceHeadMeta(html, 'property', 'og:site_name', 'Thingly');
    html = replaceHeadMeta(html, 'property', 'og:title', input.title);
    html = replaceHeadMeta(html, 'property', 'og:description', description);
    html = replaceHeadMeta(html, 'property', 'og:type', input.type);
    html = replaceHeadMeta(html, 'property', 'og:url', input.url);
    html = replaceHeadMeta(html, 'property', 'og:image', input.image);
    html = replaceHeadMeta(html, 'property', 'og:image:alt', input.title);
    html = replaceHeadMeta(html, 'name', 'twitter:card', 'summary_large_image');
    html = replaceHeadMeta(html, 'name', 'twitter:title', input.title);
    html = replaceHeadMeta(html, 'name', 'twitter:description', description);
    html = replaceHeadMeta(html, 'name', 'twitter:image', input.image);
    const canonicalTag = `<link rel="canonical" href="${htmlEscape(input.url)}" />`;
    const canonicalPattern = /<link\s+rel=["']canonical["'][^>]*\/?\s*>/i;
    html = canonicalPattern.test(html)
      ? html.replace(canonicalPattern, canonicalTag)
      : html.replace('</head>', `  ${canonicalTag}\n  </head>`);
    if (input.schema) {
      const safeSchema = JSON.stringify(input.schema).replace(/</g, '\\u003c');
      html = html.replace(/<script[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/i, '');
      html = html.replace('</head>', ()=>`  <script id="thingly-seo-schema" type="application/ld+json">${safeSchema}</script>\n  </head>`);
    }
    const body=input.body??'<main><h1>'+escapeHtml(input.title.split(' | ')[0])+'</h1></main>';
    return html.replace('<div id="root"></div>',()=>'<div id="root">'+body+'</div>');
  };

  const settings=async()=>mapSettingValueToDto((await getPrisma().storeSetting.findUnique({where:{key:'store_settings'}}))?.value);
  function advertise(res:Response,url:string){
    res.vary('Accept');
    res.set('Link','<'+siteOrigin+'/.well-known/api-catalog>; rel="api-catalog", <'+siteOrigin+'/llms.txt>; rel="describedby"; type="text/plain", <'+url+'>; rel="alternate"; type="text/markdown", <'+siteOrigin+'/.well-known/mcp/server-card.json>; rel="service-desc"; type="application/json"');
  }
  const wantsMarkdown=(req:Request)=>req.accepts(['text/html','text/markdown'])==='text/markdown';
  app.get('/llms.txt',asyncHandler(async(_req,res)=>{
    res.type('text/plain').send(llms(siteOrigin,(await settings()).contactEmail));
  }));

  if(IS_PRODUCTION) app.get(['/','/shop','/about','/contact','/terms'],asyncHandler(async(req,res)=>{
    const pathname=req.path.replace(/\/+$/,'')||'/';
    const page=infoPage(pathname);
    const [config,rows]=await Promise.all([settings(),page?[]:getPrisma().product.findMany({
      where:visible,select:{name:true,slug:true,price:true,stock:true,preorder:true,media:{where:{mediaType:'IMAGE'},select:{url:true},orderBy:{sortOrder:'asc'},take:1}},
      orderBy:[{createdAt:'desc'},{id:'asc'}],take:pathname==='/'?12:100
    })]);
    const items=rows.map(p=>({title:p.name,slug:p.slug,basePrice:Number(p.price),stock:p.stock,preorder:p.preorder,images:p.media.map(m=>m.url)}));
    const url=siteOrigin+pathname;
    const hero=config.heroSection?.enabled===false?undefined:config.heroSection?.slides?.[0]??{title:config.heroTitle,subtitle:config.heroSubtitle};
    const copy=publicCopy(pathname,siteOrigin,config.contactEmail,items,undefined,hero);
    advertise(res,url);
    if(wantsMarkdown(req)){res.type('text/markdown').send(searchMetadata+copy.md);return;}
    const html=renderSeoIndex({
      title:page?page.title+' | Thingly':pathname==='/'?homeTitle:shopTitle,
      description:page?.description??intro,url,type:'website',body:copy.html,
      image:siteOrigin+'/products/hero_starry_projector_1797063300249.jpg',
      schema:storeGraph(pathname,items,config.contactEmail,siteOrigin)
    });
    if(!html){serveBuiltDist(res);return;}
    res.set('Cache-Control','no-cache').type('html').send(html);
  }));

  app.get('/favicon.ico',(_req,res)=>res.redirect(301,'/thingly-favicon-9b6e00c2.jpeg'));

  app.get('/robots.txt', (_req, res) => {
    res.type('text/plain').send([
      'User-agent: *',
      'Allow: /',
      'Content-Signal: search=yes, ai-train=no',
      'Disallow: /api/',
      `Sitemap: ${siteOrigin}/sitemap.xml`,
      '',
    ].join('\n'));
  });

  app.get('/sitemap.xml', asyncHandler(async (_req, res) => {
    const products = await getPrisma().product.findMany({
      where: visible,
      select: {
        slug: true, updatedAt: true,
        media: { where: { mediaType: 'IMAGE' }, select: { url: true }, orderBy: { sortOrder: 'asc' }, take: 20 },
      },
      orderBy: { updatedAt: 'desc' },
    });
    const pages = [
      { url: `${siteOrigin}/` },
      { url: `${siteOrigin}/shop` },
      { url: `${siteOrigin}/about` },
      {url:siteOrigin+'/contact'},
      {url:siteOrigin+'/terms'},
      ...products.map((product) => ({
        url: `${siteOrigin}/product/${encodeURIComponent(product.slug)}`,
        lastmod: product.updatedAt.toISOString().slice(0, 10),
        images: [...new Set(product.media.map(media=>searchImage(media.url,siteOrigin))
          .filter((url):url is string=>Boolean(url)))],
      })),
    ];
    const entries = pages.map((page) =>
      `  <url><loc>${htmlEscape(page.url)}</loc>${'lastmod' in page ? `<lastmod>${page.lastmod}</lastmod>` : ''}${
        'images' in page ? page.images.map(url=>`<image:image><image:loc>${htmlEscape(url)}</image:loc></image:image>`).join('') : ''
      }</url>`,
    ).join('\n');
    res.type('application/xml').set('Cache-Control', 'public, max-age=600').send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${entries}\n</urlset>`,
    );
  }));

  app.get('/product/:slug', asyncHandler(async (req, res) => {
    const product = await getPrisma().product.findFirst({
      where: { slug: req.params.slug, ...visible },
      include: {
        category: { select: { name: true } },
        variants:{select:{name:true,price:true,stock:true},orderBy:{sortOrder:'asc'}},
        media: { where: { mediaType: 'IMAGE' }, orderBy: { sortOrder: 'asc' }, select: { url: true } },
      },
    });
    if (!product) {
      res.status(404);
      const missingPage = renderSeoIndex({
        title: 'Product not found | Thingly',
        description: 'This product could not be found in the Thingly store.',
        url: `${siteOrigin}/product/${encodeURIComponent(req.params.slug)}`,
        image: `${siteOrigin}/products/hero_starry_projector_1797063300249.jpg`,
        type: 'website',
        indexable: false,
      });
      if (missingPage) res.set('Cache-Control','no-cache').type('html').send(missingPage);
      else serveBuiltDist(res);
      return;
    }

    const url = `${siteOrigin}/product/${encodeURIComponent(product.slug)}`;
    const images=product.media.map(media=>searchImage(media.url,siteOrigin)).filter(Boolean);
    const image=images[0]??siteOrigin+'/products/hero_starry_projector_1797063300249.jpg';
    const description = (product.shortDescription || product.description).replace(/\s+/g, ' ').trim();
    const schema: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: product.name,
      description,
      sku: product.sku,
      category: product.category.name,
      image: images,
      brand: { '@type': 'Brand', name: 'Thingly' },
      offers: {
        '@type': 'Offer',
        url,
        priceCurrency: 'BDT',
        price: product.price.toString(),
        availability: productAvailability(product.stock,product.preorder),
        itemCondition: 'https://schema.org/NewCondition',
      },
    };
    const rating = Number(product.rating);
    if (rating > 0 && product.reviewCount > 0) {
      schema.aggregateRating = { '@type': 'AggregateRating', ratingValue: rating, reviewCount: product.reviewCount };
    }
    const title = productSearchTitle(product.slug,product.name);
    const copy=publicCopy(req.path,siteOrigin,(await settings()).contactEmail,[],{
      title:product.name,description:product.description,price:product.price.toFixed(2),sku:product.sku,stock:product.stock,preorder:product.preorder,
      variants:product.variants.map(v=>({...v,price:v.price.toFixed(2)}))
    });
    advertise(res,url);
    if(wantsMarkdown(req)){res.type('text/markdown').send(searchMetadata+copy.md);return;}
    const html = renderSeoIndex({ title, description, url, image, type: 'product', schema,body:copy.html });
    if (!html) {
      res.status(500).send('Production build missing dist/index.html. Run npm run build.');
      return;
    }
    res.set('Cache-Control','no-cache').type('html').send(html);
  }));

  if (IS_PRODUCTION) {
    app.use(express.static(distDir, { index: false }));
    app.get('*', (req, res) => {
      const pathname = req.path.replace(/\/+$/, '') || '/';
      const isEmailAction = pathname === authActionPath;
      if (isEmailAction) res.set('Referrer-Policy', 'no-referrer');
      const isPrivate = isEmailAction || pathname === '/checkout' || pathname === '/account' || pathname === '/track-order' ||
        pathname.startsWith('/admin') || pathname.startsWith('/order/');
      const heading=isEmailAction?'Account security':pathname==='/checkout'?'Checkout':pathname==='/account'?'Your account':
        pathname==='/track-order'?'Track your order':pathname.startsWith('/admin')?'Administrator access':
        pathname.startsWith('/order/')?'Order confirmation':'Page not found';
      const page={title:heading+' | Thingly',description:heading,url:siteOrigin+pathname};
      const html = renderSeoIndex({
        ...page,
        image: `${siteOrigin}/products/hero_starry_projector_1797063300249.jpg`,
        type: 'website',
        indexable: false,
      });
      if (!html) {
        serveBuiltDist(res);
        return;
      }
      if (!isPrivate) res.status(404);
      res.set('Cache-Control',isEmailAction?'no-store':'no-cache').type('html').send(html);
    });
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

export function startServer() {
  const app = createApp();
  attachFrontendRoutes(app);
  if (process.env.DATABASE_URL) {
    startExportWorker(getPrisma);
    startReceiptWorker(getPrisma());
    startFulfillmentEmailWorker(getPrisma());
  }
  return app.listen(port, process.env.APP_BIND_HOST?.trim() || '0.0.0.0', () => {
    console.log(`Server listening on port ${port} (${IS_PRODUCTION ? 'production' : 'development'})`);
  });
}
