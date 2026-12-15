import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim(),
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim(),
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim(),
  appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim(),
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID?.trim() || 'G-G95V0NHH46',
};

const configured = Object.values(config).every(Boolean);
let auth: Auth | null = null;
export const firebaseApp = configured
  ? getApps().length > 0
    ? getApp()
    : initializeApp(config)
  : null;

if (configured) {
  auth = getAuth(firebaseApp!);
}

export function requireFirebaseAuth(): Auth {
  if (!auth) {
    throw new Error('Sign-in is not configured yet. Add the Firebase web app settings and rebuild.');
  }
  return auth;
}
