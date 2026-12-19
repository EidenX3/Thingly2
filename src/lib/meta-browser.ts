import {metaEvent} from './meta-events.ts';

let config:Promise<string|null>|undefined;
function allowed(){
  return !(navigator as Navigator & {globalPrivacyControl?:boolean}).globalPrivacyControl&&
    document.cookie.split(';').some(c=>c.trim()==='thingly_meta=yes');
}
export function trackMeta(name:string,value?:unknown,eventID?:string){
  if(typeof window==='undefined'||!allowed())return;
  const path=location.pathname;
  if(location.hash.startsWith('#review='))return;
  const event=metaEvent(name,path,value,eventID);
  if(!event)return;
  config??=fetch('/api/meta/config').then(r=>r.json()).then(c=>c.pixelId).catch(()=>null);
  void config.then(pixel=>{
    if(!pixel||!allowed())return;
    // Image transport keeps the third-party script out of checkout and private pages.
    const url=new URL('https://www.facebook.com/tr/');
    url.searchParams.set('id',pixel);
    url.searchParams.set('ev',event.event);
    url.searchParams.set('dl',location.origin+path);
    url.searchParams.set('eid',event.eventID||crypto.randomUUID());
    for(const [key,val] of Object.entries(event.data))url.searchParams.set('cd['+key+']',String(val));
    void fetch(url,{mode:'no-cors',credentials:'omit',referrerPolicy:'no-referrer',keepalive:true,redirect:'error'}).catch(()=>{});
  });
}
