import { initializeAnalytics, isSupported, logEvent, type Analytics, type EventParams } from 'firebase/analytics';
import { firebaseApp } from './firebase.ts';

let analyticsPromise: Promise<Analytics | null> | null = null;

async function getBrowserAnalytics(): Promise<Analytics | null> {
  if (!firebaseApp || typeof window === 'undefined') return null;
  if (!analyticsPromise) {
    analyticsPromise = isSupported()
      .then((supported) =>
        supported
          ? initializeAnalytics(firebaseApp, { config: { send_page_view: false } })
          : null,
      )
      .catch(() => null);
  }
  return analyticsPromise;
}

export function trackAnalyticsEvent(eventName: string, params: EventParams = {}): void {
  void getBrowserAnalytics().then((analytics) => {
    if (analytics) logEvent(analytics, eventName, params);
  });
}
