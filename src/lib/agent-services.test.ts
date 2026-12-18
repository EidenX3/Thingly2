import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import express from 'express';
import type {PrismaClient} from '@prisma/client';
import {registerAgentServices,registerPublicDirectory} from '../../server/agent-services.ts';
import {storeGraph,storeOrigin} from './store-info.ts';

test('homepage lists product offers from current catalog prices and stock',()=>{
  const graph=storeGraph('/',[{title:'Desk lamp',slug:'lamp',stock:0,basePrice:123.45,images:['/lamp.jpg']}])['@graph'];
  const [entry]=graph[3].itemListElement as {item:Record<string,any>}[];
  assert.equal(entry.item['@type'],'Product');
  assert.equal(entry.item.offers.price,'123.45');
  assert.equal(entry.item.offers.priceCurrency,'BDT');
  assert.equal(entry.item.offers.availability,'https://schema.org/OutOfStock');
  assert.deepEqual(entry.item.image,[storeOrigin+'/lamp.jpg']);
});

test('agent discovery, A2A lookup and least-privilege catalog registration',async t=>{
  const app=express();
  app.use(express.json());
  const db={product:{findMany:async()=>[{slug:'test',name:'Desk lamp',sku:'LAMP',price:12,stock:1,category:{name:'Lights'},costPerItem:7}]}};
  registerPublicDirectory(app);
  registerAgentServices(app,()=>db as unknown as PrismaClient);
  const server=app.listen(0,'127.0.0.1');
  try{
    await once(server,'listening');
    const address=server.address();assert.ok(address&&typeof address!=='string');
    const base='http://127.0.0.1:'+address.port;
    const get=(path:string,token?:string)=>fetch(base+path,{headers:token?{Authorization:'Bearer '+token}:{}});
    const directory=await get('/.well-known/ai-catalog.json');
    assert.equal(directory.headers.get('access-control-allow-origin'),'*');
    assert.equal(directory.headers.get('access-control-allow-credentials'),null);
    assert.equal((await directory.json()).entries[0].url,storeOrigin+'/.well-known/mcp/server-card.json');
    const search=await get('/.well-known/search?q=delivery');
    assert.match(search.headers.get('content-type')!,/^text\/markdown/);
    const md=await search.text();
    assert.match(md,/Desk lamp/);
    assert.ok(md.includes(storeOrigin+'/contact'));
    assert.doesNotMatch(md,/costPerItem|sku|stock/);
    for(const suffix of ['', '?q=a&q=b','?q='+ 'a'.repeat(81),'?q=a%0Ab','?q=lamp&userId=1']){
      assert.equal((await get('/.well-known/search'+suffix)).status,400);
    }
    const post=(path:string,body:object,token?:string)=>fetch(base+path,{method:'POST',body:JSON.stringify(body),
      headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})}});
    const doc=await (await get('/auth.md')).text();
    assert.match(doc,/^# auth\.md/);
    assert.ok(doc.includes('POST /agent/auth HTTP/1.1') && doc.includes('"register_uri": "'+storeOrigin+'/agent/auth"'));
    const catalog=await get('/.well-known/api-catalog');
    assert.match(catalog.headers.get('content-type')!,/application\/linkset\+json/);
    const {linkset}=await catalog.json();
    const spec=await (await get('/agents/openapi.json')).json();
    for(const row of linkset)assert.ok(spec.paths[new URL(row.anchor).pathname]);
    const {skills}=await (await get('/.well-known/agent-skills/index.json')).json();
    const content=await (await get(new URL(skills[0].url).pathname)).text();
    assert.equal('sha256:'+createHash('sha256').update(content).digest('hex'),skills[0].digest);
    const card=await (await get('/.well-known/agent-card.json')).json();
    assert.equal(card.supportedInterfaces[0].url,storeOrigin+'/a2a');
    const rpc={jsonrpc:'2.0',id:7,method:'SendMessage',params:{message:{messageId:'q',role:'ROLE_USER',parts:[{text:'lamp'}]}}};
    const reply=await (await post('/a2a',rpc)).json();
    assert.match(reply.result.message.parts[0].text,/Desk lamp.*BDT 12.00/);
    assert.equal((await post('/a2a',{...rpc,method:'checkout'})).status,400);
    assert.equal((await get('/agents/catalog')).status,401);
    const payload={identity_type:'anonymous',scope:'catalog:read'};
    assert.equal((await post('/agent-auth',{...payload,scope:'manage_orders'})).status,400);
    assert.equal((await post('/agent-auth',{...payload,userId:'customer'})).status,400);
    const issued=await post('/agent/auth',payload);
    assert.equal(issued.status,201);
    assert.equal(issued.headers.get('cache-control'),'no-store');
    const {access_token:token}=await issued.json();
    assert.equal((await get('/agents/catalog',token+'a')).status,401);
    assert.equal((await get('/agents/catalog?userId=x',token)).status,400);
    const products=await (await get('/agents/catalog?query=lamp',token)).json();
    assert.equal(products.products[0].costPerItem,undefined);
    assert.equal((await post('/agent-auth/revoke',{},token)).status,204);
    assert.equal((await get('/agents/catalog',token)).status,401);
    const next=await (await post('/agent-auth',payload)).json();
    const clock=t.mock.method(Date,'now',()=>new Date().getTime()+601000);
    assert.equal((await get('/agents/catalog',next.access_token)).status,401);
    clock.mock.restore();
  }finally{server.close();}
});
