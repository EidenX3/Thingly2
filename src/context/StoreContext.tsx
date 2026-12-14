import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  normalizeStoreSettings,
  pushRecentlyViewedProduct,
} from '../lib/catalog-utils.ts';
import { INITIAL_STORE_SETTINGS } from '../lib/seed-data.ts';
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
  authReady: boolean;
  loginWithEmail: (email: string, password: string) => Promise<UserProfile>;
  registerWithEmail: (
    email: string,
    password: string,
    displayName: string,
    phone?: string,
  ) => Promise<UserProfile>;
  claimInitialAdmin: (input: {
    email: string;
    password: string;
    displayName: string;
    phone?: string;
  }) => Promise<UserProfile>;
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
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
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
  const [authReady, setAuthReady] = useState(false);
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
      const res = await fetch('/api/storefront');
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

  // Restore signed HttpOnly session cookie into in-memory auth state on page load
  useEffect(() => {
    let cancelled = false;
    async function restoreSession() {
      try {
        const res = await fetch('/api/auth/session', { credentials: 'include' });
        const data = (await res.json().catch(() => ({}))) as {
          user?: UserProfile | null;
          token?: string | null;
        };
        if (cancelled) return;
        if (res.ok && data.user && data.token) {
          setUser(data.user);
          setAuthToken(data.token);
        } else {
          setUser(null);
          setAuthToken(null);
        }
      } catch {
        if (!cancelled) {
          setUser(null);
          setAuthToken(null);
        }
      } finally {
        if (!cancelled) setAuthReady(true);
      }
    }
    void restoreSession();
    return () => {
      cancelled = true;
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
        return [
          ...prev,
          { productId, variantId: targetVariantId, quantity: Math.min(maxStock, quantity) },
        ];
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
        credentials: 'include',
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        user?: UserProfile;
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.user || !data.token) {
        throw new Error(data.error || 'Sign in failed.');
      }
      setUser(data.user);
      setAuthToken(data.token);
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
        credentials: 'include',
        body: JSON.stringify({
          email,
          password,
          displayName: displayName.trim(),
          phone: phone?.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        user?: UserProfile;
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.user || !data.token) {
        throw new Error(data.error || 'Account registration failed.');
      }
      setUser(data.user);
      setAuthToken(data.token);
      setAuthModalOpen(false);
      toast(`Account created for ${data.user.displayName}.`);
      return data.user;
    },
    [toast],
  );

  const claimInitialAdmin = useCallback(
    async (input: {
      email: string;
      password: string;
      displayName: string;
      phone?: string;
    }): Promise<UserProfile> => {
      const res = await fetch('/api/auth/claim-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(input),
      });
      const data = (await res.json().catch(() => ({}))) as {
        user?: UserProfile;
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.user || !data.token) {
        throw new Error(data.error || 'Could not initialize administrator account.');
      }
      setUser(data.user);
      setAuthToken(data.token);
      toast(`Administrator access activated for ${data.user.email}.`);
      return data.user;
    },
    [toast],
  );

  const logout = useCallback(async () => {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
    }).catch(() => {});
    setUser(null);
    setAuthToken(null);
    setAdminOverview(null);
    setAdminError(null);
    toast('Signed out.');
  }, [toast]);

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
    authReady,
    loginWithEmail,
    registerWithEmail,
    claimInitialAdmin,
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
