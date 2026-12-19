import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Request} from 'express';
import {metaPurchase} from '../../server/meta.ts';

test('owner and visitor gates, opt-out, replay and minimal purchase payload',async t=>{
  const env={...process.env};
  t.after(()=>{process.env=env});
  const calls:string[]=[];
  t.mock.method(globalThis,'fetch',async (_url:string,opts:RequestInit)=>{
    calls.push(String(opts.body));
    return Response.json({events_received:1});
  });
  Object.assign(process.env,{META_AD_SHARING_ENABLED:'false',META_PIXEL_ID:'12345678',META_CAPI_ACCESS_TOKEN:'synthetic'});
  const req={headers:{cookie:'thingly_meta=yes'},ip:'192.0.2.1',get:(key:string)=>key==='user-agent'?'Test':undefined} as unknown as Request;
  assert.equal(metaPurchase(req,123,false),undefined);
  process.env.META_AD_SHARING_ENABLED='true';
  assert.equal(metaPurchase(req,123,true),undefined);
  req.headers.cookie='thingly_meta=no';
  assert.equal(metaPurchase(req,123,false),undefined);
  req.headers.cookie='thingly_meta=yes';
  assert.equal(metaPurchase({...req,get:()=> '1'} as unknown as Request,123,false),undefined);
  const result=metaPurchase(req,123,false);
  assert.equal(calls.length,1);
  const event=JSON.parse(calls[0]).data[0];
  assert.equal(event.event_id,result?.eventID);
  assert.deepEqual(Object.keys(event.user_data).sort(),['client_ip_address','client_user_agent']);
  assert.deepEqual(event.custom_data,{currency:'BDT',value:123});
});
