import assert from 'node:assert/strict';
import test from 'node:test';
import { Writable } from 'node:stream';
import { JWT } from 'google-auth-library';
import { exportCell } from '../../server/business-export-data.ts';
import { csvCell,renderExport } from '../../server/business-export-formats.ts';
import { canExport,exportPermissions } from '../../server/business-export-jobs.ts';
import { reportTable } from '../../server/business-export-reports.ts';
import { sheetsTitle,writeSheets } from '../../server/business-export-sheets.ts';
import type { ExportSelection } from './business-export-options.ts';

const selection:ExportSelection = { mode:'records',format:'csv',from:'2026-12-14',to:'2026-12-16',modules:[],
  datasets:['orders','payments'],includeBreakdowns:false,includeContact:false };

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
  const output=async (mode:'pdf'|'txt'|'json'|'csv') => {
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
