import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import type { Order } from '../src/lib/types.ts';

const load = createRequire(import.meta.url);
const logoPaths = ['../dist/thingly-invoice-logo.jpeg', '../public/thingly-invoice-logo.jpeg']
  .map(path => fileURLToPath(new URL(path, import.meta.url)));
const ink = '#17182C';
const muted = '#505471';
const accent = '#4F46E5';
const tint = '#F0EFFF';
const rule = '#E0E2EF';
const left = 42;
const right = 553;
const width = right - left;
const bottom = 764;
const dateFormat = new Intl.DateTimeFormat('en-GB', {dateStyle:'long', timeZone:'Asia/Dhaka'});
const amountFormat = new Intl.NumberFormat('en-BD', {minimumFractionDigits:2, maximumFractionDigits:2});
const money = (amount:number) => '৳' + amountFormat.format(amount);
const statusLabel = (status:string) => status.toLowerCase().replaceAll('_',' ').replace(/^./, c => c.toUpperCase());
const bangla = /[\u0980-\u09ff]/u;

export async function invoicePdf(order:Order):Promise<Buffer> {
  const logo = logoPaths.find(path => existsSync(path));
  const pdf = new PDFDocument({size:'A4',margin:0,bufferPages:true,
    info:{Title:'Thingly invoice '+order.orderNumber,Author:'Thingly',CreationDate:new Date(order.createdAt)}});
  const chunks:Buffer[] = [];
  const done = new Promise<Buffer>((resolve,reject)=>{
    pdf.on('data',chunk=>chunks.push(chunk));
    pdf.on('end',()=>resolve(Buffer.concat(chunks)));
    pdf.on('error',reject);
  });
  pdf.registerFont('Bangla',load.resolve('@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-400-normal.woff'));

  function runs(value:string,size:number,bold=false) {
    return (value.match(/[\u0980-\u09ff]+|[^\u0980-\u09ff]+/gu) ?? []).map(text=>{
      const font = bangla.test(text)?'Bangla':bold?'Helvetica-Bold':'Helvetica';
      return {text,font,width:pdf.font(font).fontSize(size).widthOfString(text)};
    });
  }
  function text(value:string,x:number,y:number,size=10,color=ink,bold=false,align:'left'|'right'='left') {
    const parts = runs(value,size,bold);
    let start = align==='right'?x-parts.reduce((sum,part)=>sum+part.width,0):x;
    for(const part of parts){
      pdf.font(part.font).fontSize(size).fillColor(color).text(part.text,start,y,{lineBreak:false,baseline:'alphabetic'});
      start+=part.width;
    }
  }
  function wrap(value:string,max:number,size:number,bold=false) {
    const measure=(s:string)=>runs(s,size,bold).reduce((sum,part)=>sum+part.width,0);
    const words=value.replace(/[\x00-\x1f\x7f]/g,' ').trim().split(/\s+/u);
    const lines:string[]=[];
    let line='';
    for(const word of words){
      const candidate=line?line+' '+word:word;
      if(measure(candidate)<=max){line=candidate;continue}
      if(line) lines.push(line);
      line='';
      for(const {segment} of new Intl.Segmenter('bn',{granularity:'grapheme'}).segment(word)){
        if(line&&measure(line+segment)>max){lines.push(line);line=''}
        line+=segment;
      }
    }
    if(line)lines.push(line);
    return lines;
  }
  function divider(y:number){pdf.strokeColor(rule).lineWidth(0.7).moveTo(left,y).lineTo(right,y).stroke()}
  function brand(y:number){
    if(logo){
      pdf.image(logo,left-1,y-20,{fit:[132,39]});
    }else{
      text('Thingly',left,y+2,17,ink,true);
    }
  }
  function tableHeading(y:number){
    pdf.roundedRect(left,y,width,27,4).fill(tint);
    text('ITEM',left+12,y+17,8,accent,true);
    text('QTY',left+248,y+17,8,accent,true,'right');
    text('UNIT PRICE',left+361,y+17,8,accent,true,'right');
    text('AMOUNT',right-12,y+17,8,accent,true,'right');
    return y+27;
  }
  function nextPage(items:boolean){
    pdf.addPage();
    brand(52);
    text(order.orderNumber,right,54,10,muted,true,'right');
    divider(76);
    return items?tableHeading(91):100;
  }

  pdf.rect(0,0,pdf.page.width,7).fill(accent);
  brand(51);
  text('thingly.store',right,53,10,muted,false,'right');
  text('Invoice',left,112,34,ink,true);
  text(order.orderNumber,right,100,14,accent,true,'right');
  text(dateFormat.format(new Date(order.createdAt)),right,119,10,muted,false,'right');
  divider(139);

  const address=order.shippingAddress;
  const addressLines=[
    ...wrap(address?.fullName||order.customerName,260,11,true),
    ...[address?.line1,address?.line2,[address?.city,address?.district,address?.state]
      .filter((part,index,parts)=>part&&parts.indexOf(part)===index).join(', '),
      [address?.postalCode,address?.country].filter(Boolean).join(' ')].filter(Boolean).flatMap(value=>wrap(value!,260,9)),
  ];
  text('SHIP TO',left,161,8,accent,true);
  addressLines.forEach((line,index)=>text(line,left,181+index*13,index===0?11:9,index===0?ink:muted,index===0));
  const paymentX=left+309;
  text('PAYMENT',paymentX,161,8,accent,true);
  text(order.paymentMethod==='COD'?'Cash on delivery':'bKash',paymentX,181,11,ink,true);
  text(statusLabel(order.paymentStatus),paymentX,197,9,muted);
  text('Order status: '+statusLabel(order.fulfillmentStatus),paymentX,213,9,muted);

  let y = tableHeading(Math.max(235,180+addressLines.length*13+14));
  for(const [index,item] of order.items.entries()){
    const title=wrap(item.title,210,10,true);
    const details=wrap([item.variantName,item.sku,item.preorder?'Preorder':null].filter(Boolean).join('  |  '),210,8);
    const rowHeight=Math.max(43,20+title.length*13+details.length*11);
    const summaryRoom=index===order.items.length-1?224:0;
    if(y+rowHeight+summaryRoom>bottom)y=nextPage(true);
    if(index%2===1)pdf.rect(left,y,width,rowHeight).fill('#FAFAFD');
    title.forEach((value,i)=>text(value,left+12,y+16+i*13,10,ink,true));
    details.forEach((value,i)=>text(value,left+12,y+16+title.length*13+i*11,8,muted));
    text(String(item.quantity),left+248,y+16,10,ink,false,'right');
    text(money(item.price),left+361,y+16,10,ink,false,'right');
    text(money(item.price*item.quantity),right-12,y+16,10,ink,true,'right');
    y+=rowHeight;
    divider(y);
  }

  if(y+224>bottom)y=nextPage(false);
  y+=24;
  const totalX=left+286;
  text('ORDER SUMMARY',totalX,y,8,accent,true);
  const summary:[string,string][]=[
    ['Subtotal',money(order.subtotal)],
    ...(order.discountAmount?[['Discount','-'+money(order.discountAmount)] as [string,string]]:[]),
    ['Delivery',money(order.shippingAmount)],
    ['Tax',money(order.taxAmount)],
  ];
  for(const [label,value] of summary){
    y+=19;
    text(label,totalX,y,10,muted);
    text(value,right-12,y,10,ink,false,'right');
  }
  y+=11;
  pdf.roundedRect(totalX-12,y,right-totalX+12,38,6).fill(tint);
  text('Order total',totalX,y+24,11,accent,true);
  text(money(order.total),right-12,y+25,15,ink,true,'right');
  y+=54;
  if(order.refundedAmount){
    text('Refunded',totalX,y,9,muted);
    text(money(order.refundedAmount),right-12,y,9,muted,false,'right');
    y+=16;
  }
  const active=order.fulfillmentStatus!=='CANCELLED';
  if(active&&order.paymentMethod==='COD'&&order.paymentStatus==='UNPAID'){
    text('Payment is due on delivery.',left,y,9,muted);
  }else if(active&&order.paymentStatus==='PENDING_VERIFICATION'){
    text('bKash payment is awaiting verification.',left,y,9,muted);
  }else{
    text('Payment status is shown as of issue.',left,y,9,muted);
  }

  const pages=pdf.bufferedPageRange();
  for(let index=0;index<pages.count;index++){
    pdf.switchToPage(index);
    divider(796);
    text('Track your order',left,814,8,accent,true);
    pdf.link(left,804,65,13,'https://thingly.store/track-order');
    text('Amounts in BDT',left+80,814,8,muted);
    text(`${index+1} / ${pages.count}`,right,814,8,muted,false,'right');
  }
  pdf.end();
  return done;
}
