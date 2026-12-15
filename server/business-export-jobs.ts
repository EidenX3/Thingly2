import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { Prisma, type BusinessExportJob, type PrismaClient } from '@prisma/client';
import type { ExportSelection, RecordDataset } from '../src/lib/business-export-options.ts';
import { datasetPermission, operationalDataset, type Dataset } from './business-export-data.ts';
import { comparisonDates, performanceReport, reportTable } from './business-export-reports.ts';
import { AnalyticsServiceError, makeAnalyticsDateRange } from './business-analytics.ts';
import { localFormats, renderExport } from './business-export-formats.ts';
import { sheetsAvailable, writeSheets } from './business-export-sheets.ts';

const lifetime = 24 * 60 * 60 * 1000;
const leaseTime = 5 * 60 * 1000;
const chunkSize = 256 * 1024;
const maxBytes = 100 * 1024 * 1024;
type ExportActor = { role: string; permissions?: readonly string[] };

export function exportPermissions(selection: ExportSelection): string[] {
  const keys = ['view_analytics'];
  if (selection.mode === 'records') keys.push(...selection.datasets.map(datasetPermission));
  if (selection.includeContact) keys.push('manage_customers','manage_orders');
  if (selection.format === 'sheets') keys.push('manage_settings');
  return [...new Set(keys)];
}

export function canExport(actor: ExportActor, selection: ExportSelection): boolean {
  return actor.role === 'ADMIN' && exportPermissions(selection).every((key) => actor.permissions?.includes(key));
}

export function viewExport(job: BusinessExportJob) {
  return {
    id:job.id, status:job.status, progress:job.progress, error:job.error, fileName:job.fileName, externalUrl:job.externalUrl,
    sizeBytes:job.sizeBytes, createdAt:job.createdAt, expiresAt:job.expiresAt,
    mode: (job.selection as unknown as ExportSelection).mode, format: (job.selection as unknown as ExportSelection).format,
    from: (job.selection as unknown as ExportSelection).from, to: (job.selection as unknown as ExportSelection).to,
  };
}

export async function createExportJob(db: PrismaClient, ownerId: string, selection: ExportSelection) {
  try { makeAnalyticsDateRange(selection); }
  catch (error) { throw new AnalyticsServiceError(error instanceof Error ? error.message : 'Invalid reporting period.',400); }
  if (selection.format === 'sheets' && !sheetsAvailable()) throw new AnalyticsServiceError('Google Sheets export needs a configured destination and service account.',409);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id=${ownerId} FOR UPDATE`;
    const count = await tx.businessExportJob.count({ where:{ownerId,status:{in:['QUEUED','RUNNING']},expiresAt:{gt:new Date()}} });
    if (count >= 2) throw new AnalyticsServiceError('Wait for an existing export to finish before queuing another.',429);
    const job = await tx.businessExportJob.create({ data:{ownerId,selection:selection as unknown as Prisma.InputJsonValue,expiresAt:new Date(Date.now()+lifetime)} });
    await tx.auditLog.create({ data:{ actorUserId:ownerId,action:'BUSINESS_EXPORT_REQUESTED',entityType:'business_export',entityId:job.id,
      metadata:{ mode:selection.mode,format:selection.format,contact:selection.includeContact } } });
    return viewExport(job);
  });
}

export async function ownedExport(db: PrismaClient, id: string, ownerId: string, actor: ExportActor) {
  const job = await db.businessExportJob.findFirst({ where:{id,ownerId,expiresAt:{gt:new Date()}} });
  if (!job) throw new AnalyticsServiceError('This export was not found or has expired.',404);
  if (!canExport(actor,job.selection as unknown as ExportSelection)) throw new AnalyticsServiceError('You no longer have the permissions for this export.',403);
  return job;
}

export async function listExports(db: PrismaClient, ownerId: string, actor: ExportActor) {
  const jobs = await db.businessExportJob.findMany({where:{ownerId,expiresAt:{gt:new Date()}},orderBy:{createdAt:'desc'},take:25});
  return jobs.filter((job) => canExport(actor,job.selection as unknown as ExportSelection)).map(viewExport);
}

class ExportStorage extends Writable {
  private pending = Buffer.alloc(0);
  private ordinal = 0;
  size = 0;

  constructor(private readonly db: PrismaClient,private readonly id: string, private readonly lease: string) {
    super({ highWaterMark:chunkSize });
  }

  private async append(content: Buffer) {
    await this.db.$transaction(async (tx) => {
      const changed = await tx.businessExportJob.updateMany({
        where:{id:this.id,lease:this.lease,status:'RUNNING'},data:{heartbeatAt:new Date()},
      });
      if (!changed.count) throw new Error('The export job lost its lease.');
      await tx.businessExportChunk.create({data:{jobId:this.id,ordinal:this.ordinal,content:Uint8Array.from(content)}});
    });
    this.ordinal++;
  }

  override _write(chunk: Buffer, _encoding: BufferEncoding, done: (error?: Error | null) => void) {
    this.size += chunk.length;
    if (this.size > maxBytes) {
      done(new AnalyticsServiceError('This export exceeds the 100 MB download limit. Use a shorter reporting period or fewer datasets.',413));
      return;
    }
    const write = async () => {
      let combined = Buffer.concat([this.pending,chunk]);
      while (combined.length >= chunkSize) {
        await this.append(combined.subarray(0,chunkSize));
        combined = combined.subarray(chunkSize);
      }
      this.pending = Buffer.from(combined);
    };
    void write().then(() => done(),done);
  }
  override _final(done: (error?: Error | null) => void) {
    if (!this.pending.length) { done(); return; }
    void this.append(this.pending).then(() => done(),done);
  }
}

export async function* downloadChunks(db: PrismaClient,id: string) {
  let after = -1;
  for (;;) {
    const rows = await db.businessExportChunk.findMany({ where:{jobId:id,ordinal:{gt:after}},orderBy:{ordinal:'asc'},take:4,select:{content:true,ordinal:true} });
    if (!rows.length) break;
    for (const row of rows) { yield row.content; after = row.ordinal; }
  }
}

export async function runNextExport(db: PrismaClient) {
  await db.businessExportJob.deleteMany({where:{expiresAt:{lte:new Date()}}});
  const stale = await db.businessExportJob.findMany({
    where:{status:'RUNNING',heartbeatAt:{lt:new Date(Date.now()-leaseTime)}},select:{id:true,lease:true},take:25,
  });
  for (const job of stale) {
    await db.$transaction(async (tx) => {
      const changed = await tx.businessExportJob.updateMany({where:{...job,status:'RUNNING',heartbeatAt:{lt:new Date(Date.now()-leaseTime)}},
        data:{status:'FAILED',lease:null,error:'The worker was interrupted. Start a new export. For Sheets, check the destination for hidden partial worksheets.'} });
      if (changed.count) await tx.businessExportChunk.deleteMany({where:{jobId:job.id}});
    });
  }
  const lease = randomUUID();
  const job = await db.$transaction(async (tx) => {
    const [candidate] = await tx.$queryRaw<{id:string}[]>`
      SELECT id FROM business_export_jobs WHERE status='QUEUED' AND expiresAt>UTC_TIMESTAMP(3)
      ORDER BY createdAt,id LIMIT 1 FOR UPDATE SKIP LOCKED`;
    if (!candidate) return null;
    return tx.businessExportJob.update({where:{id:candidate.id},data:{status:'RUNNING',lease,heartbeatAt:new Date(),progress:1}});
  });
  if (!job) return false;
  const selection = job.selection as unknown as ExportSelection;
  const where = {id:job.id,lease,status:'RUNNING'};
  async function touch(progress?: number) {
    const updated = await db.businessExportJob.updateMany({where,data:{heartbeatAt:new Date(),progress}});
    if (!updated.count) throw new Error('The export job lost its lease.');
  }
  async function authorize() {
    const current = await db.user.findUnique({where:{id:job.ownerId},select:{role:true,accountStatus:true,adminPermissions:{select:{permission:true}}}});
    if (!current || current.accountStatus !== 'ACTIVE' || !canExport({role:current.role,permissions:current.adminPermissions.map((row) => row.permission)},selection)) {
      throw new AnalyticsServiceError('Export permissions were revoked before processing finished.',403);
    }
  }
  const interval = setInterval(() => { void touch().catch(() => {}); },30000).unref();
  try {
    await authorize();
    const range = makeAnalyticsDateRange(selection);
    const previous = comparisonDates(range);
    const datasets: Dataset[] = [reportTable('Reporting period','Ranges are inclusive Asia/Dhaka business dates. BDT is the reporting currency.',[{
      mode:selection.mode === 'records' ? 'Complete business data' : 'Business performance',
      from:range.fromDate,to:range.toDate,previousFrom:previous.from,previousTo:previous.to,timezone:'Asia/Dhaka',
      generatedAt:new Date().toISOString(),
    }])];
    if (selection.mode === 'records') {
      for (const name of selection.datasets) {
        datasets.push(operationalDataset(db,name as RecordDataset,range,selection.includeContact,selection.recordIds?.[name]));
      }
    } else {
      for (const [index,module] of selection.modules.entries()) {
        datasets.push(...await performanceReport(db,selection,range,module));
        await touch(5+Math.floor(40*(index+1)/selection.modules.length));
      }
    }
    datasets.push(reportTable('Dataset guide','Record timing and report definitions.',datasets.map(({title,description}) => ({dataset:title,description}))));
    const tracked = datasets.map((dataset,index) => ({
      ...dataset,
      async *batches() {
        await authorize();
        for await (const batch of dataset.batches()) yield batch;
        await touch(50+Math.floor(49*(index+1)/datasets.length));
      },
    }));
    await touch(49);
    if (selection.format === 'sheets') {
      const url = await writeSheets(job.id,tracked,async () => { await authorize(); await touch(); });
      await db.businessExportJob.updateMany({where,data:{status:'READY',externalUrl:url,progress:100,lease:null,expiresAt:new Date(Date.now()+lifetime)}});
    } else {
      const storage = new ExportStorage(db,job.id,lease);
      const format = localFormats[selection.format];
      await renderExport(selection.format,tracked,storage);
      await authorize();
      await db.businessExportJob.updateMany({where,data:{
        status:'READY',progress:100,lease:null,sizeBytes:storage.size,contentType:format.contentType,
        fileName:`thingly-${selection.mode}-${range.fromDate}-${range.toDate}.${format.extension}`,expiresAt:new Date(Date.now()+lifetime),
      }});
    }
  } catch (error) {
    await db.$transaction(async (tx) => {
      const failed = await tx.businessExportJob.updateMany({where,data:{status:'FAILED',lease:null,error:
        error instanceof AnalyticsServiceError ? error.message : 'The export could not be generated. Please retry or reduce its scope.',
      }});
      if (failed.count) await tx.businessExportChunk.deleteMany({where:{jobId:job.id}});
    });
    if (!(error instanceof AnalyticsServiceError)) console.error('Business export failed', job.id, error instanceof Error ? error.name : 'UnknownError');
  } finally {
    clearInterval(interval);
  }
  return true;
}

export function startExportWorker(getDatabase: () => PrismaClient) {
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try { await runNextExport(getDatabase()); }
    catch (error) { console.error('Business export worker could not poll',error instanceof Error ? error.name : 'UnknownError'); }
    finally { busy = false; }
  };
  // Migrations run before the compiled web process starts.
  const timer = setInterval(() => void tick(),5000).unref();
  return () => clearInterval(timer);
}
