import {META_FRAME_QUERY, isMetaPage, metaEvent} from './meta-events.ts';

let config:Promise<string|null>|undefined;
type PixelEvent = NonNullable<ReturnType<typeof metaEvent>>;
let activeFrame:{element:HTMLIFrameElement;path:string;ready:boolean;queued:PixelEvent[]}|undefined;

function allowed(){
  return !(navigator as Navigator & {globalPrivacyControl?:boolean}).globalPrivacyControl&&
    document.cookie.split(';').some(c=>c.trim()==='thingly_meta=yes');
}
export function clearMetaBrowserFrame() {
  activeFrame?.element.remove();
  activeFrame = undefined;
}

export function trackMeta(name:string,value?:unknown,eventID?:string){
  if(typeof window==='undefined')return;
  const path=location.pathname;
  if (!allowed() || !isMetaPage(path) || location.hash.startsWith('#review=')) {
    clearMetaBrowserFrame();
    return;
  }
  const event=metaEvent(name,path,value,eventID);
  if(!event)return;
  config??=fetch('/api/meta/config').then(r=>r.json()).then(c=>c.pixelId).catch(()=>null);
  void config.then(pixel=>{
    if(!pixel||!allowed()||location.pathname!==path||location.hash.startsWith('#review='))return;
    const message = { ...event, eventID: event.eventID ?? crypto.randomUUID() };
    if (activeFrame?.path === path) {
      if (activeFrame.ready) activeFrame.element.contentWindow?.postMessage(message, '*');
      else activeFrame.queued.push(message);
      return;
    }

    clearMetaBrowserFrame();
    const element = document.createElement('iframe');
    const frame = { element, path, ready: false, queued: [message] };
    activeFrame = frame;
    element.hidden = true;
    element.title = 'Advertising measurement';
    element.referrerPolicy = 'no-referrer';
    element.sandbox.add('allow-scripts');
    element.addEventListener('load', () => {
      if (activeFrame !== frame || !allowed()) return;
      frame.ready = true;
      // The sandbox has an opaque origin and receives only allowlisted event data.
      for (const queuedEvent of frame.queued) element.contentWindow?.postMessage(queuedEvent, '*');
      frame.queued = [];
    }, { once: true });
    element.src = `${path}?${META_FRAME_QUERY}=1`;
    document.body.append(element);
  });
}
