import assert from 'node:assert/strict';
import test from 'node:test';
import { AnalystFault, GroqProvider } from '../../server/analyst-provider.ts';
import { analystTools, authorizeAnalyst, redactAnalystText, runAnalystTool } from '../../server/analyst-tools.ts';

test('Groq preserves cooldown and does not retry rate limits',async(context)=>{
  const mock=context.mock.method(globalThis,'fetch',async()=>new Response(null,{status:429,headers:{'retry-after':'20'}}));
  const provider=new GroqProvider('fake-only','openai/gpt-oss-20b');
  await assert.rejects(provider.complete([],[],200,new AbortController().signal),(error)=>error instanceof AnalystFault&&error.status===429&&Boolean(error.retryAt));
  assert.equal(mock.mock.callCount(),1);
});
test('Groq handles invalid credentials, unavailable models, and provider errors without exposing response bodies',async(context)=>{
  let status=401;
  context.mock.method(globalThis,'fetch',async()=>new Response('provider secret fixture',{status}));
  const provider=new GroqProvider('fake-only','existing-model');
  for (const next of [401,404,503]) {
    status=next;
    await assert.rejects(provider.complete([],[],200,new AbortController().signal),(error)=>error instanceof AnalystFault&&error.status===502&&!error.message.includes('fixture'));
  }
});
test('tool authorization, privacy, and report drafts are enforced before any database query',async()=>{
  const actor={uid:'test',role:'ADMIN',permissions:['view_analytics']};
  const db={} as Parameters<typeof runAnalystTool>[0];
  assert.throws(()=>authorizeAnalyst({...actor,role:'CUSTOMER'}));
  assert.throws(()=>authorizeAnalyst({...actor,permissions:[]}));
  assert.deepEqual(analystTools.map((entry)=>entry.function.name),['get_analytics','get_business_overview','prepare_report']);
  await assert.rejects(runAnalystTool(db,actor,'execute_sql','{}'),/not approved/);
  await assert.rejects(runAnalystTool(db,actor,'get_analytics','{"module":"sales","from":"2025-01-01","to":"2025-01-31","sql":"SELECT 1"}'));
  assert.equal(redactAnalystText('hello test@example.com 01712345678'),'hello [redacted email] [redacted phone]');
  const result=await runAnalystTool(db,actor,'prepare_report','{"from":"2025-02-01","to":"2025-02-28","comparisonFrom":"2025-01-01","comparisonTo":"2025-01-31","modules":["sales","profit"]}');
  assert.deepEqual(result.draft,{from:'2025-02-01',to:'2025-02-28',comparison:{from:'2025-01-01',to:'2025-01-31'},modules:['sales','profit']});
});
