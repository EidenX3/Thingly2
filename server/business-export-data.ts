import { Prisma, type PrismaClient } from '@prisma/client';
import type { AnalyticsDateRange } from './business-analytics.ts';
import { recordDatasets, type RecordDataset } from '../src/lib/business-export-options.ts';

export type Cell = string | number | boolean | null;
export type Row = Record<string, Cell>;
export interface Dataset {
  title: string;
  columns: string[];
  description: string;
  batches: () => AsyncIterable<Row[]>;
  chart?: { label: string; value: string; format?: 'money' };
}

interface Source {
  table: string;
  fields: string;
  sensitive?: string;
  permission: string;
  date?: string;
  join?: string;
  key?: string[];
  where?: string;
}
const sources: Record<RecordDataset, Source> = {
  orders: {
    table: 'orders', permission: 'manage_orders', date: 'r.createdAt',
    fields: 'id,orderNumber,userId,subtotal,discount,deliveryCharge,taxAmount,total,refundedAmount,paymentMethod,paymentStatus,orderStatus,couponId,couponCode,trackingCarrier,createdAt,updatedAt',
    sensitive: 'customerName,customerEmail,customerPhone,trackingNumber',
  },
  orderItems: {
    table: 'order_items', permission: 'manage_orders', date: 'parent.createdAt', join: 'JOIN orders parent ON parent.id=r.orderId',
    fields: 'id,orderId,productId,variantId,variantName,productName,productSku,unitPrice,quantity,lineTotal,unitCostSnapshot',
  },
  orderHistory: { table: 'order_status_history', permission: 'manage_orders', date: 'r.createdAt',
    fields: 'id,orderId,previousFulfillmentStatus,nextFulfillmentStatus,previousPaymentStatus,nextPaymentStatus,createdAt' },
  customers: { table: 'users', permission: 'manage_customers', date: 'r.createdAt',
    fields: 'id,accountStatus,createdAt,updatedAt', sensitive: 'fullName,email,phone', where: "r.role='CUSTOMER'" },
  addresses: { table: 'addresses', permission: 'manage_customers', date: 'r.createdAt',
    fields: 'id,userId,city,area,country,isDefault,createdAt,updatedAt', sensitive: 'label,recipientName,phone,addressLine,addressLine2,postalCode' },
  categories: { table: 'categories', permission: 'manage_categories',
    fields: 'id,name,slug,description,createdAt,updatedAt' },
  products: { table: 'products', permission: 'manage_products',
    fields: 'id,categoryId,name,slug,sku,description,shortDescription,price,compareAtPrice,costPerItem,stock,status,featured,dimensions,badge,badgeMode,rating,reviewCount,salesCount,createdAt,updatedAt' },
  productVariants: { table: 'product_variants', permission: 'manage_products',
    fields: 'id,productId,name,colorOption,plugOption,sku,price,stock,costPerItem,mediaId,sortOrder,createdAt,updatedAt' },
  productMedia: { table: 'product_media', permission: 'manage_products',
    fields: 'id,productId,url,displayName,mediaType,sortOrder,createdAt' },
  tags: { table: 'tags', permission: 'manage_products', fields: 'id,name,slug' },
  productTags: { table: 'product_tags', permission: 'manage_products', key: ['productId','tagId'], fields: 'productId,tagId' },
  payments: { table: 'payments', permission: 'verify_payments', date: 'r.createdAt',
    fields: 'id,orderId,method,provider,amount,status,verifiedAt,createdAt,updatedAt' },
  refunds: { table: 'refund_records', permission: 'verify_payments', date: 'r.createdAt',
    fields: 'id,orderId,amount,status,createdAt' },
  expenseCategories: { table: 'expense_categories', permission: 'manage_settings',
    fields: 'id,name,slug,description,isActive,createdAt,updatedAt' },
  expenses: { table: 'business_expenses', permission: 'manage_settings', date: 'r.incurredAt',
    fields: 'id,categoryId,amount,description,vendor,reference,incurredAt,createdAt,updatedAt' },
  inventoryMovements: { table: 'inventory_movements', permission: 'manage_products', date: 'r.createdAt',
    fields: 'id,productId,variantId,type,quantityChange,stockBefore,stockAfter,referenceType,referenceId,createdAt' },
  carts: { table: 'shopping_carts', permission: 'manage_orders', date: 'r.createdAt',
    fields: 'id,userId,status,orderId,createdAt,lastActivityAt,abandonedAt,trafficSource,trafficMedium,trafficCampaign,deviceCategory',
    sensitive: 'customerName,customerEmail,customerPhone' },
  cartItems: { table: 'cart_lines', permission: 'manage_orders', date: 'parent.createdAt', join: 'JOIN shopping_carts parent ON parent.id=r.cartId',
    fields: 'id,cartId,productId,variantId,productName,variantName,productSku,unitPrice,quantity,isActive,firstAddedAt,lastAddedAt,updatedAt' },
  cartActivity: { table: 'cart_activities', permission: 'manage_orders', date: 'r.createdAt',
    fields: 'id,cartId,type,productId,variantId,productName,variantName,productSku,unitPrice,quantity,searchTerm,resultCount,createdAt' },
  marketingAttribution: { table: 'marketing_attributions', permission: 'manage_orders', date: 'parent.createdAt',
    join: 'JOIN orders parent ON parent.id=r.orderId', fields: 'id,orderId,source,medium,campaign,content,landingPage,referrer,capturedAt' },
  delivery: { table: 'orders', permission: 'manage_orders', date: 'r.createdAt',
    join: 'LEFT JOIN courier_reports courier ON courier.orderId=r.id',
    fields: 'id,orderNumber,orderStatus,trackingCarrier,createdAt', sensitive:'trackingNumber',
  },
  returns: { table: 'order_returns', permission: 'manage_orders', date: 'r.requestedAt',
    fields: 'id,orderId,status,reason,refundAmount,requestedAt,resolvedAt,createdAt,updatedAt' },
  returnItems: { table: 'order_return_items', permission: 'manage_orders', date: 'parent.requestedAt',
    join: 'JOIN order_returns parent ON parent.id=r.returnId', key: ['returnId','orderItemId'],
    fields: 'returnId,orderItemId,productId,variantId,quantity,unitPrice,unitCostSnapshot' },
  coupons: { table: 'coupons', permission: 'manage_coupons',
    fields: 'id,code,discountType,discountValue,minimumOrderValue,maximumDiscount,usageLimit,usageCount,expiryDate,active,createdAt,updatedAt' },
  couponRedemptions: { table: 'coupon_redemptions', permission: 'manage_coupons', date: 'r.createdAt',
    fields: 'id,couponId,orderId,code,discount,createdAt' },
  reviews: { table: 'reviews', permission: 'manage_reviews', date: 'r.createdAt',
    fields: 'id,productId,rating,verifiedPurchase,status,createdAt,updatedAt', sensitive: 'authorName,userId' },
  reviewMedia: { table: 'review_media', permission: 'manage_reviews', date: 'parent.createdAt',
    join: 'JOIN reviews parent ON parent.id=r.reviewId', fields: 'id,reviewId,type,url,sortOrder,createdAt' },
};

export function datasetPermission(dataset: RecordDataset) {
  return sources[dataset].permission;
}

export function datasetRecordKeyLength(dataset: RecordDataset) {
  return sources[dataset].key?.length ?? 1;
}

const column = (name: string) => Prisma.raw('r.`' + name + '`');
const redact = (value: string) => value
  .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi, '[redacted private key]')
  .replace(/\b(?:Bearer\s+[\w.=-]{12,}|AIza[\w-]{30,}|sk-(?:proj-)?[\w-]{20,}|eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+)\b/gi, '[redacted credential]')
  .replace(/\b(?:password|api[ _-]?key|access[ _-]?token|private[ _-]?key)\s*[:=]\s*[^\s,;]+/gi, '[redacted credential]');

export function exportCell(value: unknown): Cell {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (Prisma.Decimal.isDecimal(value)) return value.toString();
  if (typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string') return redact(value);
  return null;
}

export function operationalDataset(db: PrismaClient, dataset: RecordDataset, range: AnalyticsDateRange, contact: boolean, ids?: string[]): Dataset {
  const source = sources[dataset];
  const fields = (source.fields + (contact && source.sensitive ? ',' + source.sensitive : '')).split(',');
  const extraAddressFields = dataset === 'orders' ? ['shippingDistrict', 'shippingCity', ...(contact ? ['shippingLine1', 'shippingLine2', 'shippingPostalCode'] : [])] : [];
  const deliveryFields = dataset === 'delivery' ? ['outcome','dispatchedAt','resolvedAt','reason','deliveryCost','returnCost','courierUpdatedAt'] : [];
  const key = source.key ?? ['id'];
  const selection = ids?.length ? Prisma.sql`AND (${Prisma.join(ids.map((id) => {
    const parts = id.split(':');
    if (dataset === 'orders' || dataset === 'delivery') return Prisma.sql`(r.id=${id} OR r.orderNumber=${id})`;
    return Prisma.sql`(${Prisma.join(key.map((field,index) => Prisma.sql`${column(field)}=${parts[index]}`),' AND ')})`;
  }), ' OR ')})` : Prisma.empty;
  const date = source.date ? Prisma.raw(source.date) : null;
  const extraAddressSql = extraAddressFields.map((field) => {
    const property = { shippingDistrict: 'district', shippingCity: 'city', shippingLine1: 'line1', shippingLine2: 'line2', shippingPostalCode: 'postalCode' }[field];
    return Prisma.sql`NULLIF(JSON_UNQUOTE(JSON_EXTRACT(r.shippingAddressSnapshot, ${'$.' + property})), 'null') AS ${Prisma.raw(field)}`;
  });
  const deliverySql = dataset === 'delivery' ? [
    Prisma.sql`COALESCE(courier.outcome, CASE WHEN r.orderStatus IN ('DELIVERED','CANCELLED') THEN r.orderStatus WHEN r.orderStatus='SHIPPED' THEN 'PENDING' ELSE 'NOT_DISPATCHED' END) AS outcome`,
    Prisma.sql`COALESCE(courier.dispatchedAt,(SELECT MIN(h.createdAt) FROM order_status_history h WHERE h.orderId=r.id AND h.nextFulfillmentStatus='SHIPPED')) AS dispatchedAt`,
    Prisma.sql`COALESCE(courier.resolvedAt,(SELECT MIN(h.createdAt) FROM order_status_history h WHERE h.orderId=r.id AND h.nextFulfillmentStatus='DELIVERED')) AS resolvedAt`,
    Prisma.sql`courier.reason`,Prisma.sql`courier.deliveryCost`,Prisma.sql`courier.returnCost`,Prisma.sql`courier.updatedAt AS courierUpdatedAt`,
  ] : [];
  const selectors = [...fields.map((field) => column(field)), ...extraAddressSql, ...deliverySql];
  const period = date ? Prisma.sql`${date}>=${range.start} AND ${date}<${range.endExclusive}` : Prisma.sql`1=1`;
  const timeFilter = dataset === 'customers' ? Prisma.sql`(${period} OR EXISTS (
    SELECT 1 FROM orders customerOrder WHERE customerOrder.userId=r.id AND customerOrder.createdAt>=${range.start} AND customerOrder.createdAt<${range.endExclusive}
  ))` : period;
  return {
    title: recordDatasets[dataset], columns: [...fields, ...extraAddressFields, ...deliveryFields],
    description: dataset === 'customers' ? 'Customers who registered or placed a linked order in the period. Guest customers are represented in order records.'
      : date ? `Selected period uses ${source.date} (${source.date?.startsWith('parent.') ? 'parent record' : 'this record'}). Timestamps are UTC and mutable fields show current values.`
      : 'Current reference data snapshot. A historical catalog or stock snapshot is unavailable.',
    async *batches() {
      let cursor: string[] | undefined;
      for (;;) {
        const after = cursor && (key.length === 1
          ? Prisma.sql`AND ${column(key[0])} > ${cursor[0]}`
          : Prisma.sql`AND (${column(key[0])} > ${cursor[0]} OR (${column(key[0])} = ${cursor[0]} AND ${column(key[1])} > ${cursor[1]}))`);
        const rows: Record<string, unknown>[] = await db.$queryRaw(Prisma.sql`
          SELECT ${Prisma.join(selectors)} FROM ${Prisma.raw(source.table)} r ${Prisma.raw(source.join ?? '')}
          WHERE ${source.where ? Prisma.raw(source.where) : Prisma.sql`1=1`}
          AND ${timeFilter}
          ${selection}
          ${after || Prisma.empty}
          ORDER BY ${Prisma.join(key.map(column))} LIMIT 500
        `);
        if (!rows.length) break;
        cursor = key.map((field) => String(rows.at(-1)![field]));
        yield rows.map((row) => Object.fromEntries(Object.entries(row).map(([field, value]) => [
          field, typeof value === 'string' && ['url','referrer','landingPage'].includes(field)
            ? exportCell(value.split(/[?#]/)[0]) : exportCell(value),
        ])));
        if (rows.length < 500) break;
      }
    },
  };
}
