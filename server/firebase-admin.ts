import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cert,
  getApp,
  getApps,
  initializeApp,
  type App,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getAuth, type Auth, type DecodedIdToken } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface VerifiedFirebaseIdentity {
  firebaseUid: string;
  email: string;
  emailVerified: boolean;
  fullName: string;
  photoURL?: string;
}

function readPublicFirebaseProjectId(): string | undefined {
  if (process.env.FIREBASE_PROJECT_ID?.trim()) {
    return process.env.FIREBASE_PROJECT_ID.trim();
  }
  if (process.env.VITE_FIREBASE_PROJECT_ID?.trim()) {
    return process.env.VITE_FIREBASE_PROJECT_ID.trim();
  }
  try {
    const cfgPath = path.resolve(__dirname, '..', 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
      return parsed.projectId?.trim() || undefined;
    }
  } catch {
    // Ignore optional config file read issues
  }
  return undefined;
}

function parseServiceAccountFromEnv(): ServiceAccount | null {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    const jsonText = rawJson.startsWith('{')
      ? rawJson
      : Buffer.from(rawJson, 'base64').toString('utf8');
    return JSON.parse(jsonText) as ServiceAccount;
  }

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n').trim();
  if (projectId && clientEmail && privateKey) {
    return {
      projectId,
      clientEmail,
      privateKey,
    };
  }
  return null;
}

export function hasFirebaseServiceAccountCredentials(): boolean {
  return parseServiceAccountFromEnv() !== null;
}

export function getFirebaseAdminApp(): App {
  if (getApps().length > 0) {
    return getApp();
  }
  const serviceAccount = parseServiceAccountFromEnv();
  if (serviceAccount) {
    return initializeApp({
      credential: cert(serviceAccount),
      projectId: serviceAccount.projectId || readPublicFirebaseProjectId(),
    });
  }

  const projectId = readPublicFirebaseProjectId();
  if (!projectId) {
    throw new Error(
      'Firebase Admin is not configured. Set FIREBASE_PROJECT_ID (or FIREBASE_SERVICE_ACCOUNT_JSON).',
    );
  }
  return initializeApp({ projectId });
}

export function getFirebaseAdminAuth(): Auth {
  return getAuth(getFirebaseAdminApp());
}

export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseIdentity> {
  const token = idToken.trim();
  if (!token) {
    throw new Error('Firebase ID token is required.');
  }
  const auth = getFirebaseAdminAuth();
  const decoded: DecodedIdToken = await auth.verifyIdToken(token);
  const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
  if (!email) {
    throw new Error('Firebase account does not include an email address.');
  }

  return {
    firebaseUid: decoded.uid,
    email,
    emailVerified: Boolean(decoded.email_verified),
    fullName:
      (typeof decoded.name === 'string' && decoded.name.trim()) ||
      email.split('@')[0] ||
      'Customer',
    photoURL: typeof decoded.picture === 'string' ? decoded.picture : undefined,
  };
}
