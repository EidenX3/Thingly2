// server.ts
import "dotenv/config";
import fs2 from "node:fs";
import path2 from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";
import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";

// server/firebase-admin.ts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  cert,
  getApp,
  getApps,
  initializeApp
} from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
function readPublicFirebaseProjectId() {
  if (process.env.FIREBASE_PROJECT_ID?.trim()) {
    return process.env.FIREBASE_PROJECT_ID.trim();
  }
  if (process.env.VITE_FIREBASE_PROJECT_ID?.trim()) {
    return process.env.VITE_FIREBASE_PROJECT_ID.trim();
  }
  try {
    const cfgPath = path.resolve(__dirname, "..", "firebase-applet-config.json");
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
      return parsed.projectId?.trim() || void 0;
    }
  } catch {
  }
  return void 0;
}
function parseServiceAccountFromEnv() {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    const jsonText = rawJson.startsWith("{") ? rawJson : Buffer.from(rawJson, "base64").toString("utf8");
    return JSON.parse(jsonText);
  }
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n").trim();
  if (projectId && clientEmail && privateKey) {
    return {
      projectId,
      clientEmail,
      privateKey
    };
  }
  return null;
}
function getFirebaseAdminApp() {
  if (getApps().length > 0) {
    return getApp();
  }
  const serviceAccount = parseServiceAccountFromEnv();
  if (serviceAccount) {
    return initializeApp({
      credential: cert(serviceAccount),
      projectId: serviceAccount.projectId || readPublicFirebaseProjectId()
    });
  }
  const projectId = readPublicFirebaseProjectId();
  if (!projectId) {
    throw new Error(
      "Firebase Admin is not configured. Set FIREBASE_PROJECT_ID (or FIREBASE_SERVICE_ACCOUNT_JSON)."
    );
  }
  return initializeApp({ projectId });
}
function getFirebaseAdminAuth() {
  return getAuth(getFirebaseAdminApp());
}
async function verifyFirebaseIdToken(idToken) {
  const token = idToken.trim();
  if (!token) {
    throw new Error("Firebase ID token is required.");
  }
  const auth = getFirebaseAdminAuth();
  const decoded = await auth.verifyIdToken(token);
  const email = typeof decoded.email === "string" ? decoded.email.trim().toLowerCase() : "";
  if (!email) {
    throw new Error("Firebase account does not include an email address.");
  }
  return {
    firebaseUid: decoded.uid,
    email,
    emailVerified: Boolean(decoded.email_verified),
    fullName: typeof decoded.name === "string" && decoded.name.trim() || email.split("@")[0] || "Customer",
    photoURL: typeof decoded.picture === "string" ? decoded.picture : void 0
  };
}

// server/media-storage.ts
import crypto from "node:crypto";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

// src/lib/catalog-utils.ts
function slugify(input) {
  return input.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
var bdtNumberFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});
function formatCurrency(amount) {
  const num = Number(amount) || 0;
  const formatted = bdtNumberFormatter.format(Math.abs(num));
  return num < 0 ? `-\u09F3${formatted}` : `\u09F3${formatted}`;
}
function normalizePhoneNumber(raw) {
  if (!raw || typeof raw !== "string") return "";
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("8801") && digits.length === 13) {
    digits = `0${digits.slice(3)}`;
  }
  return digits;
}
function phoneNumbersMatch(a, b) {
  const normA = normalizePhoneNumber(a);
  const normB = normalizePhoneNumber(b);
  if (normA.length < 6 || normB.length < 6) return false;
  return normA === normB;
}
var FIXED_CHECKOUT_COUNTRY = "Bangladesh";
var ORDER_TRACKING_OTP = "111";
function verifyOrderTrackingOtp(otp) {
  return String(otp ?? "").trim() === ORDER_TRACKING_OTP;
}
function getEffectiveUnitPrice(product, variantId) {
  if (variantId && product.variants.length > 0) {
    const match = product.variants.find((v) => v.id === variantId);
    if (match) return match.price;
  }
  return product.basePrice;
}
function computeTotalStock(baseStock, variants) {
  if (variants && variants.length > 0) {
    return variants.reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0);
  }
  return Math.max(0, Number(baseStock) || 0);
}
function validateCouponForSubtotal(coupon, subtotal, nowIso = (/* @__PURE__ */ new Date()).toISOString()) {
  if (!coupon) {
    return { valid: false, discountAmount: 0, error: "Promo code not found." };
  }
  if (!coupon.active) {
    return { valid: false, discountAmount: 0, error: "This promo code is inactive." };
  }
  if (coupon.expiresAt && coupon.expiresAt < nowIso.slice(0, 10)) {
    return { valid: false, discountAmount: 0, error: "This promo code has expired." };
  }
  if (coupon.usageLimit > 0 && coupon.usedCount >= coupon.usageLimit) {
    return { valid: false, discountAmount: 0, error: "This promo code has reached its usage limit." };
  }
  if (subtotal < coupon.minOrderValue) {
    return {
      valid: false,
      discountAmount: 0,
      error: `Minimum order of ${formatCurrency(coupon.minOrderValue)} required for ${coupon.code}.`
    };
  }
  const rawDiscount = coupon.type === "PERCENT" ? subtotal * coupon.value / 100 : coupon.value;
  const cappedDiscount = coupon.maximumDiscount && coupon.maximumDiscount > 0 ? Math.min(rawDiscount, coupon.maximumDiscount) : rawDiscount;
  const discountAmount = Math.min(subtotal, Math.round(cappedDiscount * 100) / 100);
  return { valid: true, discountAmount };
}
function calculateCartTotals(items, products, settings, shippingMethod = "STANDARD", coupon, nowIso) {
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
  let couponError;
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
    Math.round((settings.freeShippingThreshold - discountedSubtotal) * 100) / 100
  );
  let shippingAmount = 0;
  if (subtotal > 0) {
    if (shippingMethod === "EXPRESS") {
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
    couponError
  };
}
function validateCheckoutInput(payload) {
  const errors = {};
  if (!payload.customerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.customerEmail.trim())) {
    errors.customerEmail = "Enter a valid email address.";
  }
  if (!payload.customerName || payload.customerName.trim().length < 2) {
    errors.customerName = "Enter your full name.";
  }
  const addr = payload.shippingAddress;
  if (!addr.fullName || addr.fullName.trim().length < 2) {
    errors.fullName = "Recipient full name is required.";
  }
  if (!addr.phone || normalizePhoneNumber(addr.phone).length < 6) {
    errors.phone = "Valid contact phone is required.";
  }
  if (!addr.line1 || addr.line1.trim().length < 4) {
    errors.line1 = "Street address is required.";
  }
  if (!addr.city || addr.city.trim().length < 2) {
    errors.city = "City is required.";
  }
  if (!addr.state || addr.state.trim().length < 2) {
    errors.state = "Division or area is required.";
  }
  if (!addr.postalCode || addr.postalCode.trim().length < 3) {
    errors.postalCode = "Postal code is required.";
  }
  if (!addr.country || addr.country.trim().toLowerCase() !== FIXED_CHECKOUT_COUNTRY.toLowerCase()) {
    errors.country = `Delivery country is fixed to ${FIXED_CHECKOUT_COUNTRY}.`;
  }
  if (payload.paymentMethod === "ONLINE") {
    const bkashDigits = normalizePhoneNumber(payload.bkashNumber);
    if (bkashDigits.length < 7 || bkashDigits.length > 15) {
      errors.bkashNumber = "Enter the bKash sender number used for Send Money.";
    }
    const trx = (payload.bkashTransactionId || "").trim();
    if (trx.length < 4 || !/^[A-Za-z0-9_-]{4,40}$/.test(trx)) {
      errors.bkashTransactionId = "Enter a valid bKash Transaction ID (TrxID).";
    }
  }
  if (!payload.items || payload.items.length === 0) {
    errors.items = "Your bag is empty.";
  }
  return errors;
}
var RASTER_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
var SAFE_VIDEO_DATA_URL_RE = /^data:video\/(mp4|webm|ogg);base64,[A-Za-z0-9+/=]+$/i;
var SAFE_UPLOADED_IMAGE_PATH_RE = /^\/uploads\/reviews\/[A-Za-z0-9._-]+\.(png|jpe?g|webp|gif)$/i;
var SAFE_UPLOADED_VIDEO_PATH_RE = /^\/uploads\/reviews\/[A-Za-z0-9._-]+\.(mp4|webm|mov|ogg)$/i;
function isSafeReviewImageSource(src) {
  if (!src || typeof src !== "string") return false;
  const trimmed = src.trim();
  if (!trimmed || trimmed.length > 2e6) return false;
  if (RASTER_DATA_URL_RE.test(trimmed)) return true;
  if (SAFE_UPLOADED_IMAGE_PATH_RE.test(trimmed)) return true;
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (trimmed.startsWith("/src/assets/")) return true;
  return false;
}
function isSafeReviewVideoSource(src) {
  if (!src || typeof src !== "string") return false;
  const trimmed = src.trim();
  if (!trimmed || trimmed.length > 12e6) return false;
  if (SAFE_VIDEO_DATA_URL_RE.test(trimmed)) return true;
  if (SAFE_UPLOADED_VIDEO_PATH_RE.test(trimmed)) return true;
  if (/^https?:\/\//i.test(trimmed) && (/\.(mp4|webm|mov|ogg)(?:[?#].*)?$/i.test(trimmed) || trimmed.includes("/video/upload/"))) {
    return true;
  }
  if (trimmed.startsWith("/src/assets/") && /\.(mp4|webm|ogg)$/i.test(trimmed)) return true;
  return false;
}
function clampShowcaseMaxCards(val) {
  const n = Number(val);
  if (Number.isNaN(n)) return 6;
  return Math.max(1, Math.min(10, Math.floor(n)));
}
var DEFAULT_HOME_SECTION_ORDER = [
  "hero",
  "shopByVibe",
  "trending",
  "reviewsCarousel",
  "recentlyViewed",
  "trustBar"
];
function normalizeStoreSettings(raw, fallback) {
  const baseHeroSlide = {
    id: fallback.heroSection?.slides[0]?.id || "slide-1",
    badgeText: fallback.heroSection?.slides[0]?.badgeText || "Flagship Edition \xB7 Now Shipping",
    title: raw?.heroTitle ?? fallback.heroTitle,
    subtitle: raw?.heroSubtitle ?? fallback.heroSubtitle,
    image: raw?.heroImage ?? fallback.heroImage,
    ctaText: raw?.heroCtaText ?? fallback.heroCtaText,
    ctaLink: raw?.heroCtaLink ?? fallback.heroCtaLink
  };
  const incomingSlides = raw?.heroSection?.slides;
  const heroSlides = Array.isArray(incomingSlides) && incomingSlides.length > 0 ? incomingSlides.map((s, idx) => ({
    id: String(s.id || `slide-${idx + 1}`),
    badgeText: String(s.badgeText || "Live Spotlight"),
    title: String(s.title || fallback.heroTitle),
    subtitle: String(s.subtitle || fallback.heroSubtitle),
    image: String(s.image || fallback.heroImage),
    ctaText: String(s.ctaText || "Shop Collection"),
    ctaLink: String(s.ctaLink || "/shop")
  })) : fallback.heroSection?.slides && fallback.heroSection.slides.length > 0 ? [baseHeroSlide, ...fallback.heroSection.slides.slice(1)] : [baseHeroSlide];
  const primarySlide = heroSlides[0];
  const rawOrder = Array.isArray(raw?.sectionOrder) ? raw.sectionOrder : [];
  const validKeys = new Set(DEFAULT_HOME_SECTION_ORDER);
  const cleanedOrder = [];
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
      intervalMs: Math.max(2500, Math.min(2e4, Number(raw?.heroSection?.intervalMs ?? fallback.heroSection?.intervalMs ?? 5500))),
      slides: heroSlides
    },
    shopByVibeSection: {
      enabled: raw?.shopByVibeSection?.enabled ?? fallback.shopByVibeSection?.enabled ?? true,
      title: raw?.shopByVibeSection?.title ?? fallback.shopByVibeSection?.title ?? "Shop by Vibe",
      subtitle: raw?.shopByVibeSection?.subtitle ?? fallback.shopByVibeSection?.subtitle ?? "Sculptural lighting, desk kinetics, and conversation-starting room accents.",
      autoplay: raw?.shopByVibeSection?.autoplay ?? fallback.shopByVibeSection?.autoplay ?? true,
      intervalMs: Math.max(2e3, Math.min(15e3, Number(raw?.shopByVibeSection?.intervalMs ?? fallback.shopByVibeSection?.intervalMs ?? 3800)))
    },
    trendingSection: {
      enabled: raw?.trendingSection?.enabled ?? fallback.trendingSection?.enabled ?? true,
      title: raw?.trendingSection?.title ?? fallback.trendingSection?.title ?? "Trending Now",
      subtitle: raw?.trendingSection?.subtitle ?? fallback.trendingSection?.subtitle ?? "Most-loved objects from bedrooms, studios, and workspaces this week.",
      maxItems: Math.max(3, Math.min(12, Math.floor(Number(raw?.trendingSection?.maxItems ?? fallback.trendingSection?.maxItems ?? 6)))),
      sortBy: raw?.trendingSection?.sortBy === "featured" || raw?.trendingSection?.sortBy === "newest" ? raw.trendingSection.sortBy : fallback.trendingSection?.sortBy ?? "best-selling"
    },
    reviewsSection: {
      enabled: raw?.reviewsSection?.enabled ?? fallback.reviewsSection?.enabled ?? true,
      title: raw?.reviewsSection?.title ?? fallback.reviewsSection?.title ?? "Customer Setups & Reviews",
      subtitle: raw?.reviewsSection?.subtitle ?? fallback.reviewsSection?.subtitle ?? "Photos and videos uploaded by verified Thingly buyers.",
      maxCards: clampShowcaseMaxCards(raw?.reviewsSection?.maxCards ?? fallback.reviewsSection?.maxCards ?? 6),
      autoplay: raw?.reviewsSection?.autoplay ?? fallback.reviewsSection?.autoplay ?? true,
      intervalMs: Math.max(2500, Math.min(15e3, Number(raw?.reviewsSection?.intervalMs ?? fallback.reviewsSection?.intervalMs ?? 4500))),
      featuredReviewIds: Array.isArray(raw?.reviewsSection?.featuredReviewIds) ? raw.reviewsSection.featuredReviewIds.slice(0, 10) : fallback.reviewsSection?.featuredReviewIds ?? []
    },
    recentlyViewedSection: {
      enabled: raw?.recentlyViewedSection?.enabled ?? fallback.recentlyViewedSection?.enabled ?? true,
      showOnHome: raw?.recentlyViewedSection?.showOnHome ?? fallback.recentlyViewedSection?.showOnHome ?? true,
      showOnPdp: raw?.recentlyViewedSection?.showOnPdp ?? fallback.recentlyViewedSection?.showOnPdp ?? true,
      title: raw?.recentlyViewedSection?.title ?? fallback.recentlyViewedSection?.title ?? "Recently Viewed",
      subtitle: raw?.recentlyViewedSection?.subtitle ?? fallback.recentlyViewedSection?.subtitle ?? "Pick up right where you left off across rooms and objects.",
      maxItems: Math.max(2, Math.min(8, Math.floor(Number(raw?.recentlyViewedSection?.maxItems ?? fallback.recentlyViewedSection?.maxItems ?? 4))))
    },
    trustBarSection: {
      enabled: raw?.trustBarSection?.enabled ?? fallback.trustBarSection?.enabled ?? true,
      items: Array.isArray(raw?.trustBarSection?.items) && raw.trustBarSection.items.length > 0 ? raw.trustBarSection.items : fallback.trustBarSection?.items ?? []
    },
    sectionOrder: cleanedOrder,
    tagRules: normalizeTagRules(raw?.tagRules, fallback.tagRules),
    shippingRate: Math.max(0, Number(raw?.shippingRate ?? fallback.shippingRate)),
    freeShippingThreshold: Math.max(0, Number(raw?.freeShippingThreshold ?? fallback.freeShippingThreshold)),
    taxRate: Math.max(0, Number(raw?.taxRate ?? fallback.taxRate)),
    contactEmail: String(raw?.contactEmail ?? fallback.contactEmail),
    updatedAt: String(raw?.updatedAt ?? fallback.updatedAt)
  };
}
var SAFE_PRODUCT_UPLOAD_PATH_RE = /^\/uploads\/(?:products|reviews)\/[A-Za-z0-9._-]+\.(png|jpe?g|webp|gif)$/i;
var SAFE_SVG_TOKEN_RE = /^svg:[a-z0-9-]+$/i;
function sanitizeUploadStem(input) {
  const withoutDirs = input.trim().replace(/^.*[\\/]/, "");
  const withoutExt = withoutDirs.replace(/\.(png|jpe?g|webp|gif)$/i, "");
  const cleaned = withoutExt.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^[-_.]+|[-_.]+$/g, "").slice(0, 64);
  return cleaned || "product-image";
}
function isSafeProductImageSource(src) {
  if (!src || typeof src !== "string") return false;
  const trimmed = src.trim();
  if (!trimmed || trimmed.length > 2e6) return false;
  if (RASTER_DATA_URL_RE.test(trimmed)) return true;
  if (SAFE_PRODUCT_UPLOAD_PATH_RE.test(trimmed)) return true;
  if (SAFE_SVG_TOKEN_RE.test(trimmed)) return true;
  if (trimmed.startsWith("/src/assets/") && !trimmed.includes("..")) return true;
  if (/^https?:\/\//i.test(trimmed)) return true;
  return false;
}
function getVariantImageSource(product, variant) {
  if (variant?.imageUrl && isSafeProductImageSource(variant.imageUrl)) {
    return variant.imageUrl;
  }
  return product.images[0] || "";
}
var DEFAULT_TAG_RULES = {
  autoBadgesEnabled: true,
  trendingMinOrders: 180,
  viralMinOrders: 320,
  customTagPresets: ["Trending", "Viral", "Limited Run", "Giftable", "RGB", "Wireless"]
};
function normalizeTagRules(raw, fallback) {
  const base = fallback ?? DEFAULT_TAG_RULES;
  const rawTrending = Number(raw?.trendingMinOrders ?? base.trendingMinOrders ?? 180);
  const trendingMinOrders = Number.isNaN(rawTrending) ? 180 : Math.max(1, Math.floor(rawTrending));
  const rawViral = Number(raw?.viralMinOrders ?? base.viralMinOrders ?? 320);
  const viralMinOrders = Number.isNaN(rawViral) ? Math.max(trendingMinOrders, 320) : Math.max(trendingMinOrders, Math.floor(rawViral));
  const incomingPresets = Array.isArray(raw?.customTagPresets) ? raw.customTagPresets : base.customTagPresets;
  const seen = /* @__PURE__ */ new Set();
  const customTagPresets = [];
  for (const tag of incomingPresets) {
    const cleaned = String(tag || "").trim().slice(0, 40);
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
    customTagPresets
  };
}
function resolveProductBadge(product, settingsOrRules) {
  const rules = settingsOrRules && "trendingMinOrders" in settingsOrRules ? settingsOrRules : settingsOrRules && "tagRules" in settingsOrRules ? normalizeTagRules(settingsOrRules.tagRules) : DEFAULT_TAG_RULES;
  const inferredMode = product.badgeMode ?? (product.badge && product.badge !== "Trending" && product.badge !== "Viral" ? "manual" : "auto");
  if (inferredMode === "none") {
    return void 0;
  }
  if (inferredMode === "manual") {
    const manual = product.badge?.trim();
    return manual || void 0;
  }
  const orderCount = Math.max(0, Number(product.salesCount) || 0);
  if (rules.autoBadgesEnabled) {
    if (orderCount >= rules.viralMinOrders) return "Viral";
    if (orderCount >= rules.trendingMinOrders) return "Trending";
  }
  const existing = product.badge?.trim();
  if (!existing || existing === "Trending" || existing === "Viral") {
    return void 0;
  }
  return existing;
}

// server/media-storage.ts
var ALLOWED_IMAGE_MIMES = /* @__PURE__ */ new Map([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/jpg", "jpg"],
  ["image/webp", "webp"],
  ["image/gif", "gif"]
]);
var ALLOWED_VIDEO_MIMES = /* @__PURE__ */ new Map([
  ["video/mp4", "mp4"],
  ["video/webm", "webm"],
  ["video/ogg", "ogg"],
  ["video/quicktime", "mov"]
]);
var MAX_IMAGE_BYTES = 5 * 1024 * 1024;
var MAX_VIDEO_BYTES = 8 * 1024 * 1024;
function getMediaStorageProvider() {
  if (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) {
    return "cloudinary";
  }
  if (process.env.STORAGE_S3_BUCKET && process.env.STORAGE_S3_ACCESS_KEY_ID && process.env.STORAGE_S3_SECRET_ACCESS_KEY && process.env.STORAGE_PUBLIC_BASE_URL) {
    return "s3";
  }
  return "none";
}
function validateMagicBytes(buffer, kind) {
  if (buffer.length < 12) return false;
  if (kind === "image") {
    const isPng = buffer[0] === 137 && buffer[1] === 80 && buffer[2] === 78 && buffer[3] === 71;
    const isJpeg = buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255;
    const isGif = buffer.subarray(0, 6).toString("ascii") === "GIF87a" || buffer.subarray(0, 6).toString("ascii") === "GIF89a";
    const isWebp = buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP";
    return isPng || isJpeg || isGif || isWebp;
  }
  const isFtyp = buffer.subarray(4, 8).toString("ascii") === "ftyp";
  const isWebm = buffer[0] === 26 && buffer[1] === 69 && buffer[2] === 223 && buffer[3] === 163;
  const isOgg = buffer.subarray(0, 4).toString("ascii") === "OggS";
  return isFtyp || isWebm || isOgg;
}
function parseValidatedMediaDataUrl(dataUrl, allowedKind) {
  const match = dataUrl.match(/^data:([a-z0-9/+.-]+);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    throw new Error("Invalid base64 media data payload.");
  }
  const mimeType = match[1].toLowerCase();
  const base64Body = match[2];
  const buffer = Buffer.from(base64Body, "base64");
  const imgExt = ALLOWED_IMAGE_MIMES.get(mimeType);
  if (imgExt) {
    if (buffer.length > MAX_IMAGE_BYTES) {
      throw new Error("Image exceeds the 5MB maximum upload limit.");
    }
    if (!validateMagicBytes(buffer, "image")) {
      throw new Error("Uploaded file bytes do not match a valid PNG, JPEG, WebP, or GIF image.");
    }
    return { buffer, mimeType, ext: imgExt, mediaType: "image" };
  }
  const vidExt = ALLOWED_VIDEO_MIMES.get(mimeType);
  if (allowedKind === "image-or-video" && vidExt) {
    if (buffer.length > MAX_VIDEO_BYTES) {
      throw new Error("Video exceeds the 8MB maximum upload limit.");
    }
    if (!validateMagicBytes(buffer, "video")) {
      throw new Error("Uploaded file bytes do not match a valid MP4, WebM, OGG, or MOV video.");
    }
    return { buffer, mimeType, ext: vidExt, mediaType: "video" };
  }
  throw new Error("Unsupported media format.");
}
async function uploadToCloudinary(buffer, mimeType, folder, publicId, resourceType) {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  const timestamp = Math.floor(Date.now() / 1e3);
  const paramsToSign = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
  const signature = crypto.createHash("sha1").update(paramsToSign).digest("hex");
  const form = new FormData();
  form.append("file", `data:${mimeType};base64,${buffer.toString("base64")}`);
  form.append("folder", folder);
  form.append("public_id", publicId);
  form.append("timestamp", String(timestamp));
  form.append("api_key", apiKey);
  form.append("signature", signature);
  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${resourceType}/upload`,
    { method: "POST", body: form }
  );
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.secure_url) {
    throw new Error(json.error?.message || "Cloudinary upload failed.");
  }
  return json.secure_url;
}
async function uploadToS3(buffer, mimeType, key) {
  const bucket = process.env.STORAGE_S3_BUCKET;
  const region = process.env.STORAGE_S3_REGION || "us-east-1";
  const endpoint = process.env.STORAGE_S3_ENDPOINT || void 0;
  const publicBaseUrl = process.env.STORAGE_PUBLIC_BASE_URL.replace(/\/+$/, "");
  const client = new S3Client({
    region,
    endpoint,
    forcePathStyle: Boolean(endpoint),
    credentials: {
      accessKeyId: process.env.STORAGE_S3_ACCESS_KEY_ID,
      secretAccessKey: process.env.STORAGE_S3_SECRET_ACCESS_KEY
    }
  });
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: buffer,
      ContentType: mimeType,
      CacheControl: "public, max-age=31536000, immutable"
    })
  );
  return `${publicBaseUrl}/${key.replace(/^\/+/, "")}`;
}
async function uploadMediaAsset(options) {
  const parsed = parseValidatedMediaDataUrl(options.dataUrl, options.allowedKind);
  const stem = sanitizeUploadStem(options.desiredName || `${options.folder}-${Date.now()}`);
  const uniqueSuffix = crypto.randomBytes(4).toString("hex");
  const publicId = `${stem}-${uniqueSuffix}`;
  const fileName = `${publicId}.${parsed.ext}`;
  const provider = getMediaStorageProvider();
  if (provider === "cloudinary") {
    const url = await uploadToCloudinary(
      parsed.buffer,
      parsed.mimeType,
      `thingly/${options.folder}`,
      publicId,
      parsed.mediaType
    );
    return { url, fileName, mediaType: parsed.mediaType };
  }
  if (provider === "s3") {
    const url = await uploadToS3(parsed.buffer, parsed.mimeType, `thingly/${options.folder}/${fileName}`);
    return { url, fileName, mediaType: parsed.mediaType };
  }
  throw new Error(
    "External object storage is not configured. Configure CLOUDINARY_* or STORAGE_S3_* environment variables, or paste a direct HTTPS image URL."
  );
}

// server/prisma.ts
import { PrismaClient } from "@prisma/client";
var DatabaseUnavailableError = class extends Error {
  constructor(message = "Database connection is unavailable. Verify DATABASE_URL for Hostinger MySQL.") {
    super(message);
    this.statusCode = 503;
    this.name = "DatabaseUnavailableError";
  }
};
var globalForPrisma = globalThis;
function isDatabaseConfigured() {
  const url = process.env.DATABASE_URL?.trim();
  return Boolean(url && url.startsWith("mysql://"));
}
function getPrisma() {
  if (!isDatabaseConfigured()) {
    throw new DatabaseUnavailableError(
      "Hostinger MySQL is not configured. Set DATABASE_URL (mysql://...) in environment variables."
    );
  }
  if (!globalForPrisma.__thinglyPrisma) {
    globalForPrisma.__thinglyPrisma = new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"]
    });
  }
  return globalForPrisma.__thinglyPrisma;
}
async function checkDatabaseHealth() {
  if (!isDatabaseConfigured()) {
    return {
      ok: false,
      configured: false,
      error: "DATABASE_URL is not configured."
    };
  }
  const startedAt = Date.now();
  try {
    const prisma = getPrisma();
    await prisma.$queryRawUnsafe("SELECT 1");
    return {
      ok: true,
      configured: true,
      latencyMs: Date.now() - startedAt
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      latencyMs: Date.now() - startedAt,
      error: err instanceof Error ? err.message : "MySQL connection check failed."
    };
  }
}

// server/store-repository.ts
import crypto2 from "node:crypto";

// src/lib/seed-data.ts
var INITIAL_STORE_SETTINGS = {
  announcementEnabled: true,
  announcementText: "Free shipping on all orders over \u09F350 \xB7 Use code THINGLY15 for 15% off \xB7 30-day studio trial",
  heroTitle: "Transform Your Space \u2014 Meet the Galaxy Starry Night Lamp",
  heroSubtitle: "Architectural ambient lighting, kinetic desk sculptures, and tactile objects curated to make every corner feel intentional.",
  heroImage: "/src/assets/images/hero_starry_projector_1797063300249.jpg",
  heroCtaText: "Shop Flagship Lamp",
  heroCtaLink: "/product/starry-night-galaxy-projector-lamp",
  heroSection: {
    enabled: true,
    autoplay: true,
    intervalMs: 5500,
    slides: [
      {
        id: "slide-galaxy",
        badgeText: "Flagship Edition \xB7 Now Shipping",
        title: "Transform Your Space \u2014 Meet the Galaxy Starry Night Lamp",
        subtitle: "Architectural ambient lighting, kinetic desk sculptures, and tactile objects curated to make every corner feel intentional.",
        image: "/src/assets/images/hero_starry_projector_1797063300249.jpg",
        ctaText: "Shop Flagship Lamp",
        ctaLink: "/product/starry-night-galaxy-projector-lamp"
      },
      {
        id: "slide-sunset",
        badgeText: "Evening Atmosphere \xB7 Viral Optical Glass",
        title: "Golden Hour On Demand \u2014 Horizon Sunset Projection Lamp",
        subtitle: "Hand-ground optical glass lens casts seamless terracotta dusk gradients across bare studio walls and alcoves.",
        image: "/src/assets/images/product_sunset_lamp_1797063300076.jpg",
        ctaText: "Shop Sunset Lamp",
        ctaLink: "/product/horizon-sunset-projection-lamp"
      },
      {
        id: "slide-planter",
        badgeText: "Levitation Series \xB7 Silent 360\xB0 Rotation",
        title: "Gravity Defied \u2014 Aero Levitating Ceramic Planter",
        subtitle: "Suspended electromagnetic stoneware that gently rotates living succulents above oiled American walnut.",
        image: "/src/assets/images/product_levitating_planter_1797063299912.jpg",
        ctaText: "Explore Planters",
        ctaLink: "/product/aero-levitating-ceramic-planter"
      }
    ]
  },
  shopByVibeSection: {
    enabled: true,
    title: "Shop by Vibe",
    subtitle: "Sculptural lighting, desk kinetics, and conversation-starting room accents.",
    autoplay: true,
    intervalMs: 3600
  },
  trendingSection: {
    enabled: true,
    title: "Trending Now",
    subtitle: "Most-loved objects from bedrooms, studios, and workspaces this week.",
    maxItems: 6,
    sortBy: "best-selling"
  },
  reviewsSection: {
    enabled: true,
    title: "Verified Customer Setups & Reviews",
    subtitle: "Real photos and video clips shared directly by verified Thingly buyers.",
    maxCards: 6,
    autoplay: true,
    intervalMs: 4500,
    featuredReviewIds: ["rev-1", "rev-4", "rev-5", "rev-6", "rev-2"]
  },
  recentlyViewedSection: {
    enabled: true,
    showOnHome: true,
    showOnPdp: true,
    title: "Recently Viewed",
    subtitle: "Pick up right where you left off across rooms and objects.",
    maxItems: 4
  },
  trustBarSection: {
    enabled: true,
    items: [
      {
        id: "trust-dispatch",
        title: "Fast Insured Dispatch",
        description: "Orders ship within 24 hours; complimentary over \u09F350."
      },
      {
        id: "trust-trial",
        title: "30-Day Studio Trial",
        description: "Hassle-free returns and instant exchanges if it does not fit your room."
      },
      {
        id: "trust-checkout",
        title: "Protected Checkout",
        description: "Encrypted online payments plus Cash on Delivery in eligible zones."
      }
    ]
  },
  sectionOrder: ["hero", "shopByVibe", "trending", "reviewsCarousel", "recentlyViewed", "trustBar"],
  tagRules: {
    autoBadgesEnabled: true,
    trendingMinOrders: 180,
    viralMinOrders: 320,
    customTagPresets: ["Trending", "Viral", "Limited Run", "Giftable", "RGB", "Wireless"]
  },
  shippingRate: 8.99,
  freeShippingThreshold: 50,
  taxRate: 0.08,
  contactEmail: "concierge@thingly.store",
  updatedAt: "2026-12-01T10:00:00.000Z"
};

// server/mappers.ts
function decimalToNumber(value) {
  if (value === null || value === void 0) return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  return Number(value.toString());
}
function roundMoney(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
function mapUserToProfile(user) {
  return {
    uid: user.id,
    firebaseUid: user.firebaseUid,
    email: user.email,
    displayName: user.fullName,
    phone: user.phone ?? void 0,
    photoURL: user.photoURL ?? void 0,
    role: user.role,
    accountStatus: user.accountStatus,
    permissions: user.adminPermissions?.map((p) => p.permission),
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString()
  };
}
function mapAddressToDto(addr) {
  return {
    id: addr.id,
    label: addr.label,
    fullName: addr.recipientName,
    phone: addr.phone,
    line1: addr.addressLine,
    line2: addr.addressLine2 ?? void 0,
    city: addr.city,
    state: addr.area,
    postalCode: addr.postalCode,
    country: addr.country || FIXED_CHECKOUT_COUNTRY,
    isDefault: addr.isDefault,
    createdAt: addr.createdAt.toISOString()
  };
}
function mapCategoryToDto(cat) {
  return {
    id: cat.id,
    name: cat.name,
    slug: cat.slug,
    description: cat.description,
    coverImage: cat.image,
    seoDescription: cat.seoDescription ?? "",
    featured: cat.featured && cat.status === "ACTIVE",
    sortOrder: cat.sortOrder,
    createdAt: cat.createdAt.toISOString(),
    updatedAt: cat.updatedAt.toISOString()
  };
}
function parseProductSpecs(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  const obj = raw;
  return {
    specs: Array.isArray(obj.specs) ? obj.specs.map((s) => String(s)) : [],
    dimensions: typeof obj.dimensions === "string" ? obj.dimensions : "Standard Studio Size",
    tags: Array.isArray(obj.tags) ? obj.tags.map((t) => String(t)) : [],
    variants: Array.isArray(obj.variants) ? obj.variants : [],
    badge: typeof obj.badge === "string" && obj.badge.trim() ? obj.badge.trim() : void 0,
    badgeMode: obj.badgeMode === "auto" || obj.badgeMode === "manual" || obj.badgeMode === "none" ? obj.badgeMode : void 0
  };
}
function parseProductImageNames(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return void 0;
  const obj = raw;
  const map = obj.imageNames;
  if (!map || typeof map !== "object" || Array.isArray(map)) return void 0;
  const out = {};
  for (const [k, v] of Object.entries(map)) {
    if (typeof v === "string" && v.trim()) {
      out[k] = v.trim();
    }
  }
  return Object.keys(out).length > 0 ? out : void 0;
}
function mapProductToDto(product) {
  const specsJson = parseProductSpecs(product.specifications);
  const images = Array.isArray(product.images) ? product.images.map((img) => String(img)) : [];
  const imageNames = parseProductImageNames(product.imageMetadata);
  return {
    id: product.id,
    title: product.name,
    slug: product.slug,
    description: product.description,
    specs: specsJson.specs ?? [],
    dimensions: specsJson.dimensions ?? "Standard Studio Size",
    categoryId: product.categoryId,
    tags: specsJson.tags ?? [],
    basePrice: decimalToNumber(product.price),
    compareAtPrice: product.compareAtPrice !== null && product.compareAtPrice !== void 0 ? decimalToNumber(product.compareAtPrice) : void 0,
    costPerItem: decimalToNumber(product.costPerItem),
    sku: product.sku,
    stock: product.stock,
    images,
    imageNames,
    variants: specsJson.variants ?? [],
    status: product.status === "ACTIVE" ? "active" : "draft",
    rating: decimalToNumber(product.rating),
    reviewCount: product.reviewCount,
    salesCount: product.salesCount,
    badge: specsJson.badge,
    badgeMode: specsJson.badgeMode,
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString()
  };
}
function mapReviewToDto(review) {
  const rawMedia = Array.isArray(review.media) ? review.media : [];
  const imageUrls = rawMedia.filter((m) => m.type === "image").map((m) => m.url);
  return {
    id: review.id,
    productId: review.productId,
    userId: review.userId ?? "curated-admin",
    authorName: review.authorName,
    rating: review.rating,
    comment: review.comment,
    photoUrl: imageUrls[0],
    photos: imageUrls.length > 0 ? imageUrls : void 0,
    media: rawMedia.length > 0 ? rawMedia : void 0,
    featuredOnHome: review.featuredOnHome,
    verifiedPurchase: review.verifiedPurchase,
    status: review.status === "APPROVED" ? "approved" : review.status === "HIDDEN" ? "hidden" : "pending",
    createdAt: review.createdAt.toISOString()
  };
}
function mapCouponToDto(coupon) {
  return {
    id: coupon.id,
    code: coupon.code,
    type: coupon.discountType,
    value: decimalToNumber(coupon.discountValue),
    minOrderValue: decimalToNumber(coupon.minimumOrderValue),
    maximumDiscount: coupon.maximumDiscount !== null && coupon.maximumDiscount !== void 0 ? decimalToNumber(coupon.maximumDiscount) : void 0,
    usageLimit: coupon.usageLimit,
    usedCount: coupon.usageCount,
    expiresAt: coupon.expiryDate ? coupon.expiryDate.toISOString().slice(0, 10) : void 0,
    active: coupon.active,
    createdAt: coupon.createdAt.toISOString()
  };
}
function mapOrderItemToDto(item) {
  return {
    productId: item.productId ?? "",
    variantId: item.variantId ?? void 0,
    variantName: item.variantName ?? void 0,
    title: item.productName,
    sku: item.productSku,
    price: decimalToNumber(item.unitPrice),
    quantity: item.quantity,
    image: item.productImage
  };
}
function mapOrderToDto(order) {
  const snapshot = order.shippingAddressSnapshot && typeof order.shippingAddressSnapshot === "object" && !Array.isArray(order.shippingAddressSnapshot) ? order.shippingAddressSnapshot : {
    fullName: order.customerName,
    phone: order.customerPhone,
    line1: "",
    city: "",
    state: "",
    postalCode: "",
    country: FIXED_CHECKOUT_COUNTRY
  };
  const latestPayment = order.payments && order.payments.length > 0 ? order.payments[0] : void 0;
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    userId: order.userId ?? "guest",
    customerEmail: order.customerEmail,
    customerName: order.customerName,
    shippingAddress: {
      fullName: snapshot.fullName || order.customerName,
      phone: snapshot.phone || order.customerPhone,
      line1: snapshot.line1 || "",
      line2: snapshot.line2 || void 0,
      city: snapshot.city || "",
      state: snapshot.state || "",
      postalCode: snapshot.postalCode || "",
      country: snapshot.country || FIXED_CHECKOUT_COUNTRY
    },
    shippingMethod: "STANDARD",
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    fulfillmentStatus: order.orderStatus,
    bkashNumber: order.bkashNumber ?? latestPayment?.senderPhone ?? void 0,
    bkashTransactionId: order.transactionId ?? latestPayment?.transactionId ?? void 0,
    paymentVerifiedAt: latestPayment?.verifiedAt?.toISOString(),
    paymentVerifiedBy: latestPayment?.verifiedBy ?? void 0,
    paymentNotes: latestPayment?.notes ?? void 0,
    trackingCarrier: order.trackingCarrier ?? void 0,
    trackingNumber: order.trackingNumber ?? void 0,
    couponCode: order.couponCode ?? void 0,
    subtotal: decimalToNumber(order.subtotal),
    discountAmount: decimalToNumber(order.discount),
    shippingAmount: decimalToNumber(order.deliveryCharge),
    taxAmount: decimalToNumber(order.taxAmount),
    total: decimalToNumber(order.total),
    refundedAmount: decimalToNumber(order.refundedAmount),
    items: order.items.map(mapOrderItemToDto),
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString()
  };
}
function mapSettingValueToDto(rawValue) {
  if (!rawValue || typeof rawValue !== "object" || Array.isArray(rawValue)) {
    return INITIAL_STORE_SETTINGS;
  }
  return normalizeStoreSettings(rawValue, INITIAL_STORE_SETTINGS);
}

// server/store-repository.ts
var AppError = class extends Error {
  constructor(statusCode, message, fieldErrors) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.fieldErrors = fieldErrors;
  }
};
var STORE_SETTINGS_KEY = "store_settings";
function createOrderNumber() {
  const num = crypto2.randomInt(1e5, 999999);
  return `TH-${num}`;
}
var StoreRepository = class {
  constructor(prisma) {
    this.prisma = prisma;
  }
  async loadSettingsFromDb(db = this.prisma) {
    const row = await db.storeSetting.findUnique({ where: { key: STORE_SETTINGS_KEY } });
    return mapSettingValueToDto(row?.value);
  }
  async recomputeProductRatingTx(tx, productId) {
    const approved = await tx.review.findMany({
      where: { productId, status: "APPROVED" },
      select: { rating: true }
    });
    if (approved.length === 0) {
      await tx.product.update({
        where: { id: productId },
        data: { reviewCount: 0, rating: 5 }
      });
      return;
    }
    const avg = approved.reduce((sum, r) => sum + r.rating, 0) / approved.length;
    const rounded = Math.round(avg * 10) / 10;
    await tx.product.update({
      where: { id: productId },
      data: { reviewCount: approved.length, rating: rounded }
    });
  }
  async syncProductBadgesWithRulesTx(tx, rules) {
    const products = await tx.product.findMany();
    for (const prod of products) {
      const specs = parseProductSpecs(prod.specifications);
      const mode = specs.badgeMode ?? (specs.badge && specs.badge !== "Trending" && specs.badge !== "Viral" ? "manual" : "auto");
      const nextBadge = resolveProductBadge(
        { badge: specs.badge, badgeMode: mode, salesCount: prod.salesCount },
        rules
      );
      if (nextBadge !== specs.badge || mode !== specs.badgeMode) {
        await tx.product.update({
          where: { id: prod.id },
          data: {
            specifications: {
              ...specs,
              badge: nextBadge,
              badgeMode: mode
            }
          }
        });
      }
    }
  }
  async syncAuthenticatedFirebaseUser(input) {
    const email = input.email.trim().toLowerCase().slice(0, 191);
    if (!email) {
      throw new AppError(400, "Verified email address is required.");
    }
    const fallbackName = email.split("@")[0] || "Customer";
    const cleanName = (input.fullName || fallbackName).trim().slice(0, 120) || fallbackName;
    const photoURL = input.photoURL?.trim().slice(0, 512) || null;
    let user = await this.prisma.user.findUnique({
      where: { firebaseUid: input.firebaseUid },
      include: { adminPermissions: true }
    });
    if (!user) {
      const existingByEmail = await this.prisma.user.findUnique({
        where: { email },
        include: { adminPermissions: true }
      });
      if (existingByEmail) {
        if (existingByEmail.accountStatus !== "ACTIVE") {
          throw new AppError(403, "This account is suspended or disabled.");
        }
        user = await this.prisma.user.update({
          where: { id: existingByEmail.id },
          data: {
            firebaseUid: input.firebaseUid,
            fullName: existingByEmail.fullName || cleanName,
            photoURL: photoURL ?? existingByEmail.photoURL
          },
          include: { adminPermissions: true }
        });
      } else {
        user = await this.prisma.user.create({
          data: {
            firebaseUid: input.firebaseUid,
            email,
            fullName: cleanName,
            photoURL,
            role: "CUSTOMER",
            accountStatus: "ACTIVE"
          },
          include: { adminPermissions: true }
        });
      }
    } else {
      if (user.accountStatus !== "ACTIVE") {
        throw new AppError(403, "This account is suspended or disabled.");
      }
      const needsUpdate = photoURL && photoURL !== user.photoURL || !user.fullName && cleanName || user.email !== email;
      if (needsUpdate) {
        user = await this.prisma.user.update({
          where: { id: user.id },
          data: {
            email,
            fullName: user.fullName || cleanName,
            photoURL: photoURL ?? user.photoURL
          },
          include: { adminPermissions: true }
        });
      }
    }
    return mapUserToProfile(user);
  }
  async getUserByFirebaseUid(firebaseUid) {
    const user = await this.prisma.user.findUnique({
      where: { firebaseUid },
      include: { adminPermissions: true }
    });
    return user ? mapUserToProfile(user) : null;
  }
  async checkRegistration(input) {
    const normalizedEmail = String(input.email || "").trim().toLowerCase();
    const normalizedPhone = normalizePhoneNumber(String(input.phone || ""));
    let emailRegistered = false;
    if (normalizedEmail) {
      const match = await this.prisma.user.findUnique({
        where: { email: normalizedEmail },
        select: { id: true }
      });
      emailRegistered = Boolean(match);
    }
    let phoneRegistered = false;
    if (normalizedPhone.length >= 6) {
      const usersWithPhone = await this.prisma.user.findMany({
        where: { phone: { not: null } },
        select: { phone: true }
      });
      phoneRegistered = usersWithPhone.some(
        (u) => u.phone && phoneNumbersMatch(u.phone, normalizedPhone)
      );
    }
    return { emailRegistered, phoneRegistered };
  }
  async getStorefrontData() {
    const [categories, products, reviews, settings] = await Promise.all([
      this.prisma.category.findMany({
        where: { status: "ACTIVE" },
        orderBy: { sortOrder: "asc" }
      }),
      this.prisma.product.findMany({
        where: { status: "ACTIVE" },
        orderBy: { createdAt: "desc" }
      }),
      this.prisma.review.findMany({
        where: { status: "APPROVED" },
        orderBy: { createdAt: "desc" }
      }),
      this.loadSettingsFromDb()
    ]);
    const mappedProducts = products.map((p) => {
      const dto = mapProductToDto(p);
      return {
        ...dto,
        badge: resolveProductBadge(dto, settings)
      };
    });
    return {
      categories: categories.map(mapCategoryToDto),
      products: mappedProducts,
      reviews: reviews.map(mapReviewToDto),
      settings
    };
  }
  async validateCoupon(input) {
    const normalizedCode = String(input.code || "").trim().toUpperCase();
    if (!normalizedCode) {
      throw new AppError(400, "Promo code is required.");
    }
    const couponRow = await this.prisma.coupon.findUnique({ where: { code: normalizedCode } });
    if (!couponRow) {
      throw new AppError(404, "Promo code not recognized.");
    }
    const coupon = mapCouponToDto(couponRow);
    const check = validateCouponForSubtotal(coupon, Number(input.subtotal || 0));
    if (!check.valid) {
      throw new AppError(400, check.error || "Promo code cannot be applied.");
    }
    return coupon;
  }
  async createOrderCheckout(input) {
    const { payload, authUser } = input;
    const normalizedPayload = {
      ...payload,
      shippingMethod: "STANDARD",
      shippingAddress: {
        ...payload.shippingAddress,
        country: FIXED_CHECKOUT_COUNTRY
      }
    };
    const validationErrors = validateCheckoutInput(normalizedPayload);
    if (Object.keys(validationErrors).length > 0) {
      throw new AppError(400, "Please complete all required checkout fields.", validationErrors);
    }
    const idempotencyKey = payload.idempotencyKey?.trim().slice(0, 128) || void 0;
    const normalizedPhone = normalizePhoneNumber(normalizedPayload.shippingAddress.phone);
    const cleanEmail = normalizedPayload.customerEmail.trim().toLowerCase();
    const cleanName = normalizedPayload.customerName.trim();
    const bkashNum = normalizedPayload.paymentMethod === "ONLINE" ? normalizedPayload.bkashNumber?.trim() : void 0;
    const bkashTrx = normalizedPayload.paymentMethod === "ONLINE" ? normalizedPayload.bkashTransactionId?.trim() : void 0;
    return this.prisma.$transaction(async (tx) => {
      if (idempotencyKey) {
        const existing = await tx.order.findUnique({
          where: { idempotencyKey },
          include: { items: true, payments: { orderBy: { createdAt: "desc" } } }
        });
        if (existing) {
          return { order: mapOrderToDto(existing), idempotentReplay: true };
        }
      }
      if (normalizedPayload.paymentMethod === "ONLINE" && bkashTrx) {
        const duplicateTrx = await tx.payment.findFirst({
          where: {
            transactionId: bkashTrx,
            status: { in: ["PENDING_VERIFICATION", "PAID"] }
          },
          select: { id: true }
        });
        if (duplicateTrx) {
          throw new AppError(
            409,
            "This bKash Transaction ID has already been used on another order.",
            { bkashTransactionId: "Transaction ID already submitted." }
          );
        }
      }
      const settings = await this.loadSettingsFromDb(tx);
      const uniqueProductIds = Array.from(
        new Set(normalizedPayload.items.map((item) => item.productId).filter(Boolean))
      );
      if (uniqueProductIds.length === 0) {
        throw new AppError(400, "Cart cannot be empty.");
      }
      if (typeof tx.$queryRawUnsafe === "function") {
        const placeholders = uniqueProductIds.map(() => "?").join(", ");
        await tx.$queryRawUnsafe(
          `SELECT id FROM Product WHERE id IN (${placeholders}) FOR UPDATE`,
          ...uniqueProductIds
        );
      }
      const productRows = await tx.product.findMany({
        where: { id: { in: uniqueProductIds } }
      });
      const productMap = new Map(productRows.map((p) => [p.id, mapProductToDto(p)]));
      const requestedCounts = /* @__PURE__ */ new Map();
      for (const reqItem of normalizedPayload.items) {
        const qty = Math.floor(Number(reqItem.quantity) || 0);
        if (qty <= 0) {
          throw new AppError(400, "Item quantity must be at least 1.");
        }
        const key = `${reqItem.productId}::${reqItem.variantId || ""}`;
        requestedCounts.set(key, (requestedCounts.get(key) || 0) + qty);
      }
      const resolvedItems = [];
      const workingProducts = /* @__PURE__ */ new Map();
      for (const [id, dto] of productMap.entries()) {
        workingProducts.set(id, {
          ...dto,
          variants: dto.variants.map((v) => ({ ...v }))
        });
      }
      for (const reqItem of normalizedPayload.items) {
        const prod = workingProducts.get(reqItem.productId);
        if (!prod || prod.status !== "active") {
          throw new AppError(400, "One or more products are unavailable.");
        }
        const qty = Math.floor(Number(reqItem.quantity) || 0);
        const variant = reqItem.variantId ? prod.variants.find((v) => v.id === reqItem.variantId) : void 0;
        if (reqItem.variantId && !variant) {
          throw new AppError(400, `Selected variant is no longer available for "${prod.title}".`);
        }
        const availableStock = variant ? variant.stock : prod.stock;
        if (availableStock < qty) {
          throw new AppError(
            409,
            `Insufficient stock for "${prod.title}"${variant ? ` (${variant.name})` : ""}. Available: ${availableStock}.`
          );
        }
        const unitPrice = roundMoney(variant ? variant.price : prod.basePrice);
        resolvedItems.push({
          productId: prod.id,
          variantId: variant?.id,
          variantName: variant?.name,
          title: prod.title,
          sku: variant ? variant.sku : prod.sku,
          price: unitPrice,
          quantity: qty,
          image: getVariantImageSource(prod, variant)
        });
        if (variant) {
          variant.stock -= qty;
          prod.stock = computeTotalStock(prod.stock, prod.variants);
        } else {
          prod.stock -= qty;
        }
        prod.salesCount += qty;
      }
      let couponDto = null;
      const preTotals = calculateCartTotals(
        normalizedPayload.items,
        Array.from(productMap.values()),
        settings,
        "STANDARD",
        null
      );
      if (normalizedPayload.couponCode?.trim()) {
        const codeUpper = normalizedPayload.couponCode.trim().toUpperCase();
        const couponRow = await tx.coupon.findUnique({ where: { code: codeUpper } });
        if (!couponRow) {
          throw new AppError(400, "Promo code not recognized.");
        }
        const candidate = mapCouponToDto(couponRow);
        const check = validateCouponForSubtotal(candidate, preTotals.subtotal);
        if (!check.valid) {
          throw new AppError(400, check.error || "Promo code cannot be applied.");
        }
        const claimed = await tx.coupon.updateMany({
          where: {
            id: couponRow.id,
            active: true,
            usageCount: { lt: couponRow.usageLimit }
          },
          data: { usageCount: { increment: 1 } }
        });
        if (claimed.count === 0) {
          throw new AppError(409, "This promo code has reached its usage limit.");
        }
        couponDto = candidate;
      }
      const totals = calculateCartTotals(
        normalizedPayload.items,
        Array.from(productMap.values()),
        settings,
        "STANDARD",
        couponDto
      );
      const rules = normalizeTagRules(settings.tagRules);
      for (const updatedProd of workingProducts.values()) {
        const orig = productMap.get(updatedProd.id);
        if (orig.salesCount === updatedProd.salesCount && orig.stock === updatedProd.stock) {
          continue;
        }
        const origRow = productRows.find((r) => r.id === updatedProd.id);
        const specs = parseProductSpecs(origRow.specifications);
        const nextBadge = resolveProductBadge(
          {
            badge: updatedProd.badge,
            badgeMode: updatedProd.badgeMode,
            salesCount: updatedProd.salesCount
          },
          rules
        );
        await tx.product.update({
          where: { id: updatedProd.id },
          data: {
            stock: updatedProd.stock,
            salesCount: updatedProd.salesCount,
            specifications: {
              ...specs,
              variants: updatedProd.variants,
              badge: nextBadge
            }
          }
        });
      }
      if (authUser && normalizedPhone && !authUser.phone) {
        await tx.user.update({
          where: { id: authUser.uid },
          data: { phone: normalizedPayload.shippingAddress.phone.trim() }
        });
      }
      const initialPaymentStatus = normalizedPayload.paymentMethod === "ONLINE" ? "PENDING_VERIFICATION" : "UNPAID";
      const created = await tx.order.create({
        data: {
          orderNumber: createOrderNumber(),
          idempotencyKey,
          userId: authUser?.uid ?? null,
          customerEmail: cleanEmail,
          customerName: cleanName,
          customerPhone: normalizedPhone,
          subtotal: roundMoney(totals.subtotal),
          discount: roundMoney(totals.discountAmount),
          deliveryCharge: roundMoney(totals.shippingAmount),
          taxAmount: roundMoney(totals.taxAmount),
          total: roundMoney(totals.total),
          refundedAmount: 0,
          paymentMethod: normalizedPayload.paymentMethod,
          paymentStatus: initialPaymentStatus,
          orderStatus: "PENDING",
          bkashNumber: bkashNum ?? null,
          transactionId: bkashTrx ?? null,
          couponCode: couponDto?.code ?? null,
          shippingAddressSnapshot: {
            ...normalizedPayload.shippingAddress,
            country: FIXED_CHECKOUT_COUNTRY
          },
          items: {
            create: resolvedItems.map((it) => ({
              productId: it.productId,
              variantId: it.variantId ?? null,
              variantName: it.variantName ?? null,
              productName: it.title,
              productSku: it.sku,
              productImage: it.image,
              unitPrice: roundMoney(it.price),
              quantity: it.quantity,
              lineTotal: roundMoney(it.price * it.quantity)
            }))
          },
          payments: {
            create: {
              method: normalizedPayload.paymentMethod,
              senderPhone: bkashNum ?? null,
              transactionId: bkashTrx ?? null,
              amount: roundMoney(totals.total),
              status: initialPaymentStatus
            }
          }
        },
        include: {
          items: true,
          payments: { orderBy: { createdAt: "desc" } }
        }
      });
      return { order: mapOrderToDto(created), idempotentReplay: false };
    });
  }
  async trackOrdersByPhone(input) {
    const cleanPhone = normalizePhoneNumber(String(input.phone || ""));
    if (cleanPhone.length < 6) {
      throw new AppError(400, "Enter a valid phone number used when ordering.");
    }
    if (!verifyOrderTrackingOtp(String(input.otp || ""))) {
      throw new AppError(401, "Invalid OTP. Please enter 111 to verify and track your orders.");
    }
    const candidates = await this.prisma.order.findMany({
      include: { items: true, payments: { orderBy: { createdAt: "desc" } } },
      orderBy: { createdAt: "desc" }
    });
    const matched = candidates.map(mapOrderToDto).filter((ord) => phoneNumbersMatch(ord.shippingAddress.phone, cleanPhone));
    if (matched.length === 0) {
      throw new AppError(404, "No orders found for this phone number.");
    }
    return matched;
  }
  async lookupOrderForViewer(input) {
    const cleanOrderNumber = input.orderNumber.trim().toUpperCase();
    if (!cleanOrderNumber) {
      throw new AppError(400, "Order number is required.");
    }
    const found = await this.prisma.order.findFirst({
      where: { orderNumber: cleanOrderNumber },
      include: { items: true, payments: { orderBy: { createdAt: "desc" } } }
    });
    if (!found) {
      throw new AppError(404, "Order not found.");
    }
    const dto = mapOrderToDto(found);
    if (input.authUser) {
      const isAdmin = input.authUser.role === "ADMIN";
      const isOwner = dto.userId === input.authUser.uid || dto.customerEmail.toLowerCase() === input.authUser.email.toLowerCase();
      if (isAdmin || isOwner) {
        return dto;
      }
      throw new AppError(403, "You do not have permission to view this order.");
    }
    if (input.phone && input.otp && verifyOrderTrackingOtp(input.otp) && phoneNumbersMatch(dto.shippingAddress.phone, input.phone)) {
      return dto;
    }
    throw new AppError(
      401,
      "Sign in or verify your phone number and OTP to view this order."
    );
  }
  async getAccountOrders(user) {
    const orders = await this.prisma.order.findMany({
      where: {
        OR: [{ userId: user.uid }, { customerEmail: user.email.toLowerCase() }]
      },
      include: { items: true, payments: { orderBy: { createdAt: "desc" } } },
      orderBy: { createdAt: "desc" }
    });
    return orders.map(mapOrderToDto);
  }
  async getAccountAddresses(userId) {
    const rows = await this.prisma.address.findMany({
      where: { userId },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }]
    });
    return rows.map(mapAddressToDto);
  }
  async createAccountAddress(userId, input) {
    if (!input.fullName?.trim() || !input.phone?.trim() || !input.line1?.trim() || !input.city?.trim() || !input.state?.trim() || !input.postalCode?.trim()) {
      throw new AppError(400, "Complete all required address fields.");
    }
    await this.prisma.$transaction(async (tx) => {
      const existingCount = await tx.address.count({ where: { userId } });
      await tx.address.create({
        data: {
          userId,
          label: input.label?.trim().slice(0, 60) || "Home",
          recipientName: input.fullName.trim().slice(0, 120),
          phone: input.phone.trim().slice(0, 32),
          addressLine: input.line1.trim().slice(0, 255),
          addressLine2: input.line2?.trim().slice(0, 255) || null,
          city: input.city.trim().slice(0, 100),
          area: input.state.trim().slice(0, 100),
          postalCode: input.postalCode.trim().slice(0, 32),
          country: FIXED_CHECKOUT_COUNTRY,
          isDefault: existingCount === 0
        }
      });
    });
    return this.getAccountAddresses(userId);
  }
  async deleteAccountAddress(userId, addressId) {
    const deleted = await this.prisma.address.deleteMany({
      where: { id: addressId, userId }
    });
    if (deleted.count === 0) {
      throw new AppError(404, "Address not found.");
    }
    return this.getAccountAddresses(userId);
  }
  async updateAccountProfile(userId, input) {
    const trimmedName = String(input.displayName || "").trim();
    if (trimmedName.length < 2) {
      throw new AppError(400, "Display name must be at least 2 characters.");
    }
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        fullName: trimmedName.slice(0, 120),
        phone: input.phone !== void 0 ? input.phone.trim().slice(0, 32) || null : void 0
      },
      include: { adminPermissions: true }
    });
    return mapUserToProfile(updated);
  }
  sanitizeMediaList(rawMedia) {
    const list = [];
    if (!Array.isArray(rawMedia)) return list;
    for (const rawItem of rawMedia) {
      if (list.length >= 4) break;
      if (typeof rawItem === "string") {
        const clean = rawItem.trim();
        if (isSafeReviewImageSource(clean)) {
          list.push({
            id: `med-${crypto2.randomBytes(4).toString("hex")}`,
            type: "image",
            url: clean
          });
        }
        continue;
      }
      if (rawItem && typeof rawItem === "object") {
        const candidate = rawItem;
        const cleanUrl = typeof candidate.url === "string" ? candidate.url.trim() : "";
        const type = candidate.type === "video" ? "video" : "image";
        const valid = type === "video" ? isSafeReviewVideoSource(cleanUrl) : isSafeReviewImageSource(cleanUrl);
        if (valid) {
          list.push({
            id: typeof candidate.id === "string" && candidate.id.trim() ? candidate.id.trim().slice(0, 48) : `med-${crypto2.randomBytes(4).toString("hex")}`,
            type,
            url: cleanUrl
          });
        }
      }
    }
    return list;
  }
  async createCustomerReview(user, input) {
    const productId = String(input.productId || "").trim();
    const comment = String(input.comment || "").trim();
    const ratingNum = Math.min(5, Math.max(1, Math.round(Number(input.rating) || 5)));
    if (!productId || !comment) {
      throw new AppError(400, "Product ID and comment are required.");
    }
    const userOrders = await this.prisma.order.findMany({
      where: {
        orderStatus: { not: "CANCELLED" },
        OR: [{ userId: user.uid }, { customerEmail: user.email.toLowerCase() }]
      },
      include: { items: true }
    });
    const hasPurchased = userOrders.some(
      (ord) => ord.items.some((item) => item.productId === productId)
    );
    if (!hasPurchased) {
      throw new AppError(403, "Only verified buyers who purchased this object can post a review.");
    }
    const sanitizedMedia = this.sanitizeMediaList(input.media);
    const created = await this.prisma.$transaction(async (tx) => {
      const product = await tx.product.findUnique({ where: { id: productId }, select: { id: true } });
      if (!product) {
        throw new AppError(404, "Product not found.");
      }
      const reviewRow = await tx.review.create({
        data: {
          productId,
          userId: user.uid,
          authorName: (input.authorName || user.displayName || "Verified Buyer").trim().slice(0, 120),
          rating: ratingNum,
          comment,
          media: sanitizedMedia,
          verifiedPurchase: true,
          featuredOnHome: sanitizedMedia.length > 0,
          status: "APPROVED"
        }
      });
      await this.recomputeProductRatingTx(tx, productId);
      return reviewRow;
    });
    return mapReviewToDto(created);
  }
  async getAdminOverview() {
    const [products, categories, orders, users, coupons, reviews, settings] = await Promise.all([
      this.prisma.product.findMany({ orderBy: { createdAt: "desc" } }),
      this.prisma.category.findMany({ orderBy: { sortOrder: "asc" } }),
      this.prisma.order.findMany({
        include: { items: true, payments: { orderBy: { createdAt: "desc" } } },
        orderBy: { createdAt: "desc" }
      }),
      this.prisma.user.findMany({
        where: { role: "CUSTOMER" },
        orderBy: { createdAt: "desc" }
      }),
      this.prisma.coupon.findMany({ orderBy: { createdAt: "desc" } }),
      this.prisma.review.findMany({ orderBy: { createdAt: "desc" } }),
      this.loadSettingsFromDb()
    ]);
    const mappedOrders = orders.map(mapOrderToDto);
    const customerMap = /* @__PURE__ */ new Map();
    for (const u of users) {
      customerMap.set(u.email.toLowerCase(), {
        uid: u.id,
        email: u.email,
        displayName: u.fullName,
        totalOrders: 0,
        lifetimeSpend: 0,
        joinedAt: u.createdAt.toISOString()
      });
    }
    for (const ord of mappedOrders) {
      const key = ord.customerEmail.toLowerCase();
      const existing = customerMap.get(key) ?? {
        uid: ord.userId,
        email: ord.customerEmail,
        displayName: ord.customerName,
        totalOrders: 0,
        lifetimeSpend: 0,
        joinedAt: ord.createdAt
      };
      if (ord.fulfillmentStatus !== "CANCELLED") {
        existing.totalOrders += 1;
        existing.lifetimeSpend = roundMoney(
          existing.lifetimeSpend + Math.max(0, ord.total - ord.refundedAmount)
        );
      }
      customerMap.set(key, existing);
    }
    const mappedProducts = products.map((p) => {
      const dto = mapProductToDto(p);
      return {
        ...dto,
        badge: resolveProductBadge(dto, settings)
      };
    });
    return {
      products: mappedProducts,
      categories: categories.map(mapCategoryToDto),
      orders: mappedOrders,
      customers: Array.from(customerMap.values()),
      coupons: coupons.map(mapCouponToDto),
      reviews: reviews.map(mapReviewToDto),
      settings
    };
  }
  normalizeImageList(rawImages) {
    if (!Array.isArray(rawImages)) return [];
    return rawImages.filter((u) => typeof u === "string" && isSafeProductImageSource(u)).map((u) => u.trim());
  }
  normalizeImageNames(rawNames, validImages) {
    const out = {};
    if (!rawNames || typeof rawNames !== "object" || Array.isArray(rawNames)) return out;
    const validSet = new Set(validImages);
    for (const [k, v] of Object.entries(rawNames)) {
      if (validSet.has(k) && typeof v === "string" && v.trim()) {
        out[k] = v.trim().slice(0, 80);
      }
    }
    return out;
  }
  normalizeVariants(rawVariants) {
    if (!Array.isArray(rawVariants)) return [];
    return rawVariants.map((v, idx) => {
      const item = v;
      const imageUrl = typeof item.imageUrl === "string" && isSafeProductImageSource(item.imageUrl) ? item.imageUrl.trim() : void 0;
      return {
        id: String(item.id || `var-${Date.now()}-${idx}`),
        name: String(item.name || "Standard Option"),
        colorOption: String(item.colorOption || "Default"),
        plugOption: String(item.plugOption || "None"),
        sku: String(item.sku || `SKU-${idx + 1}`),
        price: roundMoney(Number(item.price || 0)),
        stock: Math.max(0, Math.floor(Number(item.stock || 0))),
        imageUrl
      };
    });
  }
  async createProduct(input) {
    const title = String(input.title || "").trim();
    const sku = String(input.sku || "").trim();
    const categoryId = String(input.categoryId || "").trim();
    if (!title || !sku || !categoryId) {
      throw new AppError(400, "Product title, SKU, and category are required.");
    }
    const category = await this.prisma.category.findUnique({ where: { id: categoryId } });
    if (!category) {
      throw new AppError(400, "Selected category does not exist.");
    }
    const settings = await this.loadSettingsFromDb();
    const variants = this.normalizeVariants(input.variants);
    const images = this.normalizeImageList(input.images);
    const finalImages = images.length > 0 ? images : ["svg:moon-lamp"];
    const imageNames = this.normalizeImageNames(input.imageNames, finalImages);
    const totalStock = computeTotalStock(Number(input.stock ?? 0), variants);
    const tags = Array.isArray(input.tags) ? Array.from(
      new Set(input.tags.map((t) => String(t).trim().slice(0, 40)).filter(Boolean))
    ) : [];
    const badgeMode = input.badgeMode === "manual" || input.badgeMode === "none" || input.badgeMode === "auto" ? input.badgeMode : "auto";
    const rawBadge = typeof input.badge === "string" && input.badge.trim() ? input.badge.trim().slice(0, 40) : void 0;
    const badge = resolveProductBadge({ badge: rawBadge, badgeMode, salesCount: 0 }, settings);
    let candidateSlug = slugify(String(input.slug || title));
    if (!candidateSlug) candidateSlug = `product-${Date.now()}`;
    const existingSlug = await this.prisma.product.findUnique({ where: { slug: candidateSlug } });
    if (existingSlug) {
      candidateSlug = `${candidateSlug}-${crypto2.randomBytes(2).toString("hex")}`;
    }
    const created = await this.prisma.product.create({
      data: {
        name: title.slice(0, 200),
        slug: candidateSlug.slice(0, 200),
        description: String(input.description || ""),
        shortDescription: String(input.description || "").slice(0, 480) || null,
        price: roundMoney(Number(input.basePrice || 0)),
        compareAtPrice: input.compareAtPrice !== void 0 && input.compareAtPrice !== null && input.compareAtPrice !== "" ? roundMoney(Number(input.compareAtPrice)) : null,
        costPerItem: roundMoney(Number(input.costPerItem || 0)),
        categoryId,
        images: finalImages,
        imageMetadata: { imageNames },
        stock: totalStock,
        sku: sku.slice(0, 100),
        status: input.status === "draft" ? "DRAFT" : "ACTIVE",
        featured: Boolean(badge),
        specifications: {
          specs: Array.isArray(input.specs) ? input.specs.map((s) => String(s)) : [],
          dimensions: String(input.dimensions || "Standard Studio Size"),
          tags,
          variants,
          badge,
          badgeMode
        },
        rating: 5,
        reviewCount: 0,
        salesCount: 0
      }
    });
    return mapProductToDto(created);
  }
  async updateProduct(id, input) {
    const existing = await this.prisma.product.findUnique({ where: { id } });
    if (!existing) {
      throw new AppError(404, "Product not found.");
    }
    const existingDto = mapProductToDto(existing);
    const settings = await this.loadSettingsFromDb();
    const nextVariants = input.variants !== void 0 ? this.normalizeVariants(input.variants) : existingDto.variants;
    const nextImages = input.images !== void 0 ? this.normalizeImageList(input.images) : existingDto.images;
    const finalImages = nextImages.length > 0 ? nextImages : existingDto.images;
    const nextImageNames = input.imageNames !== void 0 ? this.normalizeImageNames(input.imageNames, finalImages) : this.normalizeImageNames(existingDto.imageNames, finalImages);
    const requestedStock = input.stock !== void 0 ? Math.max(0, Math.floor(Number(input.stock))) : existingDto.stock;
    const totalStock = computeTotalStock(requestedStock, nextVariants);
    const nextTags = input.tags !== void 0 && Array.isArray(input.tags) ? Array.from(
      new Set(input.tags.map((t) => String(t).trim().slice(0, 40)).filter(Boolean))
    ) : existingDto.tags;
    const nextBadgeMode = input.badgeMode === "auto" || input.badgeMode === "manual" || input.badgeMode === "none" ? input.badgeMode : existingDto.badgeMode ?? "auto";
    const rawBadge = input.badge !== void 0 ? typeof input.badge === "string" && input.badge.trim() ? input.badge.trim().slice(0, 40) : void 0 : existingDto.badge;
    const resolvedBadge = resolveProductBadge(
      { badge: rawBadge, badgeMode: nextBadgeMode, salesCount: existingDto.salesCount },
      settings
    );
    const nextSlug = input.slug !== void 0 ? slugify(String(input.slug)) : existingDto.slug;
    const updated = await this.prisma.product.update({
      where: { id },
      data: {
        name: input.title !== void 0 ? String(input.title).trim().slice(0, 200) : existing.name,
        slug: nextSlug || existing.slug,
        description: input.description !== void 0 ? String(input.description) : existing.description,
        shortDescription: input.description !== void 0 ? String(input.description).slice(0, 480) || null : existing.shortDescription,
        price: input.basePrice !== void 0 ? roundMoney(Number(input.basePrice)) : decimalToNumber(existing.price),
        compareAtPrice: input.compareAtPrice === null || input.compareAtPrice === "" ? null : input.compareAtPrice !== void 0 ? roundMoney(Number(input.compareAtPrice)) : existing.compareAtPrice,
        costPerItem: input.costPerItem !== void 0 ? roundMoney(Number(input.costPerItem)) : decimalToNumber(existing.costPerItem),
        categoryId: input.categoryId !== void 0 ? String(input.categoryId) : existing.categoryId,
        images: finalImages,
        imageMetadata: { imageNames: nextImageNames },
        stock: totalStock,
        sku: input.sku !== void 0 ? String(input.sku).trim().slice(0, 100) : existing.sku,
        status: input.status === "draft" ? "DRAFT" : input.status === "active" ? "ACTIVE" : existing.status,
        featured: Boolean(resolvedBadge),
        specifications: {
          specs: input.specs !== void 0 && Array.isArray(input.specs) ? input.specs.map((s) => String(s)) : existingDto.specs,
          dimensions: input.dimensions !== void 0 ? String(input.dimensions) : existingDto.dimensions,
          tags: nextTags,
          variants: nextVariants,
          badge: resolvedBadge,
          badgeMode: nextBadgeMode
        }
      }
    });
    return mapProductToDto(updated);
  }
  async updateProductStock(id, input) {
    const existing = await this.prisma.product.findUnique({ where: { id } });
    if (!existing) {
      throw new AppError(404, "Product not found.");
    }
    const dto = mapProductToDto(existing);
    const specs = parseProductSpecs(existing.specifications);
    const variants = dto.variants.map((v) => ({ ...v }));
    if (typeof input.variantId === "string" && variants.length > 0) {
      const idx = variants.findIndex((v) => v.id === input.variantId);
      if (idx === -1) {
        throw new AppError(404, "Variant not found.");
      }
      variants[idx].stock = Math.max(0, Math.floor(Number(input.stock ?? 0)));
    } else if (variants.length > 0) {
      const target = Math.max(0, Math.floor(Number(input.stock ?? 0)));
      const current = computeTotalStock(dto.stock, variants);
      const delta = target - current;
      if (delta >= 0) {
        variants[0].stock += delta;
      } else {
        let remaining = -delta;
        for (const v of variants) {
          if (remaining <= 0) break;
          const cut = Math.min(v.stock, remaining);
          v.stock -= cut;
          remaining -= cut;
        }
      }
    }
    const finalStock = computeTotalStock(
      Math.max(0, Math.floor(Number(input.stock ?? dto.stock))),
      variants
    );
    const updated = await this.prisma.product.update({
      where: { id },
      data: {
        stock: finalStock,
        specifications: {
          ...specs,
          variants
        }
      }
    });
    return mapProductToDto(updated);
  }
  async deleteProduct(id) {
    const existing = await this.prisma.product.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      throw new AppError(404, "Product not found.");
    }
    await this.prisma.product.delete({ where: { id } });
  }
  async bulkUpdateProducts(input) {
    const ids = Array.isArray(input.ids) ? input.ids.map(String) : [];
    const action = String(input.action || "");
    if (ids.length === 0) return;
    if (action === "delete") {
      await this.prisma.product.deleteMany({ where: { id: { in: ids } } });
      return;
    }
    const settings = await this.loadSettingsFromDb();
    const cleanTag = typeof input.tag === "string" ? input.tag.trim().slice(0, 40) : "";
    await this.prisma.$transaction(async (tx) => {
      const targets = await tx.product.findMany({ where: { id: { in: ids } } });
      for (const row of targets) {
        const specs = parseProductSpecs(row.specifications);
        let nextStatus = row.status;
        let nextSpecs = { ...specs };
        if (action === "active") nextStatus = "ACTIVE";
        else if (action === "draft") nextStatus = "DRAFT";
        else if (action === "badge-auto") {
          nextSpecs.badgeMode = "auto";
          nextSpecs.badge = resolveProductBadge(
            { badge: specs.badge, badgeMode: "auto", salesCount: row.salesCount },
            settings
          );
        } else if (action === "badge-trending") {
          nextSpecs.badgeMode = "manual";
          nextSpecs.badge = "Trending";
        } else if (action === "badge-viral") {
          nextSpecs.badgeMode = "manual";
          nextSpecs.badge = "Viral";
        } else if (action === "badge-limited") {
          nextSpecs.badgeMode = "manual";
          nextSpecs.badge = "Limited Run";
        } else if (action === "badge-none") {
          nextSpecs.badgeMode = "none";
          nextSpecs.badge = void 0;
        } else if (action === "add-tag" && cleanTag) {
          const existingTags = nextSpecs.tags ?? [];
          if (!existingTags.some((t) => t.toLowerCase() === cleanTag.toLowerCase())) {
            nextSpecs.tags = [...existingTags, cleanTag];
          }
        } else if (action === "remove-tag" && cleanTag) {
          nextSpecs.tags = (nextSpecs.tags ?? []).filter(
            (t) => t.toLowerCase() !== cleanTag.toLowerCase()
          );
        }
        await tx.product.update({
          where: { id: row.id },
          data: {
            status: nextStatus,
            specifications: nextSpecs
          }
        });
      }
    });
  }
  async renameProductMediaLabel(input) {
    const cleanUrl = input.currentUrl.trim();
    const cleanName = input.newName.trim().slice(0, 80);
    if (!cleanUrl || !cleanName) {
      throw new AppError(400, "Current image URL and new name are required.");
    }
    await this.prisma.$transaction(async (tx) => {
      const products = await tx.product.findMany();
      for (const row of products) {
        const imgs = Array.isArray(row.images) ? row.images.map(String) : [];
        if (imgs.includes(cleanUrl)) {
          const imageNames = parseProductImageNames(row.imageMetadata) ?? {};
          imageNames[cleanUrl] = cleanName;
          await tx.product.update({
            where: { id: row.id },
            data: {
              imageMetadata: { imageNames }
            }
          });
        }
      }
    });
    return {
      oldUrl: cleanUrl,
      newUrl: cleanUrl,
      fileName: cleanName
    };
  }
  async createCategory(input) {
    const name = String(input.name || "").trim();
    if (!name) {
      throw new AppError(400, "Category name is required.");
    }
    const maxSort = await this.prisma.category.aggregate({ _max: { sortOrder: true } });
    let slug = slugify(String(input.slug || name));
    const dup = await this.prisma.category.findUnique({ where: { slug } });
    if (dup) slug = `${slug}-${crypto2.randomBytes(2).toString("hex")}`;
    const coverImage = typeof input.coverImage === "string" && isSafeProductImageSource(input.coverImage) ? input.coverImage.trim() : "/src/assets/images/product_sunset_lamp_1797063300076.jpg";
    const created = await this.prisma.category.create({
      data: {
        name: name.slice(0, 120),
        slug: slug.slice(0, 160),
        description: String(input.description || ""),
        image: coverImage,
        seoDescription: input.seoDescription ? String(input.seoDescription).slice(0, 512) : null,
        featured: input.featured ?? true,
        status: input.featured === false ? "HIDDEN" : "ACTIVE",
        sortOrder: (maxSort._max.sortOrder ?? 0) + 1
      }
    });
    return mapCategoryToDto(created);
  }
  async updateCategory(id, input) {
    const existing = await this.prisma.category.findUnique({ where: { id } });
    if (!existing) {
      throw new AppError(404, "Category not found.");
    }
    const updated = await this.prisma.category.update({
      where: { id },
      data: {
        name: input.name !== void 0 ? String(input.name).trim().slice(0, 120) : existing.name,
        slug: input.slug !== void 0 ? slugify(String(input.slug)) : existing.slug,
        description: input.description !== void 0 ? String(input.description) : existing.description,
        image: input.coverImage !== void 0 && isSafeProductImageSource(input.coverImage) ? input.coverImage.trim() : existing.image,
        seoDescription: input.seoDescription !== void 0 ? String(input.seoDescription).slice(0, 512) : existing.seoDescription,
        featured: input.featured !== void 0 ? Boolean(input.featured) : existing.featured,
        status: input.featured !== void 0 ? input.featured ? "ACTIVE" : "HIDDEN" : existing.status
      }
    });
    return mapCategoryToDto(updated);
  }
  async deleteCategory(id) {
    const count = await this.prisma.product.count({ where: { categoryId: id } });
    if (count > 0) {
      throw new AppError(409, "Move or delete products in this category before deleting it.");
    }
    const deleted = await this.prisma.category.deleteMany({ where: { id } });
    if (deleted.count === 0) {
      throw new AppError(404, "Category not found.");
    }
  }
  async updateAdminOrder(orderId, adminUserId, input) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: { items: true, payments: { orderBy: { createdAt: "desc" } } }
      });
      if (!order) {
        throw new AppError(404, "Order not found.");
      }
      const previousFulfillment = order.orderStatus;
      let nextFulfillment = order.orderStatus;
      if (input.fulfillmentStatus && ["PENDING", "PROCESSING", "SHIPPED", "DELIVERED", "CANCELLED"].includes(
        input.fulfillmentStatus
      )) {
        nextFulfillment = input.fulfillmentStatus;
      }
      if (previousFulfillment !== "CANCELLED" && nextFulfillment === "CANCELLED") {
        const settings = await this.loadSettingsFromDb(tx);
        const rules = normalizeTagRules(settings.tagRules);
        for (const item of order.items) {
          if (!item.productId) continue;
          const prod = await tx.product.findUnique({ where: { id: item.productId } });
          if (!prod) continue;
          const specs = parseProductSpecs(prod.specifications);
          const variants = (specs.variants ?? []).map((v) => ({ ...v }));
          let nextStock = prod.stock;
          if (item.variantId && variants.length > 0) {
            const v = variants.find((vr) => vr.id === item.variantId);
            if (v) v.stock += item.quantity;
            nextStock = computeTotalStock(prod.stock, variants);
          } else {
            nextStock += item.quantity;
          }
          const nextSales = Math.max(0, prod.salesCount - item.quantity);
          const nextBadge = resolveProductBadge(
            { badge: specs.badge, badgeMode: specs.badgeMode, salesCount: nextSales },
            rules
          );
          await tx.product.update({
            where: { id: prod.id },
            data: {
              stock: nextStock,
              salesCount: nextSales,
              specifications: {
                ...specs,
                variants,
                badge: nextBadge
              }
            }
          });
        }
      }
      const orderTotal = decimalToNumber(order.total);
      let nextRefunded = decimalToNumber(order.refundedAmount);
      let nextPaymentStatus = order.paymentStatus;
      if (nextFulfillment === "DELIVERED" && order.paymentMethod === "COD" && (nextPaymentStatus === "PENDING" || nextPaymentStatus === "UNPAID")) {
        nextPaymentStatus = "PAID";
      }
      const validPaymentStatuses = [
        "PENDING",
        "PENDING_VERIFICATION",
        "UNPAID",
        "PAID",
        "REJECTED",
        "PARTIAL_REFUND",
        "REFUNDED"
      ];
      if (input.paymentStatus && validPaymentStatuses.includes(input.paymentStatus)) {
        nextPaymentStatus = input.paymentStatus;
      }
      if (typeof input.refundAmount === "number" && !Number.isNaN(input.refundAmount) && input.refundAmount > 0) {
        const remainingRefundable = Math.max(0, roundMoney(orderTotal - nextRefunded));
        if (input.refundAmount > remainingRefundable + 1e-3) {
          throw new AppError(
            400,
            `Refund cannot exceed remaining paid balance (${remainingRefundable.toFixed(2)}).`
          );
        }
        nextRefunded = roundMoney(nextRefunded + input.refundAmount);
        nextPaymentStatus = nextRefunded >= orderTotal - 0.01 ? "REFUNDED" : "PARTIAL_REFUND";
      }
      const latestPayment = order.payments[0];
      const markVerified = nextPaymentStatus !== order.paymentStatus && (nextPaymentStatus === "PAID" || nextPaymentStatus === "REJECTED");
      if (latestPayment && (nextPaymentStatus !== order.paymentStatus || input.paymentNotes !== void 0)) {
        await tx.payment.update({
          where: { id: latestPayment.id },
          data: {
            status: nextPaymentStatus,
            verifiedBy: markVerified ? adminUserId : latestPayment.verifiedBy,
            verifiedAt: markVerified ? /* @__PURE__ */ new Date() : latestPayment.verifiedAt,
            notes: input.paymentNotes !== void 0 ? input.paymentNotes.slice(0, 255) : latestPayment.notes
          }
        });
      }
      const updated = await tx.order.update({
        where: { id: orderId },
        data: {
          orderStatus: nextFulfillment,
          paymentStatus: nextPaymentStatus,
          refundedAmount: nextRefunded,
          trackingCarrier: input.trackingCarrier !== void 0 ? input.trackingCarrier.trim().slice(0, 100) || null : order.trackingCarrier,
          trackingNumber: input.trackingNumber !== void 0 ? input.trackingNumber.trim().slice(0, 120) || null : order.trackingNumber
        },
        include: { items: true, payments: { orderBy: { createdAt: "desc" } } }
      });
      return mapOrderToDto(updated);
    });
  }
  async verifyOrRejectPayment(input) {
    return this.updateAdminOrder(input.orderId, input.adminUserId, {
      paymentStatus: input.decision,
      paymentNotes: input.notes
    });
  }
  async createCoupon(input) {
    const cleanCode = String(input.code || "").trim().toUpperCase().slice(0, 60);
    if (!cleanCode) {
      throw new AppError(400, "Promo code is required.");
    }
    const existing = await this.prisma.coupon.findUnique({ where: { code: cleanCode } });
    if (existing) {
      throw new AppError(409, "Promo code already exists.");
    }
    const created = await this.prisma.coupon.create({
      data: {
        code: cleanCode,
        discountType: input.type === "FIXED" ? "FIXED" : "PERCENT",
        discountValue: roundMoney(Number(input.value || 10)),
        minimumOrderValue: roundMoney(Math.max(0, Number(input.minOrderValue || 0))),
        maximumDiscount: input.maximumDiscount !== void 0 && input.maximumDiscount !== null ? roundMoney(Math.max(0, Number(input.maximumDiscount))) : null,
        usageLimit: Math.max(1, Math.floor(Number(input.usageLimit || 100))),
        usageCount: 0,
        expiryDate: input.expiresAt ? new Date(input.expiresAt) : null,
        active: input.active ?? true
      }
    });
    return mapCouponToDto(created);
  }
  async updateCoupon(id, input) {
    const existing = await this.prisma.coupon.findUnique({ where: { id } });
    if (!existing) throw new AppError(404, "Promo code not found.");
    const updated = await this.prisma.coupon.update({
      where: { id },
      data: {
        active: input.active !== void 0 ? Boolean(input.active) : existing.active,
        usageLimit: input.usageLimit !== void 0 ? Math.max(1, Math.floor(Number(input.usageLimit))) : existing.usageLimit,
        discountValue: input.value !== void 0 ? roundMoney(Number(input.value)) : decimalToNumber(existing.discountValue)
      }
    });
    return mapCouponToDto(updated);
  }
  async deleteCoupon(id) {
    const deleted = await this.prisma.coupon.deleteMany({ where: { id } });
    if (deleted.count === 0) throw new AppError(404, "Promo code not found.");
  }
  async createAdminReview(adminUser, input) {
    const productId = String(input.productId || "").trim();
    const authorName = String(input.authorName || "").trim();
    const comment = String(input.comment || "").trim();
    if (!productId || !authorName || !comment) {
      throw new AppError(400, "Product, reviewer name, and review comment are required.");
    }
    const ratingNum = Math.min(5, Math.max(1, Math.round(Number(input.rating) || 5)));
    const statusPrisma = input.status === "pending" ? "PENDING" : input.status === "hidden" ? "HIDDEN" : "APPROVED";
    const sanitizedMedia = this.sanitizeMediaList(input.media);
    const created = await this.prisma.$transaction(async (tx) => {
      const prod = await tx.product.findUnique({ where: { id: productId }, select: { id: true } });
      if (!prod) throw new AppError(404, "Product not found.");
      const reviewRow = await tx.review.create({
        data: {
          productId,
          userId: adminUser.uid,
          authorName: authorName.slice(0, 120),
          rating: ratingNum,
          comment,
          media: sanitizedMedia,
          featuredOnHome: input.featuredOnHome ?? sanitizedMedia.length > 0,
          verifiedPurchase: input.verifiedPurchase ?? true,
          status: statusPrisma
        }
      });
      await this.recomputeProductRatingTx(tx, productId);
      return reviewRow;
    });
    return mapReviewToDto(created);
  }
  async updateAdminReview(id, input) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.review.findUnique({ where: { id } });
      if (!existing) throw new AppError(404, "Review not found.");
      const statusPrisma = input.status === "approved" ? "APPROVED" : input.status === "pending" ? "PENDING" : input.status === "hidden" ? "HIDDEN" : existing.status;
      const row = await tx.review.update({
        where: { id },
        data: {
          status: statusPrisma,
          featuredOnHome: typeof input.featuredOnHome === "boolean" ? input.featuredOnHome : existing.featuredOnHome
        }
      });
      await this.recomputeProductRatingTx(tx, existing.productId);
      return row;
    });
    return mapReviewToDto(updated);
  }
  async deleteAdminReview(id) {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.review.findUnique({ where: { id } });
      if (!existing) throw new AppError(404, "Review not found.");
      await tx.review.delete({ where: { id } });
      await this.recomputeProductRatingTx(tx, existing.productId);
    });
  }
  async updateTagRules(input) {
    return this.prisma.$transaction(async (tx) => {
      const current = await this.loadSettingsFromDb(tx);
      const nextTagRules = normalizeTagRules(input, current.tagRules);
      const nextSettings = {
        ...current,
        tagRules: nextTagRules,
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      await tx.storeSetting.upsert({
        where: { key: STORE_SETTINGS_KEY },
        create: {
          key: STORE_SETTINGS_KEY,
          value: nextSettings
        },
        update: {
          value: nextSettings
        }
      });
      await this.syncProductBadgesWithRulesTx(tx, nextTagRules);
      return nextSettings;
    });
  }
  async updateStoreSettings(input) {
    return this.prisma.$transaction(async (tx) => {
      const current = await this.loadSettingsFromDb(tx);
      const nextSettings = normalizeStoreSettings(
        {
          ...current,
          ...input,
          updatedAt: (/* @__PURE__ */ new Date()).toISOString()
        },
        INITIAL_STORE_SETTINGS
      );
      await tx.storeSetting.upsert({
        where: { key: STORE_SETTINGS_KEY },
        create: {
          key: STORE_SETTINGS_KEY,
          value: nextSettings
        },
        update: {
          value: nextSettings
        }
      });
      await this.syncProductBadgesWithRulesTx(tx, normalizeTagRules(nextSettings.tagRules));
      return nextSettings;
    });
  }
};

// server.ts
var __filename2 = fileURLToPath2(import.meta.url);
var __dirname2 = path2.dirname(__filename2);
var PORT = Number(process.env.PORT || 3e3);
var IS_PRODUCTION = process.env.NODE_ENV === "production";
function getRepo() {
  return new StoreRepository(getPrisma());
}
function asyncHandler(fn) {
  return (req, res, next) => {
    void fn(req, res, next).catch(next);
  };
}
function buildAllowedOrigins() {
  const allowed = /* @__PURE__ */ new Set();
  const rawCors = process.env.CORS_ORIGINS || "";
  for (const item of rawCors.split(",")) {
    const clean = item.trim().replace(/\/+$/, "");
    if (clean) allowed.add(clean);
  }
  const appUrl = process.env.APP_URL?.trim().replace(/\/+$/, "");
  if (appUrl && appUrl !== "MY_APP_URL") {
    allowed.add(appUrl);
  }
  if (!IS_PRODUCTION) {
    allowed.add(`http://localhost:${PORT}`);
    allowed.add(`http://127.0.0.1:${PORT}`);
    allowed.add("http://localhost:3000");
    allowed.add("http://127.0.0.1:3000");
  }
  return allowed;
}
async function resolveAuthUserFromRequest(req) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return void 0;
  }
  const idToken = header.slice("Bearer ".length).trim();
  if (!idToken) return void 0;
  const identity = await verifyFirebaseIdToken(idToken);
  const repo = getRepo();
  const existing = await repo.getUserByFirebaseUid(identity.firebaseUid);
  if (existing) {
    if (existing.accountStatus && existing.accountStatus !== "ACTIVE") {
      throw new AppError(403, "Account is suspended or disabled.");
    }
    return existing;
  }
  return repo.syncAuthenticatedFirebaseUser({
    firebaseUid: identity.firebaseUid,
    email: identity.email,
    fullName: identity.fullName,
    photoURL: identity.photoURL
  });
}
async function optionalAuth(req, _res, next) {
  try {
    req.authUser = await resolveAuthUserFromRequest(req);
  } catch {
    req.authUser = void 0;
  }
  next();
}
async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith("Bearer ")) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    const user = await resolveAuthUserFromRequest(req);
    if (!user) {
      res.status(401).json({ error: "Authentication required." });
      return;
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
    res.status(401).json({ error: "Invalid or expired Firebase authentication token." });
  }
}
async function requireAdmin(req, res, next) {
  await requireAuth(req, res, () => {
    if (req.authUser?.role !== "ADMIN") {
      res.status(403).json({ error: "Administrator permissions required." });
      return;
    }
    next();
  });
}
function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(
    helmet({
      // Allow embedded AI Studio preview iframe while keeping core HTTP hardening enabled
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginResourcePolicy: { policy: "cross-origin" }
    })
  );
  const allowedOrigins = buildAllowedOrigins();
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        const normalized = origin.replace(/\/+$/, "");
        if (!IS_PRODUCTION || allowedOrigins.has(normalized)) {
          callback(null, true);
          return;
        }
        callback(new AppError(403, "Origin not permitted by CORS policy."));
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"]
    })
  );
  app.use(express.json({ limit: "15mb" }));
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1e3,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many authentication requests. Please wait a few minutes." }
  });
  const checkoutLimiter = rateLimit({
    windowMs: 15 * 60 * 1e3,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many checkout attempts. Please wait before trying again." }
  });
  const trackLimiter = rateLimit({
    windowMs: 15 * 60 * 1e3,
    max: 25,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many tracking attempts. Please try again shortly." }
  });
  const uploadLimiter = rateLimit({
    windowMs: 15 * 60 * 1e3,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Upload rate limit reached. Please wait a few minutes." }
  });
  app.get(
    "/api/health",
    asyncHandler(async (_req, res) => {
      const dbHealth = await checkDatabaseHealth();
      const statusCode = dbHealth.ok ? 200 : 503;
      res.status(statusCode).json({
        status: dbHealth.ok ? "ok" : "degraded",
        timestamp: (/* @__PURE__ */ new Date()).toISOString(),
        database: {
          ok: dbHealth.ok,
          configured: dbHealth.configured,
          latencyMs: dbHealth.latencyMs,
          ...dbHealth.ok ? {} : { error: dbHealth.error }
        },
        storageProvider: getMediaStorageProvider()
      });
    })
  );
  app.post(
    "/api/auth/firebase",
    authLimiter,
    asyncHandler(async (req, res) => {
      const bearer = req.headers.authorization?.startsWith("Bearer ") ? req.headers.authorization.slice("Bearer ".length).trim() : "";
      const bodyToken = typeof req.body?.idToken === "string" ? req.body.idToken.trim() : "";
      const idToken = bodyToken || bearer;
      if (!idToken) {
        throw new AppError(400, "Firebase ID token is required.");
      }
      let identity;
      try {
        identity = await verifyFirebaseIdToken(idToken);
      } catch {
        throw new AppError(401, "Invalid or expired Firebase authentication token.");
      }
      const repo = getRepo();
      const requestedName = typeof req.body?.displayName === "string" && req.body.displayName.trim() ? req.body.displayName.trim() : identity.fullName;
      const user = await repo.syncAuthenticatedFirebaseUser({
        firebaseUid: identity.firebaseUid,
        email: identity.email,
        fullName: requestedName,
        photoURL: identity.photoURL
      });
      const phoneFromSignup = typeof req.body?.phone === "string" ? req.body.phone.trim() : "";
      if (phoneFromSignup && !user.phone) {
        const updated = await repo.updateAccountProfile(user.uid, {
          displayName: user.displayName,
          phone: phoneFromSignup
        });
        res.json({ user: updated });
        return;
      }
      res.json({ user });
    })
  );
  app.post(
    "/api/auth/check-registration",
    authLimiter,
    asyncHandler(async (req, res) => {
      const result = await getRepo().checkRegistration({
        email: req.body?.email,
        phone: req.body?.phone
      });
      res.json(result);
    })
  );
  app.get("/api/auth/me", requireAuth, (req, res) => {
    res.json({ user: req.authUser });
  });
  app.get(
    "/api/storefront",
    asyncHandler(async (_req, res) => {
      const data = await getRepo().getStorefrontData();
      res.json(data);
    })
  );
  app.post(
    "/api/coupons/validate",
    checkoutLimiter,
    asyncHandler(async (req, res) => {
      const coupon = await getRepo().validateCoupon({
        code: req.body?.code,
        subtotal: Number(req.body?.subtotal || 0)
      });
      res.json({ coupon });
    })
  );
  app.post(
    "/api/checkout",
    checkoutLimiter,
    optionalAuth,
    asyncHandler(async (req, res) => {
      const payload = req.body;
      const result = await getRepo().createOrderCheckout({
        payload,
        authUser: req.authUser
      });
      res.status(result.idempotentReplay ? 200 : 201).json(result);
    })
  );
  app.post(
    "/api/orders/track",
    trackLimiter,
    asyncHandler(async (req, res) => {
      const orders = await getRepo().trackOrdersByPhone({
        phone: req.body?.phone,
        otp: req.body?.otp
      });
      res.json({ orders });
    })
  );
  app.get(
    "/api/orders/lookup",
    trackLimiter,
    optionalAuth,
    asyncHandler(async (req, res) => {
      const order = await getRepo().lookupOrderForViewer({
        orderNumber: String(req.query.orderNumber || ""),
        authUser: req.authUser,
        phone: typeof req.query.phone === "string" ? req.query.phone : void 0,
        otp: typeof req.query.otp === "string" ? req.query.otp : void 0
      });
      res.json({ order });
    })
  );
  app.get(
    "/api/account/orders",
    requireAuth,
    asyncHandler(async (req, res) => {
      const orders = await getRepo().getAccountOrders(req.authUser);
      res.json({ orders });
    })
  );
  app.get(
    "/api/account/addresses",
    requireAuth,
    asyncHandler(async (req, res) => {
      const addresses = await getRepo().getAccountAddresses(req.authUser.uid);
      res.json({ addresses });
    })
  );
  app.post(
    "/api/account/addresses",
    requireAuth,
    asyncHandler(async (req, res) => {
      const addresses = await getRepo().createAccountAddress(req.authUser.uid, req.body || {});
      res.status(201).json({ addresses });
    })
  );
  app.delete(
    "/api/account/addresses/:id",
    requireAuth,
    asyncHandler(async (req, res) => {
      const addresses = await getRepo().deleteAccountAddress(req.authUser.uid, req.params.id);
      res.json({ addresses });
    })
  );
  app.put(
    "/api/account/profile",
    requireAuth,
    asyncHandler(async (req, res) => {
      const user = await getRepo().updateAccountProfile(req.authUser.uid, req.body || {});
      res.json({ user });
    })
  );
  app.post(
    "/api/reviews",
    requireAuth,
    asyncHandler(async (req, res) => {
      const review = await getRepo().createCustomerReview(req.authUser, req.body || {});
      res.status(201).json({ review });
    })
  );
  app.post(
    "/api/uploads/review-media",
    uploadLimiter,
    requireAuth,
    asyncHandler(async (req, res) => {
      const dataUrl = String(req.body?.dataUrl || "");
      const uploaded = await uploadMediaAsset({
        dataUrl,
        folder: "reviews",
        allowedKind: "image-or-video"
      });
      res.status(201).json({
        media: {
          id: `med-${Date.now()}`,
          type: uploaded.mediaType,
          url: uploaded.url
        }
      });
    })
  );
  app.get(
    "/api/admin/overview",
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const overview = await getRepo().getAdminOverview();
      res.json(overview);
    })
  );
  app.post(
    "/api/admin/uploads/product-media",
    uploadLimiter,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const uploaded = await uploadMediaAsset({
        dataUrl: String(req.body?.dataUrl || ""),
        folder: "products",
        desiredName: typeof req.body?.fileName === "string" ? req.body.fileName : void 0,
        allowedKind: "image"
      });
      res.status(201).json({ url: uploaded.url, fileName: uploaded.fileName });
    })
  );
  app.post(
    "/api/admin/media/rename",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const result = await getRepo().renameProductMediaLabel({
        currentUrl: String(req.body?.currentUrl || ""),
        newName: String(req.body?.newName || "")
      });
      res.json(result);
    })
  );
  app.post(
    "/api/admin/products",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const product = await getRepo().createProduct(req.body || {});
      res.status(201).json({ product });
    })
  );
  app.put(
    "/api/admin/products/:id",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const product = await getRepo().updateProduct(
        req.params.id,
        req.body || {}
      );
      res.json({ product });
    })
  );
  app.patch(
    "/api/admin/products/:id/stock",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const product = await getRepo().updateProductStock(req.params.id, req.body || {});
      res.json({ product });
    })
  );
  app.delete(
    "/api/admin/products/:id",
    requireAdmin,
    asyncHandler(async (req, res) => {
      await getRepo().deleteProduct(req.params.id);
      res.json({ ok: true });
    })
  );
  app.post(
    "/api/admin/products/bulk",
    requireAdmin,
    asyncHandler(async (req, res) => {
      await getRepo().bulkUpdateProducts(req.body || {});
      res.json({ ok: true });
    })
  );
  app.post(
    "/api/admin/categories",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const category = await getRepo().createCategory(req.body || {});
      res.status(201).json({ category });
    })
  );
  app.put(
    "/api/admin/categories/:id",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const category = await getRepo().updateCategory(req.params.id, req.body || {});
      res.json({ category });
    })
  );
  app.delete(
    "/api/admin/categories/:id",
    requireAdmin,
    asyncHandler(async (req, res) => {
      await getRepo().deleteCategory(req.params.id);
      res.json({ ok: true });
    })
  );
  app.put(
    "/api/admin/orders/:id",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const order = await getRepo().updateAdminOrder(req.params.id, req.authUser.uid, {
        fulfillmentStatus: req.body?.fulfillmentStatus,
        trackingCarrier: req.body?.trackingCarrier,
        trackingNumber: req.body?.trackingNumber,
        refundAmount: req.body?.refundAmount !== void 0 ? Number(req.body.refundAmount) : void 0,
        paymentStatus: req.body?.paymentStatus,
        paymentNotes: req.body?.paymentNotes
      });
      res.json({ order });
    })
  );
  app.post(
    "/api/admin/payments/:orderId/verify",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const decision = req.body?.decision === "REJECTED" ? "REJECTED" : "PAID";
      const order = await getRepo().verifyOrRejectPayment({
        orderId: req.params.orderId,
        adminUserId: req.authUser.uid,
        decision,
        notes: typeof req.body?.notes === "string" ? req.body.notes : void 0
      });
      res.json({ order });
    })
  );
  app.post(
    "/api/admin/coupons",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const coupon = await getRepo().createCoupon(req.body || {});
      res.status(201).json({ coupon });
    })
  );
  app.put(
    "/api/admin/coupons/:id",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const coupon = await getRepo().updateCoupon(req.params.id, req.body || {});
      res.json({ coupon });
    })
  );
  app.delete(
    "/api/admin/coupons/:id",
    requireAdmin,
    asyncHandler(async (req, res) => {
      await getRepo().deleteCoupon(req.params.id);
      res.json({ ok: true });
    })
  );
  app.post(
    "/api/admin/reviews",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const review = await getRepo().createAdminReview(req.authUser, req.body || {});
      res.status(201).json({ review });
    })
  );
  app.put(
    "/api/admin/reviews/:id",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const review = await getRepo().updateAdminReview(req.params.id, req.body || {});
      res.json({ review });
    })
  );
  app.delete(
    "/api/admin/reviews/:id",
    requireAdmin,
    asyncHandler(async (req, res) => {
      await getRepo().deleteAdminReview(req.params.id);
      res.json({ ok: true });
    })
  );
  app.put(
    "/api/admin/tag-rules",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const settings = await getRepo().updateTagRules(
        req.body || {}
      );
      res.json({ settings });
    })
  );
  app.put(
    "/api/admin/settings",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const settings = await getRepo().updateStoreSettings(
        req.body || {}
      );
      res.json({ settings });
    })
  );
  app.all("/api/*", (_req, res) => {
    res.status(404).json({ error: "API endpoint not found." });
  });
  app.use((err, _req, res, _next) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        error: err.message,
        ...err.fieldErrors ? { fieldErrors: err.fieldErrors } : {}
      });
      return;
    }
    if (err instanceof DatabaseUnavailableError) {
      res.status(503).json({ error: err.message });
      return;
    }
    const prismaErr = err;
    if (prismaErr?.code === "P2002") {
      res.status(409).json({ error: "A record with that unique value already exists." });
      return;
    }
    if (prismaErr?.code === "P2025") {
      res.status(404).json({ error: "Requested record was not found." });
      return;
    }
    if (prismaErr?.code === "P1001" || prismaErr?.code === "P1002" || prismaErr?.code === "P1017") {
      res.status(503).json({
        error: "Unable to reach Hostinger MySQL database. Verify database credentials and status."
      });
      return;
    }
    if (!IS_PRODUCTION) {
      console.error("Unhandled server error:", err);
    } else {
      console.error("Unhandled server error:", err instanceof Error ? err.message : "Unknown error");
    }
    res.status(500).json({ error: "Internal server error." });
  });
  return app;
}
async function startServer() {
  const app = createApp();
  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = fs2.existsSync(path2.resolve(__dirname2, "dist")) ? path2.resolve(__dirname2, "dist") : path2.resolve(__dirname2, "..", "dist");
    app.use(express.static(distDir, { index: false }));
    app.get("*", (_req, res) => {
      const indexFile = path2.join(distDir, "index.html");
      if (fs2.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(500).send("Production build missing dist/index.html. Run npm run build.");
      }
    });
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Thingly server running on http://0.0.0.0:${PORT} (${IS_PRODUCTION ? "production" : "development"})`);
  });
}
var isEntrypoint = process.argv[1] && (path2.resolve(process.argv[1]) === path2.resolve(__filename2) || process.argv[1].endsWith("server.mjs"));
if (isEntrypoint) {
  void startServer();
}
export {
  createApp
};
