import type { PrismaClient } from '@prisma/client';
import { escapeHtml } from './public-pages.ts';
import { mailReady } from './receipts.ts';

const trackingUrl = 'https://thingly.store/track-order';
const maxAttempts = 6;
// Keep retries within Resend's idempotency window.
const retryWindowMs = 23 * 60 * 60 * 1000;

export async function sendDueFulfillmentEmails(db: PrismaClient) {
  if (!mailReady()) return;

  const queue = db.orderFulfillmentEmail;
  const due = await queue.findMany({
    where: { dueAt: { lte: new Date() }, sentAt: null, attempts: { lt: maxAttempts } },
    orderBy: { dueAt: 'asc' },
    take: 5,
    select: { id: true, attempts: true },
  });

  for (const job of due) {
    const where = { id: job.id };
    const lease = await queue.updateMany({
      where: { ...where, attempts: job.attempts, dueAt: { lte: new Date() }, sentAt: null },
      data: { attempts: { increment: 1 }, dueAt: new Date(Date.now() + 120_000 * 2 ** job.attempts) },
    });
    if (!lease.count) continue;

    try {
      const row = await queue.findUnique({
        where,
        include: { order: { select: { orderNumber: true, customerEmail: true, orderStatus: true } } },
      });
      if (!row) continue;
      if (row.order.orderStatus !== row.kind || Date.now() - row.createdAt.getTime() >= retryWindowMs) {
        await queue.update({ where, data: { dueAt: null } });
        continue;
      }

      const shipped = row.kind === 'SHIPPED';
      const heading = shipped ? 'Your order has shipped' : 'Your order has been delivered';
      const message = shipped
        ? `Order ${row.order.orderNumber} is on its way.`
        : `Order ${row.order.orderNumber} has been marked as delivered. Thank you for shopping with Thingly.`;
      const tracking = [row.carrier && `Carrier: ${row.carrier}`, row.trackingNumber && `Tracking number: ${row.trackingNumber}`]
        .filter((line): line is string => Boolean(line));
      const linkText = shipped ? 'Track your order' : 'View order details';
      const orderUrl = shipped ? trackingUrl : 'https://thingly.store/account?tab=orders';
      const deliveryHelp = 'If your package hasn’t arrived, contact us at https://thingly.store/contact.';
      const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#f5f5fa;color:#17182c;font-family:Arial,sans-serif">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:20px">
    <table role="presentation" width="480" cellspacing="0" cellpadding="0" style="width:100%;max-width:480px;background:#fff;border-top:4px solid #5446e8">
      <tr><td style="padding:28px;line-height:1.55">
        <img src="https://thingly.store/thingly-invoice-logo.jpeg" alt="Thingly" width="118" style="display:block;width:118px;height:auto;border:0">
        <h1 style="font-size:24px;line-height:1.25;margin:24px 0 12px">${heading}</h1>
        <p style="margin:0 0 16px">${escapeHtml(message)}</p>
        ${tracking.map(line => `<p style="margin:4px 0;overflow-wrap:anywhere">${escapeHtml(line)}</p>`).join('')}
        <p style="margin:20px 0 0"><a href="${orderUrl}" style="display:inline-block;background:#4035ba;color:#fff;padding:11px 18px;border-radius:6px;text-decoration:none;font-weight:bold">${linkText}</a></p>
        ${shipped ? '' : '<p style="margin:16px 0 0;font-size:14px">If your package hasn’t arrived, <a href="https://thingly.store/contact" style="color:#4035ba">contact us</a>.</p>'}
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        signal: AbortSignal.timeout(12_000),
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `fulfillment/${job.id}`,
        },
        body: JSON.stringify({
          from: process.env.ORDER_EMAIL_FROM!.trim(),
          to: [row.order.customerEmail],
          subject: `${heading} · ${row.order.orderNumber} | Thingly`,
          text: [message, ...tracking, `${linkText}: ${orderUrl}`, ...(shipped ? [] : [deliveryHelp])].join('\n'),
          html,
        }),
      });
      if (!response.ok) throw new Error('Mail provider rejected fulfillment email');
      await queue.update({ where, data: { sentAt: new Date(), dueAt: null } });
    } catch {
      console.error(JSON.stringify({ event: 'fulfillment_email_failed', attempt: job.attempts + 1, final: job.attempts + 1 === maxAttempts }));
    }
  }
}

export function startFulfillmentEmailWorker(db: PrismaClient) {
  if (!mailReady()) return;
  const run = () => sendDueFulfillmentEmails(db).catch(() => console.error('Fulfillment email queue unavailable'));
  void run();
  setInterval(run, 30_000).unref();
}
