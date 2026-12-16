import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { reportModules, type ExportSelection } from '../src/lib/business-export-options.ts';
import { AnalyticsServiceError } from './business-analytics.ts';
import { sheetsAvailable } from './business-export-sheets.ts';

const key='business_daily_sheets';
const day=86400000;
type Schedule={
  enabled:boolean; owner:string; workbook:string; namespace:string;
  job?:string; through?:string; attempts?:number; retryAfter?:number; success?:string;
};
const workbook=()=>process.env.BUSINESS_EXPORT_SHEET_ID?.trim()||'';
const read=async(db:Prisma.TransactionClient)=> (await db.storeSetting.findUnique({where:{key}}))?.value as Schedule|undefined;

export function dailyRange(now:Date,immediate=false) {
  // Dhaka 06:00 is UTC midnight. On first activation include the latest completed local day.
  const end=Math.floor((now.getTime()+(immediate?6*3600000:0))/day)*day;
  const date=(days:number)=>new Date(end-days*day).toISOString().slice(0,10);
  return {from:date(30),to:date(1)};
}

export async function dailyStatus(db:PrismaClient) {
  const state=await read(db);
  return {enabled:!!state?.enabled,success:state?.success,
    changed:!!state?.enabled&&state.workbook!==workbook()};
}

export async function setDaily(db:PrismaClient,owner:string,enabled:boolean) {
  if(enabled&&!sheetsAvailable()) throw new AnalyticsServiceError('Configure the business workbook first.',409);
  await db.$transaction(async tx=>{
    await tx.storeSetting.upsert({where:{key},create:{key,value:{enabled:false,namespace:randomUUID()}},update:{}});
    await tx.$queryRaw`SELECT id FROM store_settings WHERE \`key\`=${key} FOR UPDATE`;
    const state=(await read(tx))!;
    if(state.enabled===enabled) return;
    const value=enabled ? {enabled,owner,workbook:workbook(),namespace:state.namespace} : {...state,enabled};
    await tx.storeSetting.update({where:{key},data:{value}});
    await tx.auditLog.create({data:{actorUserId:owner,action:enabled?'DAILY_SHEETS_ENABLED':'DAILY_SHEETS_PAUSED',entityType:'store_setting',entityId:key}});
  });
  if(enabled) await queueDaily(db);
  return dailyStatus(db);
}

export async function queueDaily(db:PrismaClient,now=new Date()) {
  if(!sheetsAvailable()||!(await read(db))?.enabled) return;
  return db.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM store_settings WHERE \`key\`=${key} FOR UPDATE`;
    const state=await read(tx);
    if(!state?.enabled||state.workbook!==workbook()) return;
    const range=dailyRange(now,!state.through || state.through>dailyRange(now).to);
    if(state.through && state.through>range.to || state.success && state.success>=range.to) return;
    const last=state.job && await tx.businessExportJob.findUnique({where:{id:state.job}});
    if(last && ['RUNNING','QUEUED'].includes(last.status)) return;
    const attempts=state.through===range.to ? state.attempts??0 : 0;
    if(attempts && (attempts>=3 || (state.retryAfter??0)>now.getTime() || last&&last.status==='CANCELLED')) return;
    const user=await tx.user.findUnique({where:{id:state.owner},include:{adminPermissions:true}});
    if(user?.role!=='ADMIN'||user.accountStatus!=='ACTIVE'||!['view_analytics','manage_settings'].every(p=>user.adminPermissions.some(a=>a.permission===p))) return;
    if(await tx.businessExportJob.count({where:{ownerId:state.owner,status:{in:['QUEUED','RUNNING']}}})>=2) return;
    const selection:ExportSelection & {daily:true}={daily:true,...range,mode:'performance',format:'sheets',scope:'period',
      modules:Object.keys(reportModules) as ExportSelection['modules'],datasets:[],includeBreakdowns:true,includeContact:false};
    const job=await tx.businessExportJob.create({data:{ownerId:state.owner,selection:selection as unknown as Prisma.InputJsonValue,expiresAt:new Date(now.getTime()+day)}});
    await tx.storeSetting.update({where:{key},data:{value:{...state,job:job.id,through:range.to,attempts:attempts+1,retryAfter:now.getTime()+900000}}});
    await tx.auditLog.create({data:{actorUserId:state.owner,action:'DAILY_SHEETS_QUEUED',entityType:'business_export',entityId:job.id,metadata:range}});
    return job.id;
  });
}

export async function dailyNamespace(db:Prisma.TransactionClient,id:string) {
  const state=await read(db);
  if(!state?.enabled||state.job!==id||state.workbook!==workbook()) throw new AnalyticsServiceError('Daily refresh paused or workbook changed.',409);
  return state.namespace;
}

export async function finishDaily(tx:Prisma.TransactionClient,id:string) {
  await tx.$queryRaw`SELECT id FROM store_settings WHERE \`key\`=${key} FOR UPDATE`;
  const state=await read(tx);
  if(state?.job===id) await tx.storeSetting.update({where:{key},data:{value:{...state,success:state.through!}}});
}
