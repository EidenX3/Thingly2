import 'dotenv/config';
import type { Prisma } from '@prisma/client';
import {
  INITIAL_STORE_SETTINGS,
  SEED_CATEGORIES,
  SEED_COUPONS,
  SEED_PRODUCTS,
  SEED_REVIEWS,
} from '../src/lib/seed-data.ts';
import { disconnectPrisma, getPrisma } from '../server/prisma.ts';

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
        image: cat.coverImage,
        seoDescription: cat.seoDescription,
        featured: cat.featured,
        sortOrder: cat.sortOrder,
        status: 'ACTIVE',
      },
      update: {
        name: cat.name,
        description: cat.description,
        image: cat.coverImage,
        seoDescription: cat.seoDescription,
        featured: cat.featured,
        sortOrder: cat.sortOrder,
      },
    });
  }
  console.log(`Upserted ${SEED_CATEGORIES.length} categories.`);

  for (const prod of SEED_PRODUCTS) {
    await prisma.product.upsert({
      where: { id: prod.id },
      create: {
        id: prod.id,
        name: prod.title,
        slug: prod.slug,
        description: prod.description,
        shortDescription: prod.description.slice(0, 480),
        price: prod.basePrice,
        compareAtPrice: prod.compareAtPrice ?? null,
        costPerItem: prod.costPerItem,
        categoryId: prod.categoryId,
        images: prod.images as unknown as Prisma.InputJsonValue,
        imageMetadata: { imageNames: prod.imageNames ?? {} } as unknown as Prisma.InputJsonValue,
        stock: prod.stock,
        sku: prod.sku,
        status: prod.status === 'draft' ? 'DRAFT' : 'ACTIVE',
        featured: Boolean(prod.badge),
        specifications: {
          specs: prod.specs,
          dimensions: prod.dimensions,
          tags: prod.tags,
          variants: prod.variants,
          badge: prod.badge,
          badgeMode: prod.badgeMode ?? 'auto',
        } as unknown as Prisma.InputJsonValue,
        rating: prod.rating,
        reviewCount: prod.reviewCount,
        salesCount: prod.salesCount,
      },
      update: {
        name: prod.title,
        description: prod.description,
        price: prod.basePrice,
        compareAtPrice: prod.compareAtPrice ?? null,
        costPerItem: prod.costPerItem,
        categoryId: prod.categoryId,
      },
    });
  }
  console.log(`Upserted ${SEED_PRODUCTS.length} products.`);

  for (const coupon of SEED_COUPONS) {
    await prisma.coupon.upsert({
      where: { code: coupon.code },
      create: {
        id: coupon.id,
        code: coupon.code,
        discountType: coupon.type,
        discountValue: coupon.value,
        minimumOrderValue: coupon.minOrderValue,
        usageLimit: coupon.usageLimit,
        usageCount: coupon.usedCount,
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
    await prisma.review.upsert({
      where: { id: rev.id },
      create: {
        id: rev.id,
        productId: rev.productId,
        userId: null,
        authorName: rev.authorName,
        rating: rev.rating,
        comment: rev.comment,
        media: (rev.media ?? []) as unknown as Prisma.InputJsonValue,
        featuredOnHome: Boolean(rev.featuredOnHome),
        verifiedPurchase: rev.verifiedPurchase,
        status:
          rev.status === 'approved'
            ? 'APPROVED'
            : rev.status === 'hidden'
              ? 'HIDDEN'
              : 'PENDING',
      },
      update: {
        authorName: rev.authorName,
        rating: rev.rating,
        comment: rev.comment,
      },
    });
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
