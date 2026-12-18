import test from 'node:test';
import assert from 'node:assert/strict';
import {publicCopy,llms} from '../../server/public-pages.ts';
import {storeGraph,storeOrigin} from './store-info.ts';
import {serverCard,catalogCall,registerCatalogAgent,registerServerCard} from '../../server/catalog-agent.ts';
import type {PrismaClient} from '@prisma/client';
import express from 'express';
import {once} from 'node:events';

test('public HTML and Markdown preserve products, business links and safe markup',()=>{
  const items=[{title:'Lamp <script>',slug:'desk-lamp',basePrice:1500,stock:1,images:[]}];
  const {html,md}=publicCopy('/',storeOrigin,'hello@example.com',items);
  assert.equal(html.match(/<h1\b/g)?.length,1);
  assert.ok(!html.includes('<script>'));
  for(const part of ['/about','/contact','/terms','mailto:hello@example.com','/product/desk-lamp']){
    assert.ok(html.includes(part));assert.ok(md.includes(part));
  }
  const graph=storeGraph('/',items,'hello@example.com')['@graph'];
  assert.equal((graph[0].sameAs as string[]).length,2);
  assert.equal(graph[0].email,'hello@example.com');
  assert.equal(graph[3]['@type'],'ItemList');
  assert.ok(llms(storeOrigin,'hello@example.com').includes('/sitemap.xml'));
});

test('catalog exposes only active products with public fields',async()=>{
  const db={product:{findMany:async(q:{where:unknown})=>{
    assert.deepEqual(q.where,{status:'ACTIVE',category:{status:'ACTIVE'},slug:'test'});
    return [{name:'Lamp',slug:'test',price:10,stock:1,category:{name:'Lighting'},costPerItem:8,variants:[]}];
  }}} as unknown as PrismaClient;
  const items=await catalogCall(db,{name:'get_product',arguments:{slug:'test'}});
  assert.equal(items[0].price,'10.00');
  assert.ok(!('costPerItem' in items[0]));
});

test('discovery card and read-only MCP lifecycle agree',async()=>{
  const app=express();registerServerCard(app);app.use(express.json());
  registerCatalogAgent(app,()=>({product:{findMany:async()=>[]}} as unknown as PrismaClient));
  const http=app.listen(0,'127.0.0.1');
  try{
    await once(http,'listening');
    const addr=http.address();assert.ok(addr&&typeof addr!=='string');
    const base='http://127.0.0.1:'+addr.port;
    const card=await fetch(base+'/.well-known/mcp/server-card.json');
    assert.equal(card.headers.get('access-control-allow-origin'),'*');
    assert.equal((await card.json()).transport.endpoint,storeOrigin+'/mcp');
    const post=(method:string,params:object={},id:number|null=1)=>fetch(base+'/mcp',{method:'POST',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:id??undefined,method,params})});
    assert.deepEqual((await (await post('initialize')).json()).result.capabilities,serverCard.capabilities);
    assert.equal((await post('notifications/initialized',{},null)).status,202);
    assert.deepEqual((await (await post('tools/list')).json()).result.tools,serverCard.tools);
    for(const params of [{name:'checkout'},{name:'search_products',arguments:{userId:'customer'}}]){
      assert.equal((await (await post('tools/call',params)).json()).error.code,-32602);
    }
    assert.equal((await (await post('tools/call',{name:'search_products'})).json()).result.content[0].text,'[]');
  }finally{http.close();}
});
