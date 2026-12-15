// server.ts
import "dotenv/config";
import crypto3 from "node:crypto";
import fs from "node:fs";
import path2 from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import express from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";

// server/auth.ts
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
var FirebaseConfigurationError = class extends Error {
  constructor(message = "Firebase Admin is not configured. Check the Firebase server environment variables.") {
    super(message);
    this.name = "FirebaseConfigurationError";
  }
};
function isFirebaseAdminConfigured() {
  return Boolean(
    process.env.FIREBASE_PROJECT_ID?.trim() && process.env.FIREBASE_CLIENT_EMAIL?.trim() && process.env.FIREBASE_PRIVATE_KEY?.trim()
  );
}
function getFirebaseAdminApp() {
  const existing = getApps().find((app2) => app2.name === "thingly-admin");
  if (existing) return existing;
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n").trim();
  if (!projectId || !clientEmail || !privateKey) {
    throw new FirebaseConfigurationError();
  }
  return initializeApp(
    {
      credential: cert({ projectId, clientEmail, privateKey }),
      projectId
    },
    "thingly-admin"
  );
}
function getFirebaseAdminAuth() {
  return getAuth(getFirebaseAdminApp());
}
async function verifyFirebaseIdToken(token) {
  if (!token || token.length > 1e4) {
    throw new Error("Invalid Firebase ID token.");
  }
  return getFirebaseAdminAuth().verifyIdToken(token, true);
}

// server/media-storage.ts
import crypto from "node:crypto";
import os from "node:os";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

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
function isValidBangladeshPhoneNumber(raw) {
  return /^01[3-9]\d{8}$/.test(normalizePhoneNumber(raw));
}
function phoneNumbersMatch(a, b) {
  const normA = normalizePhoneNumber(a);
  const normB = normalizePhoneNumber(b);
  if (normA.length < 6 || normB.length < 6) return false;
  return normA === normB;
}
var FIXED_CHECKOUT_COUNTRY = "Bangladesh";
var ORDER_TRACKING_OTP = "111";
function verifyOrderTrackingOtp(otp, expectedOtp = ORDER_TRACKING_OTP) {
  return String(otp ?? "").trim() === expectedOtp;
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
  if (!isValidBangladeshPhoneNumber(addr.phone)) {
    errors.phone = "Enter a valid Bangladesh mobile number.";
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
    if (!isValidBangladeshPhoneNumber(payload.bkashNumber)) {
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
var SAFE_PUBLIC_IMAGE_PATH_RE = /^\/products\/[A-Za-z0-9._-]+\.(png|jpe?g|webp|gif)$/i;
var SAFE_LOCAL_UPLOAD_IMAGE_RE = /^\/uploads\/(?:products|reviews)\/[A-Za-z0-9][A-Za-z0-9._-]{0,159}\.(png|jpe?g|webp|gif)$/i;
var SAFE_LOCAL_UPLOAD_VIDEO_RE = /^\/uploads\/reviews\/[A-Za-z0-9][A-Za-z0-9._-]{0,159}\.(mp4|webm|mov|ogg)$/i;
function isSafeReviewImageSource(src) {
  if (!src || typeof src !== "string") return false;
  const trimmed = src.trim();
  if (!trimmed || trimmed.length > 2e6) return false;
  if (RASTER_DATA_URL_RE.test(trimmed)) return true;
  if (SAFE_PUBLIC_IMAGE_PATH_RE.test(trimmed)) return true;
  if (SAFE_LOCAL_UPLOAD_IMAGE_RE.test(trimmed)) return true;
  if (/^https:\/\//i.test(trimmed)) return true;
  return false;
}
function isSafeReviewVideoSource(src) {
  if (!src || typeof src !== "string") return false;
  const trimmed = src.trim();
  if (!trimmed || trimmed.length > 12e6) return false;
  if (SAFE_VIDEO_DATA_URL_RE.test(trimmed)) return true;
  if (SAFE_LOCAL_UPLOAD_VIDEO_RE.test(trimmed)) return true;
  if (/^https:\/\//i.test(trimmed) && /\.(mp4|webm|mov|ogg)(?:[?#].*)?$/i.test(trimmed)) {
    return true;
  }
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
var SAFE_PUBLIC_PRODUCT_PATH_RE = /^\/products\/[A-Za-z0-9._-]+\.(png|jpe?g|webp|gif)$/i;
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
  if (SAFE_PUBLIC_PRODUCT_PATH_RE.test(trimmed)) return true;
  if (SAFE_LOCAL_UPLOAD_IMAGE_RE.test(trimmed)) return true;
  if (SAFE_SVG_TOKEN_RE.test(trimmed)) return true;
  if (/^https:\/\//i.test(trimmed)) return true;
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
var STORAGE_FOLDER_PATTERN = /^(products|reviews)\/[a-z0-9][a-z0-9._-]{0,159}\.(png|jpg|webp|gif|mp4|webm|ogg|mov)$/i;
function resolveConfiguredDirectory(configured) {
  const expanded = configured === "~" ? os.homedir() : configured.startsWith("~/") || configured.startsWith("~\\") ? path.join(os.homedir(), configured.slice(2)) : configured;
  if (!path.isAbsolute(expanded)) {
    throw new Error("MEDIA_STORAGE_DIR must be an absolute path or start with ~/.");
  }
  return path.resolve(expanded);
}
function isWithinDirectory(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative === "" || !relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative);
}
function getMediaStorageDirectory() {
  const configured = process.env.MEDIA_STORAGE_DIR?.trim();
  if (process.env.NODE_ENV === "production" && !configured) {
    throw new Error("Set MEDIA_STORAGE_DIR to a writable Hostinger folder outside the deploy directory.");
  }
  const root = configured ? resolveConfiguredDirectory(configured) : path.resolve(path.join(process.cwd(), "storage", "media"));
  if (process.env.NODE_ENV === "production" && isWithinDirectory(process.cwd(), root)) {
    throw new Error("MEDIA_STORAGE_DIR must be outside the deploy directory so redeploys do not replace uploads.");
  }
  return root;
}
function isMediaStorageConfigured() {
  if (process.env.NODE_ENV !== "production") return true;
  const configured = process.env.MEDIA_STORAGE_DIR?.trim();
  if (!configured) return false;
  try {
    return !isWithinDirectory(process.cwd(), resolveConfiguredDirectory(configured));
  } catch {
    return false;
  }
}
function getMediaStorageProvider() {
  return "hostinger-filesystem";
}
function getStorageKeyFromUrl(rawUrl) {
  if (!rawUrl.startsWith("/uploads/")) return void 0;
  const key = rawUrl.slice("/uploads/".length);
  if (!STORAGE_FOLDER_PATTERN.test(key) || key.includes("..") || key.includes("\\")) return void 0;
  return key;
}
function getFilePath(storageKey) {
  if (!STORAGE_FOLDER_PATTERN.test(storageKey) || storageKey.includes("..") || storageKey.includes("\\")) {
    throw new Error("Invalid media storage key.");
  }
  const root = getMediaStorageDirectory();
  const filePath = path.resolve(root, storageKey);
  if (!isWithinDirectory(root, filePath) || filePath === root) throw new Error("Invalid media storage path.");
  return filePath;
}
function validateMagicBytes(buffer, kind) {
  if (buffer.length < 12) return false;
  if (kind === "image") {
    const png = buffer[0] === 137 && buffer.subarray(1, 4).toString("ascii") === "PNG";
    const jpeg = buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255;
    const gif = ["GIF87a", "GIF89a"].includes(buffer.subarray(0, 6).toString("ascii"));
    const webp = buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP";
    return png || jpeg || gif || webp;
  }
  const ftyp = buffer.subarray(4, 8).toString("ascii") === "ftyp";
  const webm = buffer.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163]));
  const ogg = buffer.subarray(0, 4).toString("ascii") === "OggS";
  return ftyp || webm || ogg;
}
function parseValidatedMediaDataUrl(dataUrl, allowedKind) {
  const match = dataUrl.match(/^data:([a-z0-9/+.-]+);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) throw new Error("Invalid base64 media data payload.");
  const mimeType = match[1].toLowerCase();
  const encoded = match[2];
  const imageExt = ALLOWED_IMAGE_MIMES.get(mimeType);
  const videoExt = ALLOWED_VIDEO_MIMES.get(mimeType);
  const mediaType = imageExt ? "image" : videoExt && allowedKind === "image-or-video" ? "video" : null;
  if (!mediaType) throw new Error("Unsupported media format.");
  const maxBytes = mediaType === "image" ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  if (encoded.length > Math.ceil(maxBytes * 4 / 3) + 8) {
    throw new Error(mediaType === "image" ? "Image exceeds the 5MB maximum upload limit." : "Video exceeds the 8MB maximum upload limit.");
  }
  const buffer = Buffer.from(encoded, "base64");
  if (buffer.length > maxBytes || !validateMagicBytes(buffer, mediaType)) {
    throw new Error(`Uploaded bytes do not match a valid ${mediaType} file or exceed its upload limit.`);
  }
  return { buffer, mimeType, ext: imageExt ?? videoExt, mediaType };
}
async function uploadMediaAsset(options) {
  const parsed = parseValidatedMediaDataUrl(options.dataUrl, options.allowedKind);
  const stem = sanitizeUploadStem(options.desiredName || `${options.folder}-${Date.now()}`);
  const fileName = `${stem}-${crypto.randomBytes(8).toString("hex")}.${parsed.ext}`;
  const storageKey = `${options.folder}/${fileName}`;
  const filePath = getFilePath(storageKey);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, parsed.buffer, { flag: "wx", mode: 420 });
  return {
    url: `/uploads/${storageKey}`,
    fileName,
    mediaType: parsed.mediaType,
    storageKey
  };
}
async function deleteStoredMediaAsset(storageKey) {
  const filePath = getFilePath(storageKey);
  try {
    await rm(filePath);
    return true;
  } catch (err) {
    if (err.code === "ENOENT") return true;
    return false;
  }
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
function getHostingerDatabaseUrl() {
  const configured = process.env.DATABASE_URL.trim();
  const databaseUrl = new URL(configured);
  if (databaseUrl.hostname === "localhost") {
    databaseUrl.hostname = "127.0.0.1";
  }
  return databaseUrl.toString();
}
function getPrisma() {
  if (!isDatabaseConfigured()) {
    throw new DatabaseUnavailableError(
      "Hostinger MySQL is not configured. Set DATABASE_URL (mysql://...) in environment variables."
    );
  }
  if (!globalForPrisma.__thinglyPrisma) {
    globalForPrisma.__thinglyPrisma = new PrismaClient({
      datasourceUrl: getHostingerDatabaseUrl(),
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
  let timer;
  try {
    const prisma = getPrisma();
    await Promise.race([
      prisma.$queryRawUnsafe("SELECT 1"),
      new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("MySQL readiness probe timed out after 5 seconds.")), 5e3);
      })
    ]);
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
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// server/store-repository.ts
import crypto2 from "node:crypto";

// src/lib/seed-data.ts
var INITIAL_STORE_SETTINGS = {
  announcementEnabled: true,
  announcementText: "Free shipping on all orders over \u09F35,000 \xB7 Use code THINGLY15 for 15% off \xB7 30-day studio trial",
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
        description: "Orders ship within 24 hours; complimentary over \u09F35,000."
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
  shippingRate: 80,
  freeShippingThreshold: 5e3,
  taxRate: 0,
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
  if (Array.isArray(raw)) {
    return { specs: raw.map((s) => String(s)) };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  const obj = raw;
  return {
    specs: Array.isArray(obj.specs) ? obj.specs.map((s) => String(s)) : []
  };
}
function mapProductToDto(product) {
  const specsJson = parseProductSpecs(product.specifications);
  const media = [...product.media ?? []].sort((a, b) => a.sortOrder - b.sortOrder);
  const images = media.map((item) => item.url);
  const imageNames = Object.fromEntries(
    media.filter((item) => item.displayName.trim()).map((item) => [item.url, item.displayName])
  );
  return {
    id: product.id,
    title: product.name,
    slug: product.slug,
    description: product.description,
    specs: specsJson.specs ?? [],
    dimensions: product.dimensions,
    categoryId: product.categoryId,
    tags: (product.productTags ?? []).map((item) => item.tag.name),
    basePrice: decimalToNumber(product.price),
    compareAtPrice: product.compareAtPrice !== null && product.compareAtPrice !== void 0 ? decimalToNumber(product.compareAtPrice) : void 0,
    costPerItem: decimalToNumber(product.costPerItem),
    sku: product.sku,
    stock: product.stock,
    images,
    imageNames,
    variants: [...product.variants ?? []].sort((a, b) => a.sortOrder - b.sortOrder).map((variant) => ({
      id: variant.id,
      name: variant.name,
      colorOption: variant.colorOption,
      plugOption: variant.plugOption,
      sku: variant.sku,
      price: decimalToNumber(variant.price),
      stock: variant.stock,
      imageUrl: variant.media?.url ?? void 0
    })),
    status: product.status === "ACTIVE" ? "active" : "draft",
    rating: decimalToNumber(product.rating),
    reviewCount: product.reviewCount,
    salesCount: product.salesCount,
    badge: product.badge ?? void 0,
    badgeMode: product.badgeMode.toLowerCase(),
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString()
  };
}
function mapReviewToDto(review) {
  const rawMedia = [...review.media ?? []].sort((a, b) => a.sortOrder - b.sortOrder).map((item) => ({
    id: item.id,
    type: item.type === "VIDEO" ? "video" : "image",
    url: item.url
  }));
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
    bkashNumber: latestPayment?.senderPhone ?? void 0,
    bkashTransactionId: latestPayment?.transactionId ?? void 0,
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
    statusHistory: order.statusHistory?.map((item) => ({
      id: item.id,
      actorUserId: item.actorUserId ?? void 0,
      previousFulfillmentStatus: item.previousFulfillmentStatus ?? void 0,
      nextFulfillmentStatus: item.nextFulfillmentStatus ?? void 0,
      previousPaymentStatus: item.previousPaymentStatus ?? void 0,
      nextPaymentStatus: item.nextPaymentStatus ?? void 0,
      note: item.note ?? void 0,
      createdAt: item.createdAt.toISOString()
    })),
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
var PRODUCT_RELATIONS = {
  media: { orderBy: { sortOrder: "asc" } },
  variants: { include: { media: true }, orderBy: { sortOrder: "asc" } },
  productTags: { include: { tag: true } }
};
function isPersistableProductMediaUrl(url) {
  return /^https:\/\//i.test(url) || /^\/products\/[a-z0-9._/-]+$/i.test(url) && !url.includes("..") || /^\/uploads\/(products|reviews)\/[a-z0-9][a-z0-9._-]{0,159}\.(png|jpe?g|webp|gif|mp4|webm|ogg|mov)$/i.test(url) || /^svg:[a-z0-9-]+$/i.test(url);
}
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
  async recordAdminMutationTx(tx, actorUserId, action, entityType, entityId, metadata) {
    await tx.auditLog.create({
      data: {
        actorUserId: actorUserId || null,
        action,
        entityType,
        entityId: entityId ?? null,
        ...metadata ? { metadata } : {}
      }
    });
  }
  async recomputeProductRatingTx(tx, productId) {
    const approved = await tx.review.findMany({
      where: { productId, status: "APPROVED" },
      select: { rating: true }
    });
    if (approved.length === 0) {
      await tx.product.update({
        where: { id: productId },
        data: { reviewCount: 0, rating: 0 }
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
      const mode = prod.badgeMode.toLowerCase();
      const nextBadge = resolveProductBadge(
        { badge: prod.badge ?? void 0, badgeMode: mode, salesCount: prod.salesCount },
        rules
      );
      if (nextBadge !== prod.badge) {
        await tx.product.update({
          where: { id: prod.id },
          data: { badge: nextBadge ?? null }
        });
      }
    }
  }
  async persistProductRelationsTx(tx, productId, images, imageNames, variants, tags) {
    const existingMedia = await tx.productMedia.findMany({ where: { productId } });
    const imageSet = new Set(images);
    const obsoleteMediaIds = existingMedia.filter((m) => !imageSet.has(m.url)).map((m) => m.id);
    if (obsoleteMediaIds.length > 0) {
      await tx.productMedia.deleteMany({ where: { id: { in: obsoleteMediaIds } } });
    }
    const mediaIds = /* @__PURE__ */ new Map();
    for (let index = 0; index < images.length; index++) {
      const url = images[index];
      const existing = existingMedia.find((media) => media.url === url);
      const displayName = String(
        imageNames[url] || url.split("/").pop() || "Product image " + (index + 1)
      ).slice(0, 120);
      const storageKey = getStorageKeyFromUrl(url) ?? null;
      const row = existing ? await tx.productMedia.update({
        where: { id: existing.id },
        data: { displayName, sortOrder: index, storageKey }
      }) : await tx.productMedia.create({
        data: {
          productId,
          url,
          displayName,
          mediaType: "IMAGE",
          storageKey,
          sortOrder: index
        }
      });
      mediaIds.set(url, row.id);
    }
    const normalizedVariants = variants.map((variant, sortOrder) => ({
      ...variant,
      id: String(variant.id || crypto2.randomUUID()),
      name: variant.name.trim().slice(0, 160),
      sku: variant.sku.trim().slice(0, 100),
      colorOption: variant.colorOption.trim().slice(0, 100),
      plugOption: variant.plugOption.trim().slice(0, 100),
      price: roundMoney(Math.max(0, variant.price)),
      stock: Math.max(0, Math.floor(variant.stock)),
      sortOrder
    }));
    const variantIds = normalizedVariants.map((variant) => variant.id);
    await tx.productVariant.deleteMany({
      where: { productId, ...variantIds.length > 0 ? { id: { notIn: variantIds } } : {} }
    });
    for (const variant of normalizedVariants) {
      const conflict = await tx.productVariant.findUnique({ where: { id: variant.id } });
      if (conflict && conflict.productId !== productId) {
        throw new AppError(409, "A variant identifier is already assigned to another product.");
      }
      await tx.productVariant.upsert({
        where: { id: variant.id },
        create: {
          id: variant.id,
          productId,
          name: variant.name || "Standard Option",
          colorOption: variant.colorOption || "Default",
          plugOption: variant.plugOption || "None",
          sku: variant.sku,
          price: variant.price,
          stock: variant.stock,
          mediaId: variant.imageUrl ? mediaIds.get(variant.imageUrl) ?? null : null,
          sortOrder: variant.sortOrder
        },
        update: {
          name: variant.name || "Standard Option",
          colorOption: variant.colorOption || "Default",
          plugOption: variant.plugOption || "None",
          sku: variant.sku,
          price: variant.price,
          stock: variant.stock,
          mediaId: variant.imageUrl ? mediaIds.get(variant.imageUrl) ?? null : null,
          sortOrder: variant.sortOrder
        }
      });
    }
    await tx.productTag.deleteMany({ where: { productId } });
    const cleanedTags = Array.from(
      new Map(
        tags.map((tag) => [tag.trim().toLocaleLowerCase(), tag.trim().slice(0, 60)])
      ).values()
    ).filter(Boolean);
    for (const name of cleanedTags) {
      const stem = slugify(name).slice(0, 68) || "tag";
      const suffix = crypto2.createHash("sha256").update(name.toLowerCase()).digest("hex").slice(0, 8);
      const slug = stem + "-" + suffix;
      const tag = await tx.tag.upsert({
        where: { slug },
        create: {
          name,
          slug,
          isSystem: ["trending", "viral", "limited run", "giftable", "rgb", "wireless"].includes(
            name.toLowerCase()
          )
        },
        update: { name }
      });
      await tx.productTag.create({ data: { productId, tagId: tag.id } });
    }
  }
  async syncFirebaseUser(input) {
    const firebaseUid = String(input.firebaseUid || "").trim();
    const email2 = String(input.email || "").trim().toLowerCase().slice(0, 191);
    const fullName = String(input.fullName || "").trim().slice(0, 120);
    if (!firebaseUid || !email2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email2)) {
      throw new AppError(400, "Verified Firebase user identity is incomplete.");
    }
    const [byUid, byEmail] = await Promise.all([
      this.prisma.user.findUnique({ where: { firebaseUid }, include: { adminPermissions: true } }),
      this.prisma.user.findUnique({ where: { email: email2 }, include: { adminPermissions: true } })
    ]);
    if (byUid && byEmail && byUid.id !== byEmail.id) {
      throw new AppError(409, "This verified email is already linked to another account.");
    }
    const existing = byUid ?? byEmail;
    if (existing?.accountStatus !== void 0 && existing.accountStatus !== "ACTIVE") {
      throw new AppError(403, "This account is suspended or disabled.");
    }
    const profileFields = {
      firebaseUid,
      email: email2,
      ...fullName ? { fullName } : {},
      phone: input.phone ? String(input.phone).trim().slice(0, 32) : existing?.phone ?? null,
      photoURL: input.photoURL ? String(input.photoURL).trim().slice(0, 512) : existing?.photoURL ?? null
    };
    const user = existing ? await this.prisma.user.update({
      where: { id: existing.id },
      data: profileFields,
      include: { adminPermissions: true }
    }) : await this.prisma.user.create({
      data: {
        ...profileFields,
        fullName: fullName || email2.split("@")[0].slice(0, 120),
        role: "CUSTOMER",
        accountStatus: "ACTIVE"
      },
      include: { adminPermissions: true }
    });
    return mapUserToProfile(user);
  }
  async getUserById(userId) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { adminPermissions: true }
    });
    if (!user || user.accountStatus !== "ACTIVE") {
      return null;
    }
    return mapUserToProfile(user);
  }
  async getUserByFirebaseUid(firebaseUid) {
    const user = await this.prisma.user.findUnique({
      where: { firebaseUid },
      include: { adminPermissions: true }
    });
    if (!user || user.accountStatus !== "ACTIVE") return null;
    return mapUserToProfile(user);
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
        orderBy: { createdAt: "desc" },
        include: PRODUCT_RELATIONS
      }),
      this.prisma.review.findMany({
        where: { status: "APPROVED" },
        orderBy: { createdAt: "desc" },
        include: { media: { orderBy: { sortOrder: "asc" } } }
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
    try {
      return await this.prisma.$transaction(async (tx) => {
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
          uniqueProductIds.sort();
          const placeholders = uniqueProductIds.map(() => "?").join(", ");
          await tx.$queryRawUnsafe(
            `SELECT id FROM products WHERE id IN (${placeholders}) FOR UPDATE`,
            ...uniqueProductIds
          );
          const variantIds = Array.from(
            new Set(normalizedPayload.items.map((item) => item.variantId).filter(Boolean))
          ).sort();
          if (variantIds.length > 0) {
            const variantPlaceholders = variantIds.map(() => "?").join(", ");
            await tx.$queryRawUnsafe(
              `SELECT id FROM product_variants WHERE id IN (${variantPlaceholders}) FOR UPDATE`,
              ...variantIds
            );
          }
        }
        const productRows = await tx.product.findMany({
          where: { id: { in: uniqueProductIds } },
          include: PRODUCT_RELATIONS
        });
        const productMap = new Map(productRows.map((p) => [p.id, mapProductToDto(p)]));
        const requestedCounts = /* @__PURE__ */ new Map();
        const productQuantities = /* @__PURE__ */ new Map();
        const variantQuantities = /* @__PURE__ */ new Map();
        for (const reqItem of normalizedPayload.items) {
          const qty = Math.floor(Number(reqItem.quantity) || 0);
          if (qty <= 0) {
            throw new AppError(400, "Item quantity must be at least 1.");
          }
          const key = `${reqItem.productId}::${reqItem.variantId || ""}`;
          requestedCounts.set(key, (requestedCounts.get(key) || 0) + qty);
          productQuantities.set(reqItem.productId, (productQuantities.get(reqItem.productId) || 0) + qty);
          if (reqItem.variantId) {
            variantQuantities.set(reqItem.variantId, (variantQuantities.get(reqItem.variantId) || 0) + qty);
          }
        }
        const resolvedItems = [];
        const workingProducts = /* @__PURE__ */ new Map();
        for (const [id2, dto] of productMap.entries()) {
          workingProducts.set(id2, {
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
          if (prod.variants.length > 0 && !reqItem.variantId) {
            throw new AppError(400, `Choose an option for "${prod.title}" before checkout.`);
          }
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
        let claimedCouponId;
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
          claimedCouponId = couponRow.id;
        }
        const totals = calculateCartTotals(
          normalizedPayload.items,
          Array.from(productMap.values()),
          settings,
          "STANDARD",
          couponDto
        );
        const rules = normalizeTagRules(settings.tagRules);
        for (const [variantId, quantity] of variantQuantities) {
          const updated = await tx.productVariant.updateMany({
            where: { id: variantId, stock: { gte: quantity } },
            data: { stock: { decrement: quantity } }
          });
          if (updated.count !== 1) {
            throw new AppError(409, "Stock changed while checkout was being placed. Please refresh your bag.");
          }
        }
        for (const updatedProd of workingProducts.values()) {
          const orig = productMap.get(updatedProd.id);
          if (orig.salesCount === updatedProd.salesCount && orig.stock === updatedProd.stock) {
            continue;
          }
          const quantity = productQuantities.get(updatedProd.id) ?? 0;
          const stockResult = await tx.product.updateMany({
            where: { id: updatedProd.id, stock: { gte: quantity } },
            data: {
              stock: { decrement: quantity },
              salesCount: { increment: quantity }
            }
          });
          if (stockResult.count !== 1) {
            throw new AppError(409, `Insufficient stock for "${updatedProd.title}". Please refresh your bag.`);
          }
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
              badge: nextBadge ?? null,
              badgeMode: updatedProd.badgeMode === "manual" ? "MANUAL" : updatedProd.badgeMode === "none" ? "NONE" : "AUTO",
              featured: Boolean(nextBadge)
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
            couponId: claimedCouponId ?? null,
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
                provider: normalizedPayload.paymentMethod === "COD" ? "COD" : "BKASH_SEND_MONEY",
                senderPhone: bkashNum ?? null,
                transactionId: bkashTrx ?? null,
                amount: roundMoney(totals.total),
                status: initialPaymentStatus
              }
            },
            statusHistory: {
              create: {
                nextFulfillmentStatus: "PENDING",
                nextPaymentStatus: initialPaymentStatus,
                note: "Order created at checkout."
              }
            },
            ...couponDto && claimedCouponId ? {
              couponRedemption: {
                create: {
                  couponId: claimedCouponId,
                  code: couponDto.code,
                  discount: roundMoney(totals.discountAmount)
                }
              }
            } : {}
          },
          include: {
            items: true,
            payments: { orderBy: { createdAt: "desc" } }
          }
        });
        return { order: mapOrderToDto(created), idempotentReplay: false };
      }, { isolationLevel: "ReadCommitted", maxWait: 5e3, timeout: 15e3 });
    } catch (error) {
      if (idempotencyKey && typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
        const replay = await this.prisma.order.findUnique({
          where: { idempotencyKey },
          include: { items: true, payments: { orderBy: { createdAt: "desc" } } }
        });
        if (replay) return { order: mapOrderToDto(replay), idempotentReplay: true };
      }
      throw error;
    }
  }
  async trackOrdersByPhone(input) {
    const cleanPhone = normalizePhoneNumber(String(input.phone || ""));
    if (!isValidBangladeshPhoneNumber(input.phone)) {
      throw new AppError(400, "Enter a valid Bangladesh mobile number used when ordering.");
    }
    if (!verifyOrderTrackingOtp(String(input.otp || ""), process.env.ORDER_TRACKING_OTP?.trim() || void 0)) {
      throw new AppError(401, "Invalid verification code. Please check the code and try again.");
    }
    const candidates = await this.prisma.order.findMany({
      where: { customerPhone: cleanPhone },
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
    if (input.phone && input.otp && isValidBangladeshPhoneNumber(input.phone) && verifyOrderTrackingOtp(input.otp, process.env.ORDER_TRACKING_OTP?.trim() || void 0) && phoneNumbersMatch(dto.shippingAddress.phone, input.phone)) {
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
        if (clean.startsWith("https://") && isSafeReviewImageSource(clean)) {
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
        const isHostingerReviewUpload = getStorageKeyFromUrl(cleanUrl)?.startsWith("reviews/") ?? false;
        const valid = (/^https:\/\//i.test(cleanUrl) || isHostingerReviewUpload) && (type === "video" ? isSafeReviewVideoSource(cleanUrl) : isSafeReviewImageSource(cleanUrl));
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
          media: {
            create: sanitizedMedia.map((item, sortOrder) => ({
              type: item.type === "video" ? "VIDEO" : "IMAGE",
              url: item.url,
              storageKey: getStorageKeyFromUrl(item.url) ?? null,
              sortOrder
            }))
          },
          verifiedPurchase: true,
          featuredOnHome: false,
          status: "PENDING"
        },
        include: { media: { orderBy: { sortOrder: "asc" } } }
      });
      await this.recomputeProductRatingTx(tx, productId);
      return reviewRow;
    });
    return mapReviewToDto(created);
  }
  async getAdminOverview() {
    const [products, categories, orders, users, coupons, reviews, settings] = await Promise.all([
      this.prisma.product.findMany({ orderBy: { createdAt: "desc" }, include: PRODUCT_RELATIONS }),
      this.prisma.category.findMany({ orderBy: { sortOrder: "asc" } }),
      this.prisma.order.findMany({
        include: {
          items: true,
          payments: { orderBy: { createdAt: "desc" } },
          statusHistory: { orderBy: { createdAt: "asc" } }
        },
        orderBy: { createdAt: "desc" }
      }),
      this.prisma.user.findMany({
        where: { role: "CUSTOMER" },
        orderBy: { createdAt: "desc" }
      }),
      this.prisma.coupon.findMany({ orderBy: { createdAt: "desc" } }),
      this.prisma.review.findMany({
        orderBy: { createdAt: "desc" },
        include: { media: { orderBy: { sortOrder: "asc" } } }
      }),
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
    return rawImages.filter((u) => typeof u === "string" && isSafeProductImageSource(u)).map((u) => u.trim()).filter(isPersistableProductMediaUrl).filter((url, index, urls) => urls.indexOf(url) === index);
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
      const imageUrl = typeof item.imageUrl === "string" && isSafeProductImageSource(item.imageUrl) && isPersistableProductMediaUrl(item.imageUrl.trim()) ? item.imageUrl.trim() : void 0;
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
  async createProduct(input, actorUserId) {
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
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.product.create({
        data: {
          name: title.slice(0, 200),
          slug: candidateSlug.slice(0, 200),
          description: String(input.description || ""),
          shortDescription: String(input.description || "").slice(0, 480) || null,
          price: roundMoney(Number(input.basePrice || 0)),
          compareAtPrice: input.compareAtPrice !== void 0 && input.compareAtPrice !== null && input.compareAtPrice !== "" ? roundMoney(Number(input.compareAtPrice)) : null,
          costPerItem: roundMoney(Number(input.costPerItem || 0)),
          categoryId,
          stock: totalStock,
          sku: sku.slice(0, 100),
          status: input.status === "draft" ? "DRAFT" : "ACTIVE",
          featured: Boolean(badge),
          dimensions: String(input.dimensions || "Standard Studio Size").slice(0, 255),
          specifications: Array.isArray(input.specs) ? input.specs.map((s) => String(s)) : [],
          badge: badge ?? null,
          badgeMode: badgeMode === "manual" ? "MANUAL" : badgeMode === "none" ? "NONE" : "AUTO",
          rating: 0,
          reviewCount: 0,
          salesCount: 0
        }
      });
      await this.persistProductRelationsTx(tx, row.id, finalImages, imageNames, variants, tags);
      await this.recordAdminMutationTx(tx, actorUserId, "PRODUCT_CREATED", "product", row.id, {
        title: row.name,
        sku: row.sku
      });
      return tx.product.findUniqueOrThrow({ where: { id: row.id }, include: PRODUCT_RELATIONS });
    });
    return mapProductToDto(created);
  }
  async updateProduct(id2, input, actorUserId) {
    const existing = await this.prisma.product.findUnique({ where: { id: id2 }, include: PRODUCT_RELATIONS });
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
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.product.update({
        where: { id: id2 },
        data: {
          name: input.title !== void 0 ? String(input.title).trim().slice(0, 200) : existing.name,
          slug: nextSlug || existing.slug,
          description: input.description !== void 0 ? String(input.description) : existing.description,
          shortDescription: input.description !== void 0 ? String(input.description).slice(0, 480) || null : existing.shortDescription,
          price: input.basePrice !== void 0 ? roundMoney(Number(input.basePrice)) : decimalToNumber(existing.price),
          compareAtPrice: input.compareAtPrice === null || input.compareAtPrice === "" ? null : input.compareAtPrice !== void 0 ? roundMoney(Number(input.compareAtPrice)) : existing.compareAtPrice,
          costPerItem: input.costPerItem !== void 0 ? roundMoney(Number(input.costPerItem)) : decimalToNumber(existing.costPerItem),
          categoryId: input.categoryId !== void 0 ? String(input.categoryId) : existing.categoryId,
          stock: totalStock,
          sku: input.sku !== void 0 ? String(input.sku).trim().slice(0, 100) : existing.sku,
          status: input.status === "draft" ? "DRAFT" : input.status === "active" ? "ACTIVE" : existing.status,
          featured: Boolean(resolvedBadge),
          specifications: input.specs !== void 0 && Array.isArray(input.specs) ? input.specs.map((s) => String(s)) : existingDto.specs,
          dimensions: input.dimensions !== void 0 ? String(input.dimensions).slice(0, 255) : existing.dimensions,
          badge: resolvedBadge ?? null,
          badgeMode: nextBadgeMode === "manual" ? "MANUAL" : nextBadgeMode === "none" ? "NONE" : "AUTO"
        }
      });
      await this.persistProductRelationsTx(tx, id2, finalImages, nextImageNames, nextVariants, nextTags);
      await this.recordAdminMutationTx(tx, actorUserId, "PRODUCT_UPDATED", "product", id2, {
        fields: Object.keys(input)
      });
      return tx.product.findUniqueOrThrow({ where: { id: id2 }, include: PRODUCT_RELATIONS });
    });
    return mapProductToDto(updated);
  }
  async updateProductStock(id2, input, actorUserId) {
    const existing = await this.prisma.product.findUnique({ where: { id: id2 }, include: PRODUCT_RELATIONS });
    if (!existing) {
      throw new AppError(404, "Product not found.");
    }
    const dto = mapProductToDto(existing);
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
    const updated = await this.prisma.$transaction(async (tx) => {
      for (const variant of variants) {
        await tx.productVariant.update({ where: { id: variant.id }, data: { stock: variant.stock } });
      }
      await tx.product.update({ where: { id: id2 }, data: { stock: finalStock } });
      await this.recordAdminMutationTx(tx, actorUserId, "PRODUCT_STOCK_UPDATED", "product", id2, {
        stock: finalStock,
        variantId: input.variantId ?? null
      });
      return tx.product.findUniqueOrThrow({ where: { id: id2 }, include: PRODUCT_RELATIONS });
    });
    return mapProductToDto(updated);
  }
  async deleteProduct(id2, actorUserId) {
    const existing = await this.prisma.product.findUnique({ where: { id: id2 }, select: { id: true } });
    if (!existing) {
      throw new AppError(404, "Product not found.");
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.product.delete({ where: { id: id2 } });
      await this.recordAdminMutationTx(tx, actorUserId, "PRODUCT_DELETED", "product", id2);
    });
  }
  async bulkUpdateProducts(input, actorUserId) {
    const ids = Array.isArray(input.ids) ? input.ids.map(String) : [];
    const action = String(input.action || "");
    if (ids.length === 0) return;
    if (action === "delete") {
      await this.prisma.$transaction(async (tx) => {
        const deleted = await tx.product.deleteMany({ where: { id: { in: ids } } });
        await this.recordAdminMutationTx(tx, actorUserId, "PRODUCTS_BULK_DELETED", "product", void 0, {
          ids,
          deletedCount: deleted.count
        });
      });
      return;
    }
    const settings = await this.loadSettingsFromDb();
    const cleanTag = typeof input.tag === "string" ? input.tag.trim().slice(0, 40) : "";
    await this.prisma.$transaction(async (tx) => {
      const targets = await tx.product.findMany({ where: { id: { in: ids } }, include: PRODUCT_RELATIONS });
      for (const row of targets) {
        const product = mapProductToDto(row);
        let nextStatus = row.status;
        let nextBadge = row.badge ?? void 0;
        let nextBadgeMode = row.badgeMode.toLowerCase();
        let nextTags = [...product.tags];
        if (action === "active") nextStatus = "ACTIVE";
        else if (action === "draft") nextStatus = "DRAFT";
        else if (action === "badge-auto") {
          nextBadgeMode = "auto";
          nextBadge = resolveProductBadge(
            { badge: row.badge ?? void 0, badgeMode: "auto", salesCount: row.salesCount },
            settings
          );
        } else if (action === "badge-trending") {
          nextBadgeMode = "manual";
          nextBadge = "Trending";
        } else if (action === "badge-viral") {
          nextBadgeMode = "manual";
          nextBadge = "Viral";
        } else if (action === "badge-limited") {
          nextBadgeMode = "manual";
          nextBadge = "Limited Run";
        } else if (action === "badge-none") {
          nextBadgeMode = "none";
          nextBadge = void 0;
        } else if (action === "add-tag" && cleanTag) {
          if (!nextTags.some((t) => t.toLowerCase() === cleanTag.toLowerCase())) {
            nextTags = [...nextTags, cleanTag];
          }
        } else if (action === "remove-tag" && cleanTag) {
          nextTags = nextTags.filter(
            (t) => t.toLowerCase() !== cleanTag.toLowerCase()
          );
        }
        await tx.product.update({
          where: { id: row.id },
          data: {
            status: nextStatus,
            badge: nextBadge ?? null,
            badgeMode: nextBadgeMode === "manual" ? "MANUAL" : nextBadgeMode === "none" ? "NONE" : "AUTO",
            featured: Boolean(nextBadge)
          }
        });
        if (action === "add-tag" || action === "remove-tag") {
          await this.persistProductRelationsTx(tx, row.id, product.images, product.imageNames ?? {}, product.variants, nextTags);
        }
      }
      await this.recordAdminMutationTx(tx, actorUserId, "PRODUCTS_BULK_UPDATED", "product", void 0, {
        ids,
        action,
        tag: cleanTag || null
      });
    });
  }
  async renameProductMediaLabel(input) {
    const cleanUrl = input.currentUrl.trim();
    const nextUrl = (input.newUrl || cleanUrl).trim();
    const cleanName = input.newName.trim().slice(0, 80);
    if (!cleanUrl || !cleanName) {
      throw new AppError(400, "Current image URL and new name are required.");
    }
    if (!cleanUrl || !cleanName) throw new AppError(400, "Current image URL and new name are required.");
    await this.prisma.$transaction(async (tx) => {
      const media = await tx.productMedia.findMany({ where: { url: cleanUrl } });
      if (media.length === 0) throw new AppError(404, "Product media not found.");
      if (nextUrl !== cleanUrl) {
        await tx.productMedia.updateMany({ where: { url: cleanUrl }, data: { url: nextUrl, storageKey: getStorageKeyFromUrl(nextUrl) ?? null } });
        await tx.category.updateMany({ where: { image: cleanUrl }, data: { image: nextUrl } });
      }
      await tx.productMedia.updateMany({ where: { url: nextUrl }, data: { displayName: cleanName } });
      await this.recordAdminMutationTx(tx, input.actorUserId, "PRODUCT_MEDIA_RENAMED", "product_media", media[0].id, {
        displayName: cleanName
      });
    });
    return {
      oldUrl: cleanUrl,
      newUrl: nextUrl,
      fileName: cleanName
    };
  }
  async getProductMediaByUrl(url) {
    const media = await this.prisma.productMedia.findFirst({ where: { url } });
    if (!media) throw new AppError(404, "Product media not found.");
    const [productRefs, reviewRefs, categoryRefs] = await Promise.all([
      media.storageKey ? this.prisma.productMedia.count({ where: { storageKey: media.storageKey } }) : this.prisma.productMedia.count({ where: { url } }),
      media.storageKey ? this.prisma.reviewMedia.count({ where: { storageKey: media.storageKey } }) : this.prisma.reviewMedia.count({ where: { url } }),
      this.prisma.category.count({ where: { image: url } })
    ]);
    return {
      id: media.id,
      storageKey: getStorageKeyFromUrl(media.url) ? media.storageKey : null,
      mediaType: media.mediaType,
      referenceCount: productRefs + reviewRefs + categoryRefs
    };
  }
  async deleteProductMediaById(id2, actorUserId) {
    await this.prisma.$transaction(async (tx) => {
      await tx.productMedia.delete({ where: { id: id2 } });
      await this.recordAdminMutationTx(tx, actorUserId, "PRODUCT_MEDIA_DELETED", "product_media", id2);
    });
  }
  async createCategory(input, actorUserId) {
    const name = String(input.name || "").trim();
    if (!name) {
      throw new AppError(400, "Category name is required.");
    }
    const maxSort = await this.prisma.category.aggregate({ _max: { sortOrder: true } });
    let slug = slugify(String(input.slug || name));
    const dup = await this.prisma.category.findUnique({ where: { slug } });
    if (dup) slug = `${slug}-${crypto2.randomBytes(2).toString("hex")}`;
    const coverImage = typeof input.coverImage === "string" && isSafeProductImageSource(input.coverImage) ? input.coverImage.trim() : "/products/product_sunset_lamp_1797063300076.jpg";
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.category.create({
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
      await this.recordAdminMutationTx(tx, actorUserId, "CATEGORY_CREATED", "category", row.id, {
        name: row.name,
        slug: row.slug
      });
      return row;
    });
    return mapCategoryToDto(created);
  }
  async updateCategory(id2, input, actorUserId) {
    const existing = await this.prisma.category.findUnique({ where: { id: id2 } });
    if (!existing) {
      throw new AppError(404, "Category not found.");
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.category.update({
        where: { id: id2 },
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
      await this.recordAdminMutationTx(tx, actorUserId, "CATEGORY_UPDATED", "category", id2, {
        fields: Object.keys(input)
      });
      return row;
    });
    return mapCategoryToDto(updated);
  }
  async deleteCategory(id2, actorUserId) {
    const count = await this.prisma.product.count({ where: { categoryId: id2 } });
    if (count > 0) {
      throw new AppError(409, "Move or delete products in this category before deleting it.");
    }
    await this.prisma.$transaction(async (tx) => {
      const deleted = await tx.category.deleteMany({ where: { id: id2 } });
      if (deleted.count === 0) throw new AppError(404, "Category not found.");
      await this.recordAdminMutationTx(tx, actorUserId, "CATEGORY_DELETED", "category", id2);
    });
  }
  async updateAdminOrder(orderId, adminUserId, input) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe("SELECT id FROM orders WHERE id = ? FOR UPDATE", orderId);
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
          await tx.$queryRawUnsafe("SELECT id FROM products WHERE id = ? FOR UPDATE", item.productId);
          if (item.variantId) {
            await tx.$queryRawUnsafe("SELECT id FROM product_variants WHERE id = ? FOR UPDATE", item.variantId);
          }
          const prod = await tx.product.findUnique({ where: { id: item.productId } });
          if (!prod) continue;
          let nextStock = prod.stock;
          if (item.variantId) {
            const variant = await tx.productVariant.findUnique({ where: { id: item.variantId } });
            if (variant && variant.productId === prod.id) {
              await tx.productVariant.update({
                where: { id: variant.id },
                data: { stock: { increment: item.quantity } }
              });
              const aggregate = await tx.productVariant.aggregate({
                where: { productId: prod.id },
                _sum: { stock: true }
              });
              nextStock = aggregate._sum.stock ?? 0;
            }
          } else {
            nextStock += item.quantity;
          }
          const nextSales = Math.max(0, prod.salesCount - item.quantity);
          const nextBadge = resolveProductBadge(
            { badge: prod.badge ?? void 0, badgeMode: prod.badgeMode.toLowerCase(), salesCount: nextSales },
            rules
          );
          await tx.product.update({
            where: { id: prod.id },
            data: {
              stock: nextStock,
              salesCount: nextSales,
              badge: nextBadge ?? null,
              featured: Boolean(nextBadge)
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
            transactionId: nextPaymentStatus === "REJECTED" ? null : latestPayment.transactionId,
            notes: nextPaymentStatus === "REJECTED" && latestPayment.transactionId ? `Rejected TrxID ${latestPayment.transactionId}${input.paymentNotes ? `; ${input.paymentNotes}` : ""}`.slice(0, 255) : input.paymentNotes !== void 0 ? input.paymentNotes.slice(0, 255) : latestPayment.notes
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
        include: {
          items: true,
          payments: { orderBy: { createdAt: "desc" } },
          statusHistory: { orderBy: { createdAt: "asc" } }
        }
      });
      const fulfillmentChanged = previousFulfillment !== nextFulfillment;
      const paymentChanged = order.paymentStatus !== nextPaymentStatus;
      if (fulfillmentChanged || paymentChanged) {
        await tx.orderStatusHistory.create({
          data: {
            orderId,
            actorUserId: adminUserId,
            previousFulfillmentStatus: order.orderStatus,
            nextFulfillmentStatus: nextFulfillment,
            previousPaymentStatus: order.paymentStatus,
            nextPaymentStatus,
            note: input.paymentNotes?.trim().slice(0, 500) || null
          }
        });
      }
      if (fulfillmentChanged || paymentChanged || nextRefunded !== decimalToNumber(order.refundedAmount) || input.trackingCarrier !== void 0 || input.trackingNumber !== void 0) {
        const action = nextPaymentStatus === "PAID" && order.paymentStatus !== "PAID" ? "PAYMENT_VERIFIED" : nextPaymentStatus === "REJECTED" && order.paymentStatus !== "REJECTED" ? "PAYMENT_REJECTED" : nextFulfillment === "CANCELLED" && order.orderStatus !== "CANCELLED" ? "ORDER_CANCELLED" : "ORDER_UPDATED";
        await tx.auditLog.create({
          data: {
            actorUserId: adminUserId,
            action,
            entityType: "order",
            entityId: orderId,
            metadata: {
              previousFulfillment,
              nextFulfillment,
              previousPayment: order.paymentStatus,
              nextPayment: nextPaymentStatus,
              refundedAmount: nextRefunded,
              transactionId: latestPayment?.transactionId ?? null
            }
          }
        });
      }
      return mapOrderToDto(updated);
    }, { isolationLevel: "ReadCommitted", maxWait: 5e3, timeout: 15e3 });
  }
  async verifyOrRejectPayment(input) {
    return this.updateAdminOrder(input.orderId, input.adminUserId, {
      paymentStatus: input.decision,
      paymentNotes: input.notes
    });
  }
  async createCoupon(input, actorUserId) {
    const cleanCode = String(input.code || "").trim().toUpperCase().slice(0, 60);
    if (!cleanCode) {
      throw new AppError(400, "Promo code is required.");
    }
    const existing = await this.prisma.coupon.findUnique({ where: { code: cleanCode } });
    if (existing) {
      throw new AppError(409, "Promo code already exists.");
    }
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.coupon.create({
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
      await this.recordAdminMutationTx(tx, actorUserId, "COUPON_CREATED", "coupon", row.id, {
        code: row.code,
        type: row.discountType
      });
      return row;
    });
    return mapCouponToDto(created);
  }
  async updateCoupon(id2, input, actorUserId) {
    const existing = await this.prisma.coupon.findUnique({ where: { id: id2 } });
    if (!existing) throw new AppError(404, "Promo code not found.");
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.coupon.update({
        where: { id: id2 },
        data: {
          active: input.active !== void 0 ? Boolean(input.active) : existing.active,
          usageLimit: input.usageLimit !== void 0 ? Math.max(1, Math.floor(Number(input.usageLimit))) : existing.usageLimit,
          discountValue: input.value !== void 0 ? roundMoney(Number(input.value)) : decimalToNumber(existing.discountValue)
        }
      });
      await this.recordAdminMutationTx(tx, actorUserId, "COUPON_UPDATED", "coupon", id2, {
        fields: Object.keys(input)
      });
      return row;
    });
    return mapCouponToDto(updated);
  }
  async deleteCoupon(id2, actorUserId) {
    await this.prisma.$transaction(async (tx) => {
      const deleted = await tx.coupon.deleteMany({ where: { id: id2 } });
      if (deleted.count === 0) throw new AppError(404, "Promo code not found.");
      await this.recordAdminMutationTx(tx, actorUserId, "COUPON_DELETED", "coupon", id2);
    });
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
          featuredOnHome: input.featuredOnHome ?? sanitizedMedia.length > 0,
          verifiedPurchase: input.verifiedPurchase ?? true,
          status: statusPrisma,
          media: {
            create: sanitizedMedia.map((item, sortOrder) => ({
              type: item.type === "video" ? "VIDEO" : "IMAGE",
              url: item.url,
              storageKey: getStorageKeyFromUrl(item.url) ?? null,
              sortOrder
            }))
          }
        },
        include: { media: { orderBy: { sortOrder: "asc" } } }
      });
      await this.recomputeProductRatingTx(tx, productId);
      await this.recordAdminMutationTx(tx, adminUser.uid, "REVIEW_CREATED", "review", reviewRow.id, {
        productId,
        status: statusPrisma,
        mediaCount: sanitizedMedia.length
      });
      return reviewRow;
    });
    return mapReviewToDto(created);
  }
  async updateAdminReview(id2, input, actorUserId) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.review.findUnique({ where: { id: id2 } });
      if (!existing) throw new AppError(404, "Review not found.");
      const statusPrisma = input.status === "approved" ? "APPROVED" : input.status === "pending" ? "PENDING" : input.status === "hidden" ? "HIDDEN" : existing.status;
      const row = await tx.review.update({
        where: { id: id2 },
        data: {
          status: statusPrisma,
          featuredOnHome: typeof input.featuredOnHome === "boolean" ? input.featuredOnHome : existing.featuredOnHome
        },
        include: { media: { orderBy: { sortOrder: "asc" } } }
      });
      await this.recomputeProductRatingTx(tx, existing.productId);
      await this.recordAdminMutationTx(tx, actorUserId, "REVIEW_UPDATED", "review", id2, {
        fields: Object.keys(input)
      });
      return row;
    });
    return mapReviewToDto(updated);
  }
  async deleteAdminReview(id2, actorUserId) {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.review.findUnique({ where: { id: id2 } });
      if (!existing) throw new AppError(404, "Review not found.");
      await tx.review.delete({ where: { id: id2 } });
      await this.recomputeProductRatingTx(tx, existing.productId);
      await this.recordAdminMutationTx(tx, actorUserId, "REVIEW_DELETED", "review", id2, {
        productId: existing.productId
      });
    });
  }
  async updateTagRules(input, actorUserId) {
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
      await this.recordAdminMutationTx(tx, actorUserId, "TAG_RULES_CHANGED", "store_settings", STORE_SETTINGS_KEY, {
        thresholds: nextTagRules
      });
      return nextSettings;
    });
  }
  async updateStoreSettings(input, actorUserId) {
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
      await this.recordAdminMutationTx(tx, actorUserId, "STORE_SETTINGS_UPDATED", "store_settings", STORE_SETTINGS_KEY, {
        fields: Object.keys(input)
      });
      return nextSettings;
    });
  }
};

// server/validation.ts
import { z } from "zod";
var id = z.string().trim().min(1).max(191).regex(/^[A-Za-z0-9_-]+$/, "Invalid identifier.");
var phone = z.string().trim().min(6).max(32).refine(isValidBangladeshPhoneNumber, "Enter a valid Bangladesh mobile number.");
var email = z.string().trim().email().max(191);
var localUploadMediaUrl = /^\/uploads\/(?:products|reviews)\/[A-Za-z0-9][A-Za-z0-9._-]{0,159}\.(png|jpe?g|webp|gif|mp4|webm|ogg|mov)$/i;
var mediaUrl = z.string().trim().max(512).refine((value) => {
  if (/^https:\/\//i.test(value)) {
    try {
      return new URL(value).protocol === "https:";
    } catch {
      return false;
    }
  }
  return localUploadMediaUrl.test(value) && !value.includes("..");
}, "Media must use HTTPS or a valid Hostinger uploads path.");
var productMediaUrl = z.string().trim().max(512).refine(
  (value) => /^https:\/\//i.test(value) || /^\/products\/[a-z0-9._/-]+$/i.test(value) && !value.includes("..") || /^svg:[a-z0-9-]+$/i.test(value),
  "Use HTTPS, a public product image path, or a studio graphic token."
);
var productVariant = z.object({
  id: z.string().trim().min(1).max(191).optional(),
  name: z.string().trim().min(1).max(160),
  colorOption: z.string().max(100).default("Default"),
  plugOption: z.string().max(100).default("None"),
  sku: z.string().trim().min(1).max(100),
  price: z.coerce.number().finite().nonnegative().max(9999999999),
  stock: z.coerce.number().int().nonnegative().max(2147483647),
  imageUrl: productMediaUrl.optional()
});
var productFields = {
  title: z.string().trim().min(1).max(200),
  slug: z.string().trim().max(200).optional(),
  description: z.string().max(3e4),
  basePrice: z.coerce.number().finite().nonnegative().max(9999999999),
  compareAtPrice: z.coerce.number().finite().nonnegative().max(9999999999).nullable().optional(),
  costPerItem: z.coerce.number().finite().nonnegative().max(9999999999).optional(),
  categoryId: id,
  stock: z.coerce.number().int().nonnegative().max(2147483647).optional(),
  sku: z.string().trim().min(1).max(100),
  status: z.enum(["active", "draft"]).optional(),
  dimensions: z.string().max(255).optional(),
  specs: z.array(z.string().max(500)).max(100).optional(),
  badge: z.string().max(80).nullable().optional(),
  badgeMode: z.enum(["auto", "manual", "none"]).optional(),
  images: z.array(productMediaUrl).max(30).optional(),
  imageNames: z.record(z.string(), z.string().max(120)).optional(),
  variants: z.array(productVariant).max(100).optional(),
  tags: z.array(z.string().trim().min(1).max(60)).max(100).optional()
};
var productCreate = z.object(productFields);
var productUpdate = z.object(Object.fromEntries(
  Object.entries(productFields).map(([key, value]) => [key, value.optional()])
));
var bodySchemas = {
  registrationCheck: z.object({ email: email.optional(), phone: phone.optional() }).refine((v) => v.email || v.phone, "Email or phone is required."),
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
      postalCode: z.string().trim().min(3).max(32),
      country: z.string().max(80).optional()
    }),
    shippingMethod: z.enum(["STANDARD", "EXPRESS"]).optional(),
    paymentMethod: z.enum(["ONLINE", "COD"]),
    bkashNumber: phone.optional(),
    bkashTransactionId: z.string().trim().min(4).max(40).regex(/^[A-Za-z0-9_-]+$/).optional(),
    couponCode: z.string().trim().max(60).optional(),
    items: z.array(z.object({
      productId: id,
      variantId: id.optional(),
      quantity: z.coerce.number().int().min(1).max(99)
    })).min(1).max(50)
  }),
  tracking: z.object({ phone, otp: z.string().trim().min(1).max(32) }),
  couponValidation: z.object({ code: z.string().trim().min(1).max(60), subtotal: z.coerce.number().finite().nonnegative().max(9999999999) }),
  address: z.object({
    label: z.string().max(60).optional(),
    fullName: z.string().trim().min(2).max(120),
    phone,
    line1: z.string().trim().min(4).max(255),
    line2: z.string().max(255).optional(),
    city: z.string().trim().min(2).max(100),
    state: z.string().trim().min(2).max(100),
    postalCode: z.string().trim().min(3).max(32),
    country: z.literal("Bangladesh").optional()
  }),
  profile: z.object({ displayName: z.string().trim().min(2).max(120), phone: phone.optional() }),
  review: z.object({
    productId: id,
    authorName: z.string().max(120).optional(),
    rating: z.coerce.number().int().min(1).max(5),
    comment: z.string().trim().min(1).max(1e4),
    media: z.array(z.object({ type: z.enum(["image", "video"]), url: mediaUrl })).max(4).optional()
  }),
  upload: z.object({ dataUrl: z.string().min(30).max(12e6), fileName: z.string().max(120).optional() }),
  mediaRename: z.object({ currentUrl: mediaUrl, newName: z.string().trim().min(1).max(80) }),
  mediaDelete: z.object({ url: mediaUrl }),
  productCreate,
  productUpdate,
  productStock: z.object({ stock: z.coerce.number().int().nonnegative().max(2147483647), variantId: id.optional() }),
  productBulk: z.object({ ids: z.array(id).min(1).max(500), action: z.enum(["delete", "active", "draft", "badge-auto", "badge-trending", "badge-viral", "badge-limited", "badge-none", "add-tag", "remove-tag"]), tag: z.string().trim().max(60).optional() }),
  category: z.object({ name: z.string().trim().min(1).max(120), slug: z.string().max(160).optional(), description: z.string().max(1e4).optional(), coverImage: productMediaUrl.optional(), seoDescription: z.string().max(512).optional(), featured: z.boolean().optional() }),
  categoryUpdate: z.object({ name: z.string().trim().min(1).max(120).optional(), slug: z.string().max(160).optional(), description: z.string().max(1e4).optional(), coverImage: productMediaUrl.optional(), seoDescription: z.string().max(512).optional(), featured: z.boolean().optional() }),
  orderUpdate: z.object({ fulfillmentStatus: z.enum(["PENDING", "PROCESSING", "SHIPPED", "DELIVERED", "CANCELLED"]).optional(), trackingCarrier: z.string().max(100).optional(), trackingNumber: z.string().max(120).optional(), refundAmount: z.coerce.number().finite().positive().optional(), paymentStatus: z.enum(["PENDING", "PENDING_VERIFICATION", "UNPAID", "PAID", "REJECTED", "PARTIAL_REFUND", "REFUNDED"]).optional(), paymentNotes: z.string().max(255).optional() }),
  paymentDecision: z.object({ decision: z.enum(["PAID", "REJECTED"]), notes: z.string().max(255).optional() }),
  couponCreate: z.object({ code: z.string().trim().min(1).max(60), type: z.enum(["PERCENT", "FIXED"]), value: z.coerce.number().finite().positive().max(9999999999), minOrderValue: z.coerce.number().finite().nonnegative().max(9999999999).optional(), maximumDiscount: z.coerce.number().finite().nonnegative().max(9999999999).optional(), usageLimit: z.coerce.number().int().positive().max(2147483647).optional(), expiresAt: z.string().datetime().optional(), active: z.boolean().optional() }),
  couponUpdate: z.object({ code: z.string().trim().min(1).max(60).optional(), type: z.enum(["PERCENT", "FIXED"]).optional(), value: z.coerce.number().finite().positive().max(9999999999).optional(), minOrderValue: z.coerce.number().finite().nonnegative().max(9999999999).optional(), maximumDiscount: z.coerce.number().finite().nonnegative().max(9999999999).nullable().optional(), usageLimit: z.coerce.number().int().positive().max(2147483647).optional(), expiresAt: z.string().datetime().nullable().optional(), active: z.boolean().optional() }),
  adminReview: z.object({ productId: id, authorName: z.string().trim().min(1).max(120), rating: z.coerce.number().int().min(1).max(5), comment: z.string().trim().min(1).max(1e4), status: z.enum(["approved", "pending", "hidden"]).optional(), featuredOnHome: z.boolean().optional(), verifiedPurchase: z.boolean().optional(), media: z.array(z.object({ type: z.enum(["image", "video"]), url: mediaUrl })).max(4).optional() }),
  reviewUpdate: z.object({ status: z.enum(["approved", "pending", "hidden"]).optional(), featuredOnHome: z.boolean().optional() }),
  settings: z.record(z.string(), z.unknown()),
  tagRules: z.record(z.string(), z.unknown())
};
var querySchemas = {
  orderLookup: z.object({ orderNumber: z.string().trim().min(1).max(40), phone: phone.optional(), otp: z.string().max(32).optional() })
};
var paramSchemas = {
  id: z.object({ id }),
  orderId: z.object({ orderId: id })
};
function validateBody(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Request body is invalid.", issues: parsed.error.issues });
      return;
    }
    req.body = parsed.data;
    next();
  };
}
function validateQuery(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: "Query parameters are invalid.", issues: parsed.error.issues });
      return;
    }
    req.query = parsed.data;
    next();
  };
}
function validateParams(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: "Path parameters are invalid.", issues: parsed.error.issues });
      return;
    }
    req.params = parsed.data;
    next();
  };
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path2.dirname(__filename);
var port = Number(process.env.PORT) || 3e3;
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
    allowed.add(`http://localhost:${port}`);
    allowed.add(`http://127.0.0.1:${port}`);
    allowed.add("http://localhost:3000");
    allowed.add("http://127.0.0.1:3000");
  }
  return allowed;
}
function extractTokenFromRequest(req) {
  const header = req.headers.authorization;
  if (header && header.startsWith("Bearer ")) {
    const bearer = header.slice("Bearer ".length).trim();
    if (bearer) return bearer;
  }
  return null;
}
async function resolveAuthUserFromRequest(req) {
  const token = extractTokenFromRequest(req);
  if (!token) return void 0;
  const claims = await verifyFirebaseIdToken(token);
  if (!claims.email_verified || !claims.email) {
    throw new AppError(403, "Verify your email address before using your account.");
  }
  const repo = getRepo();
  const linkedUser = await repo.getUserByFirebaseUid(claims.uid);
  if (linkedUser) return linkedUser;
  return repo.syncFirebaseUser({
    firebaseUid: claims.uid,
    email: claims.email,
    fullName: typeof claims.name === "string" ? claims.name : void 0,
    photoURL: typeof claims.picture === "string" ? claims.picture : void 0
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
    const user = await resolveAuthUserFromRequest(req);
    if (!user) {
      res.status(401).json({ error: "Authentication required. Please sign in." });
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
    res.status(401).json({ error: "Invalid or expired Firebase sign-in. Please sign in again." });
  }
}
function requireAdmin(permission) {
  return async (req, res, next) => {
    await requireAuth(req, res, () => {
      if (req.authUser?.role !== "ADMIN" || !req.authUser.permissions?.includes(permission)) {
        res.status(403).json({ error: "Administrator permission required." });
        return;
      }
      next();
    });
  };
}
function createApp() {
  const app2 = express();
  app2.set("trust proxy", 1);
  app2.use(
    helmet({
      // Allow embedded preview iframe while keeping core HTTP hardening enabled
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginResourcePolicy: { policy: "cross-origin" }
    })
  );
  const allowedOrigins = buildAllowedOrigins();
  app2.use(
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
      allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"]
    })
  );
  app2.use(express.json({ limit: "15mb" }));
  app2.use((req, res, next) => {
    const requestId = crypto3.randomUUID();
    const startedAt = Date.now();
    res.setHeader("X-Request-Id", requestId);
    res.on("finish", () => {
      if (req.path === "/api/health") return;
      console.info(JSON.stringify({
        level: "info",
        requestId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Date.now() - startedAt
      }));
    });
    next();
  });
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
  app2.get(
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
        storageProvider: getMediaStorageProvider(),
        mediaStorageConfigured: isMediaStorageConfigured(),
        firebaseAdminConfigured: isFirebaseAdminConfigured()
      });
    })
  );
  app2.get(
    "/api/auth/session",
    optionalAuth,
    asyncHandler(async (req, res) => {
      if (!req.authUser) {
        res.status(401).json({ error: "A verified Firebase sign-in is required." });
        return;
      }
      res.json({ user: req.authUser });
    })
  );
  app2.post(
    "/api/auth/check-registration",
    authLimiter,
    validateBody(bodySchemas.registrationCheck),
    asyncHandler(async (req, res) => {
      const result = await getRepo().checkRegistration({
        email: req.body?.email,
        phone: req.body?.phone
      });
      res.json(result);
    })
  );
  app2.get("/api/auth/me", requireAuth, (req, res) => {
    res.json({ user: req.authUser });
  });
  app2.get(
    "/api/storefront",
    asyncHandler(async (_req, res) => {
      const data = await getRepo().getStorefrontData();
      res.json(data);
    })
  );
  app2.post(
    "/api/coupons/validate",
    checkoutLimiter,
    validateBody(bodySchemas.couponValidation),
    asyncHandler(async (req, res) => {
      const coupon = await getRepo().validateCoupon({
        code: req.body?.code,
        subtotal: Number(req.body?.subtotal || 0)
      });
      res.json({ coupon });
    })
  );
  app2.post(
    "/api/checkout",
    checkoutLimiter,
    optionalAuth,
    validateBody(bodySchemas.checkout),
    asyncHandler(async (req, res) => {
      const payload = req.body;
      const result = await getRepo().createOrderCheckout({
        payload,
        authUser: req.authUser
      });
      res.status(result.idempotentReplay ? 200 : 201).json(result);
    })
  );
  app2.post(
    "/api/orders/track",
    trackLimiter,
    validateBody(bodySchemas.tracking),
    asyncHandler(async (req, res) => {
      const orders = await getRepo().trackOrdersByPhone({
        phone: req.body?.phone,
        otp: req.body?.otp
      });
      res.json({ orders });
    })
  );
  app2.get(
    "/api/orders/lookup",
    trackLimiter,
    optionalAuth,
    validateQuery(querySchemas.orderLookup),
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
  app2.get(
    "/api/account/orders",
    requireAuth,
    asyncHandler(async (req, res) => {
      const orders = await getRepo().getAccountOrders(req.authUser);
      res.json({ orders });
    })
  );
  app2.get(
    "/api/account/addresses",
    requireAuth,
    validateBody(bodySchemas.address),
    asyncHandler(async (req, res) => {
      const addresses = await getRepo().getAccountAddresses(req.authUser.uid);
      res.json({ addresses });
    })
  );
  app2.post(
    "/api/account/addresses",
    requireAuth,
    asyncHandler(async (req, res) => {
      const addresses = await getRepo().createAccountAddress(req.authUser.uid, req.body || {});
      res.status(201).json({ addresses });
    })
  );
  app2.delete(
    "/api/account/addresses/:id",
    requireAuth,
    validateParams(paramSchemas.id),
    asyncHandler(async (req, res) => {
      const addresses = await getRepo().deleteAccountAddress(req.authUser.uid, req.params.id);
      res.json({ addresses });
    })
  );
  app2.put(
    "/api/account/profile",
    requireAuth,
    validateBody(bodySchemas.profile),
    asyncHandler(async (req, res) => {
      const user = await getRepo().updateAccountProfile(req.authUser.uid, req.body || {});
      res.json({ user });
    })
  );
  app2.post(
    "/api/reviews",
    requireAuth,
    validateBody(bodySchemas.review),
    asyncHandler(async (req, res) => {
      const review = await getRepo().createCustomerReview(req.authUser, req.body || {});
      res.status(201).json({ review });
    })
  );
  app2.post(
    "/api/uploads/review-media",
    uploadLimiter,
    requireAuth,
    validateBody(bodySchemas.upload),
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
  app2.get(
    "/api/admin/overview",
    requireAdmin("view_analytics"),
    asyncHandler(async (_req, res) => {
      const overview = await getRepo().getAdminOverview();
      res.json(overview);
    })
  );
  app2.post(
    "/api/admin/uploads/product-media",
    uploadLimiter,
    requireAdmin("manage_products"),
    validateBody(bodySchemas.upload),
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
  app2.post(
    "/api/admin/media/rename",
    requireAdmin("manage_products"),
    validateBody(bodySchemas.mediaRename),
    asyncHandler(async (req, res) => {
      const currentUrl = String(req.body?.currentUrl || "").trim();
      const newName = String(req.body?.newName || "").trim();
      if (!currentUrl || !newName) {
        throw new AppError(400, "Current image URL and new name are required.");
      }
      const result = await getRepo().renameProductMediaLabel({ currentUrl, newName, actorUserId: req.authUser.uid });
      res.json(result);
    })
  );
  app2.delete(
    "/api/admin/media",
    requireAdmin("manage_products"),
    validateBody(bodySchemas.mediaDelete),
    asyncHandler(async (req, res) => {
      const targetUrl = String(req.body?.url || "").trim();
      if (!targetUrl) throw new AppError(400, "Image URL is required.");
      const media = await getRepo().getProductMediaByUrl(targetUrl);
      let assetDeleted = false;
      if (media.storageKey && media.referenceCount === 1) {
        assetDeleted = await deleteStoredMediaAsset(media.storageKey);
        if (!assetDeleted) throw new AppError(500, "Hostinger could not remove this media file.");
      }
      await getRepo().deleteProductMediaById(media.id, req.authUser.uid);
      res.json({ ok: true, unlinked: true, assetDeleted });
    })
  );
  app2.post(
    "/api/admin/products",
    requireAdmin("manage_products"),
    validateBody(bodySchemas.productCreate),
    asyncHandler(async (req, res) => {
      const product = await getRepo().createProduct(req.body || {}, req.authUser.uid);
      res.status(201).json({ product });
    })
  );
  app2.put(
    "/api/admin/products/:id",
    requireAdmin("manage_products"),
    validateParams(paramSchemas.id),
    validateBody(bodySchemas.productUpdate),
    asyncHandler(async (req, res) => {
      const product = await getRepo().updateProduct(
        req.params.id,
        req.body || {},
        req.authUser.uid
      );
      res.json({ product });
    })
  );
  app2.patch(
    "/api/admin/products/:id/stock",
    requireAdmin("manage_products"),
    validateParams(paramSchemas.id),
    validateBody(bodySchemas.productStock),
    asyncHandler(async (req, res) => {
      const product = await getRepo().updateProductStock(req.params.id, req.body || {}, req.authUser.uid);
      res.json({ product });
    })
  );
  app2.delete(
    "/api/admin/products/:id",
    requireAdmin("manage_products"),
    validateParams(paramSchemas.id),
    asyncHandler(async (req, res) => {
      await getRepo().deleteProduct(req.params.id, req.authUser.uid);
      res.json({ ok: true });
    })
  );
  app2.post(
    "/api/admin/products/bulk",
    requireAdmin("manage_products"),
    validateBody(bodySchemas.productBulk),
    asyncHandler(async (req, res) => {
      await getRepo().bulkUpdateProducts(req.body || {}, req.authUser.uid);
      res.json({ ok: true });
    })
  );
  app2.post(
    "/api/admin/categories",
    requireAdmin("manage_categories"),
    validateBody(bodySchemas.category),
    asyncHandler(async (req, res) => {
      const category = await getRepo().createCategory(req.body || {}, req.authUser.uid);
      res.status(201).json({ category });
    })
  );
  app2.put(
    "/api/admin/categories/:id",
    requireAdmin("manage_categories"),
    validateParams(paramSchemas.id),
    validateBody(bodySchemas.categoryUpdate),
    asyncHandler(async (req, res) => {
      const category = await getRepo().updateCategory(req.params.id, req.body || {}, req.authUser.uid);
      res.json({ category });
    })
  );
  app2.delete(
    "/api/admin/categories/:id",
    requireAdmin("manage_categories"),
    validateParams(paramSchemas.id),
    asyncHandler(async (req, res) => {
      await getRepo().deleteCategory(req.params.id, req.authUser.uid);
      res.json({ ok: true });
    })
  );
  app2.put(
    "/api/admin/orders/:id",
    requireAdmin("manage_orders"),
    validateParams(paramSchemas.id),
    validateBody(bodySchemas.orderUpdate),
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
  app2.post(
    "/api/admin/payments/:orderId/verify",
    requireAdmin("verify_payments"),
    validateParams(paramSchemas.orderId),
    validateBody(bodySchemas.paymentDecision),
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
  app2.post(
    "/api/admin/coupons",
    requireAdmin("manage_coupons"),
    validateBody(bodySchemas.couponCreate),
    asyncHandler(async (req, res) => {
      const coupon = await getRepo().createCoupon(req.body || {}, req.authUser.uid);
      res.status(201).json({ coupon });
    })
  );
  app2.put(
    "/api/admin/coupons/:id",
    requireAdmin("manage_coupons"),
    validateParams(paramSchemas.id),
    validateBody(bodySchemas.couponUpdate),
    asyncHandler(async (req, res) => {
      const coupon = await getRepo().updateCoupon(req.params.id, req.body || {}, req.authUser.uid);
      res.json({ coupon });
    })
  );
  app2.delete(
    "/api/admin/coupons/:id",
    requireAdmin("manage_coupons"),
    validateParams(paramSchemas.id),
    asyncHandler(async (req, res) => {
      await getRepo().deleteCoupon(req.params.id, req.authUser.uid);
      res.json({ ok: true });
    })
  );
  app2.post(
    "/api/admin/reviews",
    requireAdmin("manage_reviews"),
    validateBody(bodySchemas.adminReview),
    asyncHandler(async (req, res) => {
      const review = await getRepo().createAdminReview(req.authUser, req.body || {});
      res.status(201).json({ review });
    })
  );
  app2.put(
    "/api/admin/reviews/:id",
    requireAdmin("manage_reviews"),
    validateParams(paramSchemas.id),
    validateBody(bodySchemas.reviewUpdate),
    asyncHandler(async (req, res) => {
      const review = await getRepo().updateAdminReview(req.params.id, req.body || {}, req.authUser.uid);
      res.json({ review });
    })
  );
  app2.delete(
    "/api/admin/reviews/:id",
    requireAdmin("manage_reviews"),
    validateParams(paramSchemas.id),
    asyncHandler(async (req, res) => {
      await getRepo().deleteAdminReview(req.params.id, req.authUser.uid);
      res.json({ ok: true });
    })
  );
  app2.put(
    "/api/admin/tag-rules",
    requireAdmin("manage_settings"),
    validateBody(bodySchemas.tagRules),
    asyncHandler(async (req, res) => {
      const settings = await getRepo().updateTagRules(
        req.body || {},
        req.authUser.uid
      );
      res.json({ settings });
    })
  );
  app2.put(
    "/api/admin/settings",
    requireAdmin("manage_settings"),
    validateBody(bodySchemas.settings),
    asyncHandler(async (req, res) => {
      const settings = await getRepo().updateStoreSettings(
        req.body || {},
        req.authUser.uid
      );
      res.json({ settings });
    })
  );
  app2.all("/api/*", (_req, res) => {
    res.status(404).json({ error: "API endpoint not found." });
  });
  app2.use((err, _req, res, _next) => {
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
  return app2;
}
function attachFrontendRoutes(app2) {
  const distDir = fs.existsSync(path2.resolve(__dirname, "dist")) ? path2.resolve(__dirname, "dist") : path2.resolve(__dirname, "..", "dist");
  const serveBuiltDist = (res) => {
    const indexFile = path2.join(distDir, "index.html");
    if (fs.existsSync(indexFile)) {
      res.sendFile(indexFile);
    } else {
      res.status(500).send("Production build missing dist/index.html. Run npm run build.");
    }
  };
  const siteOrigin = (process.env.APP_URL || "https://thingly.store").replace(/\/+$/, "");
  const htmlEscape = (value) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const replaceHeadMeta = (html, attribute, key, content) => {
    const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const expression = new RegExp(`<meta\\s+${attribute}=["']${escapedKey}["'][^>]*\\/?\\s*>`, "i");
    const tag = `<meta ${attribute}="${key}" content="${htmlEscape(content)}" />`;
    return expression.test(html) ? html.replace(expression, tag) : html.replace("</head>", `  ${tag}
  </head>`);
  };
  const renderSeoIndex = (input) => {
    const indexFile = path2.join(distDir, "index.html");
    if (!fs.existsSync(indexFile)) return null;
    let html = fs.readFileSync(indexFile, "utf8");
    const description = input.description.slice(0, 300);
    html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${htmlEscape(input.title)}</title>`);
    html = replaceHeadMeta(html, "name", "description", description);
    html = replaceHeadMeta(html, "name", "robots", input.indexable === false ? "noindex,nofollow" : "index,follow");
    html = replaceHeadMeta(html, "property", "og:site_name", "Thingly");
    html = replaceHeadMeta(html, "property", "og:title", input.title);
    html = replaceHeadMeta(html, "property", "og:description", description);
    html = replaceHeadMeta(html, "property", "og:type", input.type);
    html = replaceHeadMeta(html, "property", "og:url", input.url);
    html = replaceHeadMeta(html, "property", "og:image", input.image);
    html = replaceHeadMeta(html, "property", "og:image:alt", input.title);
    html = replaceHeadMeta(html, "name", "twitter:card", "summary_large_image");
    html = replaceHeadMeta(html, "name", "twitter:title", input.title);
    html = replaceHeadMeta(html, "name", "twitter:description", description);
    html = replaceHeadMeta(html, "name", "twitter:image", input.image);
    const canonicalTag = `<link rel="canonical" href="${htmlEscape(input.url)}" />`;
    const canonicalPattern = /<link\s+rel=["']canonical["'][^>]*\/?\s*>/i;
    html = canonicalPattern.test(html) ? html.replace(canonicalPattern, canonicalTag) : html.replace("</head>", `  ${canonicalTag}
  </head>`);
    if (input.schema) {
      const safeSchema = JSON.stringify(input.schema).replace(/</g, "\\u003c");
      html = html.replace(/<script[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/i, "");
      html = html.replace("</head>", `  <script id="thingly-seo-schema" type="application/ld+json">${safeSchema}</script>
  </head>`);
    }
    return html;
  };
  app2.get("/robots.txt", (_req, res) => {
    res.type("text/plain").send([
      "User-agent: *",
      "Allow: /",
      "Disallow: /api/",
      `Sitemap: ${siteOrigin}/sitemap.xml`,
      ""
    ].join("\n"));
  });
  app2.get("/sitemap.xml", asyncHandler(async (_req, res) => {
    const products = await getPrisma().product.findMany({
      where: { status: "ACTIVE" },
      select: { slug: true, updatedAt: true },
      orderBy: { updatedAt: "desc" }
    });
    const pages = [
      { url: `${siteOrigin}/` },
      { url: `${siteOrigin}/shop` },
      { url: `${siteOrigin}/about` },
      ...products.map((product) => ({
        url: `${siteOrigin}/product/${encodeURIComponent(product.slug)}`,
        lastmod: product.updatedAt.toISOString().slice(0, 10)
      }))
    ];
    const entries = pages.map(
      (page) => `  <url><loc>${page.url}</loc>${"lastmod" in page ? `<lastmod>${page.lastmod}</lastmod>` : ""}</url>`
    ).join("\n");
    res.type("application/xml").set("Cache-Control", "public, max-age=600").send(
      `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries}
</urlset>`
    );
  }));
  app2.get("/product/:slug", asyncHandler(async (req, res) => {
    const product = await getPrisma().product.findFirst({
      where: { slug: req.params.slug, status: "ACTIVE" },
      include: {
        category: { select: { name: true } },
        media: { where: { mediaType: "IMAGE" }, orderBy: { sortOrder: "asc" }, select: { url: true } }
      }
    });
    if (!product) {
      res.status(404);
      const missingPage = renderSeoIndex({
        title: "Product not found | Thingly",
        description: "This product could not be found in the Thingly store.",
        url: `${siteOrigin}/product/${encodeURIComponent(req.params.slug)}`,
        image: `${siteOrigin}/products/hero_starry_projector_1797063300249.jpg`,
        type: "website",
        indexable: false
      });
      if (missingPage) res.type("html").send(missingPage);
      else serveBuiltDist(res);
      return;
    }
    const url = `${siteOrigin}/product/${encodeURIComponent(product.slug)}`;
    const imagePath = product.media[0]?.url || "/products/hero_starry_projector_1797063300249.jpg";
    const image = /^https:\/\//i.test(imagePath) ? imagePath : new URL(imagePath, siteOrigin).toString();
    const description = (product.shortDescription || product.description).replace(/\s+/g, " ").trim();
    const schema = {
      "@context": "https://schema.org",
      "@type": "Product",
      name: product.name,
      description,
      sku: product.sku,
      category: product.category.name,
      image: product.media.map((media) => /^https:\/\//i.test(media.url) ? media.url : new URL(media.url, siteOrigin).toString()),
      brand: { "@type": "Brand", name: "Thingly" },
      offers: {
        "@type": "Offer",
        url,
        priceCurrency: "BDT",
        price: product.price.toString(),
        availability: product.stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
        itemCondition: "https://schema.org/NewCondition"
      }
    };
    const rating = Number(product.rating);
    if (rating > 0 && product.reviewCount > 0) {
      schema.aggregateRating = { "@type": "AggregateRating", ratingValue: rating, reviewCount: product.reviewCount };
    }
    const title = `${product.name} | Thingly`;
    const html = renderSeoIndex({ title, description, url, image, type: "product", schema });
    if (!html) {
      res.status(500).send("Production build missing dist/index.html. Run npm run build.");
      return;
    }
    res.type("html").send(html);
  }));
  app2.use("/uploads", express.static(getMediaStorageDirectory(), {
    dotfiles: "deny",
    fallthrough: true,
    index: false,
    maxAge: IS_PRODUCTION ? "1d" : 0,
    setHeaders(res) {
      res.setHeader("X-Content-Type-Options", "nosniff");
    }
  }));
  if (IS_PRODUCTION) {
    app2.use(express.static(distDir, { index: false }));
    app2.get("*", (req, res) => {
      const pathname = req.path.replace(/\/+$/, "") || "/";
      const isPrivate = pathname === "/checkout" || pathname === "/account" || pathname === "/track-order" || pathname.startsWith("/admin") || pathname.startsWith("/order/");
      const page = pathname === "/" ? {
        title: "Thingly | Aesthetic Room Decor & Ambient Lighting",
        description: "Shop curated lifestyle objects, ambient lighting, kinetic desk sculptures, and thoughtful room decor from Thingly Bangladesh.",
        url: `${siteOrigin}/`
      } : pathname === "/shop" ? {
        title: "Shop Lifestyle Objects & Ambient Lighting | Thingly",
        description: "Browse ambient lighting, kinetic desk objects, and curated decor from Thingly. Delivery across Bangladesh.",
        url: `${siteOrigin}/shop`
      } : pathname === "/about" ? {
        title: "About Thingly | Thoughtful Objects for Everyday Spaces",
        description: "Learn about Thingly and our collection of expressive lifestyle objects, ambient lighting, and room decor.",
        url: `${siteOrigin}/about`
      } : {
        title: isPrivate ? "Thingly | Your Store" : "Thingly | Page not found",
        description: "Shop curated lifestyle objects, ambient lighting, kinetic desk sculptures, and thoughtful room decor from Thingly Bangladesh.",
        url: `${siteOrigin}${pathname}`
      };
      const html = renderSeoIndex({
        ...page,
        image: `${siteOrigin}/products/hero_starry_projector_1797063300249.jpg`,
        type: "website",
        indexable: !isPrivate && (pathname === "/" || pathname === "/shop" || pathname === "/about")
      });
      if (!html) {
        serveBuiltDist(res);
        return;
      }
      if (!isPrivate && !["/", "/shop", "/about"].includes(pathname)) res.status(404);
      res.type("html").send(html);
    });
    return;
  }
  let viteMiddleware = null;
  let viteFailed = false;
  const viteReady = import("vite").then(
    ({ createServer: createViteServer }) => createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    })
  ).then((vite) => {
    viteMiddleware = vite.middlewares;
    return vite;
  }).catch(() => {
    viteFailed = true;
    return null;
  });
  const staticFallback = express.static(distDir, { index: false });
  app2.use((req, res, next) => {
    if (viteMiddleware) {
      viteMiddleware(req, res, next);
      return;
    }
    if (viteFailed) {
      staticFallback(req, res, () => serveBuiltDist(res));
      return;
    }
    void viteReady.then((vite) => {
      if (vite) {
        vite.middlewares(req, res, next);
      } else {
        staticFallback(req, res, () => serveBuiltDist(res));
      }
    }).catch(next);
  });
}
var app = createApp();
attachFrontendRoutes(app);
app.listen(port, "0.0.0.0", () => {
  console.log(`Server listening on port ${port} (${IS_PRODUCTION ? "production" : "development"})`);
});
export {
  createApp
};
