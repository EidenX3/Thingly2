import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import PDFDocument from 'pdfkit';
import type { PrismaClient } from '@prisma/client';
import type { Order } from '../src/lib/types.ts';
import { mapOrderToDto } from './mappers.ts';

const load = createRequire(import.meta.url);
export const receiptHash = (value:string) => createHash('sha256').update(value).digest('hex');
export const mailReady = () => Boolean(process.env.RESEND_API_KEY?.trim() && process.env.ORDER_EMAIL_FROM?.trim());
const money = (value:number) => '\u09f3' + value.toFixed(2);

export async function invoicePdf(order:Order) {
  const pdf = new PDFDocument({ size:'A4', margin:46, info:{Title:'Thingly invoice '+order.orderNumber,CreationDate:new Date(order.createdAt)} });
  const chunks:Buffer[] = [];
  const done = new Promise<Buffer>((resolve,reject)=>{
    pdf.on('data', b=>chunks.push(b));
    pdf.on('end',()=>resolve(Buffer.concat(chunks)));
    pdf.on('error',reject);
  });
  pdf.registerFont('Bangla',load.resolve('@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-400-normal.woff'));
  function line(value:string, size=11, bold=false) {
    const parts = value.replace(/[\x00-\x1f\x7f]/g,' ').match(/[\u0980-\u09ff]+|[^\u0980-\u09ff]+/gu) ?? [];
    parts.forEach((part,i)=>pdf.font(/[\u0980-\u09ff]/u.test(part)?'Bangla':bold?'Helvetica-Bold':'Helvetica')
      .fontSize(size).text(part,{continued:i<parts.length-1,lineGap:3}));
    pdf.moveDown(0.45);
  }
  pdf.fillColor('#34298c');
  line('THINGLY     /     INVOICE',20,true);
  pdf.fillColor('#202036');
  line(order.orderNumber+'     |     '+new Date(order.createdAt).toLocaleDateString('en-GB',{timeZone:'Asia/Dhaka'}),13,true);
  line('Billed to '+order.customerName);
  line((order.paymentMethod==='COD'?'Cash on delivery':'bKash')+'   /   '+order.paymentStatus.replaceAll('_',' ')+'   /   '+order.fulfillmentStatus);
  pdf.moveDown();
  for (const item of order.items) {
    if(pdf.y>685) pdf.addPage();
    line([item.title,item.variantName].filter(Boolean).join(' - '),12,true);
    line(item.sku+'    '+item.quantity+' x '+money(item.price)+'    =    '+money(item.price*item.quantity));
  }
  if(pdf.y>540) pdf.addPage();
  pdf.moveDown();
  line('Subtotal     '+money(order.subtotal));
  line('Discount     -'+money(order.discountAmount));
  line('Delivery     '+money(order.shippingAmount)+'     |     Tax     '+money(order.taxAmount));
  line('Order total     '+money(order.total),15,true);
  if(order.refundedAmount) line('Refunded     '+money(order.refundedAmount));
  line('Amounts in BDT. Payment status is shown as of issue. This invoice does not confirm settlement.',9);
  line('thingly.store/track-order',10,true);
  pdf.end();
  return done;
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
      const response=await fetch('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(12000),
        headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY!.trim(),'Content-Type':'application/json','Idempotency-Key':'order/'+row.id},
        body:JSON.stringify({from:process.env.ORDER_EMAIL_FROM!.trim(),to:[row.customerEmail],
          subject:'Thingly order received - '+row.orderNumber,
          text:'Thank you for ordering from Thingly. We received order '+row.orderNumber+' for '+money(order.total)+'.\n'+status+'\nYour invoice is attached. Track your order at https://thingly.store/track-order using your verified checkout email.',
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
