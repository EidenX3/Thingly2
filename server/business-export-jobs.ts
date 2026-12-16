import { dailyNamespace, finishDaily, queueDaily } from './daily-sheets.ts';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { Prisma, type BusinessExportJob, type PrismaClient } from '@prisma/client';
import type { ExportSelection, RecordDataset } from '../src/lib/business-export-options.ts';
import { datasetPermission, operationalDataset, type Dataset, type Row } from './business-export-data.ts';
import { comparisonDates, executiveSummary, performanceReport, reportTable } from './business-export-reports.ts';
import { exportRange } from './business-export-range.ts';
import { reportModules } from '../src/lib/business-export-options.ts';
import { AnalyticsServiceError, makeAnalyticsDateRange } from './business-analytics.ts';
import { localFormats, renderExport } from './business-export-formats.ts';
import { sheetsAvailable, writeSheets, type OwnedSheet } from './business-export-sheets.ts';
import { sheetsOAuthClient, sheetsOAuthConnected } from './business-export-oauth.ts';

const lifetime = () => Math.min(168,Math.max(1,Number(process.env.BUSINESS_EXPORT_RETENTION_HOURS)||24))*60*60*1000;
const leaseTime = 5 * 60 * 1000;
const chunkSize = 256 * 1024;
const maxBytes = 100 * 1024 * 1024;
type ExportActor = { role: string; permissions?: readonly string[] };

export function exportPermissions(selection: ExportSelection): string[] {
  const keys = ['view_analytics'];
  if (selection.datasets.length) keys.push(...selection.datasets.map(datasetPermission));
  if (selection.includeContact) keys.push('manage_customers','manage_orders');
  if (selection.format === 'sheets') keys.push('manage_settings');
  return [...new Set(keys)];
}

export function canExport(actor: ExportActor, selection: ExportSelection): boolean {
  return actor.role === 'ADMIN' && exportPermissions(selection).every((key) => actor.permissions?.includes(key));
}

export function viewExport(job: BusinessExportJob) {
  return {
    daily:(job.selection as {daily?:boolean}).daily===true,
    id:job.id, status:job.status, progress:job.progress, error:job.error, fileName:job.fileName, externalUrl:job.externalUrl,
    sizeBytes:job.sizeBytes, createdAt:job.createdAt, expiresAt:job.expiresAt,
    mode: (job.selection as unknown as ExportSelection).mode, format: (job.selection as unknown as ExportSelection).format,
    from: (job.selection as unknown as ExportSelection).from, to: (job.selection as unknown as ExportSelection).to,
    scope: (job.selection as unknown as ExportSelection).scope,
  };
}

export async function createExportJob(db: PrismaClient, ownerId: string, selection: ExportSelection) {
  try {
    makeAnalyticsDateRange({...selection,allowLongRange:true});
    if (selection.comparison) makeAnalyticsDateRange({...selection.comparison,allowLongRange:true});
  }
  catch (error) { throw new AnalyticsServiceError(error instanceof Error ? error.message : 'Invalid reporting period.',400); }
  if (selection.format === 'sheets') {
    const configured = !selection.sheets || selection.sheets.destination === 'configured';
    if (configured ? !sheetsAvailable() : !await sheetsOAuthConnected(db,ownerId)) {
      throw new AnalyticsServiceError('Configure the business workbook or connect a Google account first.',409);
    }
  }
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id=${ownerId} FOR UPDATE`;
    const count = await tx.businessExportJob.count({ where:{ownerId,status:{in:['QUEUED','RUNNING']},expiresAt:{gt:new Date()}} });
    if (count >= 2) throw new AnalyticsServiceError('Wait for an existing export to finish before queuing another.',429);
    if (selection.sheets?.previousJobId) {
      const target=await tx.businessExportJob.findFirst({where:{id:selection.sheets.previousJobId,ownerId,status:'READY',expiresAt:{gt:new Date()}}});
      if (!target?.externalUrl) throw new AnalyticsServiceError('Select one of your available Google Sheets exports.',404);
      if(viewExport(target).daily) throw new AnalyticsServiceError('Daily reports are managed by the scheduler.',409);
      const running=await tx.businessExportJob.count({where:{ownerId,status:{in:['QUEUED','RUNNING']},selection:{path:'$.sheets.previousJobId',equals:target.id}}});
      if (running) throw new AnalyticsServiceError('Another job is already updating this workbook export.',409);
      if (selection.sheets.destination === 'append') {
        const before=target.selection as unknown as ExportSelection;
        if (before.mode!=='records' || selection.scope!=='period' || before.to>=selection.from || before.recordIds || before.filters ||
          before.includeAggregates || selection.includeAggregates ||
          before.includeContact!==selection.includeContact || JSON.stringify(before.datasets)!==JSON.stringify(selection.datasets)) {
          throw new AnalyticsServiceError('Append requires the same record datasets and contact settings, with a later non-overlapping period.',409);
        }
      }
    }
    const job = await tx.businessExportJob.create({ data:{ownerId,selection:selection as unknown as Prisma.InputJsonValue,expiresAt:new Date(Date.now()+lifetime())} });
    await tx.auditLog.create({ data:{ actorUserId:ownerId,action:'BUSINESS_EXPORT_REQUESTED',entityType:'business_export',entityId:job.id,
      metadata:{ mode:selection.mode,format:selection.format,contact:selection.includeContact,datasets:selection.datasets,modules:selection.modules } } });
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

export async function cancelExport(db: PrismaClient, job: BusinessExportJob) {
  if ((job.selection as unknown as ExportSelection).format === 'sheets' && job.status === 'RUNNING') {
    throw new AnalyticsServiceError('Wait for the in-progress Google Sheets write to finish before creating a new export.',409);
  }
  await db.$transaction(async (tx) => {
    const changed = await tx.businessExportJob.updateMany({where:{id:job.id,status:{in:['QUEUED','RUNNING']}},
      data:{status:'CANCELLED',lease:null,error:null}});
    if (!changed.count) throw new AnalyticsServiceError('This job has already finished.',409);
    await tx.businessExportChunk.deleteMany({where:{jobId:job.id}});
  });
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

function repeatablePackageRows(db:PrismaClient,id:string,source:Dataset,index:number,check:() => Promise<void>,budget:{used:number}):Dataset {
  const base=-(index+1)*1000000;
  let materialized=false;
  return {...source,async *batches() {
    if (materialized) {
      let cursor=base;
      for (;;) {
        await check();
        const chunks=await db.businessExportChunk.findMany({where:{jobId:id,ordinal:{lt:cursor,gt:base-1000000}},orderBy:{ordinal:'desc'},take:4});
        if (!chunks.length) break;
        for (const chunk of chunks) { yield JSON.parse(Buffer.from(chunk.content).toString('utf8')) as Row[]; cursor=chunk.ordinal; }
      }
      return;
    }
    let ordinal=base;
    for await (const batch of source.batches()) {
      let rows:Row[]=[];
      let size=2;
      const store=async () => {
        if (!rows.length) return;
        await check();
        const content=Buffer.from(JSON.stringify(rows));
        budget.used+=content.length;
        if (budget.used>maxBytes) throw new AnalyticsServiceError('The underlying records exceed the package staging limit. Narrow the period or choose fewer datasets.',413);
        await db.$transaction(async (tx) => {
          const [locked]=await tx.$queryRaw<{status:string}[]>`SELECT status FROM business_export_jobs WHERE id=${id} FOR UPDATE`;
          if (locked?.status!=='RUNNING') throw new AnalyticsServiceError('This export was cancelled.',409);
          await tx.businessExportChunk.create({data:{jobId:id,ordinal:--ordinal,content:Uint8Array.from(content)}});
        });
      };
      for (const row of batch) {
        const next=Buffer.byteLength(JSON.stringify(row))+1;
        if (rows.length && size+next>chunkSize) { await store(); rows=[];size=2; }
        rows.push(row);size+=next;
      }
      await store();
      yield batch;
    }
    materialized=true;
  }};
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
  const daily=(selection as ExportSelection & {daily?:boolean}).daily;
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
    const range = await exportRange(db,selection);
    const previous = comparisonDates(range);
    const datasets: Dataset[] = [reportTable('Reporting period','Ranges are inclusive Asia/Dhaka business dates. BDT is the reporting currency.',[{
      mode:selection.mode === 'records' ? 'Complete business data' : selection.mode === 'custom' ? 'Custom report' : 'Business performance',
      from:range.fromDate,to:range.toDate,previousFrom:previous.from,previousTo:previous.to,timezone:'Asia/Dhaka',
      generatedAt:new Date().toISOString(),
    }])];
    const presentation = [...datasets];
    const modules = selection.mode === 'records' && selection.scope!=='snapshot' && (selection.format === 'package' || (selection.includeAggregates && selection.format!=='csvFile'))
      ? Object.keys(reportModules) as (keyof typeof reportModules)[] : selection.modules;
    const analytics: Dataset[] = [];
    for (const [index,module] of modules.entries()) {
      const report = await performanceReport(db,selection,range,module);
      analytics.push(...(selection.includeCharts===false ? report.map((table) => ({...table,chart:undefined})) : report));
      await touch(5+Math.floor(40*(index+1)/modules.length));
    }
    if (analytics.length) presentation.push(...await executiveSummary(analytics),...analytics);
    datasets.splice(0,datasets.length,...presentation);
    const budget={used:0};
    const underlying = selection.datasets.map((name,index) => {
      const table=operationalDataset(db,name as RecordDataset,range,selection.includeContact,selection.recordIds?.[name],selection.filters);
      return selection.format==='package' ? repeatablePackageRows(db,job.id,table,index,async () => { await authorize();await touch(); },budget) : table;
    });
    datasets.push(...underlying);
    datasets.push(reportTable('Data availability','Scope and source limitations.',[
      {area:'Catalog and stock',availability:'Current values are snapshots. Historical inventory changes come from recorded movements.'},
      {area:'Location',availability:'District and division reports depend on captured address data. Upazila is unavailable when it was not stored.'},
      {area:'Cart and wishlist',availability:'Cart events are historical from the time tracking started. Browser-only wishlist saves are unavailable unless an event was recorded.'},
      {area:'Payments',availability:'Payment credentials and transaction references are excluded. Amounts and statuses come from payment records.'},
    ]));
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
      const destination=selection.sheets?.destination;
      const priorJobId=selection.sheets?.previousJobId;
      const prior=priorJobId ? await db.businessExportJob.findFirst({where:{id:priorJobId,ownerId:job.ownerId,status:'READY'}}) : null;
      if (priorJobId && !prior?.externalUrl) throw new AnalyticsServiceError('The worksheet export is no longer available for an update.',409);
      const spreadsheet=prior?.externalUrl?.match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([\w-]+)\//)?.[1] ?? selection.sheets?.spreadsheetId;
      const target=destination && destination!=='configured' ? {auth:await sheetsOAuthClient(db,job.ownerId),spreadsheet,priorJobId,
        previousSheets:prior?.sheetManifest as OwnedSheet[] | undefined,append:destination==='append'} : undefined;
      let sheetManifest: OwnedSheet[] = [];
      const namespace=daily?await dailyNamespace(db,job.id):undefined;
      const url = await writeSheets(job.id,tracked,async () => {
        await authorize(); await touch();
        if(daily) await dailyNamespace(db,job.id);
      },target,(sheets) => { sheetManifest=sheets; },namespace);
      await db.$transaction(async (tx) => {
        const ready=await tx.businessExportJob.updateMany({where,data:{status:'READY',externalUrl:url,sheetManifest,progress:100,lease:null,expiresAt:new Date(Date.now()+lifetime())}});
        if (ready.count && daily) await finishDaily(tx,job.id);
        if (ready.count && prior) await tx.businessExportJob.updateMany({where:{id:prior.id,ownerId:job.ownerId,status:'READY'},data:{status:'SUPERSEDED',externalUrl:null}});
      });
    } else {
      const storage = new ExportStorage(db,job.id,lease);
      const format = localFormats[selection.format];
      await renderExport(selection.format,selection.format === 'csvFile' ? tracked.slice(presentation.length,presentation.length+1) : tracked,
        storage,selection.format === 'package' ? presentation : undefined);
      await authorize();
      if (selection.format==='package') await db.businessExportChunk.deleteMany({where:{jobId:job.id,ordinal:{lt:0}}});
      await db.businessExportJob.updateMany({where,data:{
        status:'READY',progress:100,lease:null,sizeBytes:storage.size,contentType:format.contentType,
        fileName:`thingly-${selection.mode}-${range.fromDate}-${range.toDate}.${format.extension}`,expiresAt:new Date(Date.now()+lifetime()),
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
  let nextDailyCheck=0;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const db=getDatabase();
      if(Date.now()>=nextDailyCheck) {
        nextDailyCheck=Date.now()+60000;
        await queueDaily(db).catch(()=>console.error('Daily Sheets scheduling failed'));
      }
      await runNextExport(db);
    }
    catch (error) { console.error('Business export worker could not poll',error instanceof Error ? error.name : 'UnknownError'); }
    finally { busy = false; }
  };
  // Migrations run before the compiled web process starts.
  const timer = setInterval(() => void tick(),5000).unref();
  return () => clearInterval(timer);
}
