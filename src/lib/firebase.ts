import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  collection,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  serverTimestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { Address, Order, UserProfile } from './types.ts';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);
export const logOutFirebase = () => signOut(auth);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

function toIsoString(val: unknown, fallback: string): string {
  if (typeof val === 'string') return val;
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return fallback;
}

const inFlightProfileSync = new Map<string, Promise<UserProfile>>();

export async function syncFirebaseUserProfile(
  uid: string,
  email: string,
  displayName: string,
): Promise<UserProfile> {
  const existingPromise = inFlightProfileSync.get(uid);
  if (existingPromise) {
    return existingPromise;
  }

  const task = (async (): Promise<UserProfile> => {
    const path = `users/${uid}`;
    const isOwnerAdmin = email.toLowerCase() === 'rashidfahim33@gmail.com';
    const safeEmail = email.trim().slice(0, 160);
    const safeDisplayName = (displayName || safeEmail.split('@')[0] || 'Customer').trim().slice(0, 100) || 'Customer';
    const now = new Date().toISOString();

    let currentOp: OperationType = OperationType.GET;
    try {
      const userRef = doc(db, 'users', uid);
      const snap = await getDoc(userRef);
      if (!snap.exists()) {
        currentOp = OperationType.CREATE;
        await setDoc(userRef, {
          uid,
          email: safeEmail,
          displayName: safeDisplayName,
          role: 'CUSTOMER',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return {
          uid,
          email: safeEmail,
          displayName: safeDisplayName,
          role: isOwnerAdmin ? 'ADMIN' : 'CUSTOMER',
          createdAt: now,
          updatedAt: now,
        };
      }

      const data = snap.data() as Record<string, unknown>;
      const resolvedName =
        typeof data.displayName === 'string' && data.displayName.trim().length > 0
          ? data.displayName
          : safeDisplayName;

      if (!data.displayName || String(data.displayName).trim().length === 0) {
        currentOp = OperationType.UPDATE;
        await updateDoc(userRef, {
          displayName: safeDisplayName,
          updatedAt: serverTimestamp(),
        });
      }

      return {
        uid,
        email: typeof data.email === 'string' ? data.email : safeEmail,
        displayName: resolvedName,
        role: isOwnerAdmin ? 'ADMIN' : ((data.role as 'CUSTOMER' | 'ADMIN') ?? 'CUSTOMER'),
        createdAt: toIsoString(data.createdAt, now),
        updatedAt: toIsoString(data.updatedAt, now),
      };
    } catch (error) {
      handleFirestoreError(error, currentOp, path);
    }
  })().finally(() => {
    inFlightProfileSync.delete(uid);
  });

  inFlightProfileSync.set(uid, task);
  return task;
}

export async function updateFirebaseUserDisplayName(uid: string, displayName: string): Promise<void> {
  const path = `users/${uid}`;
  const safeDisplayName = displayName.trim().slice(0, 100);
  if (!safeDisplayName) return;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: safeDisplayName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncWishlistItemToFirestore(uid: string, productId: string, add: boolean) {
  const path = `users/${uid}/wishlist/${productId}`;
  try {
    const ref = doc(db, 'users', uid, 'wishlist', productId);
    if (add) {
      await setDoc(ref, { productId, addedAt: serverTimestamp() });
    } else {
      await deleteDoc(ref);
    }
  } catch (error) {
    handleFirestoreError(error, add ? OperationType.CREATE : OperationType.DELETE, path);
  }
}

export async function loadFirestoreWishlist(uid: string): Promise<string[]> {
  const path = `users/${uid}/wishlist`;
  try {
    const q = query(collection(db, 'users', uid, 'wishlist'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.id);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveOrderToFirestore(order: Order) {
  const path = `orders/${order.id}`;
  try {
    const cleanOrder = stripUndefined(order);
    await setDoc(doc(db, 'orders', order.id), {
      ...cleanOrder,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadUserOrdersFromFirestore(uid: string): Promise<Order[]> {
  const path = 'orders';
  const now = new Date().toISOString();
  try {
    const q = query(collection(db, 'orders'), where('userId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        ...(data as unknown as Order),
        createdAt: toIsoString(data.createdAt, now),
        updatedAt: toIsoString(data.updatedAt, now),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateOrderInFirestore(order: Order): Promise<void> {
  if (!auth.currentUser) return;
  try {
    const ref = doc(db, 'orders', order.id);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const payload = stripUndefined({
      fulfillmentStatus: order.fulfillmentStatus,
      paymentStatus: order.paymentStatus,
      trackingCarrier: order.trackingCarrier,
      trackingNumber: order.trackingNumber,
      refundedAmount: order.refundedAmount,
      updatedAt: serverTimestamp(),
    });
    await updateDoc(ref, payload);
  } catch {
    // Express backend holds authoritative order state when admin uses local session
  }
}

export async function saveAddressToFirestore(uid: string, addr: Address) {
  const path = `users/${uid}/addresses/${addr.id}`;
  try {
    const cleanAddr = stripUndefined(addr);
    await setDoc(doc(db, 'users', uid, 'addresses', addr.id), {
      ...cleanAddr,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
