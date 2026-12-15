import { PassThrough, Readable, type Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import { createRequire } from 'node:module';
import PDFDocument from 'pdfkit';
import { ZipArchive } from 'archiver';
import type { Cell, Dataset, Row } from './business-export-data.ts';
import type { ExportFormat } from '../src/lib/business-export-options.ts';

export const localFormats = {
  pdf: { extension: 'pdf', contentType: 'application/pdf' },
  txt: { extension: 'txt', contentType: 'text/plain; charset=utf-8' },
  csv: { extension: 'zip', contentType: 'application/zip' },
  csvFile: { extension: 'csv', contentType: 'text/csv; charset=utf-8' },
  package: { extension: 'zip', contentType: 'application/zip' },
  json: { extension: 'json', contentType: 'application/json; charset=utf-8' },
};

type LocalFormat = Exclude<ExportFormat, 'sheets'>;
export const display = (value: Cell = null) => value === null ? 'Unavailable' : String(value);
export const heading = (value: string) => value.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./, (character) => character.toUpperCase());
const cleanFileName = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/(^-|-$)/g,'');
const record = (columns: string[], row: Row) => Object.fromEntries(columns.map((key) => [key, row[key] ?? null]));

export function csvCell(value: Cell = null): string {
  let text = value === null ? '' : String(value);
  // Excel may ignore leading spaces, controls, and zero-width characters before a formula.
  if (typeof value === 'string' && /^(?:[\s\u0000-\u001f\u200b-\u200f\ufeff]*[=+\-@＝＋－＠]|[\t\r\n])/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"','""') + '"';
}

async function* csv(dataset: Dataset) {
  yield '\ufeff' + dataset.columns.map(csvCell).join(',') + '\r\n';
  for await (const batch of dataset.batches()) {
    yield batch.map((row) => dataset.columns.map((column) => csvCell(row[column])).join(',')).join('\r\n') + (batch.length ? '\r\n' : '');
  }
}

async function* json(datasets: Dataset[]) {
  yield '{"datasets":[';
  for (const [index,dataset] of datasets.entries()) {
    if (index > 0) yield ',';
    yield JSON.stringify({ title:dataset.title,definition:dataset.description,columns:dataset.columns,primaryKey:dataset.primaryKey,relationships:dataset.relationships }).slice(0,-1) + ',"rows":[';
    let first = true;
    for await (const batch of dataset.batches()) {
      for (const row of batch) {
        yield (first ? '' : ',') + JSON.stringify(record(dataset.columns,row));
        first = false;
      }
    }
    yield ']}';
  }
  yield ']}\n';
}

async function* text(datasets: Dataset[]) {
  yield 'THINGLY | BUSINESS REPORTS\n';
  for (const dataset of datasets) {
    yield '\n' + dataset.title.toUpperCase() + '\n' + dataset.description + '\n';
    let count = 0;
    for await (const batch of dataset.batches()) {
      for (const row of batch) {
        count++;
        yield '\n' + dataset.columns.map((column) => heading(column) + ': ' + display(row[column])).join('\n') + '\n';
      }
    }
    if (!count) yield 'No matching records.\n';
  }
}

async function zip(datasets: Dataset[], destination: Writable, presentation?: Dataset[]) {
  const archive = new ZipArchive({ zlib: { level: 4 }, forceZip64: true });
  const output = pipeline(archive,destination);
  void output.catch(() => {});
  try {
    const guide = JSON.stringify(datasets.map((dataset,index) => ({
      file: (index + 1) + '-' + cleanFileName(dataset.title) + '.csv',
      description: dataset.description,
      columns: dataset.columns,
      primaryKey: dataset.primaryKey,
      relationships: dataset.relationships,
    })),null,2);
    let archived = once(archive,'entry');
    archive.append(guide,{ name:'data-dictionary.json' });
    await Promise.race([archived,output]);
    // Open one database reader at a time to bound memory and query concurrency.
    for (const [index,dataset] of datasets.entries()) {
      const input = Readable.from(csv(dataset));
      input.on('error',(error) => archive.destroy(error));
      archived = once(archive,'entry');
      archive.append(input,{ name:(index + 1) + '-' + cleanFileName(dataset.title) + '.csv' });
      await Promise.race([archived,output]);
    }
    if (presentation) {
      for (const [name,input] of [
        ['business-summary.txt',Readable.from(text(presentation))],
        ['business-data.json',Readable.from(json(datasets))],
      ] as const) {
        const entry = once(archive,'entry');
        input.on('error',(error) => archive.destroy(error));
        archive.append(input,{name});
        await Promise.race([entry,output]);
      }
      const input = new PassThrough();
      const entry = once(archive,'entry');
      input.on('error',(error) => archive.destroy(error));
      archive.append(input,{name:'business-performance.pdf'});
      await Promise.all([pdf(presentation,input), Promise.race([entry,output])]);
    }
    await Promise.race([archive.finalize(),output]);
    await output;
  } catch (error) {
    archive.destroy();
    await output.catch(() => {});
    throw error;
  }
}

async function pdf(datasets: Dataset[], destination: Writable) {
  const document = new PDFDocument({ size:'A4',margin:48,autoFirstPage:false,info:{ Title:'Thingly Business Report', Author:'Thingly' } });
  const require = createRequire(import.meta.url);
  document.registerFont('Bengali',require.resolve('@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-400-normal.woff'));
  const output = pipeline(document,destination);
  void output.catch(() => {});
  const width = 499;
  let page = 0;
  document.on('pageAdded',() => {
    page++;
    document.rect(0,0,595,38).fill('#252044');
    document.fillColor('#ffffff').font('Helvetica-Bold').fontSize(10).text('THINGLY   /   BUSINESS REPORTS',48,13,{ width:390,lineBreak:false });
    document.fillColor('#ffffff').font('Helvetica').text(String(page),515,13,{ width:32,align:'right',lineBreak:false });
    document.x = 48;
    document.y = 54;
  });
  const room = (height: number) => { if (document.y + height > 780) document.addPage(); };
  const labelValue = (title: string, value: Cell) => {
    document.font('Helvetica-Bold').fillColor('#312e59').fontSize(9);
    document.text(title + '   ',{ continued:true });
    const valueText = display(value);
    const segments = valueText.split(/([\u0980-\u09ff]+)/u).filter(Boolean);
    if (!segments.length) document.font('Helvetica').text(' ');
    for (const [index,segment] of segments.entries()) {
      document.font(/[\u0980-\u09ff]/u.test(segment) ? 'Bengali' : 'Helvetica').fillColor('#202030')
        .text(segment,{ continued:index < segments.length-1 });
    }
  };
  const drawChart = (dataset: Dataset, rows: Row[]) => {
    if (!dataset.chart) return;
    const chart = dataset.chart;
    const available = rows.filter((row) => typeof row[chart.value] === 'number');
    const includesTime = ['date','month'].includes(chart.label) || (chart.label === 'label' && /^\d{4}-\d{2}-\d{2}$/.test(String(available[0]?.label)));
    const sampled = includesTime && available.length > 12;
    const values = sampled ? Array.from({length:12},(_,index) => available[Math.round(index*(available.length-1)/11)]) : available.slice(0,12);
    if (!values.length) return;
    room(40 + values.length * 17);
    document.font('Helvetica-Bold').fontSize(10).fillColor('#312e59').text(heading(chart.value) + (sampled ? '  |  Sampled across the period' : '  |  ' + values.length + ' rows'));
    let y = document.y + 5;
    const numbers = values.map((row) => Number(row[chart.value]));
    const min = Math.min(0,...numbers);
    const max = Math.max(0,...numbers);
    const span = max-min || 1;
    const zero = 214 + (0-min)/span * 206;
    for (const row of values) {
      const value = Number(row[chart.value]);
      const title = display(row[chart.label]);
      document.font(/[\u0980-\u09ff]/u.test(title) ? 'Bengali' : 'Helvetica').fontSize(8).fillColor('#252044').text(title,48,y,{ width:158,ellipsis:true,lineBreak:false });
      const end = 214+(value-min)/span*206;
      document.rect(Math.min(end,zero),y+1,Math.max(0.75,Math.abs(end-zero)),9).fill(value < 0 ? '#ad4868' : '#6355c8');
      const formatted = chart.format === 'money' ? 'BDT ' + value.toLocaleString('en-BD',{maximumFractionDigits:2}) : value.toLocaleString('en-BD',{maximumFractionDigits:2});
      document.font('Helvetica').fillColor('#252044').text(formatted,427,y,{width:120,align:'right',lineBreak:false});
      y += 17;
    }
    document.x = 48;
    document.y = y + 5;
  };
  try {
    document.addPage();
    for (const dataset of datasets) {
      room(105);
      if (document.destroyed) throw new Error('PDF output was interrupted.');
      document.font('Helvetica-Bold').fontSize(17).fillColor('#252044').text(dataset.title);
      document.font('Helvetica').fontSize(9).fillColor('#494961').text(dataset.description,{width});
      document.moveDown(0.7);
      let total = 0;
      const compact = dataset.columns.join(',') === 'metric,selectedPeriod,previousPeriod,absoluteChange,changePercent,unit';
      for await (const rows of dataset.batches()) {
        if (!total) drawChart(dataset,rows);
        for (const row of rows) {
          room(compact ? 47 : 55);
          const y = document.y;
          document.moveTo(48,y).lineTo(547,y).stroke('#e3e0f5');
          document.y += 5;
          if (compact) {
            const format = (value: Cell) => typeof value === 'number' ? value.toLocaleString('en-BD',{maximumFractionDigits:2}) : display(value);
            labelValue(display(row.metric), format(row.selectedPeriod) + (row.unit ? ' ' + row.unit : ''));
            labelValue('Previous',format(row.previousPeriod) + (row.unit ? ' ' + row.unit : '') + '    Change ' + format(row.absoluteChange) + ' (' + format(row.changePercent) + (row.changePercent === null ? '' : '%') + ')');
          } else {
            for (const column of dataset.columns) { room(26); labelValue(heading(column), row[column] ?? null); }
          }
          document.moveDown(0.4);
          total++;
        }
        while (document.readableLength > 512*1024 && !document.destroyed) await wait(15);
        if (document.destroyed) throw new Error('PDF output was interrupted.');
      }
      if (!total) document.font('Helvetica').fillColor('#494961').fontSize(9).text('No matching records.');
      document.moveDown(1.1);
    }
    document.end();
    await output;
  } catch (error) {
    document.destroy();
    await output.catch(() => {});
    throw error;
  }
}

export async function renderExport(format: LocalFormat, datasets: Dataset[], destination: Writable, presentation?: Dataset[]) {
  if (format === 'csv') return zip(datasets,destination);
  if (format === 'package') return zip(datasets,destination,presentation ?? datasets);
  if (format === 'csvFile') {
    if (datasets.length !== 1) throw new Error('Single CSV needs exactly one dataset.');
    return pipeline(Readable.from(csv(datasets[0])),destination);
  }
  if (format === 'pdf') return pdf(datasets,destination);
  await pipeline(Readable.from(format === 'json' ? json(datasets) : text(datasets)),destination);
}

export async function writeDownload(destination: Writable, bytes: Uint8Array) {
  if (destination.destroyed) throw new Error('Download was interrupted.');
  if (destination.write(bytes)) return;
  const controller = new AbortController();
  const abort = () => controller.abort();
  destination.once('close',abort);
  try { await once(destination,'drain',{signal:controller.signal}); }
  finally { destination.off('close',abort); }
}
