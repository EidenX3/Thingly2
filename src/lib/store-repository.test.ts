import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { PrismaClient } from '@prisma/client';
import { createSessionToken, verifySessionToken } from '../../server/auth.ts';
import {
  deleteLocalProductMediaFile,
  getMediaStorageProvider,
  renameLocalProductMediaFile,
  uploadMediaAsset,
} from '../../server/media-storage.ts';
import { AppError, StoreRepository } from '../../server/store-repository.ts';
import { INITIAL_STORE_SETTINGS } from './seed-data.ts';
import type { CheckoutPayload } from './types.ts';

interface InMemoryTables {
  users: Record<string, any>[];
  adminPermissions: Record<string, any>[];
  addresses: Record<string, any>[];
  categories: Record<string, any>[];
  products: Record<string, any>[];
  orders: Record<string, any>[];
  orderItems: Record<string, any>[];
  payments: Record<string, any>[];
  coupons: Record<string, any>[];
  reviews: Record<string, any>[];
  storeSettings: Record<string, any>[];
}

function createDecimalLike(value: number) {
  return value;
}

function matchesWhere(row: Record<string, any>, where?: Record<string, any>): boolean {
  if (!where) return true;
  for (const [k, cond] of Object.entries(where)) {
    if (k === 'OR' && Array.isArray(cond)) {
      if (!cond.some((sub) => matchesWhere(row, sub))) return false;
      continue;
    }
    const val = row[k];
    if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date)) {
      if ('in' in cond && Array.isArray(cond.in)) {
        if (!cond.in.includes(val)) return false;
      }
      if ('not' in cond) {
        if (cond.not === null ? val === null : val === cond.not) return false;
      }
      if ('lt' in cond) {
        if (!(Number(val) < Number(cond.lt))) return false;
      }
      continue;
    }
    if (val !== cond) return false;
  }
  return true;
}

function createPrismaHarness(seedTables?: Partial<InMemoryTables>) {
  let idSeq = 100;
  const nextId = (prefix: string) => `${prefix}-${++idSeq}`;

  const tables: InMemoryTables = {
    users: seedTables?.users ? structuredClone(seedTables.users) : [],
    adminPermissions: seedTables?.adminPermissions ? structuredClone(seedTables.adminPermissions) : [],
    addresses: seedTables?.addresses ? structuredClone(seedTables.addresses) : [],
    categories: seedTables?.categories ? structuredClone(seedTables.categories) : [],
    products: seedTables?.products ? structuredClone(seedTables.products) : [],
    orders: seedTables?.orders ? structuredClone(seedTables.orders) : [],
    orderItems: seedTables?.orderItems ? structuredClone(seedTables.orderItems) : [],
    payments: seedTables?.payments ? structuredClone(seedTables.payments) : [],
    coupons: seedTables?.coupons ? structuredClone(seedTables.coupons) : [],
    reviews: seedTables?.reviews ? structuredClone(seedTables.reviews) : [],
    storeSettings: seedTables?.storeSettings
      ? structuredClone(seedTables.storeSettings)
      : [
          {
            id: 'set-1',
            key: 'store_settings',
            value: structuredClone(INITIAL_STORE_SETTINGS),
            updatedAt: new Date(),
          },
        ],
  };

  // Serialize transactions to emulate MySQL InnoDB row-level locks (`SELECT ... FOR UPDATE`)
  let txQueue = Promise.resolve();

  const attachOrderRelations = (orderRow: any, include?: any) => {
    if (!orderRow) return null;
    const copy = { ...orderRow };
    if (include?.items) {
      copy.items = tables.orderItems.filter((it) => it.orderId === orderRow.id).map((it) => ({ ...it }));
    }
    if (include?.payments) {
      copy.payments = tables.payments
        .filter((p) => p.orderId === orderRow.id)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .map((p) => ({ ...p }));
    }
    return copy;
  };

  const attachUserRelations = (userRow: any, include?: any) => {
    if (!userRow) return null;
    const copy = { ...userRow };
    if (include?.adminPermissions) {
      copy.adminPermissions = tables.adminPermissions
        .filter((p) => p.userId === userRow.id)
        .map((p) => ({ ...p }));
    }
    return copy;
  };

  const client: Record<string, any> = {
    $queryRawUnsafe: async () => [],
    $transaction: async <T>(fn: (tx: PrismaClient) => Promise<T>): Promise<T> => {
      let release!: () => void;
      const prev = txQueue;
      txQueue = new Promise<void>((resolve) => {
        release = resolve;
      });
      await prev;
      try {
        // Yield once so overlapping async checkouts interleave around transaction entry
        await Promise.resolve();
        return await fn(client as unknown as PrismaClient);
      } finally {
        release();
      }
    },
    user: {
      findUnique: async ({ where, include }: any) => {
        const match = tables.users.find((u) => matchesWhere(u, where));
        return attachUserRelations(match, include);
      },
      findMany: async ({ where }: any = {}) =>
        tables.users.filter((u) => matchesWhere(u, where)).map((u) => ({ ...u })),
      count: async ({ where }: any = {}) =>
        tables.users.filter((u) => matchesWhere(u, where)).length,
      create: async ({ data, include }: any) => {
        const now = new Date();
        const row = {
          id: data.id || nextId('usr'),
          email: data.email,
          fullName: data.fullName,
          phone: data.phone ?? null,
          passwordHash: data.passwordHash ?? null,
          photoURL: data.photoURL ?? null,
          role: data.role || 'CUSTOMER',
          accountStatus: data.accountStatus || 'ACTIVE',
          createdAt: now,
          updatedAt: now,
        };
        tables.users.push(row);
        return attachUserRelations(row, include);
      },
      update: async ({ where, data, include }: any) => {
        const row = tables.users.find((u) => matchesWhere(u, where));
        if (!row) throw Object.assign(new Error('Not found'), { code: 'P2025' });
        Object.assign(row, {
          ...(data.email !== undefined ? { email: data.email } : {}),
          ...(data.fullName !== undefined ? { fullName: data.fullName } : {}),
          ...(data.phone !== undefined ? { phone: data.phone } : {}),
          ...(data.passwordHash !== undefined ? { passwordHash: data.passwordHash } : {}),
          ...(data.photoURL !== undefined ? { photoURL: data.photoURL } : {}),
          ...(data.role !== undefined ? { role: data.role } : {}),
          ...(data.accountStatus !== undefined ? { accountStatus: data.accountStatus } : {}),
          updatedAt: new Date(),
        });
        return attachUserRelations(row, include);
      },
    },
    adminPermission: {
      upsert: async ({ where, create }: any) => {
        const userId = where?.userId_permission?.userId ?? create.userId;
        const permission = where?.userId_permission?.permission ?? create.permission;
        const existing = tables.adminPermissions.find(
          (p) => p.userId === userId && p.permission === permission,
        );
        if (existing) return { ...existing };
        const row = { id: nextId('perm'), userId, permission, createdAt: new Date() };
        tables.adminPermissions.push(row);
        return { ...row };
      },
    },
    address: {
      findMany: async ({ where }: any = {}) =>
        tables.addresses.filter((a) => matchesWhere(a, where)).map((a) => ({ ...a })),
      count: async ({ where }: any = {}) =>
        tables.addresses.filter((a) => matchesWhere(a, where)).length,
      create: async ({ data }: any) => {
        const now = new Date();
        const row = { id: nextId('addr'), ...data, createdAt: now, updatedAt: now };
        tables.addresses.push(row);
        return { ...row };
      },
      deleteMany: async ({ where }: any = {}) => {
        const before = tables.addresses.length;
        tables.addresses = tables.addresses.filter((a) => !matchesWhere(a, where));
        return { count: before - tables.addresses.length };
      },
    },
    category: {
      findMany: async ({ where }: any = {}) =>
        tables.categories.filter((c) => matchesWhere(c, where)).map((c) => ({ ...c })),
      findUnique: async ({ where }: any) => {
        const match = tables.categories.find((c) => matchesWhere(c, where));
        return match ? { ...match } : null;
      },
      aggregate: async () => ({
        _max: {
          sortOrder: tables.categories.reduce((m, c) => Math.max(m, c.sortOrder || 0), 0),
        },
      }),
      create: async ({ data }: any) => {
        const now = new Date();
        const row = { id: nextId('cat'), ...data, createdAt: now, updatedAt: now };
        tables.categories.push(row);
        return { ...row };
      },
      update: async ({ where, data }: any) => {
        const row = tables.categories.find((c) => matchesWhere(c, where));
        if (!row) throw Object.assign(new Error('Not found'), { code: 'P2025' });
        Object.assign(row, data, { updatedAt: new Date() });
        return { ...row };
      },
      deleteMany: async ({ where }: any) => {
        const before = tables.categories.length;
        tables.categories = tables.categories.filter((c) => !matchesWhere(c, where));
        return { count: before - tables.categories.length };
      },
    },
    product: {
      findMany: async ({ where }: any = {}) =>
        tables.products.filter((p) => matchesWhere(p, where)).map((p) => ({ ...p })),
      findUnique: async ({ where }: any) => {
        const match = tables.products.find((p) => matchesWhere(p, where));
        return match ? { ...match } : null;
      },
      count: async ({ where }: any = {}) =>
        tables.products.filter((p) => matchesWhere(p, where)).length,
      create: async ({ data }: any) => {
        const now = new Date();
        const row = { id: nextId('prod'), ...data, createdAt: now, updatedAt: now };
        tables.products.push(row);
        return { ...row };
      },
      update: async ({ where, data }: any) => {
        const row = tables.products.find((p) => matchesWhere(p, where));
        if (!row) throw Object.assign(new Error('Not found'), { code: 'P2025' });
        Object.assign(row, data, { updatedAt: new Date() });
        return { ...row };
      },
      delete: async ({ where }: any) => {
        const idx = tables.products.findIndex((p) => matchesWhere(p, where));
        if (idx === -1) throw Object.assign(new Error('Not found'), { code: 'P2025' });
        const [removed] = tables.products.splice(idx, 1);
        return removed;
      },
      deleteMany: async ({ where }: any) => {
        const before = tables.products.length;
        tables.products = tables.products.filter((p) => !matchesWhere(p, where));
        return { count: before - tables.products.length };
      },
    },
    order: {
      findUnique: async ({ where, include }: any) => {
        const match = tables.orders.find((o) => matchesWhere(o, where));
        return attachOrderRelations(match, include);
      },
      findFirst: async ({ where, include }: any) => {
        const match = tables.orders.find((o) => matchesWhere(o, where));
        return attachOrderRelations(match, include);
      },
      findMany: async ({ where, include }: any = {}) =>
        tables.orders
          .filter((o) => matchesWhere(o, where))
          .map((o) => attachOrderRelations(o, include)),
      create: async ({ data, include }: any) => {
        const now = new Date();
        const orderId = nextId('ord');
        const { items, payments, ...scalars } = data;
        const row = {
          id: orderId,
          ...scalars,
          trackingCarrier: null,
          trackingNumber: null,
          createdAt: now,
          updatedAt: now,
        };
        tables.orders.push(row);
        if (items?.create) {
          for (const it of items.create) {
            tables.orderItems.push({ id: nextId('oi'), orderId, ...it });
          }
        }
        if (payments?.create) {
          tables.payments.push({
            id: nextId('pay'),
            orderId,
            verifiedBy: null,
            verifiedAt: null,
            notes: null,
            createdAt: now,
            updatedAt: now,
            ...payments.create,
          });
        }
        return attachOrderRelations(row, include);
      },
      update: async ({ where, data, include }: any) => {
        const row = tables.orders.find((o) => matchesWhere(o, where));
        if (!row) throw Object.assign(new Error('Not found'), { code: 'P2025' });
        Object.assign(row, data, { updatedAt: new Date() });
        return attachOrderRelations(row, include);
      },
    },
    payment: {
      findFirst: async ({ where }: any) =>
        tables.payments.find((p) => matchesWhere(p, where)) ?? null,
      update: async ({ where, data }: any) => {
        const row = tables.payments.find((p) => matchesWhere(p, where));
        if (!row) throw Object.assign(new Error('Not found'), { code: 'P2025' });
        Object.assign(row, data, { updatedAt: new Date() });
        return { ...row };
      },
    },
    coupon: {
      findUnique: async ({ where }: any) =>
        tables.coupons.find((c) => matchesWhere(c, where)) ?? null,
      findMany: async () => tables.coupons.map((c) => ({ ...c })),
      create: async ({ data }: any) => {
        const now = new Date();
        const row = { id: nextId('cpn'), ...data, createdAt: now, updatedAt: now };
        tables.coupons.push(row);
        return { ...row };
      },
      update: async ({ where, data }: any) => {
        const row = tables.coupons.find((c) => matchesWhere(c, where));
        if (!row) throw Object.assign(new Error('Not found'), { code: 'P2025' });
        Object.assign(row, data, { updatedAt: new Date() });
        return { ...row };
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const row of tables.coupons) {
          if (matchesWhere(row, where)) {
            if (data.usageCount?.increment) {
              row.usageCount += data.usageCount.increment;
            }
            count += 1;
          }
        }
        return { count };
      },
      deleteMany: async ({ where }: any) => {
        const before = tables.coupons.length;
        tables.coupons = tables.coupons.filter((c) => !matchesWhere(c, where));
        return { count: before - tables.coupons.length };
      },
    },
    review: {
      findMany: async ({ where }: any = {}) =>
        tables.reviews.filter((r) => matchesWhere(r, where)).map((r) => ({ ...r })),
      findUnique: async ({ where }: any) =>
        tables.reviews.find((r) => matchesWhere(r, where)) ?? null,
      create: async ({ data }: any) => {
        const now = new Date();
        const row = { id: nextId('rev'), ...data, createdAt: now, updatedAt: now };
        tables.reviews.push(row);
        return { ...row };
      },
      update: async ({ where, data }: any) => {
        const row = tables.reviews.find((r) => matchesWhere(r, where));
        if (!row) throw Object.assign(new Error('Not found'), { code: 'P2025' });
        Object.assign(row, data, { updatedAt: new Date() });
        return { ...row };
      },
      delete: async ({ where }: any) => {
        const idx = tables.reviews.findIndex((r) => matchesWhere(r, where));
        if (idx === -1) throw Object.assign(new Error('Not found'), { code: 'P2025' });
        const [removed] = tables.reviews.splice(idx, 1);
        return removed;
      },
    },
    storeSetting: {
      findUnique: async ({ where }: any) =>
        tables.storeSettings.find((s) => matchesWhere(s, where)) ?? null,
      upsert: async ({ where, create, update }: any) => {
        const existing = tables.storeSettings.find((s) => matchesWhere(s, where));
        if (existing) {
          Object.assign(existing, update, { updatedAt: new Date() });
          return { ...existing };
        }
        const row = { id: nextId('set'), ...create, updatedAt: new Date() };
        tables.storeSettings.push(row);
        return { ...row };
      },
    },
  };

  return { prisma: client as unknown as PrismaClient, tables };
}

function makeSampleTables(): Partial<InMemoryTables> {
  const now = new Date('2026-12-10T10:00:00Z');
  return {
    categories: [
      {
        id: 'cat-lamps',
        name: 'Mood Lamps',
        slug: 'mood-lamps',
        description: 'Warm ambient lighting objects',
        image: '/src/assets/images/product_sunset_lamp_1797063300076.jpg',
        seoDescription: null,
        featured: true,
        sortOrder: 1,
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      },
    ],
    products: [
      {
        id: 'prod-1',
        name: 'Galaxy Sunset Projector',
        slug: 'galaxy-sunset-projector',
        description: 'Glass crystal projection lamp.',
        shortDescription: 'Glass crystal projection lamp.',
        price: createDecimalLike(1200),
        compareAtPrice: createDecimalLike(1500),
        costPerItem: createDecimalLike(650),
        categoryId: 'cat-lamps',
        images: ['https://cdn.example.com/galaxy-rgb.jpg', 'https://cdn.example.com/galaxy-warm.jpg'],
        imageMetadata: { imageNames: { 'https://cdn.example.com/galaxy-warm.jpg': 'Warm Amber' } },
        stock: 3,
        sku: 'TH-GAL-01',
        status: 'ACTIVE',
        featured: true,
        specifications: {
          specs: ['USB-C 5V', 'Crystal lens'],
          dimensions: '14cm x 11cm',
          tags: ['RGB', 'Giftable'],
          variants: [
            {
              id: 'var-rgb',
              name: 'RGB + App Control',
              colorOption: 'RGB',
              plugOption: 'USB-C',
              sku: 'TH-GAL-RGB',
              price: 1200,
              stock: 3,
              imageUrl: 'https://cdn.example.com/galaxy-rgb.jpg',
            },
            {
              id: 'var-warm',
              name: 'Warm Sunset Only',
              colorOption: 'Warm Sunset',
              plugOption: 'USB-C',
              sku: 'TH-GAL-WARM',
              price: 1000,
              stock: 2,
              imageUrl: 'https://cdn.example.com/galaxy-warm.jpg',
            },
          ],
          badge: 'Trending',
          badgeMode: 'auto',
        },
        rating: 5,
        reviewCount: 0,
        salesCount: 190,
        createdAt: now,
        updatedAt: now,
      },
    ],
    coupons: [
      {
        id: 'cpn-1',
        code: 'THINGLY10',
        discountType: 'PERCENT',
        discountValue: createDecimalLike(10),
        minimumOrderValue: createDecimalLike(500),
        maximumDiscount: createDecimalLike(150),
        usageLimit: 5,
        usageCount: 0,
        expiryDate: new Date('2028-12-31T00:00:00Z'),
        active: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
}

function buildCheckoutPayload(overrides: Partial<CheckoutPayload> = {}): CheckoutPayload {
  return {
    customerEmail: 'buyer@example.com',
    customerName: 'Nadia Rahman',
    shippingAddress: {
      fullName: 'Nadia Rahman',
      phone: '01711000148',
      line1: 'House 14, Road 5, Dhanmondi',
      city: 'Dhaka',
      state: 'Dhaka',
      postalCode: '1205',
      country: 'Bangladesh',
    },
    shippingMethod: 'STANDARD',
    paymentMethod: 'ONLINE',
    bkashNumber: '01711000148',
    bkashTransactionId: 'TRX889911',
    items: [{ productId: 'prod-1', variantId: 'var-rgb', quantity: 2 }],
    ...overrides,
  };
}

test('Native password auth registers CUSTOMER, checks passwords, blocks SUSPENDED users, and enforces one-time Admin bootstrap', async () => {
  const { prisma, tables } = createPrismaHarness(makeSampleTables());
  const repo = new StoreRepository(prisma);

  const created = await repo.registerUser({
    email: 'Buyer@Example.com',
    password: 'Password123!',
    fullName: 'Nadia Rahman',
  });

  assert.equal(created.role, 'CUSTOMER');
  assert.equal(created.email, 'buyer@example.com');
  assert.equal(created.accountStatus, 'ACTIVE');

  // Duplicate email fails with 409
  await assert.rejects(
    () =>
      repo.registerUser({
        email: 'buyer@example.com',
        password: 'AnotherPassword1!',
        fullName: 'Nadia Duplicate',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 409,
  );

  // Wrong password fails with 401; valid password succeeds
  await assert.rejects(
    () => repo.authenticateUser({ email: 'buyer@example.com', password: 'WrongPassword!' }),
    (err: unknown) => err instanceof AppError && err.statusCode === 401,
  );
  const signedIn = await repo.authenticateUser({
    email: 'buyer@example.com',
    password: 'Password123!',
  });
  assert.equal(signedIn.uid, created.uid);

  // Session token round-trip & tamper rejection
  const token = createSessionToken({ uid: signedIn.uid, role: signedIn.role });
  const verified = verifySessionToken(token);
  assert.equal(verified?.sub, signedIn.uid);
  assert.equal(verified?.role, 'CUSTOMER');
  assert.equal(verifySessionToken(`${token}tampered`), null);

  // Password change requires current password and updates hash
  await assert.rejects(
    () =>
      repo.changeUserPassword(created.uid, {
        currentPassword: 'BadCurrentPassword',
        newPassword: 'UpdatedPassword1!',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 401,
  );
  await repo.changeUserPassword(created.uid, {
    currentPassword: 'Password123!',
    newPassword: 'UpdatedPassword1!',
  });
  const afterPwChange = await repo.authenticateUser({
    email: 'buyer@example.com',
    password: 'UpdatedPassword1!',
  });
  assert.equal(afterPwChange.uid, created.uid);

  // Suspend user in MySQL and confirm login rejects with 403
  tables.users[0].accountStatus = 'SUSPENDED';
  await assert.rejects(
    () =>
      repo.authenticateUser({
        email: 'buyer@example.com',
        password: 'UpdatedPassword1!',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 403,
  );

  // First-run initial admin claim works once, then locks permanently
  assert.equal(await repo.hasAnyAdminUser(), false);
  const firstAdmin = await repo.claimInitialAdmin({
    email: 'owner@thingly.store',
    password: 'StrongAdminPassword1!',
    fullName: 'Thingly Owner',
  });
  assert.equal(firstAdmin.role, 'ADMIN');
  assert.ok((firstAdmin.permissions?.length ?? 0) > 0);
  assert.equal(await repo.hasAnyAdminUser(), true);

  await assert.rejects(
    () =>
      repo.claimInitialAdmin({
        email: 'attacker@example.com',
        password: 'StrongAdminPassword2!',
        fullName: 'Unauthorized Claim',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 403,
  );
});

test('Server-side checkout pricing ignores tampered client prices, caps coupons, creates Payment, and supports idempotency + concurrency', async () => {
  const { prisma, tables } = createPrismaHarness(makeSampleTables());
  const repo = new StoreRepository(prisma);

  const user = await repo.registerUser({
    email: 'buyer@example.com',
    password: 'Password123!',
    fullName: 'Nadia Rahman',
  });

  // First checkout for 2 x RGB variant (price 1200 -> subtotal 2400, THINGLY10 capped at 150)
  const payload = buildCheckoutPayload({
    couponCode: 'THINGLY10',
    idempotencyKey: 'idem-order-1',
  });

  const first = await repo.createOrderCheckout({ payload, authUser: user });
  assert.equal(first.idempotentReplay, false);
  assert.equal(first.order.subtotal, 2400);
  assert.equal(first.order.discountAmount, 150);
  assert.equal(first.order.paymentMethod, 'ONLINE');
  assert.equal(first.order.paymentStatus, 'PENDING_VERIFICATION');
  assert.equal(tables.payments.length, 1);
  assert.equal(tables.payments[0].transactionId, 'TRX889911');
  assert.equal(tables.coupons[0].usageCount, 1);

  // Stock updated: var-rgb had 3 -> now 1, var-warm still 2 -> total stock 3
  const prodAfter = tables.products[0];
  assert.equal(prodAfter.stock, 3);
  assert.equal(prodAfter.specifications.variants[0].stock, 1);

  // Idempotent retry returns same order without double-charging stock or coupon
  const replay = await repo.createOrderCheckout({ payload, authUser: user });
  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.order.id, first.order.id);
  assert.equal(tables.orders.length, 1);
  assert.equal(tables.coupons[0].usageCount, 1);

  // Duplicate bKash transaction ID on another order must fail with 409 Conflict
  await assert.rejects(
    () =>
      repo.createOrderCheckout({
        payload: buildCheckoutPayload({
          idempotencyKey: 'idem-dup-trx',
          bkashTransactionId: 'TRX889911',
          items: [{ productId: 'prod-1', variantId: 'var-rgb', quantity: 1 }],
        }),
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 409,
  );

  // Concurrent checkouts competing for the remaining 1 unit of var-rgb: only 1 succeeds!
  const [resA, resB] = await Promise.allSettled([
    repo.createOrderCheckout({
      payload: buildCheckoutPayload({
        idempotencyKey: 'idem-race-a',
        paymentMethod: 'COD',
        bkashNumber: undefined,
        bkashTransactionId: undefined,
        items: [{ productId: 'prod-1', variantId: 'var-rgb', quantity: 1 }],
      }),
    }),
    repo.createOrderCheckout({
      payload: buildCheckoutPayload({
        idempotencyKey: 'idem-race-b',
        paymentMethod: 'COD',
        bkashNumber: undefined,
        bkashTransactionId: undefined,
        items: [{ productId: 'prod-1', variantId: 'var-rgb', quantity: 1 }],
      }),
    }),
  ]);

  const fulfilled = [resA, resB].filter((r) => r.status === 'fulfilled');
  const rejected = [resA, resB].filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal((rejected[0] as PromiseRejectedResult).reason instanceof AppError, true);
  assert.equal(((rejected[0] as PromiseRejectedResult).reason as AppError).statusCode, 409);

  // Re-instantiate StoreRepository with same DB state (simulating server restart)
  const freshRepo = new StoreRepository(prisma);
  const tracked = await freshRepo.trackOrdersByPhone({ phone: '+880 1711-000148', otp: '111' });
  assert.equal(tracked.length, 2);
});

test('Payment verification, COD delivery auto-paid, and IDOR / verified-buyer protection work strictly', async () => {
  const { prisma, tables } = createPrismaHarness(makeSampleTables());
  const repo = new StoreRepository(prisma);

  const buyer = await repo.registerUser({
    email: 'buyer@example.com',
    password: 'Password123!',
    fullName: 'Buyer One',
  });
  const stranger = await repo.registerUser({
    email: 'stranger@example.com',
    password: 'Password123!',
    fullName: 'Stranger User',
  });
  const admin = await repo.registerUser({
    email: 'admin@thingly.store',
    password: 'Password123!',
    fullName: 'Admin User',
  });
  tables.users.find((u) => u.id === admin.uid)!.role = 'ADMIN';

  const onlineRes = await repo.createOrderCheckout({
    payload: buildCheckoutPayload({
      idempotencyKey: 'idem-verify-1',
      items: [{ productId: 'prod-1', variantId: 'var-warm', quantity: 1 }],
    }),
    authUser: buyer,
  });

  // Admin approves bKash payment -> Payment & Order become PAID with verifiedBy/verifiedAt recorded
  const verifiedOrder = await repo.verifyOrRejectPayment({
    orderId: onlineRes.order.id,
    adminUserId: admin.uid,
    decision: 'PAID',
    notes: 'Confirmed in bKash merchant log',
  });
  assert.equal(verifiedOrder.paymentStatus, 'PAID');
  assert.equal(verifiedOrder.paymentVerifiedBy, admin.uid);
  assert.ok(verifiedOrder.paymentVerifiedAt);

  // COD order starts UNPAID and moves to PAID upon DELIVERED
  const codRes = await repo.createOrderCheckout({
    payload: buildCheckoutPayload({
      idempotencyKey: 'idem-cod-1',
      paymentMethod: 'COD',
      bkashNumber: undefined,
      bkashTransactionId: undefined,
      items: [{ productId: 'prod-1', variantId: 'var-warm', quantity: 1 }],
    }),
    authUser: buyer,
  });
  assert.equal(codRes.order.paymentStatus, 'UNPAID');
  const delivered = await repo.updateAdminOrder(codRes.order.id, admin.uid, {
    fulfillmentStatus: 'DELIVERED',
  });
  assert.equal(delivered.fulfillmentStatus, 'DELIVERED');
  assert.equal(delivered.paymentStatus, 'PAID');

  // Stranger cannot read buyer's order (IDOR 403)
  await assert.rejects(
    () =>
      repo.lookupOrderForViewer({
        orderNumber: onlineRes.order.orderNumber,
        authUser: stranger,
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 403,
  );

  // Guest without OTP cannot look up order (401), wrong OTP fails (401)
  await assert.rejects(
    () => repo.lookupOrderForViewer({ orderNumber: onlineRes.order.orderNumber }),
    (err: unknown) => err instanceof AppError && err.statusCode === 401,
  );
  await assert.rejects(
    () => repo.trackOrdersByPhone({ phone: '01711000148', otp: '999' }),
    (err: unknown) => err instanceof AppError && err.statusCode === 401,
  );

  // Stranger cannot post verified-buyer review (403); buyer can
  await assert.rejects(
    () =>
      repo.createCustomerReview(stranger, {
        productId: 'prod-1',
        rating: 5,
        comment: 'Fake unverified review attempt',
      }),
    (err: unknown) => err instanceof AppError && err.statusCode === 403,
  );
  const buyerReview = await repo.createCustomerReview(buyer, {
    productId: 'prod-1',
    rating: 4,
    comment: 'Super cozy glow in Dhaka apartment!',
    media: [
      { type: 'image', url: 'https://cdn.example.com/setup-photo.jpg' },
      { type: 'video', url: '/uploads/reviews/setup.mp4' },
    ],
  });
  assert.equal(buyerReview.verifiedPurchase, true);
  assert.equal(buyerReview.media?.length, 2);

  // Address scoping: stranger cannot delete buyer's saved address
  const savedAddrs = await repo.createAccountAddress(buyer.uid, {
    label: 'Home',
    fullName: 'Buyer One',
    phone: '01711000148',
    line1: 'Road 5 Dhanmondi',
    city: 'Dhaka',
    state: 'Dhaka',
    postalCode: '1205',
  });
  assert.equal(savedAddrs.length, 1);
  await assert.rejects(
    () => repo.deleteAccountAddress(stranger.uid, savedAddrs[0].id),
    (err: unknown) => err instanceof AppError && err.statusCode === 404,
  );
});

test('Hostinger local disk media upload validates magic bytes, rejects path traversal, and syncs renamed URLs in MySQL', async () => {
  const prevUploadDir = process.env.UPLOAD_DIR;
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'thingly-uploads-'));
  process.env.UPLOAD_DIR = tempRoot;

  try {
    assert.equal(getMediaStorageProvider(), 'hostinger-disk');

    // Minimal valid 1x1 transparent PNG
    const validPngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const validDataUrl = `data:image/png;base64,${validPngBase64}`;

    // Reject spoofed image bytes
    const spoofedDataUrl = `data:image/png;base64,${Buffer.from('not-a-real-png-at-all').toString('base64')}`;
    await assert.rejects(() =>
      uploadMediaAsset({
        dataUrl: spoofedDataUrl,
        folder: 'products',
        desiredName: 'bad-file',
        allowedKind: 'image',
      }),
    );

    const uploaded = await uploadMediaAsset({
      dataUrl: validDataUrl,
      folder: 'products',
      desiredName: 'Sunset Lamp Front',
      allowedKind: 'image',
    });

    assert.match(uploaded.url, /^\/uploads\/products\/sunset-lamp-front-[0-9a-f]+\.png$/);
    const initialDiskPath = path.join(tempRoot, 'products', uploaded.fileName);
    assert.equal(fs.existsSync(initialDiskPath), true);

    // Reject path traversal
    await assert.rejects(() =>
      renameLocalProductMediaFile('/uploads/products/../../etc/passwd', 'hack'),
    );

    // Seed repository with uploaded image on both product gallery & variant, then rename on disk + DB
    const { prisma, tables } = createPrismaHarness(makeSampleTables());
    const repo = new StoreRepository(prisma);
    tables.products[0].images = [uploaded.url];
    tables.products[0].specifications.variants[0].imageUrl = uploaded.url;

    const diskRenamed = await renameLocalProductMediaFile(uploaded.url, 'Amber Sunset Lamp');
    assert.notEqual(diskRenamed.newUrl, uploaded.url);
    assert.match(diskRenamed.newUrl, /^\/uploads\/products\/amber-sunset-lamp-[0-9a-f]+\.png$/);

    const dbRenamed = await repo.renameProductMediaLabel({
      currentUrl: diskRenamed.oldUrl,
      newUrl: diskRenamed.newUrl,
      newName: diskRenamed.fileName,
    });
    assert.equal(dbRenamed.newUrl, diskRenamed.newUrl);
    assert.equal(fs.existsSync(initialDiskPath), false);
    assert.equal(fs.existsSync(path.join(tempRoot, 'products', diskRenamed.fileName)), true);

    assert.equal(tables.products[0].images[0], diskRenamed.newUrl);
    assert.equal(tables.products[0].specifications.variants[0].imageUrl, diskRenamed.newUrl);
    assert.equal(tables.products[0].imageMetadata.imageNames[diskRenamed.newUrl], diskRenamed.fileName);

    const deleted = await deleteLocalProductMediaFile(diskRenamed.newUrl);
    assert.equal(deleted, true);
    assert.equal(fs.existsSync(path.join(tempRoot, 'products', diskRenamed.fileName)), false);
  } finally {
    if (prevUploadDir === undefined) {
      delete process.env.UPLOAD_DIR;
    } else {
      process.env.UPLOAD_DIR = prevUploadDir;
    }
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
