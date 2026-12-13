import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  auth,
  logOutFirebase,
  signInWithGoogle,
  syncFirebaseUserProfile,
} from '../lib/firebase.ts';
import {
  normalizeStoreSettings,
  pushRecentlyViewedProduct,
} from '../lib/catalog-utils.ts';
import {
  INITIAL_STORE_SETTINGS,
  SEED_CATEGORIES,
  SEED_PRODUCTS,
  SEED_REVIEWS,
} from '../lib/seed-data.ts';
import type {
  CartItem,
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

export type ThemeMode = 'grey' | 'light' | 'dark';

interface StoreContextValue {
  route: string;
  navigate: (to: string) => void;
  theme: ThemeMode;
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
  addToCart: (productId: string, variantId?: string, quantity?: number, openDrawer?: boolean) => void;
  updateCartQty: (productId: string, variantId: string | undefined, qty: number) => void;
  removeFromCart: (productId: string, variantId?: string) => void;
  clearCart: () => void;
  appliedCoupon: Coupon | null;
  setAppliedCoupon: (coupon: Coupon | null) => void;

  isSearchOpen: boolean;
  setSearchOpen: (open: boolean) => void;

  isAuthModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;

  user: UserProfile | null;
  authToken: string | null;
  authProvider: 'local' | 'firebase' | null;
  loginWithEmail: (email: string, password: string) => Promise<UserProfile>;
  registerWithEmail: (
    email: string,
    password: string,
    displayName: string,
    phone?: string,
  ) => Promise<UserProfile>;
  loginWithGoogle: () => Promise<UserProfile>;
  logout: () => Promise<void>;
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

const CART_STORAGE_KEY = 'thingly_cart_v1';
const THEME_STORAGE_KEY = 'thingly_theme_v1';
const RECENTLY_VIEWED_STORAGE_KEY = 'thingly_recently_viewed_v1';

export function StoreProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<string>(() => window.location.pathname + window.location.search);
  const [categories, setCategories] = useState<Category[]>(SEED_CATEGORIES);
  const [products, setProducts] = useState<Product[]>(SEED_PRODUCTS);
  const [reviews, setReviews] = useState<Review[]>(SEED_REVIEWS);
  const [settings, setSettings] = useState<StoreSettings>(INITIAL_STORE_SETTINGS);
  const [loadingStorefront, setLoadingStorefront] = useState(true);
  const [storefrontError, setStorefrontError] = useState<string | null>(null);

  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const raw = localStorage.getItem(CART_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as CartItem[]) : [];
    } catch {
      return [];
    }
  });
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'grey' || saved === 'light' || saved === 'dark') return saved;
    } catch {
      // Ignore storage errors
    }
    return 'grey';
  });

  const [isCartOpen, setCartOpen] = useState(false);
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
  const [authProvider, setAuthProvider] = useState<'local' | 'firebase' | null>(null);
  const [adminOverview, setAdminOverview] = useState<AdminOverviewData | null>(null);
  const [loadingAdmin, setLoadingAdmin] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const toast = useCallback((text: string, tone: 'success' | 'error' | 'info' = 'success') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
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
      const res = await fetch('/api/storefront');
      if (!res.ok) throw new Error('Unable to load storefront catalog.');
      const data = (await res.json()) as {
        categories: Category[];
        products: Product[];
        reviews: Review[];
        settings: StoreSettings;
      };
      setCategories(data.categories);
      setProducts(data.products);
      setReviews(data.reviews);
      setSettings(normalizeStoreSettings(data.settings, INITIAL_STORE_SETTINGS));
    } catch (err) {
      setStorefrontError(err instanceof Error ? err.message : 'Storefront connection error.');
    } finally {
      setLoadingStorefront(false);
    }
  }, []);

  useEffect(() => {
    void refreshStorefront();
  }, [refreshStorefront]);

  const exchangeFirebaseToken = useCallback(async (idToken: string): Promise<string | null> => {
    try {
      const res = await fetch('/api/auth/firebase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { token?: string; user?: UserProfile };
      if (data.token) {
        setAuthToken(data.token);
        return data.token;
      }
      return null;
    } catch {
      return null;
    }
  }, []);

  // Listen for Firebase Auth state (Google Sign-In)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser && fbUser.email) {
        try {
          const [profile, idToken] = await Promise.all([
            syncFirebaseUserProfile(
              fbUser.uid,
              fbUser.email,
              fbUser.displayName || fbUser.email.split('@')[0],
            ),
            fbUser.getIdToken(),
          ]);
          await exchangeFirebaseToken(idToken);
          setUser(profile);
          setAuthProvider('firebase');
        } catch (err) {
          console.error('Firebase profile sync failed:', err);
        }
      }
    });
    return unsub;
  }, [exchangeFirebaseToken]);

  const refreshAdminOverview = useCallback(async () => {
    if (!user || user.role !== 'ADMIN') return;
    setLoadingAdmin(true);
    setAdminError(null);
    try {
      let token = authToken;
      if (!token && auth.currentUser) {
        const idToken = await auth.currentUser.getIdToken(true);
        token = await exchangeFirebaseToken(idToken);
      }
      if (!token) {
        setAdminError('Admin session token is unavailable. Please sign in again.');
        return;
      }

      let res = await fetch('/api/admin/overview', {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (res.status === 401 && auth.currentUser) {
        const refreshedIdToken = await auth.currentUser.getIdToken(true);
        const refreshedToken = await exchangeFirebaseToken(refreshedIdToken);
        if (refreshedToken) {
          res = await fetch('/api/admin/overview', {
            headers: { Authorization: `Bearer ${refreshedToken}` },
          });
        }
      }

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
  }, [authToken, exchangeFirebaseToken, refreshStorefront, toast, user]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme === 'dark' ? 'dark' : 'light';
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage quota errors
    }
  }, [theme]);

  const cycleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'grey' ? 'dark' : prev === 'dark' ? 'light' : 'grey'));
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage quota errors
    }
  }, [cart]);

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

  const addToCart = useCallback(
    (productId: string, variantId?: string, quantity = 1, openDrawer = true) => {
      const product = products.find((p) => p.id === productId);
      if (!product) return;
      const targetVariantId = variantId ?? product.variants[0]?.id;
      const variant = product.variants.find((v) => v.id === targetVariantId);
      const maxStock = variant ? variant.stock : product.stock;
      if (maxStock <= 0) {
        toast('This option is currently out of stock.', 'error');
        return;
      }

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
        return [...prev, { productId, variantId: targetVariantId, quantity: Math.min(maxStock, quantity) }];
      });

      toast(`Added ${product.title} to your bag.`);
      if (openDrawer) setCartOpen(true);
    },
    [products, toast],
  );

  const updateCartQty = useCallback(
    (productId: string, variantId: string | undefined, qty: number) => {
      const product = products.find((p) => p.id === productId);
      const variant = product?.variants.find((v) => v.id === variantId);
      const maxStock = product ? (variant ? variant.stock : product.stock) : Infinity;

      if (qty > maxStock) {
        toast(`Only ${maxStock} left in stock for ${product?.title || 'this item'}.`, 'info');
      }

      setCart((prev) => {
        if (qty <= 0 || maxStock <= 0) {
          return prev.filter((item) => !(item.productId === productId && item.variantId === variantId));
        }
        const cappedQty = Math.min(maxStock, qty);
        return prev.map((item) =>
          item.productId === productId && item.variantId === variantId
            ? { ...item, quantity: cappedQty }
            : item,
        );
      });
    },
    [products, toast],
  );

  const removeFromCart = useCallback((productId: string, variantId?: string) => {
    setCart((prev) =>
      prev.filter((item) => !(item.productId === productId && item.variantId === variantId)),
    );
  }, []);

  const clearCart = useCallback(() => {
    setCart([]);
    setAppliedCoupon(null);
  }, []);

  const loginWithEmail = useCallback(
    async (email: string, password: string): Promise<UserProfile> => {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sign in failed.');
      setUser(data.user);
      setAuthToken(data.token);
      setAuthProvider('local');
      setAuthModalOpen(false);
      toast(`Welcome back, ${data.user.displayName}.`);
      return data.user;
    },
    [toast],
  );

  const registerWithEmail = useCallback(
    async (
      email: string,
      password: string,
      displayName: string,
      phone?: string,
    ): Promise<UserProfile> => {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, displayName, phone }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Registration failed.');
      setUser(data.user);
      setAuthToken(data.token);
      setAuthProvider('local');
      setAuthModalOpen(false);
      toast(`Account created for ${data.user.displayName}.`);
      return data.user;
    },
    [toast],
  );

  const loginWithGoogle = useCallback(async (): Promise<UserProfile> => {
    const result = await signInWithGoogle();
    const fbUser = result.user;
    if (!fbUser.email) throw new Error('Google account email is unavailable.');
    const [profile, idToken] = await Promise.all([
      syncFirebaseUserProfile(
        fbUser.uid,
        fbUser.email,
        fbUser.displayName || fbUser.email.split('@')[0],
      ),
      fbUser.getIdToken(),
    ]);
    await exchangeFirebaseToken(idToken);
    setUser(profile);
    setAuthProvider('firebase');
    setAuthModalOpen(false);
    toast(`Signed in as ${profile.displayName}.`);
    return profile;
  }, [exchangeFirebaseToken, toast]);

  const logout = useCallback(async () => {
    if (authProvider === 'firebase') {
      await logOutFirebase();
    }
    setUser(null);
    setAuthToken(null);
    setAuthProvider(null);
    setAdminOverview(null);
    setAdminError(null);
    toast('Signed out.');
  }, [authProvider, toast]);

  const cartCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart],
  );

  const value: StoreContextValue = {
    route,
    navigate,
    theme,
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
    addToCart,
    updateCartQty,
    removeFromCart,
    clearCart,
    appliedCoupon,
    setAppliedCoupon,
    isSearchOpen,
    setSearchOpen,
    isAuthModalOpen,
    setAuthModalOpen,
    user,
    authToken,
    authProvider,
    loginWithEmail,
    registerWithEmail,
    loginWithGoogle,
    logout,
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
      {/* Accessible Toast Region */}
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
