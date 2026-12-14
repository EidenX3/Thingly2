import 'dotenv/config';
import type { Prisma } from '@prisma/client';
import crypto from 'node:crypto';
import {
  INITIAL_STORE_SETTINGS,
  SEED_CATEGORIES,
  SEED_COUPONS,
  SEED_PRODUCTS,
  SEED_REVIEWS,
} from '../src/lib/seed-data.ts';
import { disconnectPrisma, getPrisma } from '../server/prisma.ts';

// GitHub's original demo fixtures were dollar-denominated. Convert them to
// realistic BDT values when loading the live MySQL catalog.
const SEED_PRICE_TO_BDT = 100;

async function main() {
  const prisma = getPrisma();

  console.log('Seeding Hostinger MySQL database for Thingly...');

  for (const cat of SEED_CATEGORIES) {
    await prisma.category.upsert({
      where: { id: cat.id },
      create: {
        id: cat.id,
        name: cat.name,
        slug: cat.slug,
        description: cat.description,
        image: cat.coverImage.replace(/^\/src\/assets\/images\//, '/products/'),
        seoDescription: cat.seoDescription,
        featured: cat.featured,
        sortOrder: cat.sortOrder,
        status: 'ACTIVE',
      },
      update: {
        name: cat.name,
        description: cat.description,
        image: cat.coverImage.replace(/^\/src\/assets\/images\//, '/products/'),
        seoDescription: cat.seoDescription,
        featured: cat.featured,
        sortOrder: cat.sortOrder,
      },
    });
  }
  console.log(`Upserted ${SEED_CATEGORIES.length} categories.`);

  for (const prod of SEED_PRODUCTS) {
    const imageUrls = prod.images.map((url) => url.replace(/^\/src\/assets\/images\//, '/products/'));
    const seedVariants = prod.variants ?? [];
    const normalizedStock = seedVariants.length
      ? seedVariants.reduce((sum, variant) => sum + Math.max(0, Math.floor(variant.stock)), 0)
      : prod.stock;
    const imageNames = Object.fromEntries(
      Object.entries(prod.imageNames ?? {}).map(([url, name]) => [url.replace(/^\/src\/assets\/images\//, '/products/'), name]),
    );
    const variantImageUrl = (url: string | undefined) => url?.replace(/^\/src\/assets\/images\//, '/products/');
    const product = await prisma.product.upsert({
      where: { id: prod.id },
      create: {
        id: prod.id,
        name: prod.title,
        slug: prod.slug,
        description: prod.description,
        shortDescription: prod.description.slice(0, 480),
        price: prod.basePrice * SEED_PRICE_TO_BDT,
        compareAtPrice: prod.compareAtPrice == null ? null : prod.compareAtPrice * SEED_PRICE_TO_BDT,
        costPerItem: prod.costPerItem * SEED_PRICE_TO_BDT,
        categoryId: prod.categoryId,
        stock: normalizedStock,
        sku: prod.sku,
        status: prod.status === 'draft' ? 'DRAFT' : 'ACTIVE',
        featured: Boolean(prod.badge),
        dimensions: prod.dimensions,
        specifications: prod.specs as unknown as Prisma.InputJsonValue,
        badge: prod.badge ?? null,
        badgeMode: prod.badgeMode === 'manual' ? 'MANUAL' : prod.badgeMode === 'none' ? 'NONE' : 'AUTO',
        rating: 0,
        reviewCount: 0,
        salesCount: 0,
      },
      update: {
        name: prod.title,
        description: prod.description,
        price: prod.basePrice * SEED_PRICE_TO_BDT,
        compareAtPrice: prod.compareAtPrice == null ? null : prod.compareAtPrice * SEED_PRICE_TO_BDT,
        costPerItem: prod.costPerItem * SEED_PRICE_TO_BDT,
        categoryId: prod.categoryId,
        stock: normalizedStock,
        dimensions: prod.dimensions,
        specifications: prod.specs as unknown as Prisma.InputJsonValue,
        badge: prod.badge ?? null,
        badgeMode: prod.badgeMode === 'manual' ? 'MANUAL' : prod.badgeMode === 'none' ? 'NONE' : 'AUTO',
      },
    });

    await prisma.productMedia.deleteMany({ where: { productId: product.id } });
    const mediaByUrl = new Map<string, string>();
    for (let sortOrder = 0; sortOrder < imageUrls.length; sortOrder += 1) {
      const url = imageUrls[sortOrder];
      const media = await prisma.productMedia.create({
        data: {
          productId: product.id,
          url,
          displayName: imageNames[url] || url.split('/').pop() || `Product image ${sortOrder + 1}`,
          mediaType: 'IMAGE',
          sortOrder,
        },
      });
      mediaByUrl.set(url, media.id);
    }
    const variantIds = (prod.variants ?? []).map((variant) => variant.id);
    await prisma.productVariant.deleteMany({
      where: { productId: product.id, ...(variantIds.length ? { id: { notIn: variantIds } } : {}) },
    });
    for (let sortOrder = 0; sortOrder < (prod.variants ?? []).length; sortOrder += 1) {
      const variant = prod.variants[sortOrder];
      await prisma.productVariant.upsert({
        where: { id: variant.id },
        create: {
          id: variant.id,
          productId: product.id,
          name: variant.name,
          colorOption: variant.colorOption,
          plugOption: variant.plugOption,
          sku: variant.sku,
          price: variant.price * SEED_PRICE_TO_BDT,
          stock: variant.stock,
          mediaId: variantImageUrl(variant.imageUrl) ? mediaByUrl.get(variantImageUrl(variant.imageUrl)!) ?? null : null,
          sortOrder,
        },
        update: {
          productId: product.id,
          name: variant.name,
          colorOption: variant.colorOption,
          plugOption: variant.plugOption,
          sku: variant.sku,
          price: variant.price * SEED_PRICE_TO_BDT,
          stock: variant.stock,
          mediaId: variantImageUrl(variant.imageUrl) ? mediaByUrl.get(variantImageUrl(variant.imageUrl)!) ?? null : null,
          sortOrder,
        },
      });
    }
    await prisma.productTag.deleteMany({ where: { productId: product.id } });
    for (const name of prod.tags ?? []) {
      const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 68) || 'tag'}-${crypto.createHash('sha256').update(name.toLowerCase()).digest('hex').slice(0, 8)}`;
      const tag = await prisma.tag.upsert({
        where: { slug },
        create: { name: name.slice(0, 60), slug, isSystem: ['trending', 'viral', 'limited run', 'giftable', 'rgb', 'wireless'].includes(name.toLowerCase()) },
        update: { name: name.slice(0, 60) },
      });
      await prisma.productTag.create({ data: { productId: product.id, tagId: tag.id } });
    }
  }
  console.log(`Upserted ${SEED_PRODUCTS.length} products.`);

  for (const coupon of SEED_COUPONS) {
    await prisma.coupon.upsert({
      where: { code: coupon.code },
      create: {
        id: coupon.id,
        code: coupon.code,
        discountType: coupon.type,
        discountValue: coupon.type === 'FIXED' ? coupon.value * SEED_PRICE_TO_BDT : coupon.value,
        minimumOrderValue: coupon.minOrderValue * SEED_PRICE_TO_BDT,
        maximumDiscount: coupon.type === 'PERCENT' ? 1500 : null,
        usageLimit: coupon.usageLimit,
        usageCount: 0,
        expiryDate: coupon.expiresAt ? new Date(coupon.expiresAt) : null,
        active: coupon.active,
      },
      update: {
        active: coupon.active,
      },
    });
  }
  console.log(`Upserted ${SEED_COUPONS.length} coupons.`);

  for (const rev of SEED_REVIEWS) {
    const review = await prisma.review.upsert({
      where: { id: rev.id },
      create: {
        id: rev.id,
        productId: rev.productId,
        userId: null,
        authorName: rev.authorName,
        rating: rev.rating,
        comment: rev.comment,
        featuredOnHome: false,
        verifiedPurchase: false,
        // Prototype testimonials are not real verified purchases; keep them private for admin review.
        status: 'PENDING',
      },
      update: {
        authorName: rev.authorName,
        rating: rev.rating,
        comment: rev.comment,
      },
    });
    await prisma.reviewMedia.deleteMany({ where: { reviewId: review.id } });
    for (let sortOrder = 0; sortOrder < (rev.media ?? []).length; sortOrder += 1) {
      const media = rev.media![sortOrder];
      await prisma.reviewMedia.create({
        data: {
          reviewId: review.id,
          type: media.type === 'video' ? 'VIDEO' : 'IMAGE',
          url: media.url.replace(/^\/src\/assets\/images\//, '/products/'),
          sortOrder,
        },
      });
    }
  }
  console.log(`Upserted ${SEED_REVIEWS.length} reviews.`);

  await prisma.storeSetting.upsert({
    where: { key: 'store_settings' },
    create: {
      key: 'store_settings',
      value: INITIAL_STORE_SETTINGS as unknown as Prisma.InputJsonValue,
    },
    update: {},
  });
  console.log('Store settings ensured in MySQL.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });
