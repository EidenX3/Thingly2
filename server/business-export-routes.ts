import type { Express, NextFunction, Request, RequestHandler, Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { AnalyticsServiceError } from './business-analytics.ts';
import { canExport, createExportJob, downloadChunks, listExports, ownedExport } from './business-export-jobs.ts';
import { writeDownload } from './business-export-formats.ts';
import { sheetsAvailable } from './business-export-sheets.ts';
import { datasetPermission, datasetRecordKeyLength } from './business-export-data.ts';
import { reportModules, recordDatasets, formats, selectedMetricOptions, type ExportSelection, type ReportModule, type RecordDataset } from '../src/lib/business-export-options.ts';
import { validateBody, validateParams } from './validation.ts';
import type { UserProfile } from '../src/lib/types.ts';

const moduleNames = Object.keys(reportModules) as ReportModule[];
const datasetNames = Object.keys(recordDatasets) as RecordDataset[];
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const requestSchema = z.strictObject({
  mode:z.enum(['performance','records']),format:z.enum(Object.keys(formats) as ExportSelection['format'][]),
  from:day,to:day,modules:z.array(z.enum(moduleNames)).max(moduleNames.length),datasets:z.array(z.enum(datasetNames)).max(datasetNames.length),
  metrics:z.partialRecord(z.enum(moduleNames),z.array(z.string().min(1).max(100)).max(25)).optional(),
  recordIds:z.partialRecord(z.enum(datasetNames),z.array(z.string().regex(/^[A-Za-z0-9_-]{1,191}(?::[A-Za-z0-9_-]{1,191})?$/)).min(1).max(100)).optional(),
  includeBreakdowns:z.boolean(),includeContact:z.boolean(),
}).superRefine((value,ctx) => {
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
      datasets:datasetNames.filter((key) => permissions.includes(datasetPermission(key))),
      contactAllowed:permissions.includes('manage_customers') && permissions.includes('manage_orders'),
    });
  }));
  app.get(base,admin,privateResponse,wrap(async (req,res) => {
    const user = actor(req);
    res.json({jobs:await listExports(db(),user.uid,user)});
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
  app.get(base + '/:id/download',admin,privateResponse,validateParams(idSchema),wrap(async (req,res) => {
    const user = actor(req);
    const database = db();
    const job = await ownedExport(database,req.params.id,user.uid,user);
    if (job.status !== 'READY' || !job.fileName || !job.contentType || !job.sizeBytes) {
      throw new AnalyticsServiceError('A downloadable file is not ready for this export.',409);
    }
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
