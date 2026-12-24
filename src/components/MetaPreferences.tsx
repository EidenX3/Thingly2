import {clearMetaBrowserFrame, trackMeta} from '../lib/meta-browser.ts';
import {useEffect,useState} from 'react';

export function MetaPreferences(){
  const [enabled,setEnabled]=useState(false);
  const [open,setOpen]=useState(false);
  useEffect(()=>{
    if((navigator as Navigator & {globalPrivacyControl?:boolean}).globalPrivacyControl)return;
    void fetch('/api/meta/config').then(r=>r.json()).then(({pixelId})=>{
      if(!pixelId)return;
      setEnabled(true);
      setOpen(!document.cookie.split(';').some(c=>/^thingly_meta=(yes|no)$/.test(c.trim())));
    }).catch(()=>{});
  },[]);
  if(!enabled)return null;
  function choose(value:'yes'|'no'){
    document.cookie='thingly_meta='+value+';Path=/;Max-Age=15552000;SameSite=Lax'+(location.protocol==='https:'?';Secure':'');
    setOpen(false);
    if(value==='yes')trackMeta('page_view');
    else clearMetaBrowserFrame();
  }
  return <>
    <button onClick={()=>setOpen(true)} className="underline">Ad preferences</button>
    {open&&<section aria-label="Advertising preferences" className="fixed bottom-4 left-4 right-4 z-50 mx-auto max-w-lg rounded-2xl border bg-white p-5 text-left text-sm text-gray-900 shadow-xl">
      <h2 className="mb-2 font-semibold">Allow Meta advertising cookies?</h2>
      <p>With your permission, we share page visits, shopping activity, browser and IP information, order value and random event IDs with Meta to measure ads. Meta can match this to your account. You can shop without sharing and change your choice in Ad preferences.</p>
      <div className="mt-4 flex gap-3">
        <button className="flex-1 rounded-xl border p-3" onClick={()=>choose('no')}>Decline</button>
        <button className="flex-1 rounded-xl border p-3" onClick={()=>choose('yes')}>Allow</button>
      </div>
    </section>}
  </>;
}
