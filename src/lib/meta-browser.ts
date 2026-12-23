import {metaEvent, metaPixelUrl} from './meta-events.ts';

let config:Promise<string|null>|undefined;
const pending = new Set<HTMLImageElement>();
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
    // Use the image beacon without running Meta code in the storefront.
    const image = new Image(1, 1);
    image.referrerPolicy = 'no-referrer';
    pending.add(image);
    const timer = window.setTimeout(cleanup, 15_000);
    function cleanup() {
      window.clearTimeout(timer);
      pending.delete(image);
    }
    image.onload = cleanup;
    image.onerror = cleanup;
    image.src = metaPixelUrl(pixel, location.origin, path, event);
  });
}
