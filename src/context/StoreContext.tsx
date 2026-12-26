import { fetchReadWithRetry } from '../lib/retry-read.ts';
import { cartStorageKey, useAccountCart } from '../lib/use-account-cart.ts';
import {getMultiFactorResolver,TotpMultiFactorGenerator,type MultiFactorError} from 'firebase/auth';
async function completeAuthenticator(error:unknown):Promise<UserCredential>{
  if((error as {code?:string}).code!=='auth/multi-factor-auth-required') throw error;
  const resolver=getMultiFactorResolver(requireFirebaseAuth(),error as MultiFactorError);
  const hint=resolver.hints.find(h=>h.factorId==='totp');
  if(!hint) throw new Error('Your account needs a supported authenticator.');
  const code=window.prompt('Enter the six-digit code from your authenticator app.')?.trim();
  if(!code || !/^\d{6}$/.test(code)) throw new Error('A six-digit authenticator code is required.');
  return resolver.resolveSignIn(TotpMultiFactorGenerator.assertionForSignIn(hint.uid,code));
}
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  createUserWithEmailAndPassword,
  onIdTokenChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  GoogleAuthProvider, signInWithPopup, type UserCredential,
  type User,
  EmailAuthProvider, reauthenticateWithCredential, reauthenticateWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { requireFirebaseAuth } from '../lib/firebase.ts';

async function requestVerificationEmail(identity: User) {
  const token = await identity.getIdToken();
  const response = await fetch('/api/auth/email/verification', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || 'Could not send the verification email. Sign in again to retry.');
  }
  if (response.status === 200 && (await response.json()).firebaseFallback === true) {
    await sendEmailVerification(identity);
  }
}
import { captureMarketingAttribution, readMarketingAttribution, trackAnalyticsEvent } from '../lib/analytics.ts';
import {
  normalizeStoreSettings,
  pushRecentlyViewedProduct,
} from '../lib/catalog-utils.ts';
import { INITIAL_STORE_SETTINGS } from '../lib/seed-data.ts';
import type {
  CartItem,
  CartActivityKind,
  Category,
  Coupon,
  CustomerSummary,
  Order,
  Product,
  Review,
  StoreSettings,
  UserProfile,
} from '../lib/types.ts';

export interface AdminOverviewData {
  products: Product[];
  categories: Category[];
  orders: Order[];
  customers: CustomerSummary[];
  coupons: Coupon[];
  reviews: Review[];
  settings: StoreSettings;
}

interface ToastMessage {
  id: string;
  text: string;
  tone: 'success' | 'error' | 'info';
}

export type ThemeMode = 'system' | 'light' | 'dark';

interface StoreContextValue {
  route: string;
  navigate: (to: string) => void;
  theme: ThemeMode;
  resolvedTheme: Exclude<ThemeMode, 'system'>;
  setTheme: (mode: ThemeMode) => void;
  cycleTheme: () => void;
  categories: Category[];
  products: Product[];
  reviews: Review[];
  settings: StoreSettings;
  loadingStorefront: boolean;
  storefrontError: string | null;
  refreshStorefront: () => Promise<void>;

  cart: CartItem[];
  cartCount: number;
  isCartOpen: boolean;
  setCartOpen: (open: boolean) => void;
  variantPickerProductId: string | null;
  setVariantPickerProductId: (productId: string | null) => void;
  addToCart: (productId: string, variantId?: string, quantity?: number, openDrawer?: boolean) => void;
  updateCartQty: (productId: string, variantId: string | undefined, qty: number) => void;
  removeFromCart: (productId: string, variantId?: string) => void;
  clearCart: () => void;
  trackCartActivity: (event: {
    type: Exclude<CartActivityKind, 'ORDER_CONVERTED'>;
    searchTerm?: string;
    resultCount?: number;
    productId?: string;
    variantId?: string;
    quantity?: number;
    eventKey?: string;
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string;
  }) => Promise<void>;
  flushCartActivity: () => Promise<void>;
  appliedCoupon: Coupon | null;
  setAppliedCoupon: (coupon: Coupon | null) => void;

  isSearchOpen: boolean;
  setSearchOpen: (open: boolean) => void;

  isAuthModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;

  user: UserProfile | null;
  authToken: string | null;
  authReady: boolean;
  loginWithGoogle: () => Promise<UserProfile>;
  loginWithEmail: (email: string, password: string) => Promise<UserProfile>;
  registerWithEmail: (email: string, password: string, displayName: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  deleteAccount: (password?: string) => Promise<void>;
  updateLocalUser: (user: UserProfile) => void;

  lastOrder: Order | null;
  setLastOrder: (order: Order | null) => void;

  adminOverview: AdminOverviewData | null;
  loadingAdmin: boolean;
  adminError: string | null;
  refreshAdminOverview: () => Promise<void>;

  recentlyViewedIds: string[];
  recordProductView: (productId: string) => void;
  clearRecentlyViewed: () => void;

  toast: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

const StoreContext = createContext<StoreContextValue | null>(null);

const THEME_STORAGE_KEY = 'thingly_theme_v1';
const RECENTLY_VIEWED_STORAGE_KEY = 'thingly_recently_viewed_v1';

const previewOnly = true;
export function StoreProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<string>(() => window.location.pathname + window.location.search);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [settings, setSettings] = useState<StoreSettings>(INITIAL_STORE_SETTINGS);
  const [loadingStorefront, setLoadingStorefront] = useState(true);
  const [storefrontError, setStorefrontError] = useState<string | null>(null);

  const cartActivityQueue = useRef<Promise<void>>(Promise.resolve());
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'system' || saved === 'light' || saved === 'dark') return saved;
    } catch {
      // Ignore storage errors
    }
    return 'system';
  });
  const [systemDark, setSystemDark] = useState(() =>
    window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ?? false,
  );
  const resolvedTheme = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;

  const [isCartOpen, setCartOpen] = useState(false);
  const [variantPickerProductId, setVariantPickerProductId] = useState<string | null>(null);
  const [isSearchOpen, setSearchOpen] = useState(false);
  const [isAuthModalOpen, setAuthModalOpen] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(null);
  const [lastOrder, setLastOrder] = useState<Order | null>(null);
  const [recentlyViewedIds, setRecentlyViewedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(RECENTLY_VIEWED_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((id) => typeof id === 'string');
      }
    } catch {
      // Ignore storage errors
    }
    return [];
  });

  const [user, setUser] = useState<UserProfile | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const cartOwner = authReady ? (user ? 'account:' + user.uid : 'guest') : null;
  const { cart, setCart, scope: cartScope } = useAccountCart(cartOwner);
  const cartRef = useRef(cart);
  cartRef.current = cart;
  const [adminOverview, setAdminOverview] = useState<AdminOverviewData | null>(null);
  const [loadingAdmin, setLoadingAdmin] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const toast = useCallback((text: string, tone: 'success' | 'error' | 'info' = 'success') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const navigate = useCallback((to: string) => {
    if (to !== window.location.pathname + window.location.search) {
      window.history.pushState({}, '', to);
    }
    setRoute(to);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(window.location.pathname + window.location.search);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const refreshStorefront = useCallback(async () => {
    setLoadingStorefront(true);
    setStorefrontError(null);
    try {
      const res = await fetchReadWithRetry('/api/storefront');
      const data = (await res.json().catch(() => ({}))) as {
        categories?: Category[];
        products?: Product[];
        reviews?: Review[];
        settings?: StoreSettings;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Unable to load storefront catalog from database.');
      }
      setCategories(data.categories ?? []);
      setProducts(data.products ?? []);
      setReviews(data.reviews ?? []);
      setSettings(normalizeStoreSettings(data.settings, INITIAL_STORE_SETTINGS));
    } catch (err) {
      setStorefrontError(
        err instanceof Error ? err.message : 'Unable to load storefront catalog from MySQL.',
      );
    } finally {
      setLoadingStorefront(false);
    }
  }, []);

  useEffect(() => {
    void refreshStorefront();
  }, [refreshStorefront]);

  useEffect(() => {
    if (previewOnly || !cartOwner || loadingStorefront) return;
    let cancelled = false;
    const headers: HeadersInit = { 'Content-Type': 'application/json' };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    const request = cartActivityQueue.current.catch(() => undefined).then(async () => {
      if (cancelled || cartScope.current !== cartOwner) return;
      const response = await fetch('/api/cart/session', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ items: cartRef.current }),
      });
      if (!response.ok) throw new Error('Cart session could not be synchronized.');
    });
    cartActivityQueue.current = request.catch((error) => {
      if (!cancelled) console.warn('Cart session could not be synchronized.', error);
    });
    return () => { cancelled = true; };
  }, [cartOwner, cartScope, authToken, loadingStorefront]);

  // Firebase persists the identity; the server resolves roles and permissions from MySQL.
  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    let revision = 0;
    let observedUid: string | undefined;
    try {
      unsubscribe = onIdTokenChanged(requireFirebaseAuth(), async (firebaseUser) => {
        const observed = ++revision;
        if (!cancelled && observedUid !== firebaseUser?.uid) {
          observedUid = firebaseUser?.uid;
          cartScope.current = null;
          setAuthReady(false);
          setUser(null);
          setAuthToken(null);
          setLastOrder(null);
          setAppliedCoupon(null);
          setCartOpen(false);
          setVariantPickerProductId(null);
          setAdminOverview(null);
          setAdminError(null);
        }
        if (!firebaseUser || !firebaseUser.emailVerified) {
          if (!cancelled) {
            setUser(null); setLastOrder(null);
            setAuthToken(null);
            setAuthReady(true);
          }
          return;
        }
        try {
          const token = await firebaseUser.getIdToken();
          const res = await fetchReadWithRetry('/api/auth/session', {
            headers: { Authorization: `Bearer ${token}` },
          });
          const data = (await res.json().catch(() => ({}))) as {
            user?: UserProfile | null;
            error?: string;
          };
          if (cancelled || observed !== revision) return;
          if (!res.ok || !data.user) throw new Error(data.error || 'Could not load account.');
          setUser(data.user);
          setAuthToken(token);
          setAuthReady(true);
        } catch {
          if (!cancelled && observed === revision) {
            setUser(null); setLastOrder(null);
            setAuthToken(null);
            setAuthReady(true);
          }
        }
      });
    } catch {
      setUser(null); setLastOrder(null);
      setAuthToken(null);
      setAuthReady(true);
    }
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  const refreshAdminOverview = useCallback(async () => {
    if (!user || user.role !== 'ADMIN') return;
    setLoadingAdmin(true);
    setAdminError(null);
    try {
      const headers: HeadersInit = authToken
        ? { Authorization: `Bearer ${authToken}` }
        : {};
      const res = await fetch('/api/admin/overview', {
        headers,
        credentials: 'include',
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'Unable to load admin workspace.');
      }

      const data = (await res.json()) as AdminOverviewData;
      setAdminOverview(data);
      await refreshStorefront();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Admin load error.';
      setAdminError(message);
      toast(message, 'error');
    } finally {
      setLoadingAdmin(false);
    }
  }, [authToken, refreshStorefront, toast, user]);

  useEffect(() => {
    const query = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!query) return;
    const update = () => setSystemDark(query.matches);
    query.addEventListener('change', update);
    update();
    return () => query.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
  }, [resolvedTheme]);

  useEffect(() => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage quota errors
    }
  }, [theme]);

  const cycleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'system' ? 'dark' : prev === 'dark' ? 'light' : 'system'));
  }, []);


  useEffect(() => {
    try {
      localStorage.setItem(RECENTLY_VIEWED_STORAGE_KEY, JSON.stringify(recentlyViewedIds));
    } catch {
      // Ignore storage quota errors
    }
  }, [recentlyViewedIds]);

  const recordProductView = useCallback((productId: string) => {
    setRecentlyViewedIds((prev) => pushRecentlyViewedProduct(prev, productId, 12));
  }, []);

  const clearRecentlyViewed = useCallback(() => {
    setRecentlyViewedIds([]);
  }, []);

  const trackCartActivity = useCallback((event: {
    type: Exclude<CartActivityKind, 'ORDER_CONVERTED'>;
    searchTerm?: string;
    resultCount?: number;
    productId?: string;
    variantId?: string;
    quantity?: number;
    eventKey?: string;
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string;
  }): Promise<void> => {
    if (previewOnly || !cartOwner) return Promise.resolve();
    const headers: HeadersInit = { 'Content-Type': 'application/json' };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    const eventKey = event.eventKey || (typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `cart${Date.now()}${Math.random().toString(36).slice(2, 10)}`);
    captureMarketingAttribution(location.search, location.pathname, document.referrer);
    const touch = readMarketingAttribution();
    const traffic = {
      source: touch?.source, medium: touch?.medium, campaign: touch?.campaign,
      device: /iPad|Tablet|Android(?!.*Mobile)/i.test(navigator.userAgent) ? 'tablet' : /Mobile/i.test(navigator.userAgent) ? 'mobile' : 'desktop',
    };
    const request = cartActivityQueue.current.catch(() => undefined).then(async () => {
      let lastError: unknown;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        if (cartScope.current !== cartOwner) return;
        try {
          const response = await fetch('/api/cart/events', {
            method: 'POST',
            credentials: 'include',
            headers,
            body: JSON.stringify({ ...event, eventKey, traffic }),
          });
          if (!response.ok) throw new Error('Cart activity could not be saved.');
          return;
        } catch (error) {
          lastError = error;
          if (attempt === 0) await new Promise((resolve) => window.setTimeout(resolve, 400));
        }
      }
      throw lastError;
    });
    cartActivityQueue.current = request.catch((error) => console.warn('Cart activity could not be saved.', error));
    return cartActivityQueue.current;
  }, [authToken, cartOwner, cartScope]);

  const flushCartActivity = useCallback(() => cartActivityQueue.current, []);

  const addToCart = useCallback(
    (productId: string, variantId?: string, quantity = 1, openDrawer = true) => {
      const product = products.find((p) => p.id === productId);
      if (!product) return;
      if (product.variants.length > 0 && !variantId) {
        setVariantPickerProductId(productId);
        return;
      }
      const targetVariantId = variantId ?? product.variants[0]?.id;
      const variant = product.variants.find((v) => v.id === targetVariantId);
      const maxStock = variant ? variant.stock : product.stock;
      if (maxStock <= 0) {
        toast('This option is currently out of stock.', 'error');
        return;
      }

      trackAnalyticsEvent('add_to_cart', {
        currency: 'BDT',
        value: (variant?.price ?? product.basePrice) * quantity,
        items: [{
          item_id: variant?.sku || product.sku,
          item_name: product.title,
          item_brand: 'Thingly',
          item_category: categories.find((category) => category.id === product.categoryId)?.name,
          item_variant: variant?.name,
          price: variant?.price ?? product.basePrice,
          quantity,
        }],
      });
      trackCartActivity({ type: 'ITEM_ADDED', productId, variantId: targetVariantId, quantity });

      setCart((prev) => {
        const existingIdx = prev.findIndex(
          (item) => item.productId === productId && item.variantId === targetVariantId,
        );
        if (existingIdx > -1) {
          const next = [...prev];
          const updatedQty = Math.min(maxStock, next[existingIdx].quantity + quantity);
          next[existingIdx] = { ...next[existingIdx], quantity: updatedQty };
          return next;
        }
        return [
          ...prev,
          { productId, variantId: targetVariantId, quantity: Math.min(maxStock, quantity) },
        ];
      });

      toast(`Added ${product.title} to your bag.`);
      if (openDrawer) setCartOpen(true);
    },
    [categories, products, toast, trackCartActivity, setCart],
  );

  const updateCartQty = useCallback(
    (productId: string, variantId: string | undefined, qty: number) => {
      const product = products.find((p) => p.id === productId);
      const variant = product?.variants.find((v) => v.id === variantId);
      const maxStock = product ? (variant ? variant.stock : product.stock) : Infinity;

      if (qty > maxStock) {
        toast(`Only ${maxStock} left in stock for ${product?.title || 'this item'}.`, 'info');
      }
      if (product && maxStock > 0) {
        if (qty <= 0) trackCartActivity({ type: 'ITEM_REMOVED', productId, variantId, quantity: 0 });
        else trackCartActivity({ type: 'QUANTITY_CHANGED', productId, variantId, quantity: Math.min(maxStock, qty) });
      }

      setCart((prev) => {
        if (qty <= 0 || maxStock <= 0) {
          return prev.filter(
            (item) => !(item.productId === productId && item.variantId === variantId),
          );
        }
        const cappedQty = Math.min(maxStock, qty);
        return prev.map((item) =>
          item.productId === productId && item.variantId === variantId
            ? { ...item, quantity: cappedQty }
            : item,
        );
      });
    },
    [products, toast, trackCartActivity, setCart],
  );

  const removeFromCart = useCallback((productId: string, variantId?: string) => {
    trackCartActivity({ type: 'ITEM_REMOVED', productId, variantId, quantity: 0 });
    setCart((prev) => prev.filter((item) => !(item.productId === productId && item.variantId === variantId)));
  }, [trackCartActivity, setCart]);

  const clearCart = useCallback(() => {
    setCart([]);
    setAppliedCoupon(null);
  }, [setCart]);

  const finishLogin = useCallback(
    async (credential: UserCredential): Promise<UserProfile> => {
      const auth = requireFirebaseAuth();
      await credential.user.reload();
      if (!credential.user.emailVerified) {
        try {
          await requestVerificationEmail(credential.user);
        } finally {
          await signOut(auth);
        }
        throw new Error('Verify your email before signing in. Check your inbox for the verification link.');
      }
      const token = await credential.user.getIdToken(true);
      const res = await fetchReadWithRetry('/api/auth/session', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        user?: UserProfile;
        error?: string;
      };
      if (auth.currentUser?.uid !== credential.user.uid) {
        throw new Error('Your sign-in changed. Please try again.');
      }
      if (!res.ok || !data.user) {
        await signOut(auth);
        throw new Error(data.error || 'Sign in failed.');
      }
      setUser(data.user);
      setAuthToken(token);
      setAuthReady(true);
      setAuthModalOpen(false);
      toast(`Welcome back, ${data.user.displayName}.`);
      return data.user;
    },
    [toast],
  );

  const loginWithEmail = useCallback(async (email:string,password:string) => {
    let credential: UserCredential;
    try {
      credential = await signInWithEmailAndPassword(requireFirebaseAuth(), email.trim(), password).catch(completeAuthenticator);
    } catch (error) {
      const code = (error as {code?:string}).code;
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
        throw new Error('Email or password did not match. If this email was registered with Google, sign in with Google.');
      }
      throw error;
    }
    return finishLogin(credential);
  }, [finishLogin]);

  const loginWithGoogle = useCallback(async () => {
    const provider=new GoogleAuthProvider();
    provider.setCustomParameters({prompt:'select_account'});
    let result:UserCredential;
    try {
      result=await signInWithPopup(requireFirebaseAuth(),provider);
    } catch(error) {
      const code=(error as {code?:string}).code;
      if(code==='auth/multi-factor-auth-required') return finishLogin(await completeAuthenticator(error));
      if(code==='auth/popup-blocked') throw new Error('Allow pop-ups for this site and try Google again.');
      if(code==='auth/popup-closed-by-user'||code==='auth/cancelled-popup-request') throw new Error('Google sign-in cancelled.');
      if(code==='auth/account-exists-with-different-credential') throw new Error('Email already registered. Sign in with email and password.');
      throw new Error('Google sign-in is unavailable. Try again or use email.');
    }
    return finishLogin(result);
  },[finishLogin]);

  const registerWithEmail = useCallback(
    async (
      email: string,
      password: string,
      displayName: string,
    ): Promise<void> => {
      const auth = requireFirebaseAuth();
      let credential: UserCredential;
      try {
        credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
      } catch (error) {
        if ((error as {code?:string}).code === 'auth/email-already-in-use') {
          throw new Error('Email already registered. Sign in with your original method. If you registered with Google, sign in with Google.');
        }
        throw error;
      }
      try {
        await updateProfile(credential.user, { displayName: displayName.trim() });
        await requestVerificationEmail(credential.user);
      } finally {
        await signOut(auth);
      }
      setUser(null); setLastOrder(null);
      setAuthToken(null);
      setAuthModalOpen(false);
      toast('Account created. Verify your email before signing in.');
    },
    [toast],
  );

  const sendPasswordReset = useCallback(async (email: string) => {
    if (!email.trim()) throw new Error('Enter your email address first.');
    if (user?.authProvider === 'google.com') throw new Error('This account signs in with Google.');
    const response = await fetch('/api/auth/email/password-reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim() }),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.error || 'Could not request a password reset. Please try again.');
    }
    if (response.status === 200 && (await response.json()).firebaseFallback === true) {
      await sendPasswordResetEmail(requireFirebaseAuth(), email.trim());
    }
  }, [user?.authProvider]);

  const logout = useCallback(async () => {
    await signOut(requireFirebaseAuth());
    setUser(null); setLastOrder(null);
    setAuthToken(null);
    setAdminOverview(null);
    setAdminError(null);
    toast('Signed out.');
  }, [toast]);

  const deleteAccount = useCallback(async (password?: string) => {
    const auth = requireFirebaseAuth();
    const identity = auth.currentUser;
    if (!identity?.email || user?.role !== 'CUSTOMER') throw new Error('Sign in to your customer account again.');
    try {
      if (user.authProvider === 'google.com') {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ login_hint: identity.email });
        await reauthenticateWithPopup(identity, provider).catch(completeAuthenticator);
      } else {
        if (!password) throw new Error('Enter your password to confirm deletion.');
        await reauthenticateWithCredential(identity, EmailAuthProvider.credential(identity.email, password))
          .catch(completeAuthenticator);
      }
    } catch (error) {
      const code = (error as {code?:string}).code;
      if (code?.startsWith('auth/')) throw new Error('Could not verify your sign-in. Use the same account and try again.');
      throw error;
    }
    if (auth.currentUser?.uid !== identity.uid) throw new Error('Your sign-in changed. Please try again.');
    const token = await identity.getIdToken(true);
    const response = await fetch('/api/account', { method: 'DELETE', headers: { Authorization: 'Bearer ' + token } });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.error || 'Could not delete your account. Try again.');
    }
    try { localStorage.removeItem(cartStorageKey('account:' + user.uid)); } catch { /* Storage may be disabled. */ }
    await signOut(auth).catch(() => {});
    setUser(null);
    setAuthToken(null);
    setLastOrder(null);
    setAppliedCoupon(null);
  }, [user]);

  const cartCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart],
  );

  const value: StoreContextValue = {
    route,
    navigate,
    theme,
    resolvedTheme,
    setTheme,
    cycleTheme,
    categories,
    products,
    reviews,
    settings,
    loadingStorefront,
    storefrontError,
    refreshStorefront,
    cart,
    cartCount,
    isCartOpen,
    setCartOpen,
    variantPickerProductId,
    setVariantPickerProductId,
    addToCart,
    updateCartQty,
    removeFromCart,
    clearCart,
    trackCartActivity,
    flushCartActivity,
    appliedCoupon,
    setAppliedCoupon,
    isSearchOpen,
    setSearchOpen,
    isAuthModalOpen,
    setAuthModalOpen: open => open ? toast('Accounts are unavailable in this preview.', 'info') : setAuthModalOpen(false),
    user,
    authToken,
    authReady,
    loginWithEmail,
    loginWithGoogle,
    registerWithEmail,
    sendPasswordReset,
    logout,
    deleteAccount,
    updateLocalUser: setUser,
    lastOrder,
    setLastOrder,
    adminOverview,
    loadingAdmin,
    adminError,
    refreshAdminOverview,
    recentlyViewedIds,
    recordProductView,
    clearRecentlyViewed,
    toast,
  };

  return (
    <StoreContext.Provider value={value}>
      {children}
      <div
        className="fixed bottom-20 md:bottom-6 right-4 z-50 flex flex-col gap-2 pointer-events-none max-w-sm"
        aria-live="polite"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto px-4 py-3 rounded-lg shadow-lg border text-sm font-medium transition-all ${
              t.tone === 'error'
                ? 'bg-red-600 text-white border-red-700'
                : t.tone === 'info'
                  ? 'bg-gray-900 text-white border-gray-800'
                  : 'bg-gray-900 text-white border-gray-800'
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>
    </StoreContext.Provider>
  );
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
