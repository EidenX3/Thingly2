import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Download, ExternalLink, FileText } from 'lucide-react';
import { useStore } from '../../context/StoreContext.tsx';
import { reportModules,recordDatasets,formats,selectedMetricOptions,type ExportFormat,type ExportSelection,type ReportModule,type RecordDataset } from '../../lib/business-export-options.ts';
import type { ReportRange } from '../../lib/business-report-dates.ts';
import { calendarComparison,exportPresets,exportPresetDates,type ExportPreset } from '../../lib/business-export-dates.ts';
import { bangladeshDistricts } from '../../lib/bangladesh-districts.ts';

const endpoint = '/api/admin/business-exports';
const moduleKeys = Object.keys(reportModules) as ReportModule[];
const control = 'rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm';
const card = 'rounded-2xl border border-gray-200 bg-white p-5';
const primary = 'rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:bg-gray-300';
type Daily={enabled:boolean;success?:string;changed:boolean};
type Options = { sheetsConfigured:boolean; oauthConfigured:boolean; oauthConnected:boolean; snapshots:RecordDataset[]; datasets:RecordDataset[]; contactAllowed:boolean };
type Job = {
  id:string; status:'QUEUED'|'RUNNING'|'READY'|'FAILED'|'CANCELLED'|'SUPERSEDED'; progress:number; mode:ExportSelection['mode']; format:ExportFormat;
  from:string; to:string; expiresAt:string; fileName?:string; externalUrl?:string; error?:string; sizeBytes?:number;
  daily?:boolean; scope?: ExportSelection['scope'];
};
const timestamp = new Intl.DateTimeFormat('en-BD',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Dhaka'});
const toggle = <T,>(list: T[], item: T) => list.includes(item) ? list.filter((key) => key !== item) : [...list,item];
const presets: [string,ExportPreset,ReportModule[]?][] = [
  ['Daily Business Report','today'],['Weekly Business Report','week'],['Monthly Business Performance','month'],['Annual Business Report','year'],
  ['Complete All-Time Business Report','all'],['Sales and Revenue Report','30d',['sales']],['Financial and Profit Report','30d',['profit']],
  ['Customer Performance Report','30d',['customers','location']],['Product Performance Report','30d',['products','discovery']],
  ['Inventory Report','30d',['inventory']],['Marketing Report','30d',['marketing','website']],['Delivery Performance Report','30d',['delivery','returns']],
];

async function api<T>(token:string,path:string,init?:RequestInit):Promise<T> {
  const response=await fetch(endpoint+path,{...init,headers:{Authorization:'Bearer '+token,...(init?.body ? {'Content-Type':'application/json'} : {})}});
  const value=await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(value.error ?? 'The export request failed.');
  return value as T;
}

export function BusinessExportCentre({range}:{range:ReportRange}) {
  const {authToken} = useStore();
  const [draft]=useState(()=>new URLSearchParams(window.location.search));
  const draftBounds=draft.has('from')&&draft.has('to');
  const draftComparison=draft.has('compareFrom')&&draft.has('compareTo');
  const [options,setOptions]=useState<Options>();
  const [jobs,setJobs]=useState<Job[]>([]);
  const [mode,setMode]=useState<ExportSelection['mode']>('performance');
  const [format,setFormat]=useState<ExportFormat>('pdf');
  const [modules,setModules]=useState(()=>draft.has('modules')?moduleKeys.filter((key)=>draft.get('modules')?.split(',').includes(key)):moduleKeys);
  const [datasets,setDatasets]=useState<RecordDataset[]>([]);
  const [recordFilter,setRecordFilter]=useState<Partial<Record<RecordDataset,string>>>({});
  const [recordTarget,setRecordTarget]=useState<RecordDataset>('orders');
  const [metrics,setMetrics]=useState<NonNullable<ExportSelection['metrics']>>({});
  const [breakdowns,setBreakdowns]=useState(true);
  const [charts,setCharts]=useState(true);
  const [aggregates,setAggregates]=useState(false);
  const [contact,setContact]=useState(false);
  const [busy,setBusy]=useState(false);
  const [daily,setDaily]=useState<Daily>();
  const [downloading,setDownloading]=useState<string>();
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const [time,setTime]=useState<ExportPreset>(draftBounds?'custom':'30d');
  const [dates,setDates]=useState(draftBounds?{from:draft.get('from')!,to:draft.get('to')!}:range);
  const [comparison,setComparison]=useState<'equivalent'|'month'|'year'|'custom'>(draftComparison?'custom':'equivalent');
  const [comparisonDates,setComparisonDates]=useState(draftComparison?{from:draft.get('compareFrom')!,to:draft.get('compareTo')!}:calendarComparison(range,'month'));
  const [snapshot,setSnapshot]=useState(false);
  const [filters,setFilters]=useState<NonNullable<ExportSelection['filters']>>({});
  const [target,setTarget]=useState<NonNullable<ExportSelection['sheets']>['destination']>('configured');
  const [spreadsheet,setSpreadsheet]=useState('');
  const [prior,setPrior]=useState('');
  const [templateName,setTemplateName]=useState('');
  const [templates,setTemplates]=useState<{id:string;name:string;selection:ExportSelection}[]>([]);

  const refresh=useCallback(async(signal?:AbortSignal) => {
    if (!authToken) return;
    const result=await api<{jobs:Job[];daily?:Daily}>(authToken,'',{signal});
    if (!signal?.aborted) {setJobs(result.jobs);setDaily(result.daily);}
  },[authToken]);
  useEffect(() => {
    if (!authToken) return;
    const controller=new AbortController();
    setLoading(true);
    Promise.all([
      api<Options>(authToken,'/options',{signal:controller.signal}).then((value) => {
        if (!controller.signal.aborted) { setOptions(value);setDatasets(value.datasets); }
      }),refresh(controller.signal),api<{templates:typeof templates}>(authToken,'/templates',{signal:controller.signal}).then((result) => setTemplates(result.templates)),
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

  const selectable = options?.datasets.filter((item) => !snapshot || options.snapshots.includes(item)) ?? [];
  function makeSelection(entire=false):ExportSelection {
    const selectedModules=mode === 'records' || snapshot ? [] : entire ? moduleKeys : modules;
    const selectedDatasets=mode === 'performance' ? [] : datasets.filter((item) => selectable.includes(item));
    const dateRange=time==='custom' ? dates : exportPresetDates(time);
    const recordIds = Object.fromEntries(selectedDatasets.map((key) => [key,(recordFilter[key] ?? '').split(/[\s,]+/).filter(Boolean)] as const).filter(([,ids]) => ids.length));
    return {
      ...dateRange,mode,format,modules:selectedModules,datasets:selectedDatasets,
      scope:snapshot ? 'snapshot' : time==='all' ? 'all' : 'period',
      ...(comparison==='equivalent' ? {} : {comparison:comparison==='custom' ? comparisonDates : calendarComparison(dateRange,comparison)}),
      includeContact:selectedDatasets.length>0 && contact,includeBreakdowns:entire || breakdowns,includeCharts:entire || charts,
      ...(mode==='records' && !snapshot && format!=='csvFile' && aggregates ? {includeAggregates:true} : {}),
      ...(selectedModules.length && !entire ? {metrics:Object.fromEntries(Object.entries(metrics).filter(([key]) => selectedModules.includes(key as ReportModule)))} : {}),
      ...(selectedDatasets.length && Object.keys(recordIds).length ? {recordIds} : {}),
      ...(mode==='custom' && Object.values(filters).some(Boolean) ? {filters:Object.fromEntries(Object.entries(filters).filter(([,value]) => value))} : {}),
      ...(format==='sheets' ? {sheets:{destination:target,...(target==='existing' ? {spreadsheetId:spreadsheet.trim().match(/\/spreadsheets\/d\/([\w-]+)/)?.[1] ?? spreadsheet.trim()} : {}),
        ...(target==='refresh'||target==='append' ? {previousJobId:prior} : {})}} : {}),
    };
  }

  function applyPreset(index:number) {
    const entry=presets[index];
    if (!entry) return;
    const [,period,chosen]=entry;
    setMode(period==='all' ? 'custom' : 'performance');setFormat(period==='all' ? 'package' : 'pdf');setTime(period);
    setModules(chosen ?? moduleKeys);setDatasets(options?.datasets ?? []);setMetrics({});setComparison('equivalent');setSnapshot(false);setFilters({});setRecordFilter({});setContact(false);setBreakdowns(true);setCharts(true);setAggregates(false);
  }

  async function manage(path:string,method='POST',body?:object) {
    if (!authToken || busy) return;
    setError('');setBusy(true);
    try {
      const response=await api<{url?:string}>(authToken,path,{method,...(body ? {body:JSON.stringify(body)} : {})});
      if (response.url) { window.location.assign(response.url);return; }
      if (path.startsWith('/templates')) setTemplates((await api<{templates:typeof templates}>(authToken,'/templates')).templates);
      else if (path==='/google/connection') setOptions(await api<Options>(authToken,'/options'));
      else await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'The request failed.'); }
    finally { setBusy(false); }
  }

  async function create(event:FormEvent<HTMLFormElement>, entire=false) {
    event.preventDefault();
    if (!authToken || busy || !options) return;
    const selection=makeSelection(entire);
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

  async function toggleDaily() {
    if(!authToken||!daily)return;
    setBusy(true);setError('');setMessage('');
    try {
      setDaily(await api<Daily>(authToken,'/daily',{method:'PUT',body:JSON.stringify({enabled:!daily.enabled})}));
      await refresh();
    } catch(err) {setError(err instanceof Error?err.message:'Schedule update failed.');}
    finally {setBusy(false);}
  }

  return <section className="space-y-4">
    <div className={card}>
      <div className="flex items-center gap-3"><FileText className="h-6 w-6 text-indigo-700" /><h2 className="text-xl font-bold">Business Reports &amp; Export Centre</h2></div>
      <p className="mt-2 text-sm text-gray-600">Reporting dates follow the selected Asia/Dhaka period. Catalog reference data reflects the time of export.</p>
    </div>
    {daily&&(options?.sheetsConfigured||daily.enabled)&&<section className={card+' flex flex-wrap items-center justify-between gap-3'}>
      <div className="max-w-2xl">
        <h3 className="font-semibold">Daily Google Sheets refresh · {daily.enabled?'On':'Off'}</h3>
        <p className="mt-1 text-sm text-gray-600">Runs at 6:00 AM Dhaka time for the last 30 complete days. Enabling runs it now. The full performance report replaces only the Daily tabs in your configured workbook. Keep personal notes on separate tabs.</p>
        {daily.success&&<p className="mt-1 text-sm">Last successful report through {daily.success}</p>}
        {daily.changed&&<p role="alert">Workbook changed. Pause and enable again to confirm the new destination.</p>}
      </div>
      <button className={daily.enabled?control:primary} disabled={busy} onClick={()=>void toggleDaily()}>{daily.enabled?'Pause daily refresh':'Enable daily refresh'}</button>
    </section>}
    <div className="grid gap-3 sm:grid-cols-3">
      {[['Processing',jobs.filter((job) => job.status==='QUEUED'||job.status==='RUNNING').length],['Ready',jobs.filter((job) => job.status==='READY').length],['Saved configurations',templates.length]].map(([label,value]) =>
        <div className={card} key={label}><p className="text-sm text-gray-600">{label}</p><p className="mt-1 text-xl font-semibold">{value}</p></div>)}
    </div>
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-900">{error}</p>}
    {message && <p role="status" className="rounded-lg bg-indigo-50 p-3 text-sm text-indigo-900">{message}</p>}
    {loading && <div role="status" aria-label="Loading export options" className="h-24 animate-pulse rounded-xl bg-gray-100" />}
    {options?.oauthConfigured && <div className={card + ' flex flex-wrap items-center gap-3'}>
      <p className="text-sm font-medium">{options.oauthConnected ? 'Google account connected' : 'Connect Google Sheets to choose a workbook'}</p>
      <button type="button" className={control} disabled={busy} onClick={() => void manage(options.oauthConnected ? '/google/connection' : '/google/connect',options.oauthConnected ? 'DELETE' : 'POST')}>
        {options.oauthConnected ? 'Disconnect Google' : 'Connect Google account'}</button>
      {new URLSearchParams(location.search).get('sheets')==='failed' && <p role="alert" className="text-sm text-rose-800">Google Sheets authorization failed. Reconnect to try again.</p>}
    </div>}
    {options && <form className={card + ' space-y-5'} onSubmit={(event) => void create(event,(event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'entire')}>
      <div className="flex flex-wrap gap-4">
        <label className="grid gap-1 text-sm font-medium">Report template<select className={control} defaultValue="" onChange={(event) => { if (event.target.value) applyPreset(Number(event.target.value)-1); }}>
          <option value="">Select a preset</option>{presets.map(([name],index) => <option key={name} value={index+1}>{name}</option>)}
        </select></label>
        <label className="grid gap-1 text-sm font-medium">Export mode
          <select className={control} value={mode} onChange={(event) => {
            const next=event.target.value as ExportSelection['mode'];
            setMode(next);
            if (next==='performance') { setSnapshot(false); if (format==='csvFile') setFormat('pdf'); }
            if (next!=='records' && target==='append') setTarget('existing');
          }}>
            <option value="performance">Business performance report</option><option value="records">Complete business data export</option><option value="custom">Custom report builder</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium">Format
          <select className={control} value={format} onChange={(event) => {
            setFormat(event.target.value as ExportFormat);
            if (event.target.value==='sheets' && !options.sheetsConfigured && target==='configured') setTarget('new');
          }}>
            {Object.entries(formats).map(([key,label]) => <option key={key} value={key} disabled={key === 'sheets' && !options.sheetsConfigured && !options.oauthConnected}>{label}</option>)}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">Reporting period (Dhaka)<select className={control} value={time} onChange={(event) => setTime(event.target.value as ExportPreset)}>{Object.entries(exportPresets).map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        {time==='custom' && <>{(['from','to'] as const).map((key) => <label className="grid gap-1 text-sm" key={key}>{key==='from'?'Start date':'End date'}<input className={control} type="date" required value={dates[key]} onChange={(event) => setDates({...dates,[key]:event.target.value})} /></label>)}</>}
        <label className="grid gap-1 text-sm">Compare with<select className={control} value={comparison} onChange={(event) => setComparison(event.target.value as typeof comparison)}>
          <option value="equivalent">Previous equivalent period</option><option value="month">Previous month</option><option value="year">Previous calendar year</option><option value="custom">Custom comparison dates</option>
        </select></label>
        {comparison==='custom' && <>{(['from','to'] as const).map((key) => <label className="grid gap-1 text-sm" key={key}>{key==='from'?'Comparison start':'Comparison end'}<input className={control} type="date" required value={comparisonDates[key]} onChange={(event) => setComparisonDates({...comparisonDates,[key]:event.target.value})} /></label>)}</>}
        {mode!=='performance' && <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={snapshot} onChange={(event) => setSnapshot(event.target.checked)} /> Current reference snapshots only</label>}
      </div>
      {!options.sheetsConfigured && !options.oauthConnected && <p className="text-xs text-gray-600">Google Sheets requires a connected account or configured business workbook.</p>}
      {format==='sheets' && <div className="space-y-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
        <p>Workbook access determines who can read exported worksheets.</p>
        <label className="grid gap-1">Workbook destination<select className={control} value={target} onChange={(event) => setTarget(event.target.value as typeof target)}>
          <option value="configured" disabled={!options.sheetsConfigured}>Configured business workbook</option>
          <option value="new" disabled={!options.oauthConnected}>Create a private workbook</option><option value="existing" disabled={!options.oauthConnected}>Add to an existing workbook</option>
          <option value="refresh" disabled={!options.oauthConnected}>Refresh a prior export</option><option value="append" disabled={!options.oauthConnected || mode!=='records'}>Append to a prior record export</option>
        </select></label>
        {target==='existing' && <label className="grid gap-1">Spreadsheet URL or ID<input className={control} required value={spreadsheet} onChange={(event) => setSpreadsheet(event.target.value)} /></label>}
        {(target==='refresh'||target==='append') && <label className="grid gap-1">Previous workbook export<select className={control} required value={prior} onChange={(event) => setPrior(event.target.value)}>
          <option value="">Choose a report</option>{jobs.filter((job) => !job.daily&&job.status==='READY'&&job.externalUrl).map((job) => <option key={job.id} value={job.id}>{job.mode} · {job.from} to {job.to}</option>)}
        </select></label>}
      </div>}
      {mode !== 'records' && !snapshot && <>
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
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={breakdowns} onChange={(event) => setBreakdowns(event.target.checked)} /> Include rankings, trends and breakdowns</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={charts} onChange={(event) => setCharts(event.target.checked)} /> Include charts in PDF</label>
        </div>
      </>}
      {mode !== 'performance' && <>
        <fieldset>
          <legend className="font-semibold">Detailed records</legend>
          <p className="mt-2 text-sm text-gray-600">Datasets are available according to your admin permissions.</p>
          <button type="button" className={control + ' mt-2'} onClick={() => setDatasets(selectable.every((key) => datasets.includes(key)) ? [] : selectable)}>
            {selectable.every((key) => datasets.includes(key)) ? 'Clear selection' : 'Select all business data'}
          </button>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{selectable.map((id) => <label key={id} className="flex items-center gap-2 text-sm">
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
        {mode==='records' && !snapshot && format!=='csvFile' && format!=='package' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={aggregates} onChange={(event) => setAggregates(event.target.checked)} /> Include analytics summaries, including available GA4 reports</label>}
        {(format === 'pdf' || format === 'txt') && <p className="text-xs text-gray-600">CSV or JSON is easier to process for large record exports.</p>}
      </>}
      {mode==='custom' && <details className="rounded-lg border border-gray-200 p-3">
        <summary className="cursor-pointer text-sm font-semibold">Custom filters and saved reports</summary>
        <p className="my-2 text-xs text-gray-600">Order and customer filters apply to connected record datasets. Sales and financial headline KPIs keep the full store scope. Product and category filters also apply to supported rankings and the funnel.</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {(['productId','categoryId','customerId','courier','district'] as const).map((key) => <label className="grid gap-1 text-sm" key={key}>{({productId:'Product ID',categoryId:'Category ID',customerId:'Customer ID',courier:'Courier',district:'District'})[key]}<input className={control} value={filters[key] ?? ''} onChange={(event) => setFilters({...filters,[key]:event.target.value})} /></label>)}
          {Object.entries({division:Object.keys(bangladeshDistricts),status:['PENDING','PROCESSING','SHIPPED','DELIVERED','CANCELLED'],paymentMethod:['COD','ONLINE'],segment:['new','returning']}).map(([key,values]) => <label className="grid gap-1 text-sm" key={key}>{({division:'Division',status:'Order status',paymentMethod:'Payment method',segment:'Customer segment'})[key]}<select className={control} value={filters[key as keyof typeof filters] ?? ''} onChange={(event) => setFilters({...filters,[key]:event.target.value})}><option value="">Any</option>{values.map((value) => <option key={value}>{value}</option>)}</select></label>)}
        </div>
        <div className="mt-3 flex flex-wrap gap-2"><input aria-label="Saved report name" className={control} maxLength={60} value={templateName} onChange={(event) => setTemplateName(event.target.value)} /><button type="button" className={control} disabled={!templateName.trim() || busy} onClick={() => void manage('/templates','POST',{name:templateName,selection:makeSelection()})}>Save configuration</button></div>
        <ul className="mt-3 space-y-2">{templates.map(({id,name,selection}) => <li key={id} className="flex flex-wrap gap-2">
          <button type="button" className={control} onClick={() => {
            setMode(selection.mode);setFormat(selection.format);setTime(selection.scope==='all'?'all':'custom');setDates({from:selection.from,to:selection.to});setSnapshot(selection.scope==='snapshot');
            setComparison(selection.comparison?'custom':'equivalent');if (selection.comparison) setComparisonDates(selection.comparison);
            setModules(selection.modules);setDatasets(selection.datasets);setMetrics(selection.metrics??{});setFilters(selection.filters??{});setBreakdowns(selection.includeBreakdowns);setContact(selection.includeContact);
            setCharts(selection.includeCharts??true);
            setAggregates(selection.includeAggregates??false);
            setRecordFilter(Object.fromEntries(Object.entries(selection.recordIds??{}).map(([key,ids]) => [key,ids.join(' ')])));
            setTarget(selection.sheets?.destination??'configured');setSpreadsheet(selection.sheets?.spreadsheetId??'');setPrior(selection.sheets?.previousJobId??'');
          }}>Load {name}</button><button type="button" className={control} disabled={busy} onClick={() => void manage('/templates/'+id,'DELETE')}>Delete</button></li>)}</ul>
      </details>}
      <div className="flex flex-wrap gap-3">
        <button className={primary} disabled={busy || (mode === 'records' || snapshot ? !datasets.length : mode === 'custom' ? !modules.length && !datasets.length : !modules.length)}>{busy ? 'Queuing…' : mode==='records' ? 'Export complete business data' : 'Queue selected export'}</button>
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
            <p className="text-sm font-medium">{job.daily?'Daily refresh':job.mode === 'performance' ? 'Business performance' : 'Business data'} · {formats[job.format]}</p>
            <p className="text-xs text-gray-600">{job.scope==='all' ? 'All time through '+job.to : job.scope==='snapshot' ? 'Current snapshot' : job.from+' to '+job.to} · {job.status.toLowerCase()} {job.status === 'RUNNING' && job.progress + '%'}</p>
            {job.status === 'READY' && !job.externalUrl && <p className="text-xs text-gray-600">Download until {timestamp.format(new Date(job.expiresAt))} (Dhaka)</p>}
            {job.error && <p className="mt-1 text-sm text-rose-800">{job.error}</p>}
          </div>
          {job.status === 'READY' && (job.externalUrl ?
            <a className={control + ' inline-flex items-center gap-2'} href={job.externalUrl} target="_blank" rel="noreferrer"><ExternalLink size={15} />Open workbook</a> :
            <button className={control + ' inline-flex items-center gap-2'} disabled={Boolean(downloading)} onClick={() => void download(job)}><Download size={15} />{downloading === job.id ? 'Downloading…' : 'Download'}</button>)}
          {(job.status==='QUEUED'||(job.status==='RUNNING'&&job.format!=='sheets')) && <button className={control} disabled={busy} onClick={() => void manage('/'+job.id+'/cancel')}>Cancel</button>}
          {!job.daily&&(job.status==='FAILED'||job.status==='CANCELLED') && <button className={control} disabled={busy} onClick={() => void manage('/'+job.id+'/retry')}>Retry</button>}
        </li>)}</ul>}
    </div>
  </section>;
}
