import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Download, ExternalLink, FileText } from 'lucide-react';
import { useStore } from '../../context/StoreContext.tsx';
import { reportModules,recordDatasets,formats,selectedMetricOptions,type ExportFormat,type ExportSelection,type ReportModule,type RecordDataset } from '../../lib/business-export-options.ts';
import type { ReportRange } from '../../lib/business-report-dates.ts';

const endpoint = '/api/admin/business-exports';
const moduleKeys = Object.keys(reportModules) as ReportModule[];
const control = 'rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm';
const card = 'rounded-2xl border border-gray-200 bg-white p-5';
const primary = 'rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:bg-gray-300';
type Options = { sheetsConfigured:boolean; datasets:RecordDataset[]; contactAllowed:boolean };
type Job = {
  id:string; status:'QUEUED'|'RUNNING'|'READY'|'FAILED'; progress:number; mode:ExportSelection['mode']; format:ExportFormat;
  from:string; to:string; expiresAt:string; fileName?:string; externalUrl?:string; error?:string; sizeBytes?:number;
};
const timestamp = new Intl.DateTimeFormat('en-BD',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Dhaka'});
const toggle = <T,>(list: T[], item: T) => list.includes(item) ? list.filter((key) => key !== item) : [...list,item];

async function api<T>(token:string,path:string,init?:RequestInit):Promise<T> {
  const response=await fetch(endpoint+path,{...init,headers:{Authorization:'Bearer '+token,...(init?.body ? {'Content-Type':'application/json'} : {})}});
  const value=await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(value.error ?? 'The export request failed.');
  return value as T;
}

export function BusinessExportCentre({range}:{range:ReportRange}) {
  const {authToken} = useStore();
  const [options,setOptions]=useState<Options>();
  const [jobs,setJobs]=useState<Job[]>([]);
  const [mode,setMode]=useState<ExportSelection['mode']>('performance');
  const [format,setFormat]=useState<ExportFormat>('pdf');
  const [modules,setModules]=useState(moduleKeys);
  const [datasets,setDatasets]=useState<RecordDataset[]>([]);
  const [recordFilter,setRecordFilter]=useState<Partial<Record<RecordDataset,string>>>({});
  const [recordTarget,setRecordTarget]=useState<RecordDataset>('orders');
  const [metrics,setMetrics]=useState<NonNullable<ExportSelection['metrics']>>({});
  const [breakdowns,setBreakdowns]=useState(true);
  const [contact,setContact]=useState(false);
  const [busy,setBusy]=useState(false);
  const [downloading,setDownloading]=useState<string>();
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);

  const refresh=useCallback(async(signal?:AbortSignal) => {
    if (!authToken) return;
    const result=await api<{jobs:Job[]}>(authToken,'',{signal});
    if (!signal?.aborted) setJobs(result.jobs);
  },[authToken]);
  useEffect(() => {
    if (!authToken) return;
    const controller=new AbortController();
    setLoading(true);
    Promise.all([
      api<Options>(authToken,'/options',{signal:controller.signal}).then((value) => {
        if (!controller.signal.aborted) { setOptions(value);setDatasets(value.datasets); }
      }),refresh(controller.signal),
    ]).catch((err:Error) => { if (!controller.signal.aborted) setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  },[authToken,refresh]);
  const active=jobs.some((job) => job.status === 'QUEUED' || job.status === 'RUNNING');
  useEffect(() => {
    if (!active) return;
    const controller=new AbortController();
    const timer=window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refresh(controller.signal).catch((err:Error) => { if (!controller.signal.aborted) setError(err.message); });
      }
    },4000);
    return () => { controller.abort();window.clearInterval(timer); };
  },[active,refresh]);

  async function create(event:FormEvent<HTMLFormElement>, entire=false) {
    event.preventDefault();
    if (!authToken || busy || !options) return;
    const selectedModules=entire ? moduleKeys : modules;
    const recordIds = Object.fromEntries(datasets.map((key) => [key,(recordFilter[key] ?? '').split(/[\s,]+/).filter(Boolean)] as const).filter(([,ids]) => ids.length));
    const selection:ExportSelection={
      ...range,mode,format,modules:mode === 'performance' ? selectedModules : [],datasets:mode === 'records' ? datasets : [],
      includeContact:mode === 'records' && contact,includeBreakdowns:entire || breakdowns,
      ...(mode === 'performance' && !entire ? { metrics:Object.fromEntries(Object.entries(metrics).filter(([key]) => selectedModules.includes(key as ReportModule))) } : {}),
      ...(mode === 'records' && Object.keys(recordIds).length ? {recordIds} : {}),
    };
    setBusy(true);setError('');setMessage('');
    try {
      const job=await api<Job>(authToken,'',{method:'POST',body:JSON.stringify(selection)});
      setJobs((old) => [job,...old.filter((entry) => entry.id !== job.id)]);
      setMessage('Export queued. You can leave this page while it runs.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not queue the export.'); }
    finally { setBusy(false); }
  }

  async function download(job:Job) {
    if (!authToken || downloading) return;
    setDownloading(job.id);setError('');
    try {
      const response=await fetch(endpoint+'/'+encodeURIComponent(job.id)+'/download',{headers:{Authorization:'Bearer '+authToken}});
      if (!response.ok) {
        const value=await response.json().catch(() => ({}));
        throw new Error(value.error ?? 'The file is no longer available.');
      }
      const url=URL.createObjectURL(await response.blob());
      const link=document.createElement('a');
      link.href=url;link.download=job.fileName ?? 'thingly-export';
      document.body.append(link);link.click();link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url),3000);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not download the export.'); }
    finally { setDownloading(undefined); }
  }

  return <section className="space-y-4">
    <div className={card}>
      <div className="flex items-center gap-3"><FileText className="h-6 w-6 text-indigo-700" /><h2 className="text-xl font-bold">Business Reports &amp; Export Centre</h2></div>
      <p className="mt-2 text-sm text-gray-600">Reporting dates follow the selected Asia/Dhaka period. Catalog reference data reflects the time of export.</p>
    </div>
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-900">{error}</p>}
    {message && <p role="status" className="rounded-lg bg-indigo-50 p-3 text-sm text-indigo-900">{message}</p>}
    {loading && <div role="status" aria-label="Loading export options" className="h-24 animate-pulse rounded-xl bg-gray-100" />}
    {options && <form className={card + ' space-y-5'} onSubmit={(event) => void create(event,(event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'entire')}>
      <div className="flex flex-wrap gap-4">
        <label className="grid gap-1 text-sm font-medium">Export mode
          <select className={control} value={mode} onChange={(event) => setMode(event.target.value as ExportSelection['mode'])}>
            <option value="performance">Business performance report</option><option value="records">Complete business data export</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium">Format
          <select className={control} value={format} onChange={(event) => setFormat(event.target.value as ExportFormat)}>
            {Object.entries(formats).map(([key,label]) => <option key={key} value={key} disabled={key === 'sheets' && !options.sheetsConfigured}>{label}</option>)}
          </select>
        </label>
      </div>
      {!options.sheetsConfigured && <p className="text-xs text-gray-600">Google Sheets requires a configured business workbook and Settings permission.</p>}
      {format === 'sheets' && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Each dataset will be published to its own worksheet in the configured business workbook. People with access to that workbook can read the export.</p>}
      {mode === 'performance' ? <>
        <fieldset>
          <legend className="font-semibold">Report modules</legend>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {moduleKeys.map((id) => <label className="flex items-center gap-2 text-sm" key={id}><input type="checkbox" checked={modules.includes(id)} onChange={() => setModules(toggle(modules,id))} />{reportModules[id]}</label>)}
          </div>
        </fieldset>
        <details className="rounded-lg border border-gray-200 px-4 py-3">
          <summary className="cursor-pointer text-sm font-semibold">Choose individual metrics</summary>
          <div className="mt-3 grid items-start gap-4 md:grid-cols-2">
            {modules.filter((name) => Object.hasOwn(selectedMetricOptions,name)).map((name) => {
              const names=selectedMetricOptions[name as keyof typeof selectedMetricOptions] as readonly string[];
              return <fieldset key={name}><legend className="mb-1 text-sm font-semibold">{reportModules[name]}</legend>
                {names.map((label) => {
                  const selected=metrics[name] ?? [...names];
                  return <label key={label} className="flex items-center gap-2 py-1 text-xs"><input type="checkbox" checked={selected.includes(label)}
                    onChange={() => setMetrics({...metrics,[name]:toggle(selected,label)})} />{label}</label>;
                })}
              </fieldset>;
            })}
          </div>
        </details>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={breakdowns} onChange={(event) => setBreakdowns(event.target.checked)} /> Include charts, rankings, trends and detailed breakdowns</label>
      </> : <>
        <fieldset>
          <legend className="font-semibold">Detailed records</legend>
          <p className="mt-2 text-sm text-gray-600">Datasets are available according to your admin permissions.</p>
          <button type="button" className={control + ' mt-2'} onClick={() => setDatasets(datasets.length === options.datasets.length ? [] : options.datasets)}>
            {datasets.length === options.datasets.length ? 'Clear selection' : 'Select all available datasets'}
          </button>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{options.datasets.map((id) => <label key={id} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={datasets.includes(id)} onChange={() => setDatasets(toggle(datasets,id))} />{recordDatasets[id]}
          </label>)}</div>
        </fieldset>
        {!!datasets.length && <details className="rounded-lg border border-gray-200 px-4 py-3">
          <summary className="cursor-pointer text-sm font-semibold">Limit to specific records</summary>
          <div className="mt-3 space-y-2">
            <label className="grid gap-1 text-sm">Dataset
              <select className={control} value={datasets.includes(recordTarget) ? recordTarget : datasets[0]} onChange={(event) => setRecordTarget(event.target.value as RecordDataset)}>
                {datasets.map((id) => <option key={id} value={id}>{recordDatasets[id]}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm">Record IDs
              <textarea className={control} rows={3} value={recordFilter[datasets.includes(recordTarget) ? recordTarget : datasets[0]] ?? ''}
                onChange={(event) => setRecordFilter({...recordFilter,[datasets.includes(recordTarget) ? recordTarget : datasets[0]]:event.target.value})} />
            </label>
            <p className="text-xs text-gray-600">Enter up to 100 IDs separated by spaces or commas. Orders and Delivery also accept order numbers. Join the two IDs for a return item or product tag with a colon. Leave empty for all matching records.</p>
          </div>
        </details>}
        {options.contactAllowed && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={contact} onChange={(event) => setContact(event.target.checked)} /> Include customer contact and delivery address fields</label>}
        {(format === 'pdf' || format === 'txt') && <p className="text-xs text-gray-600">CSV or JSON is easier to process for large record exports.</p>}
      </>}
      <div className="flex flex-wrap gap-3">
        <button className={primary} disabled={busy || (mode === 'records' ? !datasets.length : !modules.length)}>{busy ? 'Queuing…' : 'Queue selected export'}</button>
        {mode === 'performance' && <button className={control + ' font-semibold'} type="submit" value="entire" disabled={busy}>Export entire business report</button>}
      </div>
    </form>}
    <div className={card}>
      <div className="mb-3 flex items-center justify-between gap-3"><h3 className="font-semibold">Recent exports</h3>
        <button className={control} onClick={() => void refresh().catch((err:Error) => setError(err.message))}>Refresh status</button>
      </div>
      {!jobs.length && !loading ? <p className="text-sm text-gray-600">No exports yet.</p> :
        <ul className="divide-y divide-gray-100">{jobs.map((job) => <li key={job.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div>
            <p className="text-sm font-medium">{job.mode === 'performance' ? 'Business performance' : 'Business data'} · {formats[job.format]}</p>
            <p className="text-xs text-gray-600">{job.from} to {job.to} · {job.status.toLowerCase()} {job.status === 'RUNNING' && job.progress + '%'}</p>
            {job.status === 'READY' && !job.externalUrl && <p className="text-xs text-gray-600">Download until {timestamp.format(new Date(job.expiresAt))} (Dhaka)</p>}
            {job.error && <p className="mt-1 text-sm text-rose-800">{job.error}</p>}
          </div>
          {job.status === 'READY' && (job.externalUrl ?
            <a className={control + ' inline-flex items-center gap-2'} href={job.externalUrl} target="_blank" rel="noreferrer"><ExternalLink size={15} />Open workbook</a> :
            <button className={control + ' inline-flex items-center gap-2'} disabled={Boolean(downloading)} onClick={() => void download(job)}><Download size={15} />{downloading === job.id ? 'Downloading…' : 'Download'}</button>)}
        </li>)}</ul>}
    </div>
  </section>;
}
