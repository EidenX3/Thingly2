import type { PrismaClient } from '@prisma/client';

const DHAKA_OFFSET_HOURS = 6;
const DAY_MS = 86_400_000;

export interface AnalyticsDateRange {
  fromDate: string;
  toDate: string;
  start: Date;
  endExclusive: Date;
  previousStart: Date;
  previousEndExclusive: Date;
}

function formatDhakaDate(date: Date): string {
  const shifted = new Date(date.getTime() + DHAKA_OFFSET_HOURS * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

function parseDate(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error('Dates must use YYYY-MM-DD in Asia/Dhaka time.');
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new Error('Date is not a valid calendar day.');
  }
  // Bangladesh uses UTC+06:00 without daylight-saving transitions.
  return new Date(Date.UTC(year, month - 1, day, -DHAKA_OFFSET_HOURS));
}

export function makeAnalyticsDateRange(input: {
  from?: string;
  to?: string;
  now?: Date;
  allowLongRange?: boolean;
}): AnalyticsDateRange {
  const endDay = input.to ?? formatDhakaDate(input.now ?? new Date());
  const endDayStart = parseDate(endDay);
  const endExclusive = new Date(endDayStart.getTime() + DAY_MS);
  const startDay = input.from ?? formatDhakaDate(new Date(endExclusive.getTime() - 30 * DAY_MS));
  const start = parseDate(startDay);
  if (start >= endExclusive) throw new Error('The start date must be on or before the end date.');
  const duration = endExclusive.getTime() - start.getTime();
  if (!input.allowLongRange && duration > 366 * DAY_MS) throw new Error('Analytics date ranges cannot exceed 366 days.');
  return {
    fromDate: startDay,
    toDate: endDay,
    start,
    endExclusive,
    previousStart: new Date(start.getTime() - duration),
    previousEndExclusive: start,
  };
}

export function percentChange(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}

export function calculateCartConversionRate(addedCarts: number, convertedCarts: number): number {
  if (!Number.isFinite(addedCarts) || !Number.isFinite(convertedCarts) || addedCarts <= 0) return 0;
  return Math.round(Math.min(Math.max(convertedCarts, 0), addedCarts) / addedCarts * 1000) / 10;
}

export function calculateOrderRevenue(input: { subtotal: number; total: number; refundedAmount: number; orderCount: number }) {
  const grossRevenue = Math.max(0, input.subtotal);
  const netRevenue = Math.max(0, input.total - input.refundedAmount);
  return { grossRevenue, netRevenue, averageOrderValue: input.orderCount > 0 ? netRevenue / input.orderCount : 0 };
}

export function uniqueCustomerKey(input: { userId?: string | null; email?: string | null }): string | null {
  if (input.userId?.trim()) return `u:${input.userId.trim()}`;
  const email = input.email?.trim().toLowerCase();
  return email ? `e:${email}` : null;
}

export const BUSINESS_METRIC_DEFINITIONS = {
  grossRevenue: 'Recognized, non-cancelled order subtotal before order discounts, refunds, delivery, and tax. Online orders count after payment is collected, including refunded orders; COD orders count only when DELIVERED.',
  netRevenue: 'Recognized order total less its recorded refundedAmount. It includes delivery and tax as recorded on the order.',
  confirmedPayments: 'Amount on the latest collected Payment row for each recognized order, including payments later refunded. Refunds are shown separately.',
  deliveredCodSales: 'Order total for COD orders with fulfillment status DELIVERED, less recorded refunds.',
  refunds: 'The order.refundedAmount aggregate. RefundRecord rows are an audit trail and are not added again.',
  grossProfit: 'Recognized order-item revenue after proportional order discount and refund allocation, less unitCostSnapshot × quantity. Available only when all recognized item costs have snapshots.',
  estimatedNetProfit: 'Estimated gross profit less manually recorded business_expenses. It remains an estimate because unrecorded expenses cannot be inferred.',
  actualNetProfit: 'Not reported until expense coverage can be attested complete; the current schema does not establish complete expense coverage.',
  averageOrderValue: 'Recognized net revenue divided by the count of distinct recognized orders.',
  newCustomers: 'Unique customers whose first recognized purchase occurred in the selected period. Signed-in user ID takes precedence; otherwise normalized email is used.',
  returningCustomers: 'Unique customers with a recognized purchase in the selected period and at least one earlier recognized purchase.',
  customerLifetimeValue: 'Lifetime sum of recognized order totals less recorded refunds, divided by distinct customers with recognized purchases.',
  cartConversion: 'Distinct carts created in the selected period that converted to a recognized, non-cancelled paid order divided by carts with an item-add event in that period.',
  abandonedCarts: 'Carts classified ABANDONED by configured inactivity threshold; count uses distinct cart IDs.',
} as const;

type NumericRow = Record<string, unknown>;
const asNumber = (value: unknown): number => Number(value ?? 0);
const recognizedSql = `(o.orderStatus <> 'CANCELLED' AND ((o.paymentMethod = 'ONLINE' AND o.paymentStatus IN ('PAID', 'PARTIAL_REFUND', 'REFUNDED')) OR (o.paymentMethod = 'COD' AND o.orderStatus = 'DELIVERED')))`;

export class AnalyticsServiceError extends Error {
  constructor(message: string, readonly statusCode: number) {
    super(message);
    this.name = 'AnalyticsServiceError';
  }
}

export class BusinessAnalyticsService {
  constructor(private readonly prisma: PrismaClient) {}

  private async financialTotals(start: Date, endExclusive: Date) {
    const rows = await this.prisma.$queryRawUnsafe<NumericRow[]>(
      `SELECT COUNT(*) AS totalOrders,COUNT(CASE WHEN o.orderStatus='DELIVERED' AND ${recognizedSql} THEN 1 END) AS completedOrders,
        COUNT(DISTINCT CASE WHEN ${recognizedSql} THEN o.id END) AS recognizedOrders,
        COALESCE(SUM(CASE WHEN ${recognizedSql} THEN o.subtotal ELSE 0 END), 0) AS grossRevenue,
        COALESCE(SUM(CASE WHEN ${recognizedSql} THEN GREATEST(o.total - o.refundedAmount, 0) ELSE 0 END), 0) AS netRevenue,
        COALESCE(SUM(CASE WHEN o.orderStatus = 'CANCELLED' THEN 1 ELSE 0 END), 0) AS cancelledOrders,
        COALESCE(SUM(CASE WHEN o.orderStatus <> 'CANCELLED' AND o.paymentStatus NOT IN ('PAID', 'PARTIAL_REFUND', 'REFUNDED') THEN 1 ELSE 0 END), 0) AS pendingOrders,
        COALESCE(SUM(CASE WHEN o.paymentMethod = 'COD' AND o.orderStatus = 'DELIVERED' AND o.orderStatus <> 'CANCELLED'
          THEN GREATEST(o.total - o.refundedAmount, 0) ELSE 0 END), 0) AS deliveredCodSales,
        COALESCE(SUM(CASE WHEN ${recognizedSql} THEN o.refundedAmount ELSE 0 END), 0) AS refunds
       FROM orders o WHERE o.createdAt >= ? AND o.createdAt < ?`, start, endExclusive,
    );
    const payments = await this.prisma.$queryRawUnsafe<NumericRow[]>(
      `SELECT COALESCE(SUM(p.amount), 0) AS confirmedPayments
       FROM payments p JOIN orders o ON o.id = p.orderId
       WHERE p.status IN ('PAID', 'PARTIAL_REFUND', 'REFUNDED') AND o.createdAt >= ? AND o.createdAt < ? AND ${recognizedSql}
         AND NOT EXISTS (SELECT 1 FROM payments newer WHERE newer.orderId=p.orderId
           AND (newer.createdAt>p.createdAt OR (newer.createdAt=p.createdAt AND newer.id>p.id)))`,
      start, endExclusive,
    );
    const row = rows[0] ?? {};
    const recognizedOrders = asNumber(row.recognizedOrders);
    const revenue = calculateOrderRevenue({ subtotal: asNumber(row.grossRevenue), total: asNumber(row.netRevenue) + asNumber(row.refunds), refundedAmount: asNumber(row.refunds), orderCount: recognizedOrders });
    const grossRevenue = revenue.grossRevenue;
    const netRevenue = asNumber(row.netRevenue);
    return {
      recognizedOrders,
      completedOrders: asNumber(row.completedOrders),
      totalOrders: asNumber(row.totalOrders),
      grossRevenue,
      netRevenue,
      confirmedPayments: asNumber(payments[0]?.confirmedPayments),
      deliveredCodSales: asNumber(row.deliveredCodSales),
      refunds: asNumber(row.refunds),
      cancelledOrders: asNumber(row.cancelledOrders),
      pendingOrders: asNumber(row.pendingOrders),
      averageOrderValue: revenue.averageOrderValue,
    };
  }

  async getSales(range: AnalyticsDateRange) {
    const [current, previous, daily, products, paymentMethods, categories, orderStatuses, variants] = await Promise.all([
      this.financialTotals(range.start, range.endExclusive),
      this.financialTotals(range.previousStart, range.previousEndExclusive),
      this.prisma.$queryRawUnsafe<NumericRow[]>(
        `SELECT DATE_FORMAT(DATE_ADD(o.createdAt, INTERVAL 6 HOUR), '%Y-%m-%d') AS day,
          COUNT(DISTINCT CASE WHEN ${recognizedSql} THEN o.id END) AS orders,
          COALESCE(SUM(CASE WHEN ${recognizedSql} THEN GREATEST(o.total-o.refundedAmount,0) ELSE 0 END),0) AS netRevenue
         FROM orders o WHERE o.createdAt >= ? AND o.createdAt < ?
         GROUP BY DATE_FORMAT(DATE_ADD(o.createdAt, INTERVAL 6 HOUR), '%Y-%m-%d') ORDER BY day`, range.start, range.endExclusive,
      ),
      this.prisma.$queryRawUnsafe<NumericRow[]>(
        `SELECT p.id AS productId, p.name AS productName, COALESCE(SUM(oi.quantity),0) AS units,
          COALESCE(SUM(oi.lineTotal),0) AS grossSales,
          COALESCE(SUM(GREATEST(oi.lineTotal - CASE WHEN o.subtotal>0 THEN o.discount*oi.lineTotal/o.subtotal ELSE 0 END
            - CASE WHEN o.total>0 THEN o.refundedAmount*oi.lineTotal/o.total ELSE 0 END,0)),0) AS netSales
         FROM order_items oi JOIN orders o ON o.id=oi.orderId JOIN products p ON p.id=oi.productId
         WHERE o.createdAt >= ? AND o.createdAt < ? AND ${recognizedSql}
         GROUP BY p.id,p.name ORDER BY netSales DESC LIMIT 10`, range.start, range.endExclusive,
      ),
      this.prisma.$queryRawUnsafe<NumericRow[]>(
        `SELECT o.paymentMethod AS method, COUNT(DISTINCT o.id) AS orders,
          COALESCE(SUM(GREATEST(o.total-o.refundedAmount,0)),0) AS netRevenue
         FROM orders o WHERE o.createdAt >= ? AND o.createdAt < ? AND ${recognizedSql}
         GROUP BY o.paymentMethod ORDER BY netRevenue DESC`, range.start, range.endExclusive,
      ),
      this.prisma.$queryRawUnsafe<NumericRow[]>(
        `SELECT c.id AS categoryId,c.name AS categoryName,
          COALESCE(SUM(GREATEST(oi.lineTotal-CASE WHEN o.subtotal>0 THEN o.discount*oi.lineTotal/o.subtotal ELSE 0 END
            -CASE WHEN o.total>0 THEN o.refundedAmount*oi.lineTotal/o.total ELSE 0 END,0)),0) AS netSales
         FROM order_items oi JOIN orders o ON o.id=oi.orderId JOIN products p ON p.id=oi.productId
         JOIN categories c ON c.id=p.categoryId
         WHERE o.createdAt >= ? AND o.createdAt < ? AND ${recognizedSql}
         GROUP BY c.id,c.name ORDER BY netSales DESC`, range.start, range.endExclusive,
      ),
      this.prisma.$queryRawUnsafe<NumericRow[]>(
        `SELECT o.orderStatus AS status,COUNT(DISTINCT o.id) AS orders,
          COALESCE(SUM(CASE WHEN ${recognizedSql} THEN GREATEST(o.total-o.refundedAmount,0) ELSE 0 END),0) AS recognizedRevenue
         FROM orders o WHERE o.createdAt >= ? AND o.createdAt < ?
         GROUP BY o.orderStatus ORDER BY orders DESC`, range.start, range.endExclusive,
      ),
      this.prisma.$queryRawUnsafe<NumericRow[]>(
        `SELECT oi.productName,oi.variantName,oi.productSku,SUM(oi.quantity) AS units
         FROM order_items oi JOIN orders o ON o.id=oi.orderId WHERE oi.variantName IS NOT NULL
         AND o.createdAt>=? AND o.createdAt<? AND ${recognizedSql}
         GROUP BY oi.productName,oi.variantName,oi.productSku ORDER BY units DESC,oi.productSku LIMIT 25`,range.start,range.endExclusive,
      ),
    ]);
    return {
      period: { from: range.fromDate, to: range.toDate, timezone: 'Asia/Dhaka' },
      definitions: BUSINESS_METRIC_DEFINITIONS,
      current,
      previous,
      changes: Object.fromEntries(Object.keys(current).map((key) => [key, percentChange(
        current[key as keyof typeof current], previous[key as keyof typeof previous],
      )])),
      daily: daily.map((row) => ({ date: String(row.day), orders: asNumber(row.orders), netRevenue: asNumber(row.netRevenue) })),
      topProducts: products.map((row) => ({ productId: String(row.productId), productName: String(row.productName), units: asNumber(row.units), grossSales: asNumber(row.grossSales), netSales: asNumber(row.netSales) })),
      paymentMethods: paymentMethods.map((row) => ({ method: String(row.method), orders: asNumber(row.orders), netRevenue: asNumber(row.netRevenue) })),
      categories: categories.map((row) => ({ categoryId: String(row.categoryId), categoryName: String(row.categoryName), netSales: asNumber(row.netSales) })),
      orderStatuses: orderStatuses.map((row) => ({ status: String(row.status), orders: asNumber(row.orders), recognizedRevenue: asNumber(row.recognizedRevenue) })),
      variants: variants.map((row) => ({productName:String(row.productName),variantName:String(row.variantName),sku:String(row.productSku),units:asNumber(row.units)})),
    };
  }

  async getPeriodSalesTotals(range: AnalyticsDateRange) {
    const [current,previous] = await Promise.all([
      this.financialTotals(range.start,range.endExclusive),this.financialTotals(range.previousStart,range.previousEndExclusive),
    ]);
    return {current,previous};
  }

  async getSalesOrders(input: {
    range: AnalyticsDateRange;
    page: number;
    pageSize: number;
    search?: string;
    customerKey?: string;
    status?: 'PENDING' | 'PROCESSING' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED';
    paymentMethod?: 'ONLINE' | 'COD';
    sort: 'newest' | 'oldest' | 'amount';
  }) {
    const identity = input.customerKey?.slice(2);
    const account = identity && input.customerKey?.startsWith('u:')
      ? await this.prisma.user.findUnique({ where: { id: identity }, select: { email: true } }) : null;
    const where = {
      createdAt: { gte: input.range.start, lt: input.range.endExclusive },
      ...(input.status ? { orderStatus: input.status } : {}),
      ...(input.paymentMethod ? { paymentMethod: input.paymentMethod } : {}),
      AND: [
        ...(input.search ? [{ OR: [{ orderNumber: { contains: input.search } }, { customerName: { contains: input.search } }, { customerEmail: { contains: input.search } }] }] : []),
        ...(identity ? [input.customerKey?.startsWith('u:')
          ? { OR: [{ userId: identity }, ...(account ? [{ customerEmail: account.email, userId: null }] : [])] }
          : { customerEmail: identity, userId: null }] : []),
      ],
    };
    const [total, rows] = await Promise.all([
      this.prisma.order.count({ where }),
      this.prisma.order.findMany({
        where,
        select: {
          id: true, orderNumber: true, customerName: true, customerEmail: true, customerPhone: true,
          subtotal: true, discount: true, deliveryCharge: true, taxAmount: true, total: true, refundedAmount: true,
          paymentMethod: true, paymentStatus: true, orderStatus: true, createdAt: true,
          items: { select: { productName: true, variantName: true, quantity: true, unitPrice: true, lineTotal: true, unitCostSnapshot: true } },
        },
        orderBy: input.sort === 'amount' ? [{ total: 'desc' }, { createdAt: 'desc' }]
          : input.sort === 'oldest' ? [{ createdAt: 'asc' }, { id: 'asc' }]
            : [{ createdAt: 'desc' }, { id: 'desc' }],
        take: input.pageSize,
        skip: (input.page - 1) * input.pageSize,
      }),
    ]);
    return {
      period: { from: input.range.fromDate, to: input.range.toDate, timezone: 'Asia/Dhaka' },
      total, page: input.page, pageSize: input.pageSize,
      orders: rows.map((order) => ({
        ...order,
        subtotal: Number(order.subtotal), discount: Number(order.discount), deliveryCharge: Number(order.deliveryCharge),
        taxAmount: Number(order.taxAmount), total: Number(order.total), refundedAmount: Number(order.refundedAmount),
        netTotal: Math.max(0, Number(order.total) - Number(order.refundedAmount)),
        grossProfit: (order.orderStatus !== 'CANCELLED' && (order.paymentMethod === 'COD' ? order.orderStatus === 'DELIVERED' : ['PAID', 'PARTIAL_REFUND', 'REFUNDED'].includes(order.paymentStatus))) && order.items.length && order.items.every((item) => item.unitCostSnapshot !== null)
          ? order.items.reduce((sum, item) => {
            const line = Number(item.lineTotal);
            const discount = Number(order.subtotal) > 0 ? Number(order.discount) * line / Number(order.subtotal) : 0;
            const refund = Number(order.total) > 0 ? Number(order.refundedAmount) * line / Number(order.total) : 0;
            return sum + Math.max(0, line - discount - refund) - Number(item.unitCostSnapshot) * item.quantity;
          }, 0) : null,
        items: order.items.map(({ unitCostSnapshot: _cost, ...item }) => ({ ...item, unitPrice: Number(item.unitPrice), lineTotal: Number(item.lineTotal) })),
      })),
    };
  }

  async getCustomers(range: AnalyticsDateRange, page: number, pageSize: number, sort: 'spent' | 'orders' | 'lastPurchase', includeDetails = true) {
    const customerCte = `WITH recognized_orders AS (
        SELECT o.id, o.userId, COALESCE(o.userId, u.id) AS resolvedUserId, LOWER(o.customerEmail) AS email,
          o.customerName, o.createdAt, GREATEST(o.total-o.refundedAmount,0) AS netValue
        FROM orders o LEFT JOIN users u ON LOWER(u.email)=LOWER(o.customerEmail)
        WHERE ${recognizedSql}
      ), customer_totals AS (
        SELECT COALESCE(CONCAT('u:',resolvedUserId), CONCAT('e:',email)) AS customerKey,
          MAX(resolvedUserId) AS userId, MAX(customerName) AS customerName, MAX(email) AS email,
          COUNT(DISTINCT id) AS orderCount, SUM(netValue) AS lifetimeValue,
          MIN(createdAt) AS firstPurchaseAt, MAX(createdAt) AS lastPurchaseAt,
          SUM(CASE WHEN createdAt >= ? AND createdAt < ? THEN 1 ELSE 0 END) AS periodOrders,
          SUM(CASE WHEN createdAt < ? THEN 1 ELSE 0 END) AS previousOrders
        FROM recognized_orders GROUP BY COALESCE(CONCAT('u:',resolvedUserId), CONCAT('e:',email))
      )`;
    const [registered, current, previous, totalRows, customerRows, trend] = await Promise.all([
      this.prisma.user.count({ where: { role: 'CUSTOMER' } }),
      this.prisma.$queryRawUnsafe<NumericRow[]>(
        `${customerCte} SELECT COUNT(*) AS activeCustomers,
          SUM(CASE WHEN firstPurchaseAt >= ? AND firstPurchaseAt < ? THEN 1 ELSE 0 END) AS newCustomers,
          SUM(CASE WHEN periodOrders > 0 AND previousOrders > 0 THEN 1 ELSE 0 END) AS returningCustomers,
          AVG(CASE WHEN periodOrders > 0 THEN lifetimeValue END) AS averageLifetimeValue
         FROM customer_totals WHERE periodOrders > 0`, range.start, range.endExclusive, range.start, range.start, range.endExclusive,
      ),
      this.prisma.$queryRawUnsafe<NumericRow[]>(
        `${customerCte} SELECT COUNT(*) AS activeCustomers,
          SUM(CASE WHEN firstPurchaseAt >= ? AND firstPurchaseAt < ? THEN 1 ELSE 0 END) AS newCustomers,
          SUM(CASE WHEN periodOrders > 0 AND previousOrders > 0 THEN 1 ELSE 0 END) AS returningCustomers,
          AVG(CASE WHEN periodOrders > 0 THEN lifetimeValue END) AS averageLifetimeValue
         FROM customer_totals WHERE periodOrders > 0`, range.previousStart, range.previousEndExclusive, range.previousStart, range.previousStart, range.previousEndExclusive,
      ),
      includeDetails ? this.prisma.$queryRawUnsafe<NumericRow[]>(`${customerCte} SELECT COUNT(*) AS total FROM customer_totals WHERE periodOrders > 0`, range.start, range.endExclusive, range.start) : [],
      includeDetails ? this.prisma.$queryRawUnsafe<NumericRow[]>(
        `${customerCte} SELECT customerKey,userId,customerName,email,orderCount,lifetimeValue,firstPurchaseAt,lastPurchaseAt,
          CASE WHEN previousOrders > 0 THEN 'RETURNING' WHEN firstPurchaseAt >= ? AND firstPurchaseAt < ? THEN 'NEW' ELSE 'EXISTING' END AS segment
         FROM customer_totals WHERE periodOrders > 0
         ORDER BY ${sort === 'spent' ? 'lifetimeValue DESC' : sort === 'orders' ? 'orderCount DESC' : 'lastPurchaseAt DESC'},customerKey
         LIMIT ? OFFSET ?`, range.start, range.endExclusive, range.start,
        range.start, range.endExclusive, pageSize, (page - 1) * pageSize,
      ) : [],
      this.prisma.$queryRawUnsafe<NumericRow[]>(
        `${customerCte} SELECT DATE_FORMAT(DATE_ADD(t.firstPurchaseAt, INTERVAL 6 HOUR),'%Y-%m-%d') AS day,COUNT(*) AS customers
         FROM customer_totals t WHERE t.firstPurchaseAt >= ? AND t.firstPurchaseAt < ? GROUP BY day ORDER BY day`,
        range.start, range.endExclusive, range.start, range.start, range.endExclusive,
      ),
    ]);
    const currentRow = current[0] ?? {};
    const previousRow = previous[0] ?? {};
    const list = customerRows.map((row) => ({
      customerKey: String(row.customerKey), userId: row.userId ? String(row.userId) : null,
      name: String(row.customerName ?? 'Customer'), email: String(row.email ?? ''),
      orders: asNumber(row.orderCount), lifetimeValue: asNumber(row.lifetimeValue),
      firstPurchaseAt: row.firstPurchaseAt, lastPurchaseAt: row.lastPurchaseAt, segment: String(row.segment),
    }));
    const newCustomers = asNumber(currentRow.newCustomers);
    const activeCustomers = asNumber(currentRow.activeCustomers);
    const returningCustomers = asNumber(currentRow.returningCustomers);
    return {
      period: { from: range.fromDate, to: range.toDate, timezone: 'Asia/Dhaka' },
      definitions: BUSINESS_METRIC_DEFINITIONS,
      summary: { registeredCustomers: registered, activeCustomers, newCustomers, returningCustomers, retentionRate: activeCustomers ? returningCustomers / activeCustomers * 100 : 0, averageLifetimeValue: asNumber(currentRow.averageLifetimeValue) },
      previous: { activeCustomers: asNumber(previousRow.activeCustomers), newCustomers: asNumber(previousRow.newCustomers), returningCustomers: asNumber(previousRow.returningCustomers), averageLifetimeValue: asNumber(previousRow.averageLifetimeValue),
        retentionRate: asNumber(previousRow.activeCustomers) ? 100*asNumber(previousRow.returningCustomers)/asNumber(previousRow.activeCustomers) : 0 },
      total: asNumber(totalRows[0]?.total), page, pageSize, customers: list,
      acquisition: trend.map((row) => ({ date: String(row.day), customers: asNumber(row.customers) })),
    };
  }

  async getProducts(range: AnalyticsDateRange, page: number, pageSize: number, sort: 'revenue' | 'units' | 'cartAdds' | 'conversion' | 'customers' | 'profit' | 'stock' | 'slow' | 'demand', categoryId?: string, productId?: string) {
    const orderBy = {
      revenue: 'recognizedRevenue DESC', units: 'unitsSold DESC', cartAdds: 'cartAdds DESC', conversion: 'conversionRate DESC',
      customers: 'uniqueCustomers DESC', profit: 'grossProfit DESC', stock: 'stock ASC',
      slow: 'unitsSold ASC', demand: 'CASE WHEN addingCarts > 0 THEN 0 ELSE 1 END ASC, conversionRate ASC, cartAdds DESC',
    }[sort];
    const rows = await this.prisma.$queryRawUnsafe<NumericRow[]>(
      `SELECT p.id AS productId,p.name AS productName,p.stock,p.sku,p.price,
        (SELECT m.url FROM product_media m WHERE m.productId=p.id AND m.mediaType='IMAGE' ORDER BY m.sortOrder,m.id LIMIT 1) AS image,
        (p.costPerItem>0 OR EXISTS (SELECT 1 FROM product_variants pv WHERE pv.productId=p.id AND pv.costPerItem>0)) AS hasCurrentCost,
        s.grossProfit,COALESCE(s.uniqueCustomers,0) AS uniqueCustomers,
        COALESCE(s.unitsSold,0) AS unitsSold,COALESCE(s.recognizedRevenue,0) AS recognizedRevenue,
        COALESCE(c.cartAdds,0) AS cartAdds,COALESCE(c.addingCarts,0) AS addingCarts,
        CASE WHEN COALESCE(c.addingCarts,0)=0 THEN 0 ELSE ROUND(COALESCE(v.convertedCarts,0)*100/c.addingCarts,1) END AS conversionRate,
        COALESCE(sp.unitsSold,0) AS previousUnitsSold,COALESCE(sp.recognizedRevenue,0) AS previousRevenue,
        COALESCE(cp.cartAdds,0) AS previousCartAdds
       FROM products p LEFT JOIN (
         SELECT oi.productId,SUM(oi.quantity) AS unitsSold,
           SUM(GREATEST(oi.lineTotal-CASE WHEN o.subtotal>0 THEN o.discount*oi.lineTotal/o.subtotal ELSE 0 END
             -CASE WHEN o.total>0 THEN o.refundedAmount*oi.lineTotal/o.total ELSE 0 END,0)) AS recognizedRevenue,
           CASE WHEN COUNT(*)=COUNT(oi.unitCostSnapshot) THEN
             SUM(GREATEST(oi.lineTotal-CASE WHEN o.subtotal>0 THEN o.discount*oi.lineTotal/o.subtotal ELSE 0 END
               -CASE WHEN o.total>0 THEN o.refundedAmount*oi.lineTotal/o.total ELSE 0 END,0)-oi.unitCostSnapshot*oi.quantity) END AS grossProfit,
           COUNT(DISTINCT COALESCE(CONCAT('u:',o.userId),CONCAT('u:',u.id),CONCAT('e:',LOWER(o.customerEmail)))) AS uniqueCustomers
         FROM order_items oi JOIN orders o ON o.id=oi.orderId LEFT JOIN users u ON u.email=o.customerEmail
         WHERE o.createdAt >= ? AND o.createdAt < ? AND ${recognizedSql} GROUP BY oi.productId
       ) s ON s.productId=p.id
       LEFT JOIN (
         SELECT a.productId,SUM(a.quantity) AS cartAdds,COUNT(DISTINCT a.cartId) AS addingCarts
         FROM cart_activities a WHERE a.type='ITEM_ADDED' AND a.createdAt >= ? AND a.createdAt < ? GROUP BY a.productId
       ) c ON c.productId=p.id
       LEFT JOIN (
         SELECT a.productId,COUNT(DISTINCT c.id) AS convertedCarts
         FROM cart_activities a JOIN shopping_carts c ON c.id=a.cartId
         JOIN orders o ON o.id=c.orderId
         WHERE a.type='ITEM_ADDED' AND a.createdAt >= ? AND a.createdAt < ?
           AND ${recognizedSql} AND EXISTS (SELECT 1 FROM order_items oi WHERE oi.orderId=o.id AND oi.productId=a.productId)
         GROUP BY a.productId
       ) v ON v.productId=p.id
       LEFT JOIN (
         SELECT oi.productId,SUM(oi.quantity) AS unitsSold,
           SUM(GREATEST(oi.lineTotal-CASE WHEN o.subtotal>0 THEN o.discount*oi.lineTotal/o.subtotal ELSE 0 END
             -CASE WHEN o.total>0 THEN o.refundedAmount*oi.lineTotal/o.total ELSE 0 END,0)) AS recognizedRevenue
         FROM order_items oi JOIN orders o ON o.id=oi.orderId
         WHERE o.createdAt >= ? AND o.createdAt < ? AND ${recognizedSql} GROUP BY oi.productId
       ) sp ON sp.productId=p.id
       LEFT JOIN (
         SELECT a.productId,SUM(a.quantity) AS cartAdds
         FROM cart_activities a WHERE a.type='ITEM_ADDED' AND a.createdAt >= ? AND a.createdAt < ? GROUP BY a.productId
       ) cp ON cp.productId=p.id
       WHERE 1=1 ${categoryId ? 'AND p.categoryId=?' : ''} ${productId ? 'AND p.id=?' : ''}
       ORDER BY ${orderBy},p.name ASC,p.id ASC LIMIT ? OFFSET ?`,
      range.start, range.endExclusive, range.start, range.endExclusive, range.start, range.endExclusive,
      range.previousStart, range.previousEndExclusive, range.previousStart, range.previousEndExclusive,
      ...(categoryId ? [categoryId] : []), ...(productId ? [productId] : []), pageSize, (page - 1) * pageSize,
    );
    const totalRows = await this.prisma.product.count({ where:{ categoryId,id:productId } });
    return {
      period: { from: range.fromDate, to: range.toDate, timezone: 'Asia/Dhaka' },
      total: totalRows, page, pageSize,
      products: rows.map((row) => ({
        productId: String(row.productId), productName: String(row.productName), stock: asNumber(row.stock),
        sku: String(row.sku), price: asNumber(row.price), image: row.image ? String(row.image) : null,
        hasCurrentCost: Boolean(asNumber(row.hasCurrentCost)), uniqueCustomers: asNumber(row.uniqueCustomers),
        grossProfit: row.grossProfit === null ? null : asNumber(row.grossProfit),
        unitsSold: asNumber(row.unitsSold), recognizedRevenue: asNumber(row.recognizedRevenue),
        cartAdds: asNumber(row.cartAdds), addingCarts: asNumber(row.addingCarts), conversionRate: asNumber(row.conversionRate),
        previous: { unitsSold: asNumber(row.previousUnitsSold), recognizedRevenue: asNumber(row.previousRevenue), cartAdds: asNumber(row.previousCartAdds) },
        changes: {
          unitsSold: percentChange(asNumber(row.unitsSold), asNumber(row.previousUnitsSold)),
          recognizedRevenue: percentChange(asNumber(row.recognizedRevenue), asNumber(row.previousRevenue)),
          cartAdds: percentChange(asNumber(row.cartAdds), asNumber(row.previousCartAdds)),
        },
      })),
    };
  }

  async getProductEngagement(range: AnalyticsDateRange, productId?: string, categoryId?: string) {
    const params = [...(productId ? [productId] : []),...(categoryId ? [categoryId] : [])];
    const filter = `${productId ? 'AND p.id=?' : ''} ${categoryId ? 'AND p.categoryId=?' : ''}`;
    const [views,returns,units] = await Promise.all([
      this.prisma.$queryRawUnsafe<NumericRow[]>(
        `SELECT p.id AS id,p.name AS name,p.sku,COUNT(*) AS views FROM cart_activities e JOIN products p ON p.id=e.productId
         WHERE e.type='PRODUCT_VIEWED' AND e.createdAt>=? AND e.createdAt<? ${filter} GROUP BY p.id,p.name,p.sku ORDER BY views DESC,p.id LIMIT 25`,
        range.start,range.endExclusive,...params,
      ),
      this.prisma.$queryRawUnsafe<NumericRow[]>(
        `WITH sold AS (SELECT oi.productId,SUM(oi.quantity) units FROM order_items oi JOIN orders o ON o.id=oi.orderId
         WHERE o.createdAt>=? AND o.createdAt<? AND ${recognizedSql} GROUP BY oi.productId),
         received AS (SELECT oi.productId,SUM(ri.quantity) units FROM order_return_items ri JOIN order_returns r ON r.id=ri.returnId
         JOIN order_items oi ON oi.id=ri.orderItemId JOIN orders o ON o.id=oi.orderId
         WHERE o.createdAt>=? AND o.createdAt<? AND ${recognizedSql} AND r.status IN ('RECEIVED','COMPLETED') GROUP BY oi.productId)
         SELECT p.id,p.name,p.sku,sold.units AS soldUnits,received.units AS returnedUnits,100*received.units/NULLIF(sold.units,0) AS returnRate
         FROM received JOIN sold ON sold.productId=received.productId JOIN products p ON p.id=sold.productId WHERE 1=1 ${filter}
         ORDER BY returnRate DESC,p.id LIMIT 25`,range.start,range.endExclusive,range.start,range.endExclusive,...params,
      ),
      this.prisma.$queryRawUnsafe<NumericRow[]>(
        `SELECT COALESCE(SUM(CASE WHEN o.createdAt>=? AND o.createdAt<? THEN oi.quantity END),0) AS currentUnits,
          COALESCE(SUM(CASE WHEN o.createdAt>=? AND o.createdAt<? THEN oi.quantity END),0) AS previousUnits
         FROM order_items oi JOIN orders o ON o.id=oi.orderId LEFT JOIN products p ON p.id=oi.productId
         WHERE ((o.createdAt>=? AND o.createdAt<?) OR (o.createdAt>=? AND o.createdAt<?)) AND ${recognizedSql} ${filter}`,
        range.start,range.endExclusive,range.previousStart,range.previousEndExclusive,range.start,range.endExclusive,range.previousStart,range.previousEndExclusive,...params),
    ]);
    return {
      views:views.map((row) => ({...row,views:asNumber(row.views)})),
      returns:returns.map((row) => ({...row,soldUnits:asNumber(row.soldUnits),returnedUnits:asNumber(row.returnedUnits),returnRate:asNumber(row.returnRate)})),
      currentUnits:asNumber(units[0]?.currentUnits),previousUnits:asNumber(units[0]?.previousUnits),
    };
  }

  async getProfit(range: AnalyticsDateRange) {
    const [currentRows, previousRows, expenseRows, previousExpenseRows, expenseCategories, monthlyCosts, monthlyExpenses] = await Promise.all([
      this.costTotals(range.start, range.endExclusive),
      this.costTotals(range.previousStart, range.previousEndExclusive),
      this.prisma.$queryRawUnsafe<NumericRow[]>(
        `SELECT COALESCE(SUM(amount),0) AS recordedExpenses FROM business_expenses WHERE incurredAt >= ? AND incurredAt < ?`, range.start, range.endExclusive,
      ),
      this.prisma.$queryRawUnsafe<NumericRow[]>(
        `SELECT COALESCE(SUM(amount),0) AS recordedExpenses FROM business_expenses WHERE incurredAt >= ? AND incurredAt < ?`, range.previousStart, range.previousEndExclusive,
      ),
      this.prisma.$queryRawUnsafe<NumericRow[]>(
        `SELECT c.id,c.name,COALESCE(SUM(e.amount),0) AS amount FROM expense_categories c
         LEFT JOIN business_expenses e ON e.categoryId=c.id AND e.incurredAt >= ? AND e.incurredAt < ?
         GROUP BY c.id,c.name ORDER BY amount DESC`, range.start, range.endExclusive,
      ),
      this.costTotals(range.start, range.endExclusive, true),
      this.prisma.$queryRawUnsafe<NumericRow[]>(
        `SELECT DATE_FORMAT(DATE_ADD(incurredAt, INTERVAL 6 HOUR),'%Y-%m') AS month,SUM(amount) AS amount
         FROM business_expenses WHERE incurredAt >= ? AND incurredAt < ? GROUP BY month`, range.start, range.endExclusive,
      ),
    ]);
    const costsByMonth = new Map(monthlyCosts.map((row) => [String(row.month), row]));
    const expensesByMonth = new Map(monthlyExpenses.map((row) => [String(row.month), asNumber(row.amount)]));
    const current = currentRows[0] ?? {};
    const previous = previousRows[0] ?? {};
    const expenseTotal = asNumber(expenseRows[0]?.recordedExpenses);
    const previousExpenseTotal = asNumber(previousExpenseRows[0]?.recordedExpenses);
    const estimatedGrossProfit = current.estimatedGrossProfit === null ? null : asNumber(current.estimatedGrossProfit);
    return {
      period: { from: range.fromDate, to: range.toDate, timezone: 'Asia/Dhaka' },
      current: {
        recognizedProductRevenue: asNumber(current.productRevenue),
        recordedProductCost: current.actualGrossProfit === null ? null : asNumber(current.actualProductCost),
        grossProfit: current.actualGrossProfit === null ? null : asNumber(current.actualGrossProfit),
        estimatedGrossProfit,
        costSnapshotCoveragePercent: asNumber(current.costCoveragePercent),
        recordedExpenses: expenseTotal,
        estimatedNetProfit: estimatedGrossProfit === null ? null : estimatedGrossProfit - expenseTotal,
        actualNetProfit: null,
        actualNetProfitUnavailableReason: 'Expense ledger completeness is not attested, so net profit is reported as an estimate only.',
      },
      previous: {
        recognizedProductRevenue: asNumber(previous.productRevenue),
        grossProfit: previous.actualGrossProfit === null ? null : asNumber(previous.actualGrossProfit),
        estimatedGrossProfit: previous.estimatedGrossProfit === null ? null : asNumber(previous.estimatedGrossProfit),
        recordedExpenses: previousExpenseTotal,
        estimatedNetProfit: previous.estimatedGrossProfit === null ? null : asNumber(previous.estimatedGrossProfit) - previousExpenseTotal,
      },
      expenseCategories: expenseCategories.map((row) => ({ id: String(row.id), name: String(row.name), amount: asNumber(row.amount) })),
      monthly: [...new Set([...costsByMonth.keys(), ...expensesByMonth.keys()])].sort().map((month) => ({
        month, grossProfit: costsByMonth.get(month)?.actualGrossProfit === null ? null : asNumber(costsByMonth.get(month)?.actualGrossProfit),
        expenses: expensesByMonth.get(month) ?? 0,
      })),
    };
  }

  async getCartFunnel(range: AnalyticsDateRange) {
    const [rows, cohort] = await Promise.all([
      this.prisma.$queryRawUnsafe<NumericRow[]>(
      `SELECT type,COUNT(*) AS eventCount,COUNT(DISTINCT cartId) AS carts
       FROM cart_activities WHERE createdAt >= ? AND createdAt < ?
         AND type IN ('PRODUCT_VIEWED','CART_VIEWED','ITEM_ADDED','CHECKOUT_STARTED','SHIPPING_INFO_ADDED','PAYMENT_METHOD_SELECTED','ORDER_CONVERTED')
       GROUP BY type`, range.start, range.endExclusive,
      ),
      this.prisma.$queryRawUnsafe<NumericRow[]>(
        `SELECT COUNT(DISTINCT CASE WHEN EXISTS (
            SELECT 1 FROM cart_activities a WHERE a.cartId=c.id AND a.type='ITEM_ADDED'
          ) THEN c.id END) AS cartsWithItemAdded,
          COUNT(DISTINCT CASE WHEN c.status='CONVERTED' AND EXISTS (
            SELECT 1 FROM cart_activities a WHERE a.cartId=c.id AND a.type='ITEM_ADDED'
          ) AND EXISTS (
            SELECT 1 FROM orders o WHERE o.id=c.orderId AND ${recognizedSql}
          ) THEN c.id END) AS convertedCarts
         FROM shopping_carts c WHERE c.createdAt >= ? AND c.createdAt < ?`, range.start, range.endExclusive,
      ),
    ]);
    const byType = new Map(rows.map((row) => [String(row.type), row]));
    const steps = [
      ['PRODUCT_VIEWED', 'Product viewed'], ['CART_VIEWED', 'Cart viewed'], ['ITEM_ADDED', 'Added to cart'],
      ['CHECKOUT_STARTED', 'Checkout started'], ['SHIPPING_INFO_ADDED', 'Shipping information added'],
      ['PAYMENT_METHOD_SELECTED', 'Payment method selected'], ['ORDER_CONVERTED', 'Converted to order'],
    ] as const;
    const funnel = steps.map(([type, label]) => ({ event: type, label, events: asNumber(byType.get(type)?.eventCount), carts: asNumber(byType.get(type)?.carts) }));
    const starts = asNumber(cohort[0]?.cartsWithItemAdded);
    const converted = asNumber(cohort[0]?.convertedCarts);
    return {
      period: { from: range.fromDate, to: range.toDate, timezone: 'Asia/Dhaka' },
      definition: 'Stage counts include distinct cart sessions where the stage event occurred in the selected dates. Conversion rate uses carts created in the period that have an item-added event and a recognized converted order.',
      funnel,
      conversionCohort: { cartsWithItemAdded: starts, convertedCarts: converted },
      cartToOrderConversionRate: calculateCartConversionRate(starts, converted),
      abandonedCarts: await this.prisma.shoppingCart.count({ where: { status: 'ABANDONED', createdAt: { gte: range.start, lt: range.endExclusive } } }),
    };
  }

  listExpenseCategories() {
    return this.prisma.expenseCategory.findMany({ orderBy: [{ isActive: 'desc' }, { name: 'asc' }] });
  }

  async createExpenseCategory(input: { name: string; slug: string; description?: string; isActive?: boolean }, actorUserId: string) {
    return this.prisma.$transaction(async (tx) => {
      const category = await tx.expenseCategory.create({ data: input });
      await tx.auditLog.create({ data: { actorUserId, action: 'EXPENSE_CATEGORY_CREATED', entityType: 'expense_category', entityId: category.id } });
      return category;
    });
  }

  async updateExpenseCategory(id: string, input: { name?: string; slug?: string; description?: string | null; isActive?: boolean }, actorUserId: string) {
    return this.prisma.$transaction(async (tx) => {
      const category = await tx.expenseCategory.update({ where: { id }, data: input });
      await tx.auditLog.create({ data: { actorUserId, action: 'EXPENSE_CATEGORY_UPDATED', entityType: 'expense_category', entityId: id, metadata: { fields: Object.keys(input) } } });
      return category;
    });
  }

  async listExpenses(input: { range: AnalyticsDateRange; page: number; pageSize: number; categoryId?: string }) {
    const where = { incurredAt: { gte: input.range.start, lt: input.range.endExclusive }, ...(input.categoryId ? { categoryId: input.categoryId } : {}) };
    const [total, expenses, aggregate] = await Promise.all([
      this.prisma.businessExpense.count({ where }),
      this.prisma.businessExpense.findMany({ where, include: { category: true, recordedBy: { select: { fullName: true, email: true } } }, orderBy: [{ incurredAt: 'desc' }, { id: 'asc' }], take: input.pageSize, skip: (input.page - 1) * input.pageSize }),
      this.prisma.businessExpense.aggregate({ where, _sum: { amount: true } }),
    ]);
    return { period: { from: input.range.fromDate, to: input.range.toDate, timezone: 'Asia/Dhaka' }, total, page: input.page, pageSize: input.pageSize, recordedTotal: Number(aggregate._sum.amount ?? 0), expenses };
  }

  async createExpense(input: { categoryId: string; amount: number; description: string; vendor?: string; reference?: string; incurredAt: string }, actorUserId: string) {
    return this.prisma.$transaction(async (tx) => {
      const category = await tx.expenseCategory.findUnique({ where: { id: input.categoryId } });
      if (!category || !category.isActive) throw new AnalyticsServiceError('Select an active expense category.', 400);
      const expense = await tx.businessExpense.create({ data: { ...input, amount: input.amount.toFixed(2), incurredAt: new Date(input.incurredAt), recordedById: actorUserId } });
      await tx.auditLog.create({ data: { actorUserId, action: 'EXPENSE_CREATED', entityType: 'business_expense', entityId: expense.id, metadata: { amount: input.amount, categoryId: input.categoryId } } });
      return expense;
    });
  }

  async updateExpense(id: string, input: { categoryId?: string; amount?: number; description?: string; vendor?: string | null; reference?: string | null; incurredAt?: string }, actorUserId: string) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.businessExpense.findUnique({ where: { id } });
      if (!before) throw new AnalyticsServiceError('Expense was not found.', 404);
      if (input.categoryId) {
        const category = await tx.expenseCategory.findUnique({ where: { id: input.categoryId } });
        if (!category || !category.isActive) throw new AnalyticsServiceError('Select an active expense category.', 400);
      }
      const expense = await tx.businessExpense.update({ where: { id }, data: {
        ...input,
        ...(input.amount === undefined ? {} : { amount: input.amount.toFixed(2) }),
        ...(input.incurredAt === undefined ? {} : { incurredAt: new Date(input.incurredAt) }),
      } });
      await tx.auditLog.create({ data: { actorUserId, action: 'EXPENSE_UPDATED', entityType: 'business_expense', entityId: id, metadata: { previousAmount: Number(before.amount), nextAmount: Number(expense.amount) } } });
      return expense;
    });
  }

  async deleteExpense(id: string, actorUserId: string) {
    return this.prisma.$transaction(async (tx) => {
      const expense = await tx.businessExpense.findUnique({ where: { id } });
      if (!expense) throw new AnalyticsServiceError('Expense was not found.', 404);
      await tx.businessExpense.delete({ where: { id } });
      await tx.auditLog.create({ data: { actorUserId, action: 'EXPENSE_DELETED', entityType: 'business_expense', entityId: id, metadata: { amount: Number(expense.amount), categoryId: expense.categoryId } } });
    });
  }

  private costTotals(start: Date, endExclusive: Date, monthly = false) {
    return this.prisma.$queryRawUnsafe<NumericRow[]>(
      `SELECT ${monthly ? 'month,' : ''} COALESCE(SUM(netItemRevenue),0) AS productRevenue,
        CASE WHEN SUM(CASE WHEN unitCostSnapshot IS NULL THEN quantity ELSE 0 END)>0 THEN NULL
          ELSE COALESCE(SUM(netItemRevenue-unitCostSnapshot*quantity),0) END AS actualGrossProfit,
        CASE WHEN SUM(CASE WHEN unitCostSnapshot IS NULL THEN quantity ELSE 0 END)>0 THEN NULL
          ELSE COALESCE(SUM(unitCostSnapshot*quantity),0) END AS actualProductCost,
        CASE WHEN SUM(quantity)=0 THEN 100 ELSE SUM(CASE WHEN unitCostSnapshot IS NOT NULL THEN quantity ELSE 0 END)*100/SUM(quantity) END AS costCoveragePercent,
        CASE WHEN SUM(CASE WHEN effectiveCost IS NULL THEN quantity ELSE 0 END)>0 THEN NULL
          ELSE COALESCE(SUM(netItemRevenue-effectiveCost*quantity),0) END AS estimatedGrossProfit
       FROM (
         SELECT oi.quantity,oi.unitCostSnapshot,DATE_FORMAT(DATE_ADD(o.createdAt, INTERVAL 6 HOUR),'%Y-%m') AS month,
           COALESCE(oi.unitCostSnapshot,NULLIF(v.costPerItem,0),NULLIF(p.costPerItem,0)) AS effectiveCost,
           GREATEST(oi.lineTotal - CASE WHEN o.subtotal > 0 THEN o.discount*oi.lineTotal/o.subtotal ELSE 0 END
             - CASE WHEN o.total > 0 THEN o.refundedAmount*oi.lineTotal/o.total ELSE 0 END,0) AS netItemRevenue
         FROM order_items oi JOIN orders o ON o.id=oi.orderId
         LEFT JOIN products p ON p.id=oi.productId LEFT JOIN product_variants v ON v.id=oi.variantId
         WHERE o.createdAt >= ? AND o.createdAt < ? AND ${recognizedSql}
       ) item_costs ${monthly ? 'GROUP BY month' : ''}`, start, endExclusive,
    );
  }
}
