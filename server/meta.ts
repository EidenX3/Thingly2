import {createHash,randomUUID} from 'node:crypto';
import type {Request,RequestHandler} from 'express';
import {isMetaPage,META_FRAME_QUERY} from '../src/lib/meta-events.ts';

// Requires explicit store-owner activation as well as the visitor's own choice.
export function pixelId(){
  const id=process.env.META_PIXEL_ID?.trim()||'';
  return process.env.META_AD_SHARING_ENABLED==='true'&&/^\d{5,25}$/.test(id)?id:null;
}

function consented(req: Request) {
  return req.get('Sec-GPC') !== '1' && Boolean(req.headers.cookie?.split(';').some(c => c.trim() === 'thingly_meta=yes'));
}

export const metaBrowserFrame: RequestHandler = (req, res, next) => {
  if (req.method !== 'GET' || req.query[META_FRAME_QUERY] !== '1') { next(); return; }
  res.set('Cache-Control', 'no-store').set('X-Robots-Tag', 'noindex, nofollow');
  const pixel = pixelId();
  if (!pixel || !isMetaPage(req.path) || !consented(req) || req.get('Sec-Fetch-Dest') !== 'iframe' ||
      req.get('Sec-Fetch-Site') !== 'same-origin' || Object.keys(req.query).length !== 1) {
    res.sendStatus(404);
    return;
  }

  const script = `(() => {
    const pixel = ${JSON.stringify(pixel)};
    const fbq = function () {
      if (fbq.callMethod) fbq.callMethod.apply(fbq, arguments);
      else fbq.queue.push(arguments);
    };
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = '2.0';
    fbq.queue = [];
    window.fbq = window._fbq = fbq;
    fbq('set', 'autoConfig', false, pixel);
    fbq('init', pixel);
    const names = new Set(['PageView', 'ViewContent', 'AddToCart', 'InitiateCheckout', 'Purchase']);
    addEventListener('message', message => {
      if (message.source !== parent || message.origin !== location.origin) return;
      const { event, data, eventID } = message.data || {};
      if (!names.has(event) || typeof eventID !== 'string' || !/^[0-9a-f-]{36}$/i.test(eventID)) return;
      if (event === 'Purchase' && location.pathname !== '/checkout') return;
      const value = data?.value;
      const params = Number.isFinite(value) && value >= 0 ? { currency: 'BDT', value } : {};
      fbq('trackSingle', pixel, event, params, { eventID });
    });
    const loader = document.createElement('script');
    loader.async = true;
    loader.src = 'https://connect.facebook.net/en_US/fbevents.js';
    document.head.append(loader);
  })();`;
  const hash = createHash('sha256').update(script).digest('base64');
  res.removeHeader('X-Frame-Options');
  res.set('Content-Security-Policy', [
    "default-src 'none'", "sandbox allow-scripts", "frame-ancestors 'self'", "base-uri 'none'", "form-action 'none'",
    `script-src 'sha256-${hash}' https://connect.facebook.net`,
    'connect-src https://www.facebook.com https://connect.facebook.net', 'img-src https://www.facebook.com',
  ].join('; '));
  res.set('Referrer-Policy', 'no-referrer').type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Thingly advertising measurement</title><script>${script}</script></head><body></body></html>`);
};

export function metaPurchase(req:Request,value:number,replay:boolean){
  const pixel=pixelId();
  if(!pixel||replay||!consented(req))return;
  const eventID=randomUUID();
  const token=process.env.META_CAPI_ACCESS_TOKEN?.trim();
  if(token){
    const event={event_name:'Purchase',event_id:eventID,event_time:Math.floor(Date.now()/1000),
      action_source:'website',event_source_url:'https://thingly.store/checkout',
      user_data:{client_user_agent:req.get('user-agent')?.slice(0,512),client_ip_address:req.ip},
      custom_data:{currency:'BDT',value}};
    void deliver(pixel,token,event);
  }
  return {eventID,value};
}
async function deliver(pixel:string,token:string,event:object){
  const body=JSON.stringify({data:[event],test_event_code:process.env.META_TEST_EVENT_CODE?.trim()||undefined});
  for(let attempt=0;attempt<2;attempt++){
    try{
      const response=await fetch('https://graph.facebook.com/v25.0/'+pixel+'/events',{
        method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body,signal:AbortSignal.timeout(4500),redirect:'error'
      });
      if(response.ok&&(await response.json()).events_received===1)return;
      if(response.status<500&&response.status!==429)break;
    }catch{ /* Never log credentials or customer data. */ }
    if(!attempt)await new Promise(resolve=>setTimeout(resolve,1000));
  }
  console.warn('Meta purchase delivery failed');
}
