import { Prisma, type PrismaClient } from '@prisma/client';
import type { ExportSelection } from '../src/lib/business-export-options.ts';
import { makeAnalyticsDateRange } from './business-analytics.ts';

export async function exportRange(db: PrismaClient, selection: ExportSelection) {
  let from = selection.from;
  if (selection.scope === 'all') {
    const [row] = await db.$queryRaw<{ first: Date | null }[]>(Prisma.sql`
      SELECT MIN(earliest) AS first FROM (
        SELECT MIN(createdAt) AS earliest FROM orders
        UNION ALL SELECT MIN(createdAt) FROM users WHERE role='CUSTOMER'
        UNION ALL SELECT MIN(incurredAt) FROM business_expenses
        UNION ALL SELECT MIN(createdAt) FROM payments
        UNION ALL SELECT MIN(createdAt) FROM refund_records
        UNION ALL SELECT MIN(createdAt) FROM order_status_history
        UNION ALL SELECT MIN(createdAt) FROM shopping_carts
        UNION ALL SELECT MIN(firstAddedAt) FROM cart_lines
        UNION ALL SELECT MIN(createdAt) FROM cart_activities
        UNION ALL SELECT MIN(createdAt) FROM inventory_movements
        UNION ALL SELECT MIN(capturedAt) FROM marketing_attributions
        UNION ALL SELECT MIN(requestedAt) FROM order_returns
        UNION ALL SELECT MIN(createdAt) FROM addresses
        UNION ALL SELECT MIN(createdAt) FROM coupon_redemptions
        UNION ALL SELECT MIN(createdAt) FROM reviews
        UNION ALL SELECT MIN(createdAt) FROM review_media
      ) history
    `);
    from = row?.first ? new Date(row.first.getTime()+21600000).toISOString().slice(0,10) : selection.to;
    if (from > selection.to) from = selection.to;
  }
  const range = makeAnalyticsDateRange({from,to:selection.to,allowLongRange:true});
  if (selection.comparison) {
    const comparison = makeAnalyticsDateRange({...selection.comparison,allowLongRange:true});
    range.previousStart = comparison.start;
    range.previousEndExclusive = comparison.endExclusive;
  }
  return range;
}
