import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { mapOrderToDto } from './mappers.ts';
import { escapeHtml } from './public-pages.ts';

import { invoicePdf } from './invoice.ts';
export { invoicePdf } from './invoice.ts';

export const receiptHash = (value:string) => createHash('sha256').update(value).digest('hex');
export const mailReady = () => Boolean(process.env.RESEND_API_KEY?.trim() && process.env.ORDER_EMAIL_FROM?.trim());
const money = (value:number) => '\u09f3' + value.toFixed(2);
const trackOrderUrl = 'https://thingly.store/track-order';

function confirmationHtml(orderNumber:string,total:number,status:string,hasPreorder:boolean){
  return `<!doctype html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#f5f5fa;color:#17182c;font-family:Arial,sans-serif">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f5fa">
    <tr><td align="center" style="padding:16px">
      <table role="presentation" width="420" cellspacing="0" cellpadding="0" style="width:100%;max-width:420px;background:#fff">
        <tr><td>
          <img src="https://thingly.store/thingly-order-thanks.jpeg"
            alt="Thingly. Thank you for your order." width="420"
            style="display:block;width:100%;max-width:420px;height:auto;border:0">
        </td></tr>
        <tr><td style="padding:24px;line-height:1.5">
          <h1 style="font-size:21px;margin:0 0 12px">Order ${escapeHtml(orderNumber)} received</h1>
          <p style="margin:0 0 10px"><strong>Order total</strong> ${escapeHtml(money(total))}</p>
          <p style="margin:0 0 12px">${escapeHtml(status)}</p>
          ${hasPreorder?'<p style="margin:0 0 12px">Preorder items will ship when stock arrives.</p>':''}
          <p style="margin:0 0 16px">Your PDF invoice is attached.</p>
          <a href="${trackOrderUrl}" style="color:#4035ba;font-weight:bold">Track your order</a>
          <p style="margin:8px 0 0;font-size:13px;color:#505471">Use your verified checkout email to view order details.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

// Lease a committed order. Provider idempotency covers retries after a lost response.
export async function sendDueReceipts(db:PrismaClient) {
  if(!mailReady()) return;
  const due=await db.order.findMany({where:{mailDue:{lte:new Date()},mailSentAt:null,mailAttempts:{lt:6}},
    orderBy:{mailDue:'asc'},take:5,select:{id:true,mailAttempts:true}});
  for(const job of due) {
    const lease=await db.order.updateMany({where:{...job,mailDue:{lte:new Date()},mailSentAt:null},
      data:{mailAttempts:{increment:1},mailDue:new Date(Date.now()+60000*2**(job.mailAttempts+1))}});
    if(!lease.count) continue;
    try {
      const row=await db.order.findUniqueOrThrow({where:{id:job.id},include:{items:true}});
      if(row.orderStatus==='CANCELLED'||row.paymentStatus==='REJECTED'||Date.now()-row.createdAt.getTime()>86400000) {
        await db.order.update({where:{id:row.id},data:{mailDue:null}});
        continue;
      }
      const order=mapOrderToDto(row);
      const file=await invoicePdf(order);
      const status=order.paymentMethod==='COD'?'Cash on delivery.':order.paymentStatus==='PENDING_VERIFICATION'?'Your bKash payment awaits verification. Please allow up to one hour.':'Payment status: '+order.paymentStatus;
      const hasPreorder = order.items.some(item => item.preorder);
      const response=await fetch('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(12000),
        headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY!.trim(),'Content-Type':'application/json','Idempotency-Key':'order/'+row.id},
        body:JSON.stringify({from:process.env.ORDER_EMAIL_FROM!.trim(),to:[row.customerEmail],
          subject:'Thingly order received - '+row.orderNumber,
          text:'Thank you for ordering from Thingly. We received order '+row.orderNumber+' for '+money(order.total)+'.\n'+status+
            (hasPreorder?'\nPreorder items will ship when stock arrives.':'')+
            '\nYour invoice is attached. Track your order at https://thingly.store/track-order using your verified checkout email.',
          html:confirmationHtml(row.orderNumber,order.total,status,hasPreorder),
          attachments:[{filename:row.orderNumber+'.pdf',content:file.toString('base64')}]})});
      if(!response.ok) throw new Error('Mail provider rejected request');
      await db.order.update({where:{id:job.id},data:{mailSentAt:new Date(),mailDue:null}});
    } catch {
      console.error(JSON.stringify({event:'receipt_delivery_failed',attempt:job.mailAttempts+1,final:job.mailAttempts===5}));
    }
  }
}

export function startReceiptWorker(db:PrismaClient) {
  const run=()=>sendDueReceipts(db).catch(()=>console.error('Receipt queue unavailable'));
  if(mailReady()) { void run(); setInterval(run,30000).unref(); }
  // Keep counts and funnel history without retaining abandoned contact data.
  if(process.env.CART_CONTACT_RETENTION_DAYS!=='30') return;
  const scrub=()=>db.shoppingCart.updateMany({where:{orderId:null,lastActivityAt:{lt:new Date(Date.now()-30*86400000)},
    OR:[{customerName:{not:null}},{customerPhone:{not:null}},{customerEmail:{not:null}},{userId:{not:null}}]},
    data:{customerName:null,customerEmail:null,customerPhone:null,userId:null,sessionHash:null}})
    .catch(()=>console.error('Cart contact cleanup unavailable'));
  void scrub();
  setInterval(scrub,86400000).unref();
}
