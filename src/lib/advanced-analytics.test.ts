import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import type { PrismaClient } from '@prisma/client';
import { funnelStep } from '../../server/advanced-analytics.ts';
import { makeAnalyticsDateRange } from '../../server/business-analytics.ts';
import { GA4Reporting, gaDateRanges, matchesDhakaCalendar, reportingCredentials } from '../../server/ga4-reporting.ts';
import { bodySchemas } from '../../server/validation.ts';

test('GA4 accepts Dhaka and fixed UTC+6 calendars but rejects other day boundaries', () => {
  for (const zone of ['Asia/Dhaka', 'Asia/Dacca', 'GMT+06:00', 'UTC+06:00', 'Etc/GMT-6', '+0600'])
    assert.equal(matchesDhakaCalendar(zone), true, zone);
  for (const zone of ['GMT-06:00', 'GMT+06:30', 'Etc/GMT+6', 'Europe/London', 'UTC', ''])
    assert.equal(matchesDhakaCalendar(zone), false, zone);
});

test('GA4 uses one complete reporting identity without mixing credentials',()=>{
  const shared={BUSINESS_EXPORT_SHEETS_EMAIL:'reports@example.invalid',BUSINESS_EXPORT_SHEETS_KEY:'a\\nb'};
  assert.equal(reportingCredentials({}),undefined);
  assert.deepEqual(reportingCredentials(shared),{email:shared.BUSINESS_EXPORT_SHEETS_EMAIL,key:'a\nb'});
  assert.equal(reportingCredentials({...shared,GA4_CLIENT_EMAIL:'other@example.invalid'}),undefined);
  assert.deepEqual(reportingCredentials({...shared,GA4_CLIENT_EMAIL:'ga@example.invalid',GA4_PRIVATE_KEY:'ga'}),{email:'ga@example.invalid',key:'ga'});
});

test('funnel compares adjacent distinct session counts without inventing a rate', () => {
  assert.deepEqual(funnelStep(4,3), { abandonment: 1, conversion: 75 });
  assert.deepEqual(funnelStep(0,0), { abandonment: 0, conversion: null });
});

test('search tracking validates a result count and rejects contact-shaped queries', () => {
  const base = { eventKey: 'search-test', type: 'SEARCH_PERFORMED' };
  assert.ok(bodySchemas.cartEvent.safeParse({ ...base,searchTerm: 'টেবিল ল্যাম্প',resultCount: 0 }).success);
  assert.ok(!bodySchemas.cartEvent.safeParse({ ...base,searchTerm: 'user@example.org',resultCount: 2 }).success);
  assert.ok(!bodySchemas.cartEvent.safeParse({ ...base,searchTerm: '01712345678',resultCount: 0 }).success);
  assert.ok(!bodySchemas.cartEvent.safeParse({ ...base,searchTerm: 'lamp' }).success);
});

test('GA4 reporting uses the OAuth service-account flow and adjacent Dhaka date ranges', async (context) => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const previousEmail = process.env.GA4_CLIENT_EMAIL;
  const previousKey = process.env.GA4_PRIVATE_KEY;
  process.env.GA4_CLIENT_EMAIL = 'reports@example.invalid';
  process.env.GA4_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  try {
    const db = { storeSetting: { findUnique: async () => ({ value: { propertyId: '12345', enabled: true } }) } } as unknown as PrismaClient;
    const range = makeAnalyticsDateRange({ from: '2026-12-15', to: '2026-12-16' });
    assert.deepEqual(gaDateRanges(range), [
      { startDate: '2026-12-15', endDate: '2026-12-16' }, { startDate: '2026-12-13', endDate: '2026-12-14' },
    ]);
    const calls = context.mock.method(globalThis,'fetch',async (input: string, init: RequestInit) => {
      if (input === 'https://oauth2.googleapis.com/token') {
        const claim = String((init.body as URLSearchParams).get('assertion')).split('.')[1];
        assert.equal(JSON.parse(Buffer.from(claim,'base64url').toString()).scope,'https://www.googleapis.com/auth/analytics.readonly');
        return Response.json({ access_token: 'fixture-token' });
      }
      const payload = JSON.parse(String(init.body));
      assert.equal((init.headers as Record<string,string>).Authorization,'Bearer fixture-token');
      if (input.endsWith(':runReport')) return Response.json({ metadata: { timeZone: 'GMT+06:00' } });
      assert.equal(input,'https://analyticsdata.googleapis.com/v1beta/properties/12345:batchRunReports');
      assert.deepEqual(payload.requests[4].dimensions,[{ name: 'sessionDefaultChannelGroup' }]);
      assert.equal(payload.requests[4].offset,25);
      const report = (values: number[], label?: string) => ({ metadata: { timeZone: 'Asia/Dhaka' }, rowCount: 1, rows: [{
        ...(label ? { dimensionValues: [{ value: label }] } : {}), metricValues: values.map((value) => ({ value: String(value) })),
      }] });
      return Response.json({ reports: [report([12,8,13,50,2,15,20]),report([10,7,11,40,1,10,15]),report([4]),report([3]),report([8,7,2],'Organic Search')] });
    });
    const client = new GA4Reporting(db);
    assert.equal((await client.test()).connected,true);
    const { report } = await client.report(range,'channels',2,25);
    assert.equal(report?.metrics.find((metric) => metric.label === 'Returning users')?.current,4);
    assert.equal(report?.rows[0].label,'Organic Search');
    assert.equal(calls.mock.callCount(),3);
  } finally {
    if (previousEmail === undefined) delete process.env.GA4_CLIENT_EMAIL; else process.env.GA4_CLIENT_EMAIL = previousEmail;
    if (previousKey === undefined) delete process.env.GA4_PRIVATE_KEY; else process.env.GA4_PRIVATE_KEY = previousKey;
  }
});
