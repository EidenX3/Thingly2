import { JWT } from 'google-auth-library';
import { setTimeout as wait } from 'node:timers/promises';
import type { Dataset } from './business-export-data.ts';
import { AnalyticsServiceError } from './business-analytics.ts';

function settings() {
  const spreadsheet = process.env.BUSINESS_EXPORT_SHEET_ID?.trim();
  const email = process.env.BUSINESS_EXPORT_SHEETS_EMAIL?.trim();
  const key = process.env.BUSINESS_EXPORT_SHEETS_KEY?.replace(/\\n/g,'\n').trim();
  return spreadsheet && /^[A-Za-z0-9_-]{10,120}$/.test(spreadsheet) && email && key ? { spreadsheet,email,key } : undefined;
}

export function sheetsAvailable() {
  return Boolean(settings());
}

export function sheetsTitle(title: string, jobId: string, index: number) {
  return jobId.slice(-8) + ' ' + (index+1) + ' ' + title.replace(/[\[\]:*?/\\]/g,' ').trim().slice(0,75);
}

export interface SheetsDestination {
  auth: { getAccessToken(): Promise<{token?:string | null}> };
  spreadsheet?: string;
  priorJobId?: string;
  previousSheets?: OwnedSheet[];
  append?: boolean;
}
export type OwnedSheet = {sheetId:number;title:string};
const decimalColumns = new Set(['subtotal','discount','deliveryCharge','taxAmount','total','refundedAmount','refundAmount','price','compareAtPrice',
  'costPerItem','unitPrice','lineTotal','unitCostSnapshot','amount','deliveryCost','returnCost','discountValue','minimumOrderValue','maximumDiscount']);

export async function writeSheets(jobId: string, datasets: Dataset[], check: () => Promise<void>, destination?: SheetsDestination,
  onWritten?: (sheets: OwnedSheet[]) => void): Promise<string> {
  const config = settings();
  if (!destination && !config) throw new AnalyticsServiceError('Configure the export spreadsheet and its Google service account first.',409);
  const auth = destination?.auth ?? new JWT({ email:config!.email,key:config!.key,scopes:['https://www.googleapis.com/auth/spreadsheets'] });
  const api = 'https://sheets.googleapis.com/v4/spreadsheets';
  let spreadsheet = destination ? destination.spreadsheet : config!.spreadsheet;
  async function google<T>(url:string,method:string,body?:object):Promise<T> {
    const token = await auth.getAccessToken().catch(() => null);
    if (!token?.token) throw new AnalyticsServiceError('Reconnect Google Sheets or check the service account credentials.',502);
    const response = await fetch(url,{method,signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+token.token,'Content-Type':'application/json'},
      ...(body ? {body:JSON.stringify(body)} : {})});
    if (!response.ok) throw new AnalyticsServiceError('Google Sheets denied access to this destination. Confirm that the connected account can edit it.',502);
    return response.json() as Promise<T>;
  }
  await check();
  if (!spreadsheet) spreadsheet = (await google<{spreadsheetId:string}>(api,'POST',{properties:{title:'Thingly Business Report '+jobId.slice(-8)}})).spreadsheetId;
  if (!/^[\w-]{10,120}$/.test(spreadsheet ?? '')) throw new AnalyticsServiceError('Google did not provide a valid workbook ID.',502);
  const base = api + '/' + spreadsheet + ':batchUpdate';
  async function send(requests: object[]) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const token = await auth.getAccessToken().catch(() => null);
      if (!token?.token) throw new AnalyticsServiceError('Google rejected the Sheets service account credentials.',502);
      const response = await fetch(base,{
        method:'POST', signal:AbortSignal.timeout(20000),
        headers:{ Authorization:'Bearer ' + token.token,'Content-Type':'application/json' }, body:JSON.stringify({requests}),
      }).catch(() => { throw new AnalyticsServiceError('The Sheets API did not respond. Check the destination workbook for partial tabs.',502); });
      if (response.status === 429 && attempt < 3) { await wait(2000 * 2 ** attempt); continue; }
      if (!response.ok) {
        if (response.status === 403 || response.status === 404) throw new AnalyticsServiceError('Give the Sheets service account Editor access to the configured spreadsheet and enable its API.',502);
        throw new AnalyticsServiceError('Google Sheets rejected the export. Check workbook capacity and service limits.',502);
      }
      return response.json() as Promise<{ replies?: { addSheet?: { properties?: { sheetId:number } }; duplicateSheet?: { properties?: { sheetId:number } } }[] }>;
    }
    throw new AnalyticsServiceError('Google Sheets write quota was exceeded.',429);
  }
  await check();
  let prior: OwnedSheet[] = [];
  if (destination?.priorJobId) {
    if (!destination.previousSheets?.length) throw new AnalyticsServiceError('This workbook predates worksheet tracking. Add a fresh export to the workbook first.',409);
    const data = await google<{sheets:{properties:{sheetId:number;title:string}}[]}>(api+'/'+spreadsheet+'?fields=sheets.properties(sheetId,title)','GET');
    prior=[...destination.previousSheets];
    if (!prior.every((sheet) => data.sheets.some(({properties}) => sheet.sheetId===properties.sheetId && sheet.title===properties.title))) {
      throw new AnalyticsServiceError('A previous export worksheet was removed or renamed. Add a fresh export to the workbook.',409);
    }
    if (destination.append) {
      const mapped=datasets.map((dataset,index) => prior.find((sheet) => sheet.title===sheetsTitle(dataset.title,destination.priorJobId!,index)));
      if (mapped.length!==prior.length || mapped.some((sheet) => !sheet)) throw new AnalyticsServiceError('Append requires the original worksheet layout.',409);
      prior=mapped as typeof prior;
    }
  }
  const created = await send(datasets.map((dataset,index) => destination?.append ? {duplicateSheet:{sourceSheetId:prior[index].sheetId,
    newSheetName:sheetsTitle(dataset.title,jobId,index)}} : ({ addSheet:{ properties:{
    title:sheetsTitle(dataset.title,jobId,index),hidden:true,
    gridProperties:{rowCount:2,columnCount:Math.max(1,dataset.columns.length),frozenRowCount:1},
  } } })));
  const ids = created.replies?.map((reply) => reply.addSheet?.properties?.sheetId ?? reply.duplicateSheet?.properties?.sheetId) ?? [];
  const known = ids.filter((id): id is number => typeof id === 'number');
  let publishing = false;
  try {
    if (known.length !== datasets.length) throw new AnalyticsServiceError('Google Sheets did not confirm every export worksheet.',502);
    if (destination?.append) await send(known.map((sheetId) => ({updateSheetProperties:{properties:{sheetId,hidden:true},fields:'hidden'}})));
    for (const [index,dataset] of datasets.entries()) {
      const sheetId = known[index];
      const header = dataset.columns.map((name) => ({ userEnteredValue:{ stringValue:name }, userEnteredFormat:{
        backgroundColor:{red:0.15,green:0.13,blue:0.27},textFormat:{foregroundColor:{red:1,green:1,blue:1},bold:true},
      } }));
      if (header.length && !destination?.append) await send([{ updateCells:{ start:{sheetId,rowIndex:0,columnIndex:0},rows:[{values:header}],fields:'userEnteredValue,userEnteredFormat' } }]);
      for await (const batch of dataset.batches()) {
        await check();
        if (!batch.length || !header.length) continue;
        const rows = batch.map((row) => ({ values:dataset.columns.map((key) => {
          const value = row[key];
          if (typeof value === 'number') return { userEnteredValue:{numberValue:value} };
          if (typeof value === 'boolean') return { userEnteredValue:{boolValue:value} };
          if (typeof value==='string' && decimalColumns.has(key) && /^-?\d{1,12}(?:\.\d{1,2})?$/.test(value)) return {userEnteredValue:{numberValue:Number(value)}};
          // A stringValue is literal even when it begins with a formula marker.
          return value == null ? {} : { userEnteredValue:{stringValue:value} };
        }) }));
        for (let offset=0; offset<rows.length; offset+=100) {
          await check();
          await send([{ appendCells:{sheetId,rows:rows.slice(offset,offset+100),fields:'userEnteredValue'} }]);
        }
      }
    }
    await check();
    publishing = true;
    await send([...known.map((sheetId) => ({ updateSheetProperties:{ properties:{sheetId,hidden:false},fields:'hidden' } })),
      ...prior.map(({sheetId}) => ({deleteSheet:{sheetId}}))]);
    onWritten?.(known.map((sheetId,index) => ({sheetId,title:sheetsTitle(datasets[index].title,jobId,index)})));
    return 'https://docs.google.com/spreadsheets/d/' + spreadsheet + '/edit#gid=' + known[0];
  } catch (error) {
    if (!publishing && known.length) await send(known.map((sheetId) => ({deleteSheet:{sheetId}}))).catch(() => {});
    throw error;
  }
}
