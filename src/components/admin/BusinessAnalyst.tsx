import { useEffect,useRef,useState } from 'react';
import {ResponsiveContainer,BarChart,Bar,LineChart,Line,Tooltip,XAxis,YAxis,CartesianGrid} from 'recharts';
import {useStore} from '../../context/StoreContext.tsx';
import type {AnalystTurn,AnalystEvidence,ReportDraft} from '../../lib/analyst-types.ts';
import type {ReportRange} from '../../lib/business-report-dates.ts';

const base='/api/admin/analyst';
const control='rounded-lg border border-gray-300 px-3 py-2 text-sm';
const card='rounded-xl border border-gray-200 bg-white p-4';
const prompts=['Give me 3 ideas for a lighting promotion.','How is my business doing this month?','Compare revenue this month with last month.','Which products should I restock?','Which courier performs best?','Prepare a complete business performance report.'];
type Status={provider:string;model:string;enabled:boolean;configured:boolean;canConfigure:boolean};
type Conversation={id:string;title:string;updatedAt:string};
type Config={enabled:boolean;model:string;daily:number;monthly:number;maxTokens:number;timeoutSeconds:number;retentionDays:number;
  inputUsdPerMillion:number|null;outputUsdPerMillion:number|null;monthlyBudgetUsd:number|null};
type ConfigResult={settings:Config;usage:{all:number;daily:number;monthly:number;input:number;output:number;failed:number;estimatedUsd:number|null;last:{createdAt:string;model:string}|null;retryAt:string|null}};

async function api<T>(token:string,path:string,init?:RequestInit):Promise<T> {
  const response=await fetch(base+path,{...init,headers:{Authorization:'Bearer '+token,...(init?.body?{'Content-Type':'application/json'}:{})}});
  if(response.status===204) return undefined as T;
  const result=await response.json().catch(()=>null);
  if(!response.ok) throw new Error((result?.error??'The request failed.')+(result?.retryAt?' Retry after '+new Date(result.retryAt).toLocaleString()+'.':''));
  return result as T;
}

function reportLink(draft:ReportDraft) {
  return '/admin/business-intelligence/exports?'+new URLSearchParams({from:draft.from,to:draft.to,modules:draft.modules.join(','),
    ...(draft.comparison?{compareFrom:draft.comparison.from,compareTo:draft.comparison.to}:{})});
}

function Evidence({evidence}:{evidence:AnalystEvidence}) {
  const [chart,setChart]=useState(Boolean(evidence.chart));
  const {navigate}=useStore();
  const columns=Object.keys(evidence.rows[0]??{});
  const spec=evidence.chart;
  const rows=spec?evidence.rows.filter((row)=>typeof row[spec.value]==='number'):[];
  const format=(value:unknown)=>typeof value==='number'?((spec?.format==='money'?'৳':'')+value.toLocaleString('en-BD',{maximumFractionDigits:2})):String(value??'Unavailable');
  return <section className={card}>
    <h4 className="font-semibold">{evidence.title}</h4>
    <p className="text-xs text-gray-600">{evidence.from} – {evidence.to} · Dhaka · Comparison {evidence.previousFrom} – {evidence.previousTo}</p>
    <p className="my-2 text-sm text-gray-700">{evidence.definition}</p>
    <div className="flex gap-2">
      {rows.length>0 && <button className={control} onClick={()=>setChart(!chart)}>{chart?'Show table':'Show chart'}</button>}
      <button className={control} onClick={()=>navigate(evidence.route)}>Open {evidence.source}</button>
    </div>
    {chart&&spec&&rows.length>0 ? <div className="mt-2 h-56" aria-label={evidence.title}>
      <ResponsiveContainer width="100%" height="100%">
        {['day','date','month'].includes(spec.label) ? <LineChart data={rows}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey={spec.label}/><YAxis/><Tooltip formatter={format}/><Line type="linear" dataKey={spec.value} stroke="#4338ca"/></LineChart>
          : <BarChart data={rows}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey={spec.label}/><YAxis/><Tooltip formatter={format}/><Bar dataKey={spec.value} fill="#4338ca"/></BarChart>}
      </ResponsiveContainer></div> : columns.length>0 && <div className="overflow-auto"><table className="mt-3 w-full text-left text-xs">
        <thead><tr>{columns.map((key)=><th className="border-b p-2" key={key}>{key}</th>)}</tr></thead>
        <tbody>{evidence.rows.map((row,index)=><tr key={index}>{columns.map((key)=><td className="border-b p-2" key={key}>{row[key]===null?'Unavailable':typeof row[key]==='number'?row[key].toLocaleString('en-BD',{maximumFractionDigits:2}):String(row[key])}</td>)}</tr>)}</tbody>
      </table></div>}
  </section>;
}

export function BusinessAnalyst({range,showConfig=false}:{range:ReportRange;showConfig?:boolean}) {
  const {authToken,navigate}=useStore();
  const token=authToken??'';
  const [status,setStatus]=useState<Status>();
  const [config,setConfig]=useState<ConfigResult>();
  const [configOpen,setConfigOpen]=useState(showConfig);
  const [history,setHistory]=useState<Conversation[]>([]);
  const [id,setId]=useState('');
  const [search,setSearch]=useState('');
  const [turns,setTurns]=useState<AnalystTurn[]>([]);
  const [question,setQuestion]=useState('');
  const [pending,setPending]=useState('');
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [insights,setInsights]=useState<{reports:{title:string;definition:string;rows:Record<string,unknown>[]}[]}>();
  const request=useRef<AbortController|null>(null);
  const refresh=()=>api<Conversation[]>(token,'/conversations?search='+encodeURIComponent(search)).then(setHistory);
  const showError=(err:unknown)=>setError(err instanceof Error?err.message:'Analyst request failed.');

  useEffect(()=>{
    if(!token)return;
    const controller=new AbortController();
    api<Status>(token,'/status',{signal:controller.signal}).then(setStatus).catch((err)=>{if(!controller.signal.aborted)showError(err);});
    return ()=>{controller.abort();request.current?.abort();};
  },[token]);
  useEffect(()=>{
    if(!token)return;
    const controller=new AbortController();
    const timer=setTimeout(()=>void api<Conversation[]>(token,'/conversations?search='+encodeURIComponent(search),{signal:controller.signal}).then(setHistory)
      .catch((err)=>{if(!controller.signal.aborted)showError(err);}),200);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[token,search]);
  useEffect(()=>{
    if(!id||!token){setTurns([]);return;}
    const controller=new AbortController();
    api<{turns:AnalystTurn[]}>(token,'/conversations/'+id,{signal:controller.signal}).then(set=>setTurns(set.turns))
      .catch((err)=>{if(!controller.signal.aborted)showError(err);});
    return ()=>controller.abort();
  },[id,token]);
  useEffect(()=>{
    if(configOpen&&status?.canConfigure) void api<ConfigResult>(token,'/config').then(setConfig).catch(showError);
  },[configOpen,status?.canConfigure,token]);

  async function add() {
    const row=await api<Conversation>(token,'/conversations',{method:'POST'});setHistory((list)=>[row,...list]);setId(row.id);return row.id;
  }
  async function send(value:string) {
    if(!value.trim()||request.current||!status?.enabled||!status.configured)return;
    const controller=new AbortController();
    request.current=controller;setPending(value);setQuestion('');setError('');
    const newConversation=!id;
    try {
      const target=id||await add();
      const turn=await api<AnalystTurn>(token,'/conversations/'+target+'/ask',{method:'POST',signal:controller.signal,body:JSON.stringify({question:value})});
      setTurns((old)=>[...old,turn]);
      if(newConversation) await api(token,'/conversations/'+target,{method:'PATCH',body:JSON.stringify({title:turn.question.slice(0,80)})});
      await refresh();
    } catch(err) {if(!controller.signal.aborted)showError(err);setQuestion(value);}
    finally {request.current=null;setPending('');}
  }
  async function manage(method:string,path:string,body?:unknown) {
    setError('');
    try {await api(token,path,{method,...(body?{body:JSON.stringify(body)}:{})});await refresh();}
    catch(err){showError(err);}
  }
  async function settingsAction(test=false) {
    if(!config)return;
    setNotice('');setError('');
    try {
      await api(token,test?'/test':'/config',{method:test?'POST':'PUT',...(!test?{body:JSON.stringify(config.settings)}:{})});
      setNotice(test?'Groq returned the expected test tool call. Check quota eligibility in your Groq account.':'AI settings saved.');
      setConfig(await api<ConfigResult>(token,'/config'));setStatus(await api<Status>(token,'/status'));
    } catch(err){showError(err);}
  }

  return <section className="space-y-4">
    <header className={card}><h2 className="text-xl font-bold">Thingly AI Business Analyst</h2>
      <p className="text-sm text-gray-600">{status?status.provider+' · '+status.model:'Checking analyst configuration'}</p>
      {status?.canConfigure&&<button className={control+' mt-2'} onClick={()=>setConfigOpen(!configOpen)}>AI Configuration</button>}
    </header>
    {error&&<p role="alert" className="rounded bg-red-50 p-3 text-red-800">{error}</p>}
    {notice&&<p role="status" className="rounded bg-green-50 p-3">{notice}</p>}
    {status&&(!status.configured||!status.enabled)&&<div className={card}><b>AI setup required</b><p className="text-sm">Set the server-only GROQ_API_KEY in Hostinger, verify the model and quota in your Groq account, then enable AI and test the connection.</p></div>}
    {configOpen&&config&&<section className={card+' space-y-3'}>
      <h3 className="font-semibold">Provider and application limits</h3>
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="grid gap-1 text-sm">Model<input className={control} value={config.settings.model} onChange={(event)=>setConfig({...config,settings:{...config.settings,model:event.target.value}})}/></label>
        <label className="self-end text-sm"><input type="checkbox" checked={config.settings.enabled} onChange={(event)=>setConfig({...config,settings:{...config.settings,enabled:event.target.checked}})}/> Enable analyst</label>
        {Object.entries({daily:'Daily requests',monthly:'Monthly requests',maxTokens:'Output token limit',timeoutSeconds:'Timeout (seconds)',retentionDays:'Retention (days)',inputUsdPerMillion:'Input USD / million',outputUsdPerMillion:'Output USD / million',monthlyBudgetUsd:'Estimated monthly USD cap'}).map(([key,label])=>
          <label key={key} className="grid gap-1 text-sm">{label}<input type="number" step="any" min="0" className={control} value={Number.isFinite(config.settings[key as keyof Config])?String(config.settings[key as keyof Config]):''}
            onChange={(event)=>setConfig({...config,settings:{...config.settings,[key]:event.target.value===''?null:Number(event.target.value)}})}/></label>)}
      </div>
      <div className="flex gap-2"><button className={control} onClick={()=>void settingsAction()}>Save settings</button><button className={control} disabled={!status?.configured} onClick={()=>void settingsAction(true)}>Test saved model</button></div>
      <p className="text-sm">Groq requests {config.usage.all} total · {config.usage.daily} today · {config.usage.monthly} this month · {config.usage.failed} failed</p>
      <p className="text-sm">Monthly tokens {config.usage.input} input / {config.usage.output} output / {config.usage.input+config.usage.output} total. Estimated USD {config.usage.estimatedUsd??'Unavailable'}.</p>
      <p className="text-sm">Last successful request {config.usage.last?new Date(config.usage.last.createdAt).toLocaleString():'None yet'}. {config.usage.retryAt?'Rate limited until '+new Date(config.usage.retryAt).toLocaleString():''}</p>
    </section>}
    <div className="grid gap-4 lg:grid-cols-[230px_minmax(0,1fr)]">
      <aside className={card+' space-y-2'}>
        <button className={control} disabled={!!pending} onClick={()=>void add().catch(showError)}>New conversation</button>
        <input aria-label="Search conversation titles" placeholder="Search titles" className={control+' w-full'} value={search} onChange={(event)=>setSearch(event.target.value)}/>
        <ul className="max-h-56 overflow-auto">{history.map((row)=><li key={row.id}><button className={'w-full px-2 py-1 text-left text-sm '+(id===row.id?'bg-indigo-50':'')} disabled={!!pending} onClick={()=>{setId(row.id);setTurns([]);}}>{row.title}</button></li>)}</ul>
      </aside>
      <div className="min-w-0 space-y-3">
        {id&&<div className="flex flex-wrap gap-2">
          <button className={control} disabled={!!pending} onClick={()=>{const title=window.prompt('Rename conversation',history.find((row)=>row.id===id)?.title);if(title?.trim())void manage('PATCH','/conversations/'+id,{title});}}>Rename</button>
          <button className={control} disabled={!!pending} onClick={()=>{if(window.confirm('Clear this conversation?'))void manage('POST','/conversations/'+id+'/clear').then(()=>setTurns([]));}}>Clear</button>
          <button className={control} disabled={!!pending} onClick={()=>{if(window.confirm('Delete this conversation?'))void manage('DELETE','/conversations/'+id).then(()=>setId(''));}}>Delete</button>
        </div>}
        {!turns.length&&!pending&&<div className={card+' flex flex-wrap gap-2'}>{prompts.map((text)=><button className={control} key={text} onClick={()=>setQuestion(text)}>{text}</button>)}</div>}
        {turns.map((turn,index)=><article className={card+' space-y-3'} key={turn.at+index}>
          <p className="font-semibold">{turn.question}</p><p className="whitespace-pre-wrap">{turn.answer}</p>
          {turn.draft&&<button className={control} onClick={()=>navigate(reportLink(turn.draft!))}>Review report in Export Centre</button>}
          {turn.evidence.length>0 ? <details>
            <summary className="cursor-pointer text-sm font-medium text-indigo-700">Check source data and charts ({turn.evidence.length})</summary>
            {turn.evidence.map((item,i)=><Evidence evidence={item} key={item.title+i}/>)}
          </details> : <p className="text-xs text-gray-500">No store data retrieved for this reply.</p>}
        </article>)}
        {pending&&<p role="status" className={card}>{pending} · Thinking…</p>}
        <form className="flex flex-wrap gap-2" onSubmit={(event)=>{event.preventDefault();void send(question);}}>
          <textarea className={control+' min-w-40 flex-1'} placeholder="Ask a question or brainstorm ideas…" aria-label="Ask about your business" rows={2} maxLength={1800} value={question} onChange={(event)=>setQuestion(event.target.value)}/>
          <button className={control} disabled={!question.trim()||!!pending||!status?.configured||!status?.enabled}>Send</button>
          {pending&&<button type="button" className={control} onClick={()=>request.current?.abort()}>Stop generation</button>}
        </form>
      </div>
    </div>
    <section className={card+' space-y-2'}><h3 className="font-semibold">AI Business Insights</h3>
      <p className="text-sm text-gray-600">Recorded KPI changes and observations for {range.from} to {range.to}. Refresh calculates the insights without a Groq request.</p>
      <button className={control} onClick={()=>void api<NonNullable<typeof insights>>(token,'/insights',{method:'POST',body:JSON.stringify(range)}).then(setInsights).catch(showError)}>Refresh insights</button>
      {insights?.reports.filter((report)=>report.title==='Business Insights').map((report)=><ul key={report.title} className="list-disc space-y-1 pl-5 text-sm">{report.rows.map((row,index)=><li key={index}><b>{String(row.metric)}</b> · {String(row.observation)}</li>)}</ul>)}
    </section>
  </section>;
}
