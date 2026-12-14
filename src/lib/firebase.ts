import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim(),
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim(),
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim(),
  appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim(),
};

const configured = Object.values(config).every(Boolean);
let auth: Auth | null = null;
if (configured) {
  const app = getApps().length > 0 ? getApp() : initializeApp(config);
  auth = getAuth(app);
}

export function requireFirebaseAuth(): Auth {
  if (!auth) {
    throw new Error('Sign-in is not configured yet. Add the Firebase web app settings and rebuild.');
  }
  return auth;
}
