import type { Express, NextFunction, Request, RequestHandler, Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { AdvancedAnalyticsService, advancedModules } from './advanced-analytics.ts';
import { AnalyticsServiceError, makeAnalyticsDateRange } from './business-analytics.ts';
import { GA4Reporting, gaDimensions } from './ga4-reporting.ts';
import { validateBody, validateQuery } from './validation.ts';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const text = z.string().trim().min(1).max(200);
const identifier = z.string().regex(/^[a-zA-Z0-9_-]{1,191}$/);
const query = z.object({
  from: date.optional(), to: date.optional(), page: z.coerce.number().int().min(1).max(10000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25), search: text.optional(),
  device: z.enum(['desktop','mobile','tablet']).optional(), source: text.optional(), campaign: text.optional(),
  productId: identifier.optional(), categoryId: identifier.optional(), sort: z.enum(['highest','lowest','name']).optional(),
  view: z.string().regex(/^[a-z]+$/).max(30).optional(),
});
const config = z.object({ propertyId: z.string().regex(/^\d{1,20}$/), enabled: z.boolean() });
const number = z.number().finite().nonnegative().max(9999999999);
const courier = z.object({
  orderNumber: z.string().trim().max(40).regex(/^TH-[A-Z0-9]+$/i),
  outcome: z.enum(['PENDING','DELIVERED','FAILED','CANCELLED','RETURNED']),
  reason: text.optional(),
  dispatchedAt: z.string().datetime().optional(), resolvedAt: z.string().datetime().optional(),
  deliveryCost: number.optional(), returnCost: number.optional(),
}).refine((value) => !value.dispatchedAt || !value.resolvedAt || value.dispatchedAt <= value.resolvedAt, 'Resolution must follow dispatch.');
const returnInput = z.object({
  orderNumber: z.string().trim().max(40).regex(/^TH-[A-Z0-9]+$/i),
  orderItemId: identifier, reason: text, quantity: z.number().int().min(1).max(99),
});

function getRange(filters: z.infer<typeof query>) {
  try { return makeAnalyticsDateRange(filters); }
  catch (error) { throw new AnalyticsServiceError((error as Error).message, 400); }
}

export function registerAdvancedAnalytics(app: Express, database: () => PrismaClient, requireAdmin: (permission: string) => RequestHandler,
  limitAnalytics: RequestHandler, wrap: (handler: (req: Request, res: Response, next: NextFunction) => Promise<void>) => RequestHandler) {
  const base = '/api/admin/bi';
  const canView = requireAdmin('view_analytics');
  const canConfigure = requireAdmin('manage_settings');
  const canManageOrders = requireAdmin('manage_orders');
  const actorId = (req: unknown) => (req as { authUser: { uid: string } }).authUser.uid;

  app.get(base + '/ga4/status', canView, wrap(async (_req,res) => {
    res.json(await new GA4Reporting(database()).status());
  }));
  app.put(base + '/ga4/status', canConfigure, validateBody(config), wrap(async (req,res) => {
    res.json(await new GA4Reporting(database()).save(config.parse(req.body),actorId(req)));
  }));
  app.post(base + '/ga4/test', canConfigure, limitAnalytics, wrap(async (_req,res) => {
    res.json(await new GA4Reporting(database()).test());
  }));
  app.get(base + '/ga4/report', canView, limitAnalytics, validateQuery(query), wrap(async (req,res) => {
    const filter = query.parse(req.query);
    const view = filter.view && Object.hasOwn(gaDimensions,filter.view) ? filter.view as keyof typeof gaDimensions : 'sources';
    res.json(await new GA4Reporting(database()).report(getRange(filter),view,filter.page,filter.pageSize));
  }));
  app.get(base + '/courier/order', canManageOrders, validateQuery(z.object({ orderNumber: courier.shape.orderNumber })), wrap(async (req,res) => {
    const order = await database().order.findUnique({
      where: { orderNumber: String(req.query.orderNumber) },
      select: { orderNumber: true, trackingCarrier: true, courierReport: true, items: { select: { id: true, productName: true, variantName: true, quantity: true } } },
    });
    if (!order) throw new AnalyticsServiceError('Order number not found.', 404);
    res.json(order);
  }));
  app.put(base + '/courier/report', canManageOrders, validateBody(courier), wrap(async (req,res) => {
    const { orderNumber, dispatchedAt, resolvedAt, ...report } = courier.parse(req.body);
    const updated = await database().$transaction(async (tx) => {
      const order = await tx.order.findUnique({ where: { orderNumber }, select: { id: true } });
      if (!order) throw new AnalyticsServiceError('Order number not found.', 404);
      const values = { ...report, reason: report.reason ?? null, deliveryCost: report.deliveryCost ?? null, returnCost: report.returnCost ?? null,
        dispatchedAt: dispatchedAt ? new Date(dispatchedAt) : null, resolvedAt: resolvedAt ? new Date(resolvedAt) : null };
      const result = await tx.courierReport.upsert({ where: { orderId: order.id }, create: { orderId: order.id, ...values }, update: values });
      await tx.auditLog.create({ data: { actorUserId: actorId(req), action: 'COURIER_REPORT_UPDATED', entityType: 'order', entityId: order.id } });
      return result;
    });
    res.json(updated);
  }));
  app.post(base + '/returns/receive', canManageOrders, validateBody(returnInput), wrap(async (req,res) => {
    const input = returnInput.parse(req.body);
    const result = await database().$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{id:string}[]>`SELECT id FROM orders WHERE orderNumber=${input.orderNumber} FOR UPDATE`;
      const item = locked && await tx.orderItem.findFirst({ where: { id: input.orderItemId, orderId: locked.id } });
      if (!item || !locked) throw new AnalyticsServiceError('Order item not found.', 404);
      const recorded = await tx.orderReturnItem.aggregate({
        where: { orderItemId: item.id, orderReturn: { status: { in: ['REQUESTED','APPROVED','RECEIVED','COMPLETED'] } } }, _sum: { quantity: true },
      });
      if (input.quantity + (recorded._sum.quantity ?? 0)>item.quantity) throw new AnalyticsServiceError('This quantity exceeds the unreturned quantity.', 409);
      const created = await tx.orderReturn.create({ data: {
        orderId: locked.id,status: 'RECEIVED',reason: input.reason,reviewedById: actorId(req),
        items: { create: { orderItemId: item.id, productId: item.productId, variantId: item.variantId, quantity: input.quantity,
          unitPrice: item.unitPrice, unitCostSnapshot: item.unitCostSnapshot } },
      } });
      await tx.auditLog.create({ data: { actorUserId: actorId(req), action: 'ORDER_RETURN_RECEIVED', entityType: 'order_return', entityId: created.id } });
      return created;
    });
    res.status(201).json(result);
  }));
  app.put(base + '/inventory/threshold', canConfigure, validateBody(z.object({ threshold: z.number().int().min(1).max(10000) })), wrap(async (req,res) => {
    const threshold = Number(req.body.threshold);
    await database().$transaction([
      database().storeSetting.upsert({ where: { key: 'bi_inventory_low_stock' }, create: { key: 'bi_inventory_low_stock', value: threshold }, update: { value: threshold } }),
      database().auditLog.create({ data: { actorUserId: actorId(req), action: 'BI_INVENTORY_THRESHOLD_UPDATED', entityType: 'store_setting', entityId: 'bi_inventory_low_stock' } }),
    ]);
    res.json({ threshold });
  }));
  for (const module of advancedModules) {
    app.get(base + '/' + module, canView, validateQuery(query), wrap(async (req,res) => {
      const filters = query.parse(req.query);
      res.json(await new AdvancedAnalyticsService(database()).get(module,getRange(filters),filters));
    }));
  }
}
