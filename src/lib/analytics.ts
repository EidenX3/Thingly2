import {trackMeta} from './meta-browser.ts';
import { initializeAnalytics, isSupported, logEvent, type Analytics, type EventParams } from 'firebase/analytics';
import { firebaseApp } from './firebase.ts';

export interface MarketingAttributionInput {
  source?: string;
  medium?: string;
  campaign?: string;
  term?: string;
  content?: string;
  landingPage?: string;
  referrer?: string;
}

const ATTRIBUTION_STORAGE_KEY = 'thingly_marketing_attribution_v1';

export function captureMarketingAttribution(search: string, pathname: string, referrer: string): void {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(search);
  const attribution: MarketingAttributionInput = {
    source: params.get('utm_source')?.slice(0, 160) || undefined,
    medium: params.get('utm_medium')?.slice(0, 160) || undefined,
    campaign: params.get('utm_campaign')?.slice(0, 200) || undefined,
    term: params.get('utm_term')?.slice(0, 200) || undefined,
    content: params.get('utm_content')?.slice(0, 200) || undefined,
    landingPage: pathname.slice(0, 512),
    referrer: (() => {
      try { return referrer ? new URL(referrer).origin.slice(0, 512) : undefined; } catch { return undefined; }
    })(),
  };
  const hasCampaignTag = Boolean(attribution.source || attribution.medium || attribution.campaign || attribution.term || attribution.content);
  try {
    const existing = window.sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY);
    if (hasCampaignTag) {
      const previous = existing ? JSON.parse(existing) as MarketingAttributionInput : undefined;
      if (!previous?.source && !previous?.medium && !previous?.campaign && !previous?.term && !previous?.content) {
        window.sessionStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(attribution));
      }
    } else if (!existing) {
      window.sessionStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(attribution));
    }
  } catch { /* Browser storage may be disabled. */ }
}

export function readMarketingAttribution(): MarketingAttributionInput | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const value = window.sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY);
    if (!value) return undefined;
    const parsed = JSON.parse(value) as MarketingAttributionInput;
    return Object.values(parsed).some(Boolean) ? parsed : undefined;
  } catch { return undefined; }
}

let analyticsPromise: Promise<Analytics | null> | null = null;

async function getBrowserAnalytics(): Promise<Analytics | null> {
  if (!firebaseApp || typeof window === 'undefined') return null;
  if (!analyticsPromise) {
    analyticsPromise = isSupported()
      .then((supported) => {
        if (!supported) return null;
        // Firebase sends config as an update. Queue defaults before the first GA cookie write.
        const flags = window.location.protocol === 'https:' ? 'SameSite=Lax;Secure' : 'SameSite=Lax';
        const tagWindow = window as Window & { dataLayer?: unknown[] };
        const queue = tagWindow.dataLayer ??= [];
        function queueTagCommand(_command: 'set', _settings: { cookie_flags: string }) {
          queue.push(arguments);
        }
        queueTagCommand('set', { cookie_flags: flags });
        return initializeAnalytics(firebaseApp, {
          config: { send_page_view: false, cookie_flags: flags },
        });
      })
      .catch(() => null);
  }
  return analyticsPromise;
}

export function trackAnalyticsEvent(eventName: string, params: EventParams = {}): void {
  if(eventName!=='purchase')trackMeta(eventName,params.value);
  void getBrowserAnalytics().then((analytics) => {
    if (analytics) {
      logEvent(analytics, eventName, {
        ...params,
        page_location: location.origin + location.pathname,
        page_referrer: getReferrerOrigin(document.referrer),
      });
    }
  });
}

function getReferrerOrigin(value: string): string {
  try { return new URL(value).origin; } catch { return ''; }
}
