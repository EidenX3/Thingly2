import { GoogleSignIn } from './GoogleSignIn.tsx';
import { useEffect, useState } from 'react';
import { ArrowRight, Minus, Plus, Search, ShoppingBag, Trash2, X } from 'lucide-react';
import { useStore } from '../context/StoreContext.tsx';
import {
  calculateCartTotals,
  formatCurrency,
  getEffectiveUnitPrice,
  getVariantImageSource,
} from '../lib/catalog-utils.ts';
import { ProductVisual } from './ProductVisual.tsx';

export function DrawersAndModals() {
  const {
    products,
    categories,
    settings,
    cart,
    isCartOpen,
    setCartOpen,
    variantPickerProductId,
    setVariantPickerProductId,
    addToCart,
    updateCartQty,
    removeFromCart,
    appliedCoupon,
    setAppliedCoupon,
    isSearchOpen,
    setSearchOpen,
    isAuthModalOpen,
    setAuthModalOpen,
    loginWithEmail,
    registerWithEmail,
    sendPasswordReset,
    navigate,
    toast,
  } = useStore();

  const [promoInput, setPromoInput] = useState('');
  const [promoLoading, setPromoLoading] = useState(false);
  const [promoError, setPromoError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedVariantId, setSelectedVariantId] = useState('');

  const variantPickerProduct = products.find((product) => product.id === variantPickerProductId);
  useEffect(() => {
    if (!variantPickerProduct) return;
    const firstAvailable = variantPickerProduct.variants.find((variant) => variant.stock > 0);
    setSelectedVariantId(firstAvailable?.id || variantPickerProduct.variants[0]?.id || '');
  }, [variantPickerProduct]);

  const [authTab, setAuthTab] = useState<'signin' | 'register'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCartOpen(false);
        setSearchOpen(false);
        setAuthModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setAuthModalOpen, setCartOpen, setSearchOpen]);

  const totals = calculateCartTotals(cart, products, settings, 'STANDARD', appliedCoupon);
  const freeShippingProgress = Math.min(
    100,
    Math.round(((settings.freeShippingThreshold - totals.freeShippingRemaining) / Math.max(1, settings.freeShippingThreshold)) * 100),
  );

  const handleApplyPromo = async (e: React.FormEvent) => {
    e.preventDefault();
    setPromoError(null);
    const code = promoInput.trim().toUpperCase();
    if (!code) return;
    setPromoLoading(true);
    try {
      const res = await fetch('/api/coupons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, subtotal: totals.subtotal }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPromoError(data.error || 'Invalid promo code.');
        return;
      }
      setAppliedCoupon(data.coupon);
      setPromoInput('');
      toast(`Promo ${data.coupon.code} applied.`);
    } catch {
      setPromoError('Could not validate promo code.');
    } finally {
      setPromoLoading(false);
    }
  };

  const searchMatches = searchQuery.trim()
    ? products
        .filter((p) => {
          const q = searchQuery.trim().toLowerCase();
          return (
            p.title.toLowerCase().includes(q) ||
            p.tags.some((t) => t.toLowerCase().includes(q)) ||
            p.description.toLowerCase().includes(q)
          );
        })
        .slice(0, 6)
    : products.slice(0, 4);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSubmitting(true);
    try {
      if (authTab === 'signin') {
        const loggedIn = await loginWithEmail(email, password);
        if (loggedIn.role === 'ADMIN') navigate('/admin');
      } else {
        await registerWithEmail(email, password, displayName);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handlePasswordReset = async () => {
    setAuthError(null);
    setAuthSubmitting(true);
    try {
      await sendPasswordReset(email);
      toast('If an account exists for that address, Firebase will send a password reset link.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Could not send a password reset email.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  return (
    <>
      {/* Slide-Out Cart Drawer */}
      {variantPickerProduct && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" role="presentation">
          <button
            type="button"
            aria-label="Close variant options"
            className="absolute inset-0 bg-black/50"
            onClick={() => setVariantPickerProductId(null)}
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="variant-picker-title"
            className="relative z-10 w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="variant-picker-title" className="font-display text-lg font-semibold text-gray-900">Choose an option</h2>
                <p className="mt-1 text-sm text-gray-600">{variantPickerProduct.title}</p>
              </div>
              <button type="button" onClick={() => setVariantPickerProductId(null)} aria-label="Close" className="rounded-lg p-2 text-gray-500 hover:bg-gray-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-5 space-y-2">
              {variantPickerProduct.variants.map((variant) => (
                <label key={variant.id} className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 ${selectedVariantId === variant.id ? 'border-[#4F46E5] bg-indigo-50' : 'border-gray-200'} ${variant.stock <= 0 ? 'cursor-not-allowed opacity-50' : ''}`}>
                  <span className="flex min-w-0 items-center gap-3">
                    <input type="radio" name="cart-variant" value={variant.id} checked={selectedVariantId === variant.id} disabled={variant.stock <= 0} onChange={() => setSelectedVariantId(variant.id)} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-gray-900">{variant.name}</span>
                      <span className="block text-xs text-gray-500">{variant.stock > 0 ? `${variant.stock} in stock` : 'Sold out'}</span>
                    </span>
                  </span>
                  <span className="shrink-0 font-mono-num text-sm font-semibold">{formatCurrency(variant.price)}</span>
                </label>
              ))}
            </div>
            <button
              type="button"
              disabled={!selectedVariantId || variantPickerProduct.variants.find((variant) => variant.id === selectedVariantId)?.stock === 0}
              onClick={() => {
                const productId = variantPickerProduct.id;
                const variantId = selectedVariantId;
                setVariantPickerProductId(null);
                addToCart(productId, variantId, 1, true);
              }}
              className="mt-5 w-full rounded-lg bg-[#4F46E5] px-4 py-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-gray-300"
            >
              Add selected option to bag
            </button>
          </section>
        </div>
      )}

      {isCartOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
            onClick={() => setCartOpen(false)}
          />
          <aside
            aria-label="Shopping bag"
            className="relative z-10 w-full max-w-md bg-white h-full flex flex-col shadow-2xl border-l border-gray-200"
          >
            <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-gray-900" />
                <h2 className="font-display text-lg font-semibold text-gray-900">Your Bag</h2>
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                aria-label="Close shopping bag"
                className="p-2 rounded-lg text-gray-500 hover:bg-gray-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Free Shipping Progress Bar */}
            <div className="px-6 py-3 bg-gray-50 border-b border-gray-200">
              <p className="text-xs font-medium text-gray-700 mb-2">
                {totals.freeShippingRemaining > 0
                  ? `Add ${formatCurrency(totals.freeShippingRemaining)} more for complimentary shipping`
                  : 'You unlocked complimentary standard shipping'}
              </p>
              <div className="w-full h-1.5 bg-gray-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#4F46E5] transition-all duration-300"
                  style={{ width: `${freeShippingProgress}%` }}
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-4 divide-y divide-gray-100">
              {cart.length === 0 ? (
                <div className="py-16 text-center">
                  <ShoppingBag className="w-10 h-10 text-gray-300 mx-auto mb-3" />
                  <p className="text-sm font-medium text-gray-900">Your bag is empty</p>
                  <p className="text-xs text-gray-500 mt-1 mb-5">
                    Explore ambient lighting and kinetic objects to start building your space.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setCartOpen(false);
                      navigate('/shop');
                    }}
                    className="px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-sm font-medium hover:bg-indigo-700"
                  >
                    Browse Catalog
                  </button>
                </div>
              ) : (
                cart.map((item) => {
                  const product = products.find((p) => p.id === item.productId);
                  if (!product) return null;
                  const variant = product.variants.find((v) => v.id === item.variantId);
                  const unitPrice = getEffectiveUnitPrice(product, item.variantId);
                  const maxStock = variant ? variant.stock : product.stock;

                  return (
                    <div key={`${item.productId}-${item.variantId || 'base'}`} className="py-4 flex gap-4">
                      <a
                        href={`/product/${product.slug}`}
                        aria-label={`View ${product.title}`}
                        onClick={(event) => {
                          event.preventDefault();
                          setCartOpen(false);
                          navigate(`/product/${product.slug}`);
                        }}
                        className="w-20 h-20 rounded-lg bg-gray-100 overflow-hidden shrink-0"
                      >
                        <ProductVisual
                          src={getVariantImageSource(product, variant)}
                          alt={product.title}
                          className="w-full h-full"
                        />
                      </a>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-semibold text-gray-900 truncate">
                            <a href={`/product/${product.slug}`} onClick={(event) => { event.preventDefault(); setCartOpen(false); navigate(`/product/${product.slug}`); }} className="hover:text-[#4F46E5]">
                              {product.title}
                            </a>
                          </h3>
                          <button
                            type="button"
                            onClick={() => removeFromCart(item.productId, item.variantId)}
                            aria-label={`Remove ${product.title} from bag`}
                            className="p-1 text-gray-400 hover:text-red-600 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                        {variant && (
                          <p className="text-xs text-gray-500 mt-0.5">{variant.name}</p>
                        )}
                        <div className="mt-3 flex items-center justify-between">
                          <div className="inline-flex items-center border border-gray-200 rounded-lg">
                            <button
                              type="button"
                              onClick={() =>
                                updateCartQty(item.productId, item.variantId, item.quantity - 1)
                              }
                              aria-label={`Decrease quantity of ${product.title}`}
                              className="p-1.5 text-gray-600 hover:text-gray-900"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="px-2.5 text-xs font-mono-num font-medium">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              disabled={item.quantity >= maxStock}
                              onClick={() =>
                                updateCartQty(item.productId, item.variantId, item.quantity + 1)
                              }
                              aria-label={`Increase quantity of ${product.title}`}
                              className="p-1.5 text-gray-600 hover:text-gray-900 disabled:opacity-40"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <span className="text-sm font-mono-num font-semibold text-gray-900">
                            {formatCurrency(unitPrice * item.quantity)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {cart.length > 0 && (
              <div className="p-6 border-t border-gray-200 bg-gray-50/70 space-y-4">
                <form onSubmit={handleApplyPromo} className="flex gap-2">
                  <input
                    type="text"
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value)}
                    placeholder="Promo code (e.g. THINGLY15)"
                    aria-label="Promo code"
                    className="flex-1 px-3 py-2 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
                  />
                  <button
                    type="submit"
                    disabled={promoLoading}
                    className="px-4 py-2 text-sm font-medium bg-gray-900 text-white rounded-lg hover:bg-gray-800 disabled:opacity-50"
                  >
                    Apply
                  </button>
                </form>
                {promoError && <p className="text-xs text-red-600">{promoError}</p>}
                {appliedCoupon && (
                  <div className="flex items-center justify-between text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-lg">
                    <span>
                      Code <strong>{appliedCoupon.code}</strong> applied (-
                      {formatCurrency(totals.discountAmount)})
                    </span>
                    <button
                      type="button"
                      onClick={() => setAppliedCoupon(null)}
                      className="underline font-medium"
                    >
                      Remove
                    </button>
                  </div>
                )}

                <div className="space-y-1.5 text-sm">
                  <div className="flex justify-between text-gray-600">
                    <span>Subtotal</span>
                    <span className="font-mono-num">{formatCurrency(totals.subtotal)}</span>
                  </div>
                  {totals.discountAmount > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>Discount</span>
                      <span className="font-mono-num">-{formatCurrency(totals.discountAmount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-semibold text-gray-900 pt-1 border-t border-gray-200">
                    <span>Estimated Total</span>
                    <span className="font-mono-num">{formatCurrency(totals.total)}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setCartOpen(false);
                    navigate('/checkout');
                  }}
                  className="w-full py-3 px-4 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700 transition-colors flex items-center justify-center gap-2"
                >
                  <span>Proceed to Checkout</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Predictive Search Overlay */}
      {isSearchOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-16 px-4">
          <div
            className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
            onClick={() => setSearchOpen(false)}
          />
          <div
            role="dialog"
            aria-label="Search Thingly products"
            className="relative z-10 w-full max-w-2xl bg-white rounded-xl shadow-2xl border border-gray-200 overflow-hidden"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSearchOpen(false);
                navigate(`/shop?q=${encodeURIComponent(searchQuery.trim())}`);
              }}
              className="flex items-center gap-3 px-4 py-3.5 border-b border-gray-200"
            >
              <Search className="w-5 h-5 text-gray-400 shrink-0" />
              <input
                autoFocus
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search galaxy lamps, levitating planters, kinetic toys..."
                aria-label="Search products"
                className="flex-1 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label="Close search"
                className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
              >
                <X className="w-4 h-4" />
              </button>
            </form>

            <div className="p-4 max-h-[60vh] overflow-y-auto">
              <p className="text-xs font-medium text-gray-500 mb-3">
                {searchQuery.trim() ? 'Matching products' : 'Popular objects'}
              </p>
              {searchMatches.length === 0 ? (
                <p className="text-sm text-gray-600 py-8 text-center">
                  No objects matched &ldquo;{searchQuery}&rdquo;. Try &ldquo;lamp&rdquo; or &ldquo;brass&rdquo;.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {searchMatches.map((p) => {
                    const cat = categories.find((c) => c.id === p.categoryId);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setSearchOpen(false);
                          navigate(`/product/${p.slug}`);
                        }}
                        className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-gray-50 border border-transparent hover:border-gray-200 text-left transition-colors"
                      >
                        <div className="w-14 h-14 rounded-md bg-gray-100 overflow-hidden shrink-0">
                          <ProductVisual src={p.images[0]} alt={p.title} className="w-full h-full" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold text-gray-900 truncate">{p.title}</div>
                          <div className="text-xs text-gray-500 flex items-center gap-1.5 mt-0.5">
                            <span>{cat?.name}</span>
                            <span>·</span>
                            <span className="font-mono-num text-gray-900 font-medium">
                              {formatCurrency(p.basePrice)}
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Auth Modal */}
      {isAuthModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
            onClick={() => setAuthModalOpen(false)}
          />
          <div
            role="dialog"
            aria-label="Sign in to Thingly"
            className="relative z-10 w-full max-w-md bg-white rounded-xl shadow-2xl border border-gray-200 p-6"
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-xl font-bold text-gray-900">
                {authTab === 'signin' ? 'Sign in to Thingly' : 'Create an account'}
              </h2>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                aria-label="Close sign in dialog"
                className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 bg-gray-100 rounded-lg mb-5">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('signin');
                  setAuthError(null);
                }}
                className={`py-2 text-xs font-semibold rounded-md transition-colors ${
                  authTab === 'signin' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('register');
                  setAuthError(null);
                }}
                className={`py-2 text-xs font-semibold rounded-md transition-colors ${
                  authTab === 'register' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600'
                }`}
              >
                Create Account
              </button>
            </div>

            <GoogleSignIn busy={authSubmitting} setBusy={setAuthSubmitting} setError={setAuthError} />
            <form onSubmit={handleAuthSubmit} className="space-y-3.5">
              {authTab === 'register' && (
                <div>
                  <label htmlFor="auth-name" className="block text-xs font-medium text-gray-700 mb-1">
                    Full Name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Nadia Rahman"
                    className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
                  />
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium text-gray-700 mb-1">
                  Email Address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
                />
              </div>

              <div>
                <label htmlFor="auth-password" className="block text-xs font-medium text-gray-700 mb-1">
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
                />
              </div>

              {authTab === 'signin' && (
                <button
                  type="button"
                  onClick={() => void handlePasswordReset()}
                  disabled={authSubmitting || !email.trim()}
                  className="text-xs font-semibold text-[#4F46E5] hover:underline disabled:opacity-50"
                >
                  Forgot password? Send a reset link
                </button>
              )}

              {authError && <p className="text-xs text-red-600">{authError}</p>}

              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full py-2.5 px-4 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50"
              >
                {authSubmitting
                  ? 'Please wait...'
                  : authTab === 'signin'
                    ? 'Sign In'
                    : 'Create Account'}
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
