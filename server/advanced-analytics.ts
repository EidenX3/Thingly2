import { bangladeshDistricts } from '../src/lib/bangladesh-districts.ts';
import { Prisma, type PrismaClient } from '@prisma/client';
import { percentChange, type AnalyticsDateRange } from './business-analytics.ts';

export const advancedModules = ['funnel', 'marketing', 'inventory', 'delivery', 'discovery', 'returns', 'location'] as const;
export type AdvancedModule = typeof advancedModules[number];
export type ReportCell = string | number | null;
export type ReportRow = Record<string, ReportCell>;
export type ReportMetric = { label: string; current: number | null; previous: number | null; change: number | null; format: 'count' | 'money' | 'percent' | 'days' };
type Filters = {
  page: number; pageSize: number; search?: string; productId?: string; categoryId?: string;
  device?: string; source?: string; campaign?: string; sort?: 'highest' | 'lowest' | 'name'; view?: string;
};
type Window = { start: Date; end: Date };
type Sql = Prisma.Sql;
const sql = Prisma.sql;
const empty = Prisma.empty;
const sales = sql`o.orderStatus <> 'CANCELLED' AND ((o.paymentMethod='COD' AND o.orderStatus='DELIVERED')
  OR (o.paymentMethod='ONLINE' AND o.paymentStatus IN ('PAID','PARTIAL_REFUND','REFUNDED')))`;
const revenue = sql`GREATEST(o.total-o.refundedAmount,0)`;
const district = sql`NULLIF(TRIM(JSON_UNQUOTE(JSON_EXTRACT(o.shippingAddressSnapshot,'$.district'))),'')`;
const number = (value: unknown) => Number(value ?? 0);
const nullable = (value: unknown) => value == null ? null : Number(value);
const pct = (numerator: unknown, denominator: unknown) => number(denominator) ? 100 * number(numerator) / number(denominator) : null;
const inWindow = (field: Sql, window: Window) => sql`${field} >= ${window.start} AND ${field} < ${window.end}`;
const metric = (label: string, current: number | null, previous: number | null, format: ReportMetric['format'] = 'count'): ReportMetric => ({
  label, current, previous, format, change: current === null || previous === null ? null : percentChange(current, previous),
});
export function funnelStep(previous: number, current: number) {
  return { abandonment: Math.max(0, previous - current), conversion: pct(current, previous) };
}

const definitions: Record<AdvancedModule, string> = {
  funnel: 'Ordered funnel of distinct carts. A stage counts only after the same cart completed all earlier stages in this date range. Purchase means a placed, non-cancelled order. Product and category filters require a matching product on the order. Older carts may lack traffic dimensions.',
  marketing: 'First tagged touch credits each order once. Visitors are observed cart sessions with events, not GA4 users. Attributed revenue uses recognized net order value. Campaign costs use exact references from the Marketing expense category. Missing costs leave ROAS and acquisition cost unavailable.',
  inventory: 'Stock and valuation reflect the current catalog; valuation covers stock with known purchase cost. Historical velocity uses actual recognized order items. Turnover uses estimated average units from current stock and subsequent recorded movements; it is unavailable without a recorded opening balance for the full period.',
  delivery: 'Order cohort grouped by recorded carrier or district. Manual outcomes and dates supplement order status history. Costs are recorded courier costs, and a blank amount means no cost was entered.',
  discovery: 'Search counts come from recorded catalog searches after typing stops. Wishlist conversion requires a later recognized order for the same item and cart. Size is ranked only when a variant explicitly labels a size; color uses the stored variant option.',
  returns: 'Order-date cohort. Returns are distinct orders with received or completed return records. Refund totals use the order refund balance. Financial impact combines recorded refunds and recorded return delivery costs; recovery value is unknown.',
  location: 'Shows recognized Bangladesh districts from the checkout district field. Unknown or missing district values are excluded from geographic rankings. Revenue and AOV use recognized net order value. Growth counts the first recognized purchase per customer identity.',
};

const aliases: Record<string, string> = { chittagong: 'Chattogram', comilla: 'Cumilla', jessore: 'Jashore', bogra: 'Bogura', barisal: 'Barishal', nawabganj: 'Chapainawabganj', netrakona: 'Netrokona' };
const districtValues = Object.entries(bangladeshDistricts).flatMap(([division, districts]) => districts.map((name) => ({ division, name })));
const districtMap = sql`district_map AS (
  ${Prisma.join([...districtValues.map(({ division, name }) => sql`SELECT ${name.toLowerCase()} AS alias, ${name} AS districtName, ${division} AS divisionName`),
    ...Object.entries(aliases).map(([alias, name]) => sql`SELECT ${alias}, ${name}, ${districtValues.find((district) => district.name === name)?.division}`)], ' UNION ALL ')}
)`;

export class AdvancedAnalyticsService {
  constructor(private readonly database: PrismaClient) {}

  private async rows(query: Sql): Promise<ReportRow[]> {
    const rows = await this.database.$queryRaw<Record<string, unknown>[]>(query);
    return rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [
      key, value === null ? null : value instanceof Date ? value.toISOString()
        : typeof value === 'string' ? value : Number(value),
    ])));
  }

  private async table(query: Sql, filters: Filters) {
    const pattern = '%' + (filters.search ?? '').replace(/[\\%_]/g, '\\$&') + '%';
    const filter = filters.search ? sql`WHERE result.label LIKE ${pattern}` : empty;
    const order = filters.sort === 'name' ? sql`result.label ASC, result.value DESC` : filters.sort === 'lowest'
      ? sql`result.value IS NULL, result.value ASC, result.label ASC` : sql`result.value IS NULL, result.value DESC, result.label ASC`;
    const [rows, totals] = await Promise.all([
      this.rows(sql`SELECT result.* FROM (${query}) result ${filter} ORDER BY ${order} LIMIT ${filters.pageSize} OFFSET ${(filters.page - 1) * filters.pageSize}`),
      this.rows(sql`SELECT COUNT(*) AS total FROM (${query}) result ${filter}`),
    ]);
    return { rows, total: number(totals[0]?.total) };
  }

  async get(module: AdvancedModule, range: AnalyticsDateRange, filters: Filters) {
    const current = { start: range.start, end: range.endExclusive };
    const previous = { start: range.previousStart, end: range.previousEndExclusive };
    if (module === 'funnel') {
      const [now, before] = await Promise.all([this.funnel(current, filters), this.funnel(previous, filters)]);
      const names = ['Product viewed', 'Added to cart', 'Cart viewed', 'Checkout opened', 'Shipping information', 'Payment selected', 'Purchase placed'];
      return {
        definition: definitions[module], metrics: names.map((label, i) => metric(label, now[i], before[i])),
        rows: names.map((label, i) => ({ label, value: now[i], previous: before[i], ...(i ? funnelStep(now[i - 1], now[i]) : { abandonment: null, conversion: null }) })),
        total: names.length, page: 1, pageSize: names.length,
      };
    }
    const lowStock = module === 'inventory' ? await this.threshold() : 0;
    const [now, before, table] = await Promise.all([
      this.summary(module, current, filters, lowStock), this.summary(module, previous, filters, lowStock), this.table(this.dataset(module, current, filters, lowStock), filters),
    ]);
    return {
      definition: definitions[module], metrics: now.map(({ label, value, format }, index) =>
        metric(label, value, module === 'inventory' && index < 5 ? null : before[index]?.value ?? null, format)),
      ...table, page: filters.page, pageSize: filters.pageSize,
    };
  }

  private async funnel(window: Window, filters: Filters) {
    const types = ['PRODUCT_VIEWED','ITEM_ADDED','CART_VIEWED','CHECKOUT_STARTED','SHIPPING_INFO_ADDED','PAYMENT_METHOD_SELECTED','ORDER_CONVERTED'];
    const productScope = (column: Sql) => sql`
      ${filters.productId ? sql`AND ${column}=${filters.productId}` : empty}
      ${filters.categoryId ? sql`AND EXISTS (SELECT 1 FROM products p WHERE p.id=${column} AND p.categoryId=${filters.categoryId})` : empty}`;
    const steps = types.map((type, index) => {
      const name = Prisma.raw('stage' + index);
      const last = Prisma.raw('stage' + (index - 1));
      return sql`${name} AS (
        SELECT e.cartId,MIN(e.createdAt) AS firstEvent FROM cart_activities e JOIN shopping_carts c ON c.id=e.cartId
        ${index ? sql`JOIN ${last} prior ON prior.cartId=e.cartId AND e.createdAt>=prior.firstEvent` : empty}
        WHERE e.type=${type} AND ${inWindow(sql`e.createdAt`, window)}
        ${index <= 1 ? productScope(sql`e.productId`) : empty}
        ${index === 0 && filters.device ? sql`AND c.deviceCategory=${filters.device}` : empty}
        ${index === 0 && filters.source ? sql`AND c.trafficSource=${filters.source}` : empty}
        ${index === 0 && filters.campaign ? sql`AND c.trafficCampaign=${filters.campaign}` : empty}
        ${index === 6 ? sql`AND EXISTS (SELECT 1 FROM orders o JOIN order_items oi ON oi.orderId=o.id
          WHERE o.id=c.orderId AND o.orderStatus <> 'CANCELLED' ${productScope(sql`oi.productId`)})` : empty}
        GROUP BY e.cartId
      )`;
    });
    const counts = types.map((_, i) => sql`(SELECT COUNT(*) FROM ${Prisma.raw('stage' + i)}) AS ${Prisma.raw('count' + i)}`);
    const [result] = await this.rows(sql`WITH ${Prisma.join(steps)} SELECT ${Prisma.join(counts)}`);
    return types.map((_, index) => number(result?.['count' + index]));
  }

  private deliveryCte(window: Window) {
    return sql`WITH shipments AS (
      SELECT o.id,o.orderStatus,o.paymentMethod,COALESCE(NULLIF(o.trackingCarrier,''),'Unrecorded') AS carrier,${district} AS district,
        COALESCE(r.dispatchedAt,(SELECT MIN(h.createdAt) FROM order_status_history h WHERE h.orderId=o.id AND h.nextFulfillmentStatus='SHIPPED')) AS dispatched,
        COALESCE(r.resolvedAt,(SELECT MIN(h.createdAt) FROM order_status_history h WHERE h.orderId=o.id AND h.nextFulfillmentStatus='DELIVERED')) AS resolved,
        COALESCE(r.outcome,CASE WHEN o.orderStatus IN ('DELIVERED','CANCELLED') THEN o.orderStatus WHEN o.orderStatus='SHIPPED' THEN 'PENDING' ELSE 'NOT_DISPATCHED' END) AS outcome,
        r.reason,r.deliveryCost,r.returnCost
      FROM orders o LEFT JOIN courier_reports r ON r.orderId=o.id WHERE ${inWindow(sql`o.createdAt`, window)}
    )`;
  }

  private inventoryCte(window: Window, filters: Filters) {
    return sql`WITH inventory AS (
      SELECT p.id,p.name,p.stock,
        CASE WHEN EXISTS (SELECT 1 FROM product_variants v WHERE v.productId=p.id)
          THEN (SELECT COALESCE(SUM(v.stock*COALESCE(NULLIF(v.costPerItem,0),NULLIF(p.costPerItem,0))),0) FROM product_variants v WHERE v.productId=p.id)
          ELSE p.stock*COALESCE(p.costPerItem,0) END AS valuation,
        CASE WHEN EXISTS (SELECT 1 FROM product_variants v WHERE v.productId=p.id)
          THEN (SELECT COALESCE(SUM(IF(COALESCE(NULLIF(v.costPerItem,0),p.costPerItem)>0,0,v.stock)),0) FROM product_variants v WHERE v.productId=p.id)
          ELSE IF(p.costPerItem>0,0,p.stock) END AS unknownCostUnits,
        COALESCE((SELECT SUM(oi.quantity) FROM order_items oi JOIN orders o ON o.id=oi.orderId
          WHERE oi.productId=p.id AND ${sales} AND ${inWindow(sql`o.createdAt`,window)}),0) AS unitsSold,
        (SELECT SUM(m.quantityChange) FROM inventory_movements m WHERE m.productId=p.id AND m.createdAt>=${window.start}) AS changesAfterStart,
        (SELECT SUM(m.quantityChange) FROM inventory_movements m WHERE m.productId=p.id AND m.createdAt>=${window.end}) AS changesAfterEnd,
        EXISTS(SELECT 1 FROM inventory_movements m WHERE m.productId=p.id AND m.type='INITIAL_STOCK' AND m.createdAt<=${window.start}) AS knownOpening
      FROM products p WHERE p.status='ACTIVE' ${filters.categoryId ? sql`AND p.categoryId=${filters.categoryId}` : empty}
      ${filters.productId ? sql`AND p.id=${filters.productId}` : empty}
    )`;
  }

  private async threshold() {
    const value = (await this.database.storeSetting.findUnique({ where: { key: 'bi_inventory_low_stock' } }))?.value;
    return typeof value === 'number' ? value : 5;
  }

  private async summary(module: Exclude<AdvancedModule,'funnel'>, window: Window, filters: Filters, low: number) {
    const make = (label: string, value: unknown, format: ReportMetric['format'] = 'count') => ({ label, value: nullable(value), format });
    if (module === 'inventory') {
      const [row] = await this.rows(sql`${this.inventoryCte(window,filters)}
        SELECT COALESCE(SUM(stock),0) stock,COALESCE(SUM(valuation),0) valuation,COALESCE(SUM(unknownCostUnits),0) unknown,
        COUNT(CASE WHEN stock BETWEEN 1 AND ${low} THEN 1 END) low,COUNT(CASE WHEN stock=0 THEN 1 END) outOfStock,
        COALESCE(SUM(unitsSold),0) sold FROM inventory`);
      return [make('Current stock units',row.stock),make('Known inventory value',row.valuation,'money'),make('Units missing cost',row.unknown),
        make('Low stock products (threshold ' + low + ')',row.low),make('Out of stock products',row.outOfStock),make('Units sold',row.sold)];
    }
    if (module === 'delivery') {
      const [row] = await this.rows(sql`${this.deliveryCte(window)} SELECT
        COUNT(dispatched) dispatched,COUNT(CASE WHEN outcome='DELIVERED' THEN 1 END) delivered,
        COUNT(CASE WHEN outcome='FAILED' THEN 1 END) failed,COUNT(CASE WHEN outcome='FAILED' AND paymentMethod='COD' THEN 1 END) failedCod,
        COUNT(CASE WHEN outcome='RETURNED' THEN 1 END) returned,
        COUNT(CASE WHEN outcome='PENDING' THEN 1 END) pending,COUNT(CASE WHEN outcome='CANCELLED' THEN 1 END) cancelled,
        AVG(CASE WHEN outcome='DELIVERED' AND resolved>=dispatched THEN TIMESTAMPDIFF(SECOND,dispatched,resolved)/86400 END) days,
        SUM(deliveryCost) deliveryCost,SUM(returnCost) returnCost FROM shipments`);
      const terminal = number(row.delivered)+number(row.failed)+number(row.returned);
      return [make('Dispatched',row.dispatched),make('Delivered',row.delivered),make('Pending',row.pending),make('Failed',row.failed),
        make('Cancelled',row.cancelled),make('Returned',row.returned),make('Failed COD deliveries',row.failedCod),make('Delivery success',pct(row.delivered,terminal),'percent'),
        make('Return rate',pct(row.returned,terminal),'percent'),make('Average delivery days',row.days,'days'),
        make('Recorded delivery costs',row.deliveryCost,'money'),make('Recorded return costs',row.returnCost,'money')];
    }
    if (module === 'discovery') {
      const [row] = await this.rows(sql`SELECT COUNT(CASE WHEN type='SEARCH_PERFORMED' THEN 1 END) searches,
        COUNT(CASE WHEN type='SEARCH_PERFORMED' AND resultCount=0 THEN 1 END) zeroResults,
        COUNT(CASE WHEN type='WISHLIST_ADDED' THEN 1 END) wishlists
        FROM cart_activities WHERE ${inWindow(sql`createdAt`,window)}`);
      return [make('Recorded searches',row.searches),make('Zero result searches',row.zeroResults),make('Wishlist additions',row.wishlists)];
    }
    if (module === 'marketing') {
      const [row] = await this.rows(sql`SELECT COUNT(*) orders,COALESCE(SUM(${revenue}),0) netSales
        FROM orders o JOIN marketing_attributions a ON a.orderId=o.id
        WHERE ${sales} AND ${inWindow(sql`o.createdAt`,window)} AND COALESCE(a.source,a.medium,a.campaign) IS NOT NULL`);
      const [expenses] = await this.rows(sql`SELECT SUM(e.amount) adCost FROM business_expenses e
        JOIN expense_categories c ON c.id=e.categoryId AND c.slug='marketing' WHERE ${inWindow(sql`e.incurredAt`,window)}`);
      return [make('Attributed recognized orders',row.orders),make('Attributed net revenue',row.netSales,'money'),make('Recorded advertising expenses',expenses.adCost,'money')];
    }
    const [row] = await this.rows(sql`SELECT COUNT(*) orders,
      COUNT(CASE WHEN o.orderStatus='CANCELLED' THEN 1 END) cancelled,
      COUNT(CASE WHEN EXISTS(SELECT 1 FROM order_returns r WHERE r.orderId=o.id AND r.status IN ('RECEIVED','COMPLETED')) THEN 1 END) returned,
      COUNT(CASE WHEN EXISTS(SELECT 1 FROM courier_reports r WHERE r.orderId=o.id AND r.reason='Customer refused') THEN 1 END) refused,
      COALESCE(SUM(o.refundedAmount),0) refunds,COALESCE(SUM(c.returnCost),0) returnCost,
      COALESCE(SUM(CASE WHEN ${sales} THEN ${revenue} ELSE 0 END),0) netSales
      FROM orders o LEFT JOIN courier_reports c ON c.orderId=o.id
      WHERE ${inWindow(sql`o.createdAt`,window)}
      ${module === 'location' ? sql`AND LOWER(${district}) IN (${Prisma.join([...districtValues.map((item) => item.name.toLowerCase()),...Object.keys(aliases)])})` : empty}`);
    if (module === 'location') return [make('Orders in known districts',row.orders),make('Recognized district revenue',row.netSales,'money'),make('Cancellation rate',pct(row.cancelled,row.orders),'percent')];
    return [make('Cancelled orders',row.cancelled),make('Cancellation rate',pct(row.cancelled,row.orders),'percent'),
      make('Returned orders',row.returned),make('Return rate',pct(row.returned,row.orders),'percent'),make('Refusal rate',pct(row.refused,row.orders),'percent'),
      make('Refunds recorded',row.refunds,'money'),make('Recorded refunds plus return courier costs',number(row.refunds)+number(row.returnCost),'money')];
  }

  private dataset(module: Exclude<AdvancedModule,'funnel'>, window: Window, filters: Filters, low: number): Sql {
    const view = filters.view;
    if (module === 'inventory') {
      if (view === 'movements' || view === 'restocks' || view === 'adjustments') return sql`
        SELECT COALESCE(p.name,'Deleted product') label,m.quantityChange value,m.type movement,m.stockBefore,m.stockAfter,m.createdAt
        FROM inventory_movements m LEFT JOIN products p ON p.id=m.productId WHERE ${inWindow(sql`m.createdAt`,window)}
        ${view === 'restocks' ? sql`AND m.type IN ('RESTOCK','RETURN_RESTOCK','INITIAL_STOCK')` : empty}
        ${view === 'adjustments' ? sql`AND m.type='MANUAL_ADJUSTMENT'` : empty}
        ${filters.productId ? sql`AND m.productId=${filters.productId}` : empty}
        ${filters.categoryId ? sql`AND p.categoryId=${filters.categoryId}` : empty}`;
      return sql`${this.inventoryCte(window,filters)}
        SELECT name label,${['stock','low','out'].includes(view ?? '') ? sql`stock` : sql`unitsSold`} value,stock,valuation,unknownCostUnits,
          stock*${(window.end.getTime()-window.start.getTime())/86400000}/NULLIF(unitsSold,0) estimatedStockDays,
          CASE WHEN knownOpening THEN unitsSold/NULLIF(stock-(COALESCE(changesAfterStart,0)+COALESCE(changesAfterEnd,0))/2,0) END stockTurnover
        FROM inventory ${view === 'low' ? sql`WHERE stock BETWEEN 1 AND ${low}` : view === 'out' ? sql`WHERE stock=0` : empty}`;
    }
    if (module === 'delivery') {
      const field = view === 'districts' ? sql`COALESCE(district,'Unrecorded')` : sql`carrier`;
      return sql`${this.deliveryCte(window)} SELECT ${field} label,COUNT(*) value,COUNT(dispatched) dispatched,
        COUNT(CASE WHEN outcome='DELIVERED' THEN 1 END) delivered,COUNT(CASE WHEN outcome='FAILED' THEN 1 END) failed,
        COUNT(CASE WHEN outcome='RETURNED' THEN 1 END) returned,
        100*COUNT(CASE WHEN outcome='DELIVERED' THEN 1 END)/NULLIF(COUNT(CASE WHEN outcome IN ('DELIVERED','FAILED','RETURNED') THEN 1 END),0) deliverySuccessRate,
        AVG(CASE WHEN outcome='DELIVERED' AND resolved>=dispatched THEN TIMESTAMPDIFF(SECOND,dispatched,resolved)/86400 END) averageDays,
        SUM(deliveryCost) deliveryCost,SUM(returnCost) returnCost
        FROM shipments GROUP BY label`;
    }
    if (module === 'marketing') {
      if (view === 'coupons') return sql`SELECT o.couponCode label,COUNT(*) value,SUM(${revenue}) netSales,SUM(o.discount) discounts
        FROM orders o WHERE o.couponCode IS NOT NULL AND ${sales} AND ${inWindow(sql`o.createdAt`,window)} GROUP BY o.couponCode`;
      return sql`WITH visitors AS (
        SELECT c.trafficCampaign campaign,c.trafficSource source,c.trafficMedium medium,COUNT(DISTINCT c.id) visitors
        FROM shopping_carts c JOIN cart_activities e ON e.cartId=c.id WHERE ${inWindow(sql`e.createdAt`,window)}
          AND c.trafficCampaign IS NOT NULL GROUP BY campaign,source,medium
      ), orders_by_campaign AS (
        SELECT a.campaign,a.source,a.medium,COUNT(*) orders,SUM(${revenue}) netSales,
          COUNT(DISTINCT CASE WHEN NOT EXISTS (
            SELECT 1 FROM orders prior WHERE (prior.createdAt<o.createdAt OR (prior.createdAt=o.createdAt AND prior.id<o.id)) AND prior.orderStatus<>'CANCELLED'
              AND ((prior.userId IS NOT NULL AND prior.userId=o.userId) OR prior.customerEmail=o.customerEmail)
              AND ((prior.paymentMethod='COD' AND prior.orderStatus='DELIVERED') OR prior.paymentStatus IN ('PAID','PARTIAL_REFUND','REFUNDED'))
          ) THEN COALESCE(o.userId,LOWER(o.customerEmail)) END) acquiredCustomers
        FROM orders o JOIN marketing_attributions a ON a.orderId=o.id WHERE a.campaign IS NOT NULL
          AND ${sales} AND ${inWindow(sql`o.createdAt`,window)} GROUP BY a.campaign,a.source,a.medium
      ), costs AS (
        SELECT e.reference campaign,SUM(e.amount) amount FROM business_expenses e JOIN expense_categories c ON c.id=e.categoryId
        WHERE c.slug='marketing' AND e.reference IS NOT NULL AND ${inWindow(sql`e.incurredAt`,window)} GROUP BY e.reference
      ), dimensions AS (
        SELECT campaign,source,medium FROM visitors UNION SELECT campaign,source,medium FROM orders_by_campaign
        UNION SELECT campaign,NULL,NULL FROM costs WHERE campaign NOT IN (SELECT campaign FROM visitors UNION SELECT campaign FROM orders_by_campaign)
      ), activity AS (
        SELECT d.campaign,d.source,d.medium,COALESCE(v.visitors,0) visitors,COALESCE(o.orders,0) orders,o.netSales,o.acquiredCustomers
        FROM dimensions d LEFT JOIN visitors v ON v.campaign=d.campaign AND v.source<=>d.source AND v.medium<=>d.medium
        LEFT JOIN orders_by_campaign o ON o.campaign=d.campaign AND o.source<=>d.source AND o.medium<=>d.medium
      ) ${view === 'sources'
        ? sql`SELECT a.campaign label,a.visitors value,a.source,a.medium,a.orders,a.netSales attributedRevenue,a.acquiredCustomers FROM activity a`
        : sql`SELECT a.campaign label,SUM(a.visitors) value,SUM(a.orders) orders,SUM(a.netSales) attributedRevenue,
          SUM(a.acquiredCustomers) acquiredCustomers,MAX(c.amount) advertisingExpense,
          SUM(a.netSales)/NULLIF(MAX(c.amount),0) roas,MAX(c.amount)/NULLIF(SUM(a.acquiredCustomers),0) acquisitionCost
          FROM activity a LEFT JOIN costs c ON c.campaign=a.campaign GROUP BY a.campaign`}`;
    }
    if (module === 'discovery') {
      if (!view || view === 'terms') return sql`SELECT searchTerm label,COUNT(*) value,
        COUNT(CASE WHEN resultCount=0 THEN 1 END) zeroResults FROM cart_activities WHERE type='SEARCH_PERFORMED'
        AND searchTerm IS NOT NULL AND ${inWindow(sql`createdAt`,window)} GROUP BY searchTerm`;
      if (view === 'options') return sql`SELECT v.colorOption label,SUM(oi.quantity) value FROM order_items oi
        JOIN product_variants v ON v.id=oi.variantId JOIN orders o ON o.id=oi.orderId
        WHERE v.colorOption<>'Default' AND ${sales} AND ${inWindow(sql`o.createdAt`,window)} GROUP BY v.colorOption
        UNION ALL SELECT v.name label,SUM(oi.quantity) value FROM order_items oi JOIN product_variants v ON v.id=oi.variantId
        JOIN orders o ON o.id=oi.orderId WHERE LOWER(v.name) LIKE '%size%' AND ${sales} AND ${inWindow(sql`o.createdAt`,window)} GROUP BY v.name`;
      const type = view === 'wishlist' ? 'WISHLIST_ADDED' : 'SEARCH_PRODUCT_OPENED';
      return sql`WITH conversions AS (SELECT COALESCE(MAX(e.productName),'Removed product') label,COUNT(*) value,
        COUNT(DISTINCT e.cartId) carts,COUNT(DISTINCT CASE WHEN ${sales} AND o.createdAt>=e.createdAt
          AND EXISTS(SELECT 1 FROM order_items oi WHERE oi.orderId=o.id AND oi.productId=e.productId) THEN e.cartId END) purchases
        FROM cart_activities e JOIN shopping_carts c ON c.id=e.cartId LEFT JOIN orders o ON o.id=c.orderId
        WHERE e.type=${type} AND ${inWindow(sql`e.createdAt`,window)} GROUP BY e.productId)
        SELECT conversions.*,100*purchases/NULLIF(carts,0) conversionRate FROM conversions`;
    }
    if (module === 'returns') {
      if (view === 'reasons') return sql`SELECT reason label,COUNT(*) value,'Return' kind FROM order_returns
        WHERE ${inWindow(sql`requestedAt`,window)} GROUP BY reason
        UNION ALL SELECT COALESCE(NULLIF(reason,''),'Unrecorded') label,COUNT(*) value,outcome kind FROM courier_reports
        WHERE outcome IN ('FAILED','CANCELLED','RETURNED') AND ${inWindow(sql`COALESCE(resolvedAt,updatedAt)`,window)} GROUP BY reason,outcome`;
      if (view === 'products') return sql`SELECT MAX(oi.productName) label,SUM(i.quantity) value FROM order_return_items i
        JOIN order_items oi ON oi.id=i.orderItemId JOIN order_returns r ON i.returnId=r.id
        WHERE r.status IN ('RECEIVED','COMPLETED') AND ${inWindow(sql`r.requestedAt`,window)}
        GROUP BY i.productId,CASE WHEN i.productId IS NULL THEN oi.productName ELSE '' END`;
      return sql`SELECT DATE_FORMAT(DATE_ADD(o.createdAt,INTERVAL 6 HOUR),'%Y-%m-%d') label,COUNT(*) value,
        COUNT(CASE WHEN o.orderStatus='CANCELLED' THEN 1 END) cancelled,
        COUNT(CASE WHEN EXISTS(SELECT 1 FROM order_returns r WHERE r.orderId=o.id AND r.status IN ('RECEIVED','COMPLETED')) THEN 1 END) returns,
        SUM(o.refundedAmount) refunds FROM orders o WHERE ${inWindow(sql`o.createdAt`,window)} GROUP BY label`;
    }
    const field = view === 'divisions' ? sql`m.divisionName` : sql`m.districtName`;
    if (view === 'products') return sql`WITH ${districtMap} SELECT CONCAT(m.districtName,' · ',oi.productName) label,SUM(oi.quantity) value
      FROM orders o JOIN district_map m ON m.alias=LOWER(${district}) JOIN order_items oi ON oi.orderId=o.id
      WHERE ${sales} AND ${inWindow(sql`o.createdAt`,window)} GROUP BY m.districtName,oi.productName`;
    return sql`WITH ${districtMap}, first_purchase AS (
      SELECT COALESCE(o.userId,LOWER(o.customerEmail)) AS customerKey,MIN(o.createdAt) AS firstAt FROM orders o
      WHERE ${sales} GROUP BY customerKey
    ) SELECT ${field} label,COUNT(*) value,SUM(CASE WHEN ${sales} THEN ${revenue} ELSE 0 END) revenue,
      AVG(CASE WHEN ${sales} THEN ${revenue} END) averageOrderValue,
      100*SUM(o.orderStatus='CANCELLED')/COUNT(*) cancellationRate,
      100*SUM(COALESCE(c.outcome,o.orderStatus)='DELIVERED')/COUNT(*) deliverySuccessRate,
      COUNT(DISTINCT CASE WHEN f.firstAt=o.createdAt THEN f.customerKey END) newCustomers
      FROM orders o JOIN district_map m ON m.alias=LOWER(${district}) LEFT JOIN courier_reports c ON c.orderId=o.id
      LEFT JOIN first_purchase f ON f.customerKey=COALESCE(o.userId,LOWER(o.customerEmail))
      WHERE ${inWindow(sql`o.createdAt`,window)} GROUP BY label`;
  }
}
