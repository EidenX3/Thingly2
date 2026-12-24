import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Request} from 'express';
import express from 'express';
import {once} from 'node:events';
import {metaBrowserFrame, metaPurchase} from '../../server/meta.ts';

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

test('Meta SDK is served only to opted-in same-origin sandboxed frames on public routes', async t => {
  const env = { ...process.env };
  t.after(() => { process.env = env; });
  Object.assign(process.env, { META_AD_SHARING_ENABLED: 'true', META_PIXEL_ID: '12345678' });
  const app = express();
  app.use((_req, res, next) => { res.set('X-Frame-Options', 'DENY'); next(); });
  app.use(metaBrowserFrame);
  app.use((_req, res) => { res.send('Storefront'); });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;
  const path = '?__thingly_meta_frame=1';
  const headers = { Cookie: 'thingly_meta=yes', 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Site': 'same-origin' };
  for (const request of [
    fetch(`${base}/${path}`),
    fetch(`${base}/${path}`, { headers: { ...headers, 'Sec-GPC': '1' } }),
    fetch(`${base}/${path}`, { headers: { ...headers, 'Sec-Fetch-Site': 'cross-site' } }),
    fetch(`${base}/account${path}`, { headers }),
    fetch(`${base}/${path}&email=test`, { headers }),
  ]) assert.equal((await request).status, 404);
  assert.equal(await (await fetch(base)).text(), 'Storefront');

  const frame = await fetch(`${base}/${path}`, { headers });
  assert.equal(frame.status, 200);
  assert.equal(frame.headers.get('cache-control'), 'no-store');
  assert.equal(frame.headers.get('referrer-policy'), 'no-referrer');
  const csp = frame.headers.get('content-security-policy') ?? '';
  assert.match(csp, /sandbox allow-scripts/);
  assert.doesNotMatch(csp, /allow-same-origin/);
  assert.match(csp, /frame-ancestors 'self'/);
  const body = await frame.text();
  assert.match(body, /fbq\('set', 'autoConfig', false, pixel\)/);
  assert.match(body, /https:\/\/connect\.facebook\.net\/en_US\/fbevents\.js/);
  assert.match(body, /\{ eventID \}/);
});
