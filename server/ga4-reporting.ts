import { createSign } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { AnalyticsServiceError, percentChange, type AnalyticsDateRange } from './business-analytics.ts';

const setting = 'bi_ga4_connection';
const dataApi = 'https://analyticsdata.googleapis.com/v1beta/properties/';
const tokenUrl = 'https://oauth2.googleapis.com/token';
export const gaDimensions = {
  sources: 'sessionSourceMedium', channels: 'sessionDefaultChannelGroup', landing: 'landingPage',
  pages: 'pagePath', devices: 'deviceCategory', geography: 'country', campaigns: 'sessionCampaignName',
} as const;
type Dimension = keyof typeof gaDimensions;
type Config = { propertyId: string; enabled: boolean };
type GoogleReport = {
  rowCount?: number;
  metadata?: { timeZone?: string };
  rows?: { dimensionValues?: { value: string }[]; metricValues?: { value: string }[] }[];
};

// The BI calendar uses fixed UTC+06:00. GA4 can return a fixed zone instead
// of an IANA city. IANA Etc/GMT names use the opposite sign.
export function matchesDhakaCalendar(zone: string) {
  return ['Asia/Dhaka', 'Asia/Dacca', 'Etc/GMT-6'].includes(zone)
    || /^(?:GMT|UTC)?\+0?6(?::?00)?$/.test(zone);
}

export function gaDateRanges(range: AnalyticsDateRange) {
  const asDhaka = (utc: Date) => new Date(utc.getTime() + 21_600_000).toISOString().slice(0, 10);
  return [
    { startDate: range.fromDate, endDate: range.toDate },
    { startDate: asDhaka(range.previousStart), endDate: asDhaka(new Date(range.previousEndExclusive.getTime() - 86400000)) },
  ];
}

let credentialCache: { email: string; key: string; expires: number; token: Promise<string> } | undefined;
// Use the configured reports account only when neither dedicated GA4 field is set.
export function reportingCredentials(env:NodeJS.ProcessEnv=process.env) {
  const dedicated=!!(env.GA4_CLIENT_EMAIL?.trim() || env.GA4_PRIVATE_KEY?.trim());
  const email=(dedicated?env.GA4_CLIENT_EMAIL:env.BUSINESS_EXPORT_SHEETS_EMAIL)?.trim();
  const key=(dedicated?env.GA4_PRIVATE_KEY:env.BUSINESS_EXPORT_SHEETS_KEY)?.replace(/\\n/g, '\n').trim();
  return email && key ? {email,key} : undefined;
}

async function getToken() {
  const {email,key}=reportingCredentials()??{};
  if (!email || !key) throw new AnalyticsServiceError('Add GA4 service account credentials to the server environment.', 409);
  if (credentialCache?.email === email && credentialCache.key === key && credentialCache.expires > Date.now()) return credentialCache.token;
  const token = (async () => {
    const now = Math.floor(Date.now() / 1000);
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const claim = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode({
      iss: email, scope: 'https://www.googleapis.com/auth/analytics.readonly', aud: tokenUrl, iat: now, exp: now + 3600,
    });
    let signature: string;
    try { signature = createSign('RSA-SHA256').update(claim).sign(key).toString('base64url'); }
    catch { throw new AnalyticsServiceError('The GA4 service account private key is invalid.', 409); }
    const response = await fetch(tokenUrl, {
      method: 'POST', signal: AbortSignal.timeout(10000),
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: claim + '.' + signature }),
    }).catch(() => { throw new AnalyticsServiceError('Could not reach Google OAuth.', 502); });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || typeof body.access_token !== 'string') throw new AnalyticsServiceError('Google rejected the GA4 credentials.', 502);
    return body.access_token as string;
  })();
  credentialCache = { email, key, expires: Date.now() + 50 * 60000, token };
  void token.catch(() => { if (credentialCache?.token === token) credentialCache = undefined; });
  return token;
}

async function call<T>(propertyId: string, action: string, body: unknown): Promise<T> {
  if (!/^\d{1,20}$/.test(propertyId)) throw new AnalyticsServiceError('Save a numeric GA4 property ID first.', 409);
  const response = await fetch(dataApi + propertyId + ':' + action, {
    method: 'POST', signal: AbortSignal.timeout(15000),
    headers: { Authorization: 'Bearer ' + await getToken(), 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).catch(() => { throw new AnalyticsServiceError('Could not reach the Google Analytics Data API.', 502); });
  if (!response.ok) throw new AnalyticsServiceError(
    response.status === 403 ? 'Google denied report access. Enable the Data API and grant this service account access to the GA4 property.'
      : 'Google Analytics Data API rejected this report (HTTP ' + response.status + ').', response.status === 429 ? 429 : 502);
  return response.json() as Promise<T>;
}

export class GA4Reporting {
  constructor(private readonly database: PrismaClient) {}
  async status() {
    const value = (await this.database.storeSetting.findUnique({ where: { key: setting } }))?.value as Config | undefined;
    return {
      propertyId: value?.propertyId ?? '', enabled: value?.enabled ?? false,
      credentialsConfigured: Boolean(reportingCredentials()),
    };
  }
  async save(config: Config, actorUserId: string) {
    await this.database.$transaction([
      this.database.storeSetting.upsert({ where: { key: setting }, create: { key: setting, value: config }, update: { value: config } }),
      this.database.auditLog.create({ data: { actorUserId, action: 'GA4_SETTINGS_UPDATED', entityType: 'store_setting', entityId: setting } }),
    ]);
    return this.status();
  }
  async test() {
    const { propertyId } = await this.status();
    const result = await call<GoogleReport>(propertyId, 'runReport', {
      metrics: [{ name: 'totalUsers' }], dateRanges: [{ startDate: 'yesterday', endDate: 'yesterday' }], limit: 1,
    });
    this.checkTimezone(result);
    return { connected: true, timezone: result.metadata?.timeZone };
  }
  private checkTimezone(report: GoogleReport) {
    const zone = report.metadata?.timeZone;
    if (zone && !matchesDhakaCalendar(zone)) {
      throw new AnalyticsServiceError(`GA4 returned ${zone}. Set the property reporting timezone to Asia/Dhaka before comparing dates.`, 409);
    }
  }
  async report(range: AnalyticsDateRange, view: Dimension, page: number, size: number) {
    const config = await this.status();
    if (!config.enabled || !config.credentialsConfigured) return { config, report: null };
    const periods = gaDateRanges(range);
    const totals = ['totalUsers','newUsers','sessions','userEngagementDuration','ecommercePurchases','itemsViewed','screenPageViews'];
    const dimensions = [{ name: gaDimensions[view] }];
    const requests = [
      ...periods.map((dates) => ({ metrics: totals.map((name) => ({ name })), dateRanges: [dates] })),
      ...periods.map((dates) => ({ metrics: [{ name: 'totalUsers' }], dimensions: [{ name: 'newVsReturning' }],
        dimensionFilter: { filter: { fieldName: 'newVsReturning', stringFilter: { matchType: 'EXACT', value: 'returning' } } }, dateRanges: [dates] })),
      { metrics: [{ name: 'sessions' }, { name: 'totalUsers' }, { name: 'ecommercePurchases' }], dateRanges: [periods[0]], dimensions,
        limit: size, offset: (page-1)*size, orderBys: [{ metric: { metricName: 'sessions' }, desc: true }] },
    ];
    const { reports } = await call<{ reports: GoogleReport[] }>(config.propertyId, 'batchRunReports', { requests });
    for (const report of reports) this.checkTimezone(report);
    const labels = ['Total users','New users','Sessions','Engagement (seconds)','Ecommerce purchases','Items viewed','Page views','Returning users'];
    const metrics = labels.map((label,index) => {
      const current = Number((index < totals.length ? reports[0]?.rows?.[0]?.metricValues?.[index]?.value : reports[2]?.rows?.[0]?.metricValues?.[0]?.value) ?? 0);
      const previous = Number((index < totals.length ? reports[1]?.rows?.[0]?.metricValues?.[index]?.value : reports[3]?.rows?.[0]?.metricValues?.[0]?.value) ?? 0);
      return { label, current, previous, change: percentChange(current, previous), format: 'count' as const };
    });
    const breakdown = reports[4];
    const rows = (breakdown?.rows ?? []).map((row) => ({
      label: row.dimensionValues?.[0]?.value ?? '',
      value: Number(row.metricValues?.[0]?.value ?? 0), users: Number(row.metricValues?.[1]?.value ?? 0),
      purchases: Number(row.metricValues?.[2]?.value ?? 0),
    }));
    return { config, report: { definition: 'GA4 counts recorded website activity. Ecommerce purchases reflect browser purchase events, which can differ from payment and fulfillment records.', metrics, rows, total: breakdown?.rowCount ?? 0, page, pageSize: size } };
  }
}
