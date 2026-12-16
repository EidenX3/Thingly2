import assert from 'node:assert/strict';
import test from 'node:test';
import { Writable } from 'node:stream';
import { inflateRawSync } from 'node:zlib';
import { JWT } from 'google-auth-library';
import { exportCell } from '../../server/business-export-data.ts';
import { csvCell,renderExport } from '../../server/business-export-formats.ts';
import { canExport,exportPermissions } from '../../server/business-export-jobs.ts';
import { reportTable } from '../../server/business-export-reports.ts';
import { dailyRange } from '../../server/daily-sheets.ts';
import { dailyBatch,sheetsTitle,writeSheets } from '../../server/business-export-sheets.ts';
import type { ExportSelection } from './business-export-options.ts';
import { calendarComparison,exportPresetDates } from './business-export-dates.ts';
import { makeAnalyticsDateRange } from '../../server/business-analytics.ts';

const selection:ExportSelection = { mode:'records',format:'csv',from:'2026-12-14',to:'2026-12-16',modules:[],
  datasets:['orders','payments'],includeBreakdowns:false,includeContact:false };

function zipFiles(file: Buffer) {
  const end=file.lastIndexOf(Buffer.from([0x50,0x4b,0x05,0x06]));
  let offset=file.readUInt32LE(end+16);
  if (offset===0xffffffff || file.readUInt32LE(end-20)===0x07064b50) {
    const zip64=Number(file.readBigUInt64LE(end-12));
    offset=Number(file.readBigUInt64LE(zip64+48));
  }
  const result=new Map<string,Buffer>();
  while (file.readUInt32LE(offset)===0x02014b50) {
    const compression=file.readUInt16LE(offset+10);
    const bytes=file.readUInt32LE(offset+20);
    const nameLength=file.readUInt16LE(offset+28);
    const local=file.readUInt32LE(offset+42);
    const name=file.toString('utf8',offset+46,offset+46+nameLength);
    const start=local+30+file.readUInt16LE(local+26)+file.readUInt16LE(local+28);
    const payload=file.subarray(start,start+bytes);
    result.set(name,compression===8 ? inflateRawSync(payload) : payload);
    offset+=46+nameLength+file.readUInt16LE(offset+30)+file.readUInt16LE(offset+32);
  }
  return result;
}

test('record downloads require dataset permissions and contact and Sheets access require additional grants',() => {
  assert.deepEqual(exportPermissions(selection),['view_analytics','manage_orders','verify_payments']);
  assert.equal(canExport({role:'ADMIN',permissions:['view_analytics','manage_orders']},selection),false);
  assert.equal(canExport({role:'ADMIN',permissions:exportPermissions(selection)},selection),true);
  assert.equal(canExport({role:'CUSTOMER',permissions:exportPermissions(selection)},selection),false);
  assert.equal(canExport({role:'ADMIN',permissions:exportPermissions(selection)},{...selection,includeContact:true}),false);
  assert.equal(canExport({role:'ADMIN',permissions:exportPermissions(selection)},{...selection,format:'sheets'}),false);
});

test('CSV quotes text and prevents spreadsheet formulas, while obvious credentials are redacted',() => {
  assert.equal(csvCell('=SUM(1,2)'),'"\'=SUM(1,2)"');
  assert.equal(csvCell('  +SUM(1,2)'),'"\'  +SUM(1,2)"');
  assert.equal(csvCell('A "quoted" cell'),'"A ""quoted"" cell"');
  assert.equal(csvCell(-2),'"-2"');
  assert.equal(exportCell('password=my-pass'), '[redacted credential]');
  assert.equal(exportCell('Bearer eyJaaa.eyJbbb.ccc'), '[redacted credential]');
});

test('PDF, TXT, CSV archive and JSON encode export records',async () => {
  const tables=[reportTable('Sales','Sales definition.',[{name:'ঢাকা Tea',value:25}]),reportTable('No rows','Empty data.',[],['id'])];
  const output=async (mode:'pdf'|'txt'|'json'|'csv'|'package') => {
    const buffers:Buffer[]=[];
    await renderExport(mode,tables,new Writable({write(chunk,_enc,done) {buffers.push(chunk);done();}}));
    return Buffer.concat(buffers);
  };
  const json=JSON.parse((await output('json')).toString());
  assert.deepEqual(json.datasets[0].rows,[{name:'ঢাকা Tea',value:25}]);
  assert.deepEqual(json.datasets[1].rows,[]);
  assert.match((await output('txt')).toString(),/ঢাকা Tea/);
  assert.match((await output('pdf')).subarray(0,8).toString(),/^%PDF-/);
  const csv=await output('csv');
  assert.equal(csv.subarray(0,2).toString(),'PK');
  assert.ok(csv.includes('1-sales.csv'));
  assert.ok(csv.includes('2-no-rows.csv'));
  const archive=await output('package');
  for (const entry of ['business-performance.pdf','business-summary.txt','business-data.json','1-sales.csv','2-no-rows.csv','data-dictionary.json']) {
    assert.ok(archive.includes(entry),entry);
  }
  const files=zipFiles(archive);
  assert.match(files.get('business-performance.pdf')!.subarray(0,8).toString(),/^%PDF-/);
  assert.match(files.get('business-summary.txt')!.toString(),/Sales definition/);
  assert.match(files.get('1-sales.csv')!.toString(),/ঢাকা Tea/);
  assert.deepEqual(JSON.parse(files.get('business-data.json')!.toString()).datasets[0].rows,json.datasets[0].rows);
});

test('export dates support Dhaka weeks, leap-year comparison and multi-year ranges',() => {
  const now=new Date('2024-03-03T19:00:00Z');
  assert.deepEqual(exportPresetDates('week',now),{from:'2024-03-04',to:'2024-03-04'});
  assert.deepEqual(exportPresetDates('previousWeek',now),{from:'2024-02-26',to:'2024-03-03'});
  assert.deepEqual(calendarComparison({from:'2024-03-01',to:'2024-03-10'},'month'),{from:'2024-02-01',to:'2024-02-29'});
  assert.deepEqual(calendarComparison({from:'2025-03-01',to:'2025-03-10'},'year'),{from:'2024-01-01',to:'2024-12-31'});
  assert.equal(makeAnalyticsDateRange({from:'2021-01-01',to:'2025-12-31',allowLongRange:true}).fromDate,'2021-01-01');
});

test('daily workbooks roll over at 06:00 Dhaka and use completed local days',()=>{
  assert.equal(dailyRange(new Date('2026-12-16T23:59:59Z')).to,'2026-12-15');
  assert.deepEqual(dailyRange(new Date('2026-12-17T00:00:00Z')),{from:'2026-11-17',to:'2026-12-16'});
  assert.equal(dailyRange(new Date('2026-12-16T18:01:00Z'),true).to,'2026-12-16');
});

test('daily refresh reuses owned tabs, clears trailing rows and protects manual work',async()=>{
  const tables=[reportTable('Sales','Totals',[{item:'=test',amount:12}])];
  const check=async()=>{};
  const first=await dailyBatch('tenant',tables,[],check);
  assert.equal(first.sheets[0].title,'Daily · Sales');
  const existing=[{...first.sheets[0],gridProperties:{rowCount:12,columnCount:3}},{sheetId:0,title:'Sheet1'}];
  const next=await dailyBatch('tenant',tables,existing,check);
  assert.deepEqual(next.sheets,first.sheets);
  assert.ok(!next.requests.some(r=>'addSheet' in r||'deleteSheet' in r));
  const update=(next.requests[1] as any).updateCells;
  assert.equal(update.range.endRowIndex,12);
  assert.equal(update.rows[1].values[0].userEnteredValue.stringValue,'=test');
  await assert.rejects(dailyBatch('other',tables,existing,check),/already taken/);
  await assert.rejects(dailyBatch('tenant',tables,existing,async()=>{throw new Error('stopped');}),/stopped/);
});

test('Google Sheets writes separate worksheets and uses literal values',async (context) => {
  const names=['BUSINESS_EXPORT_SHEET_ID','BUSINESS_EXPORT_SHEETS_EMAIL','BUSINESS_EXPORT_SHEETS_KEY'];
  const prior=names.map((name) => process.env[name]);
  process.env[names[0]]='testSpreadsheetID';
  process.env[names[1]]='test@example.invalid';
  process.env[names[2]]='fixture-key';
  context.mock.method(JWT.prototype,'getAccessToken',async () => ({token:'test-access-token'}));
  const requests: Record<string, any>[]=[];
  context.mock.method(globalThis,'fetch',async (_url:string,init:RequestInit) => {
    const body=JSON.parse(String(init.body));
    requests.push(...body.requests);
    return Response.json({replies:body.requests.map((request:object,index:number) => 'addSheet' in request
      ? {addSheet:{properties:{sheetId:index+1}}} : {})});
  });
  try {
    const tables=[reportTable('Orders / rows','Orders.',[{ code:'=untrusted',value:10 }]),reportTable('Cart','Cart.',[{state:'ACTIVE'}])];
    assert.equal(await writeSheets('export-job',tables,async () => {}),'https://docs.google.com/spreadsheets/d/testSpreadsheetID/edit#gid=1');
    const additions=requests.filter((entry) => entry.addSheet);
    assert.equal(additions.length,2);
    assert.equal(additions[0].addSheet.properties.title,sheetsTitle('Orders / rows','export-job',0));
    const cell=requests.find((entry) => entry.appendCells)?.appendCells.rows[0].values[0];
    assert.deepEqual(cell,{userEnteredValue:{stringValue:'=untrusted'}});
    assert.equal(requests.filter((entry) => entry.updateSheetProperties).length,2);
  } finally {
    names.forEach((name,index) => { if (prior[index] === undefined) delete process.env[name]; else process.env[name]=prior[index]; });
  }
});

test('Sheets OAuth destinations create a workbook and only refresh tracked worksheets',async (context) => {
  const requests:Record<string,any>[]=[];
  const auth={getAccessToken:async () => ({token:'fixture-oauth'})};
  const title=sheetsTitle('Orders','job-prior-one',0);
  context.mock.method(globalThis,'fetch',async (url:string,init:RequestInit) => {
    if (url==='https://sheets.googleapis.com/v4/spreadsheets') return Response.json({spreadsheetId:'newWorkbookExample'});
    if (init.method==='GET') return Response.json({sheets:[{properties:{sheetId:8,title}},{properties:{sheetId:9,title:'Other sheet'}}]});
    const body=JSON.parse(String(init.body));
    requests.push(...body.requests);
    return Response.json({replies:body.requests.map((request:Record<string,unknown>) => request.addSheet
      ? {addSheet:{properties:{sheetId:20}}} : request.duplicateSheet ? {duplicateSheet:{properties:{sheetId:21}}} : {})});
  });
  const datasets=[reportTable('Orders','Recorded orders.',[{id:'new-order',amount:'42.50'}])];
  assert.match(await writeSheets('job-fresh',datasets,async () => {},{auth}),/newWorkbookExample/);
  assert.match(await writeSheets('job-refresh',datasets,async () => {},{auth,spreadsheet:'existingWorkbook',priorJobId:'job-prior-one',previousSheets:[{sheetId:8,title}]}),/gid=20/);
  assert.match(await writeSheets('job-append',datasets,async () => {},{auth,spreadsheet:'existingWorkbook',priorJobId:'job-prior-one',previousSheets:[{sheetId:8,title}],append:true}),/gid=21/);
  assert.deepEqual(requests.filter((entry) => entry.deleteSheet).map((entry) => entry.deleteSheet.sheetId),[8,8]);
  assert.equal(requests.find((entry) => entry.duplicateSheet)?.duplicateSheet.sourceSheetId,8);
  assert.equal(requests.find((entry) => entry.appendCells)?.appendCells.rows[0].values[1].userEnteredValue.numberValue,42.5);
});
