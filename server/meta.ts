import {randomUUID} from 'node:crypto';
import type {Request} from 'express';

// Requires explicit store-owner activation as well as the visitor's own choice.
export function pixelId(){
  const id=process.env.META_PIXEL_ID?.trim()||'';
  return process.env.META_AD_SHARING_ENABLED==='true'&&/^\d{5,25}$/.test(id)?id:null;
}
export function metaPurchase(req:Request,value:number,replay:boolean){
  const pixel=pixelId();
  if(!pixel||replay||req.get('Sec-GPC')==='1'||!req.headers.cookie?.split(';').some(c=>c.trim()==='thingly_meta=yes'))return;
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
