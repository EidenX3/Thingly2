import { getApp, getApps, initializeApp, type FirebaseOptions } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import bundledFirebaseConfig from '../../firebase-applet-config.json';

function buildFirebaseOptions(): FirebaseOptions {
  const envApiKey = import.meta.env?.VITE_FIREBASE_API_KEY;
  const envAuthDomain = import.meta.env?.VITE_FIREBASE_AUTH_DOMAIN;
  const envProjectId = import.meta.env?.VITE_FIREBASE_PROJECT_ID;
  const envAppId = import.meta.env?.VITE_FIREBASE_APP_ID;

  return {
    apiKey: envApiKey || bundledFirebaseConfig.apiKey,
    authDomain: envAuthDomain || bundledFirebaseConfig.authDomain,
    projectId: envProjectId || bundledFirebaseConfig.projectId,
    appId: envAppId || bundledFirebaseConfig.appId,
  };
}

const app = getApps().length ? getApp() : initializeApp(buildFirebaseOptions());
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export function getFirebaseErrorMessage(err: unknown, fallback = 'Authentication failed.'): string {
  const code = typeof err === 'object' && err && 'code' in err ? String((err as { code?: unknown }).code) : '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password.';
    case 'auth/email-already-in-use':
      return 'An account with this email address already exists.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a few minutes before trying again.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in window was closed before completing.';
    default:
      return err instanceof Error && err.message ? err.message : fallback;
  }
}

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleAuthProvider);
}

export async function signInWithEmail(email: string, password: string) {
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function registerWithEmailPassword(
  email: string,
  password: string,
  displayName: string,
) {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const cleanName = displayName.trim();
  if (cleanName && cred.user) {
    await updateProfile(cred.user, { displayName: cleanName });
  }
  if (cred.user && !cred.user.emailVerified) {
    try {
      await sendEmailVerification(cred.user);
    } catch {
      // Non-fatal if verification email rate-limited
    }
  }
  return cred;
}

export async function sendPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function resendVerificationEmail(user: User): Promise<void> {
  await sendEmailVerification(user);
}

export async function updateFirebaseDisplayName(displayName: string): Promise<void> {
  const cleanName = displayName.trim();
  if (auth.currentUser && cleanName) {
    await updateProfile(auth.currentUser, { displayName: cleanName });
  }
}

export const logOutFirebase = () => signOut(auth);
