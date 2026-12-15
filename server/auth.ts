import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import type { UserProfile } from '../src/lib/types.ts';

export const ALL_ADMIN_PERMISSIONS = [
  'view_analytics',
  'manage_products',
  'manage_categories',
  'manage_orders',
  'verify_payments',
  'manage_customers',
  'manage_coupons',
  'manage_reviews',
  'manage_settings',
  'view_audit_logs',
] as const;

export function hasAdminPermission(
  user: Pick<UserProfile, 'role' | 'permissions'> | null | undefined,
  permission: string,
): boolean {
  return user?.role === 'ADMIN' && Boolean(user.permissions?.includes(permission));
}

export class FirebaseConfigurationError extends Error {
  constructor(message = 'Firebase Admin is not configured. Check the Firebase server environment variables.') {
    super(message);
    this.name = 'FirebaseConfigurationError';
  }
}

export function isFirebaseAdminConfigured(): boolean {
  return Boolean(
    process.env.FIREBASE_PROJECT_ID?.trim() &&
      process.env.FIREBASE_CLIENT_EMAIL?.trim() &&
      process.env.FIREBASE_PRIVATE_KEY?.trim(),
  );
}

function getFirebaseAdminApp() {
  const existing = getApps().find((app) => app.name === 'thingly-admin');
  if (existing) return existing;

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n').trim();
  if (!projectId || !clientEmail || !privateKey) {
    throw new FirebaseConfigurationError();
  }

  return initializeApp(
    {
      credential: cert({ projectId, clientEmail, privateKey }),
      projectId,
    },
    'thingly-admin',
  );
}

export function getFirebaseAdminAuth() {
  return getAuth(getFirebaseAdminApp());
}

export async function verifyFirebaseIdToken(token: string): Promise<DecodedIdToken> {
  if (!token || token.length > 10_000) {
    throw new Error('Invalid Firebase ID token.');
  }
  return getFirebaseAdminAuth().verifyIdToken(token, true);
}
