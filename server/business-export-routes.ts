import {dailyStatus,setDaily} from './daily-sheets.ts';
import type { Express, NextFunction, Request, RequestHandler, Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { AnalyticsServiceError } from './business-analytics.ts';
import { canExport, cancelExport, createExportJob, downloadChunks, listExports, ownedExport } from './business-export-jobs.ts';
import { writeDownload } from './business-export-formats.ts';
import { sheetsAvailable } from './business-export-sheets.ts';
import { datasetPermission, datasetRecordKeyLength, snapshotDatasets } from './business-export-data.ts';
import { beginSheetsOAuth, finishSheetsOAuth, revokeSheetsOAuth, sheetsOAuthConfigured, sheetsOAuthConnected } from './business-export-oauth.ts';
import { bangladeshDistricts } from '../src/lib/bangladesh-districts.ts';
import { reportModules, recordDatasets, formats, selectedMetricOptions, type ExportSelection, type ReportModule, type RecordDataset } from '../src/lib/business-export-options.ts';
import { validateBody, validateParams } from './validation.ts';
import type { UserProfile } from '../src/lib/types.ts';

const moduleNames = Object.keys(reportModules) as ReportModule[];
const datasetNames = Object.keys(recordDatasets) as RecordDataset[];
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const requestSchema = z.strictObject({
  mode:z.enum(['performance','records','custom']),format:z.enum(Object.keys(formats) as ExportSelection['format'][]),
  from:day,to:day,modules:z.array(z.enum(moduleNames)).max(moduleNames.length),datasets:z.array(z.enum(datasetNames)).max(datasetNames.length),
  metrics:z.partialRecord(z.enum(moduleNames),z.array(z.string().min(1).max(100)).max(25)).optional(),
  recordIds:z.partialRecord(z.enum(datasetNames),z.array(z.string().regex(/^[A-Za-z0-9_-]{1,191}(?::[A-Za-z0-9_-]{1,191})?$/)).min(1).max(100)).optional(),
  includeBreakdowns:z.boolean(),includeContact:z.boolean(),includeCharts:z.boolean().optional(),includeAggregates:z.boolean().optional(),
  scope:z.enum(['period','all','snapshot']).optional(),
  comparison:z.strictObject({from:day,to:day}).optional(),
  filters:z.strictObject({
    productId:z.string().regex(/^[\w-]{1,191}$/).optional(),categoryId:z.string().regex(/^[\w-]{1,191}$/).optional(),customerId:z.string().regex(/^[\w-]{1,191}$/).optional(),
    segment:z.enum(['new','returning']).optional(),status:z.enum(['PENDING','PROCESSING','SHIPPED','DELIVERED','CANCELLED']).optional(),
    paymentMethod:z.enum(['COD','ONLINE']).optional(),courier:z.string().trim().min(1).max(100).optional(),
    district:z.string().trim().min(1).max(100).optional(),division:z.string().refine((name) => Object.hasOwn(bangladeshDistricts,name)).optional(),
  }).optional(),
  sheets:z.strictObject({destination:z.enum(['configured','new','existing','refresh','append']),spreadsheetId:z.string().regex(/^[\w-]{10,120}$/).optional(),
    previousJobId:z.string().regex(/^[a-z0-9]{10,50}$/i).optional()}).optional(),
}).superRefine((value,ctx) => {
  const invalid = (path:string,message:string) => ctx.addIssue({code:'custom',path:[path],message});
  if (value.mode === 'custom' && !value.modules.length && !value.datasets.length) invalid('modules','Select analytics modules or datasets.');
  if (value.includeContact && !value.datasets.length) invalid('includeContact','Select detailed datasets to include contact fields.');
  if (value.scope==='snapshot' && (value.modules.length>0 || value.datasets.some((key) => !snapshotDatasets().includes(key)))) {
    invalid('scope','Snapshot exports support current reference datasets only.');
  }
  if (value.format==='csvFile' && (value.modules.length || value.datasets.length!==1)) invalid('format','Select exactly one dataset for a single CSV.');
  if (value.sheets && value.format!=='sheets') invalid('sheets','Workbook settings require the Google Sheets format.');
  if (value.sheets?.destination==='existing' && !value.sheets.spreadsheetId) invalid('sheets','Enter the spreadsheet ID.');
  if (['refresh','append'].includes(value.sheets?.destination ?? '') !== Boolean(value.sheets?.previousJobId)) invalid('sheets','Select a previous export for refresh or append.');
  if (value.sheets?.destination==='append' && (value.mode!=='records' || value.datasets.some((key) => snapshotDatasets().includes(key)) || value.recordIds || value.filters)) {
    invalid('sheets','Append supports unfiltered, period-based record datasets.');
  }
  if (value.mode === 'performance' && (!value.modules.length || value.datasets.length || value.includeContact || value.recordIds)) {
    ctx.addIssue({code:'custom',path:['modules'],message:'Select report modules for a performance report.'});
  }
  for (const [dataset,ids] of Object.entries(value.recordIds ?? {})) {
    const key = dataset as RecordDataset;
    if (!value.datasets.includes(key) || !ids.every((id) => id.split(':').length === datasetRecordKeyLength(key))) {
      ctx.addIssue({code:'custom',path:['recordIds',key],message:'Enter valid record IDs for the selected dataset.'});
    }
  }
  if (value.mode === 'records' && (!value.datasets.length || value.modules.length || value.metrics)) {
    ctx.addIssue({code:'custom',path:['datasets'],message:'Select operational datasets for a complete data export.'});
  }
  for (const [module,metrics] of Object.entries(value.metrics ?? {})) {
    const key = module as ReportModule;
    const allowed = selectedMetricOptions[key as keyof typeof selectedMetricOptions] as readonly string[] | undefined;
    if (!value.modules.includes(key) || !metrics.every((metric) => allowed?.includes(metric))) {
      ctx.addIssue({code:'custom',path:['metrics',key],message:'Select metrics for the requested report module.'});
    }
  }
});

const idSchema = z.object({id:z.string().regex(/^[a-z0-9]{10,50}$/i)});
type Wrap = (handler: (req:Request,res:Response,next:NextFunction) => Promise<void>) => RequestHandler;

export function registerExportCentre(app: Express, db: () => PrismaClient, admin: RequestHandler, wrap: Wrap) {
  const base = '/api/admin/business-exports';
  const actor = (request: Request) => (request as Request & {authUser:UserProfile}).authUser;
  const privateResponse: RequestHandler = (_req,res,next) => {
    res.setHeader('Cache-Control','private, no-store');
    next();
  };
  app.get(base + '/options',admin,privateResponse,wrap(async (req,res) => {
    const permissions = actor(req).permissions ?? [];
    res.json({
      sheetsConfigured:sheetsAvailable() && permissions.includes('manage_settings'),
      oauthConfigured:sheetsOAuthConfigured() && permissions.includes('manage_settings'),
      oauthConnected:permissions.includes('manage_settings') && await sheetsOAuthConnected(db(),actor(req).uid),
      snapshots:snapshotDatasets(),
      datasets:datasetNames.filter((key) => permissions.includes(datasetPermission(key))),
      contactAllowed:permissions.includes('manage_customers') && permissions.includes('manage_orders'),
    });
  }));
  app.post(base+'/google/connect',admin,privateResponse,wrap(async (req,res) => {
    const user=actor(req);
    if (!user.permissions?.includes('manage_settings')) throw new AnalyticsServiceError('Settings permission is required.',403);
    const flow=await beginSheetsOAuth(db(),user.uid);
    res.cookie('thingly_sheets_state',flow.cookie,{httpOnly:true,sameSite:'lax',secure:flow.secure,maxAge:600000,path:base+'/google/callback'});
    res.json({url:flow.url});
  }));
  app.get(base+'/google/callback',privateResponse,wrap(async (req,res) => {
    const cookie=req.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith('thingly_sheets_state='))?.split('=')[1] ?? '';
    res.clearCookie('thingly_sheets_state',{httpOnly:true,sameSite:'lax',path:base+'/google/callback'});
    if (typeof req.query.code!=='string' || typeof req.query.state!=='string') {
      res.redirect(303,'/admin/business-intelligence/exports?sheets=failed');
      return;
    }
    try { res.redirect(303,await finishSheetsOAuth(db(),cookie,req.query.state,req.query.code)); }
    catch { res.redirect(303,'/admin/business-intelligence/exports?sheets=failed'); }
  }));
  app.delete(base+'/google/connection',admin,privateResponse,wrap(async (req,res) => {
    await revokeSheetsOAuth(db(),actor(req).uid);
    res.sendStatus(204);
  }));
  app.get(base+'/templates',admin,privateResponse,wrap(async (req,res) => {
    const user=actor(req);
    const rows=await db().storeSetting.findMany({where:{key:{startsWith:'business-export-template:'+user.uid+':'}},select:{id:true,value:true},take:25,orderBy:{updatedAt:'desc'}});
    res.json({templates:rows.map(({id,value}) => ({id,...(value as unknown as {name:string;selection:ExportSelection})})).filter((template) => canExport(user,template.selection))});
  }));
  app.post(base+'/templates',admin,privateResponse,validateBody(z.strictObject({name:z.string().trim().min(1).max(60),selection:requestSchema})),wrap(async (req,res) => {
    const user=actor(req);
    const selection=requestSchema.parse(req.body.selection);
    if (!canExport(user,selection)) throw new AnalyticsServiceError('You do not have permissions for this template.',403);
    const prefix='business-export-template:'+user.uid+':';
    const name=String(req.body.name);
    const key=prefix+Buffer.from(name,'utf8').toString('base64url');
    if (key.length>190) throw new AnalyticsServiceError('Use a shorter template name.',400);
    const value={name,selection};
    const saved=await db().$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id=${user.uid} FOR UPDATE`;
      if (!await tx.storeSetting.findUnique({where:{key}}) && await tx.storeSetting.count({where:{key:{startsWith:prefix}}})>=25) {
        throw new AnalyticsServiceError('Delete a saved template before adding another.',409);
      }
      return tx.storeSetting.upsert({where:{key},create:{key,value},update:{value}});
    });
    res.status(201).json({id:saved.id,...value});
  }));
  app.delete(base+'/templates/:id',admin,privateResponse,validateParams(idSchema),wrap(async (req,res) => {
    await db().storeSetting.deleteMany({where:{id:req.params.id,key:{startsWith:'business-export-template:'+actor(req).uid+':'}}});
    res.sendStatus(204);
  }));
  app.get(base,admin,privateResponse,wrap(async (req,res) => {
    const user = actor(req);
    res.json({jobs:await listExports(db(),user.uid,user),
      daily:user.permissions?.includes('manage_settings') ? await dailyStatus(db()) : undefined});
  }));
  const dailyBody=z.strictObject({enabled:z.boolean()});
  app.put(base+'/daily',admin,privateResponse,validateBody(dailyBody),wrap(async(req,res)=>{
    const user=actor(req);
    if(!user.permissions?.includes('manage_settings')) throw new AnalyticsServiceError('Settings permission is required.',403);
    res.json(await setDaily(db(),user.uid,dailyBody.parse(req.body).enabled));
  }));
  app.post(base,admin,privateResponse,validateBody(requestSchema),wrap(async (req,res) => {
    const user = actor(req);
    const parsed = requestSchema.parse(req.body);
    const selection: ExportSelection = {
      ...parsed,modules:[...new Set(parsed.modules)],datasets:[...new Set(parsed.datasets)],
    };
    if (!canExport(user,selection)) throw new AnalyticsServiceError('Your admin account does not have permission for this export.',403);
    res.status(202).json(await createExportJob(db(),user.uid,selection));
  }));
  app.post(base+'/:id/cancel',admin,privateResponse,validateParams(idSchema),wrap(async (req,res) => {
    const user=actor(req);
    await cancelExport(db(),await ownedExport(db(),req.params.id,user.uid,user));
    res.sendStatus(204);
  }));
  app.post(base+'/:id/retry',admin,privateResponse,validateParams(idSchema),wrap(async (req,res) => {
    const user=actor(req);
    const job=await ownedExport(db(),req.params.id,user.uid,user);
    if (!['FAILED','CANCELLED'].includes(job.status)) throw new AnalyticsServiceError('Only failed or cancelled exports can be retried.',409);
    res.status(202).json(await createExportJob(db(),user.uid,requestSchema.parse(job.selection)));
  }));
  app.get(base + '/:id/download',admin,privateResponse,validateParams(idSchema),wrap(async (req,res) => {
    const user = actor(req);
    const database = db();
    const job = await ownedExport(database,req.params.id,user.uid,user);
    if (job.status !== 'READY' || !job.fileName || !job.contentType || !job.sizeBytes) {
      throw new AnalyticsServiceError('A downloadable file is not ready for this export.',409);
    }
    res.once('finish',() => {
      void database.auditLog.create({data:{actorUserId:user.uid,action:'BUSINESS_EXPORT_DOWNLOADED',entityType:'business_export',entityId:job.id}})
        .catch(() => console.error('Business export download audit could not be saved',job.id));
    });
    res.setHeader('Content-Type',job.contentType);
    res.setHeader('Content-Length',job.sizeBytes);
    res.attachment(job.fileName);
    res.setHeader('Content-Type',job.contentType);
    try {
      for await (const bytes of downloadChunks(database,job.id)) {
        await writeDownload(res,bytes);
      }
      res.end();
    } catch (error) {
      if (res.headersSent || res.destroyed) { res.destroy(); return; }
      throw error;
    }
  }));
}
