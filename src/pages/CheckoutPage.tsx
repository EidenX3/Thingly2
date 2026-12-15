import { useEffect, useRef, useState } from 'react';
import type { Item } from 'firebase/analytics';
import { CheckCircle2, CreditCard, Lock, Smartphone, Truck, UserCheck, UserPlus } from 'lucide-react';
import { useStore } from '../context/StoreContext.tsx';
import { readMarketingAttribution, trackAnalyticsEvent } from '../lib/analytics.ts';
import { bangladeshDistricts } from '../lib/bangladesh-districts.ts';
import { ProductVisual } from '../components/ProductVisual.tsx';
import {
  BKASH_SEND_MONEY_NUMBER,
  FIXED_CHECKOUT_COUNTRY,
  calculateCartTotals,
  formatCurrency,
  getEffectiveUnitPrice,
  getVariantImageSource,
  normalizePhoneNumber,
  isValidBangladeshPhoneNumber,
  validateCheckoutInput,
} from '../lib/catalog-utils.ts';
import type { CartItem, Category, CheckoutPayload, PaymentMethod, Product } from '../lib/types.ts';

function buildCheckoutAnalyticsItems(
  cart: CartItem[],
  products: Product[],
  categories: Category[],
): Item[] {
  return cart.flatMap((cartItem) => {
    const product = products.find((item) => item.id === cartItem.productId);
    if (!product) return [];
    const variant = product.variants.find((item) => item.id === cartItem.variantId);
    const price = variant?.price ?? product.basePrice;
    return [{
      item_id: variant?.sku || product.sku,
      item_name: product.title,
      item_brand: 'Thingly',
      item_category: categories.find((item) => item.id === product.categoryId)?.name,
      item_variant: variant?.name,
      price,
      quantity: cartItem.quantity,
    }];
  });
}

export function CheckoutPage() {
  const {
    route,
    cart,
    products,
    categories,
    settings,
    appliedCoupon,
    user,
    authToken,
    loginWithEmail,
    registerWithEmail,
    clearCart,
    trackCartActivity,
    flushCartActivity,
    setLastOrder,
    navigate,
    refreshStorefront,
    toast,
  } = useStore();

  const [customerEmail, setCustomerEmail] = useState(user?.email || '');
  const [customerName, setCustomerName] = useState(user?.displayName || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [line1, setLine1] = useState('');
  const [line2, setLine2] = useState('');
  const [city, setCity] = useState('');
  const [stateRegion, setStateRegion] = useState('');
  const [district, setDistrict] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('ONLINE');
  const [bkashNumber, setBkashNumber] = useState('');
  const [bkashTransactionId, setBkashTransactionId] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `chk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  const checkoutEventKey = useRef<string | null>(null);

  // Registration check & inline auth state (preserves all cart items and checkout fields)
  const [regCheck, setRegCheck] = useState<{
    checkedEmail: string;
    checkedPhone: string;
    emailRegistered: boolean;
    phoneRegistered: boolean;
  } | null>(null);
  const [checkingReg, setCheckingReg] = useState(false);
  const [inlineAuthTab, setInlineAuthTab] = useState<'signup' | 'login' | 'guest'>('guest');
  const [inlinePassword, setInlinePassword] = useState('');
  const [inlineAuthBusy, setInlineAuthBusy] = useState(false);
  const [inlineAuthError, setInlineAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setCustomerEmail((prev) => prev || user.email);
      setCustomerName((prev) => prev || user.displayName);
      if (user.phone) setPhone((prev) => prev || user.phone || '');
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      setRegCheck(null);
      return;
    }
    const trimmedEmail = customerEmail.trim();
    const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail);
    const validPhone = normalizePhoneNumber(phone).length >= 6;
    if (!validEmail && !validPhone) {
      setRegCheck(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setCheckingReg(true);
      try {
        const res = await fetch('/api/auth/check-registration', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: validEmail ? trimmedEmail : '',
            phone: validPhone ? phone.trim() : '',
          }),
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          emailRegistered?: boolean;
          phoneRegistered?: boolean;
        };
        if (cancelled) return;
        const emailReg = Boolean(data.emailRegistered);
        const phoneReg = Boolean(data.phoneRegistered);
        setRegCheck({
          checkedEmail: trimmedEmail,
          checkedPhone: phone.trim(),
          emailRegistered: emailReg,
          phoneRegistered: phoneReg,
        });
        setInlineAuthTab((prev) => {
          if (prev !== 'guest') return prev;
          return emailReg || phoneReg ? 'login' : 'signup';
        });
      } catch {
        // Ignore transient background registration check failures
      } finally {
        if (!cancelled) setCheckingReg(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [customerEmail, phone, user]);

  const totals = calculateCartTotals(cart, products, settings, 'STANDARD', appliedCoupon);

  useEffect(() => {
    if (cart.length === 0 || !route.startsWith('/checkout')) return;
    if (checkoutEventKey.current !== idempotencyKey) {
      checkoutEventKey.current = idempotencyKey;
      trackCartActivity({ type: 'CHECKOUT_STARTED', eventKey: `checkout_${idempotencyKey}` });
    }
    trackAnalyticsEvent('begin_checkout', {
      currency: 'BDT',
      value: totals.subtotal - totals.discountAmount,
      coupon: appliedCoupon?.code,
      items: buildCheckoutAnalyticsItems(cart, products, categories),
    });
  }, [route, cart, products, categories, appliedCoupon?.code, totals.total, idempotencyKey, trackCartActivity]);

  useEffect(() => {
    if (cart.length === 0 || !route.startsWith('/checkout')) return;
    const timer = window.setTimeout(() => {
      const cleanEmail = customerEmail.trim();
      const cleanName = customerName.trim();
      const cleanPhone = isValidBangladeshPhoneNumber(phone) ? phone.trim() : undefined;
      trackCartActivity({
        type: 'CHECKOUT_DETAILS_UPDATED',
        eventKey: `details_${idempotencyKey}_${Date.now()}`,
        ...(cleanName.length >= 2 ? { customerName: cleanName } : {}),
        ...(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) ? { customerEmail: cleanEmail } : {}),
        ...(cleanPhone ? { customerPhone: cleanPhone } : {}),
      });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [cart.length, route, customerEmail, customerName, phone, idempotencyKey, trackCartActivity]);

  useEffect(() => {
    if (cart.length === 0 || !route.startsWith('/checkout')) return;
    if (![line1, city, stateRegion, postalCode].every((value) => value.trim().length > 0)) return;
    void trackCartActivity({ type: 'SHIPPING_INFO_ADDED', eventKey: `shipping_${idempotencyKey}` });
    void trackCartActivity({ type: 'PAYMENT_METHOD_SELECTED', eventKey: `payment_${idempotencyKey}_${paymentMethod}` });
  }, [cart.length, route, idempotencyKey, line1, city, stateRegion, postalCode, paymentMethod, trackCartActivity]);

  if (cart.length === 0) {
    return (
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-20 text-center">
        <h1 className="font-display text-2xl font-bold text-gray-900">Your bag is empty</h1>
        <p className="text-sm text-gray-600 mt-2 mb-6">
          Add an object from the collection before proceeding to checkout.
        </p>
        <button
          type="button"
          onClick={() => navigate('/shop')}
          className="px-6 py-3 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700"
        >
          Browse Objects
        </button>
      </main>
    );
  }

  const handleInlineSignup = async () => {
    setInlineAuthError(null);
    if (!customerName.trim() || customerName.trim().length < 2) {
      setInlineAuthError('Enter your Full Name in Contact Information first.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail.trim())) {
      setInlineAuthError('Enter a valid Email Address in Contact Information first.');
      return;
    }
    if (inlinePassword.length < 6) {
      setInlineAuthError('Password must be at least 6 characters.');
      return;
    }
    setInlineAuthBusy(true);
    try {
      await registerWithEmail(
        customerEmail.trim(),
        inlinePassword,
        customerName.trim(),
      );
      setInlinePassword('');
    } catch (err) {
      setInlineAuthError(err instanceof Error ? err.message : 'Account creation failed.');
    } finally {
      setInlineAuthBusy(false);
    }
  };

  const handleInlineLogin = async () => {
    setInlineAuthError(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail.trim())) {
      setInlineAuthError('Enter your registered email address above.');
      return;
    }
    if (!inlinePassword) {
      setInlineAuthError('Enter your account password.');
      return;
    }
    setInlineAuthBusy(true);
    try {
      await loginWithEmail(customerEmail.trim(), inlinePassword);
      setInlinePassword('');
    } catch (err) {
      setInlineAuthError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setInlineAuthBusy(false);
    }
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload: CheckoutPayload = {
      idempotencyKey,
      customerEmail,
      customerName,
      shippingAddress: {
        fullName: customerName,
        phone,
        line1,
        line2: line2 || undefined,
        city,
        state: stateRegion,
        ...(district ? { district } : {}),
        postalCode,
        country: FIXED_CHECKOUT_COUNTRY,
      },
      shippingMethod: 'STANDARD',
      paymentMethod,
      bkashNumber: paymentMethod === 'ONLINE' ? bkashNumber : undefined,
      bkashTransactionId: paymentMethod === 'ONLINE' ? bkashTransactionId : undefined,
      couponCode: appliedCoupon?.code,
      marketingAttribution: readMarketingAttribution(),
      items: cart,
    };

    const errors = validateCheckoutInput(payload);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      toast('Please fill in all required shipping and payment fields.', 'error');
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      await flushCartActivity();
      const headers: HeadersInit = { 'Content-Type': 'application/json' };
      if (authToken) headers['Authorization'] = `Bearer ${authToken}`;
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.fieldErrors) setFieldErrors(data.fieldErrors);
        toast(data.error || 'Checkout failed.', 'error');
        return;
      }

      trackAnalyticsEvent('purchase', {
        currency: 'BDT',
        value: totals.subtotal - totals.discountAmount,
        transaction_id: data.order.orderNumber,
        coupon: appliedCoupon?.code,
        shipping: totals.shippingAmount,
        tax: totals.taxAmount,
        items: buildCheckoutAnalyticsItems(cart, products, categories),
      });

      setIdempotencyKey(
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `chk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      );
      setLastOrder(data.order);
      clearCart();
      await refreshStorefront();
      if (paymentMethod === 'ONLINE') {
        toast(
          `Order ${data.order.orderNumber} submitted! It may take up to 1 hour to confirm your order.`,
          'info',
        );
      } else {
        toast(`Order ${data.order.orderNumber} confirmed.`);
      }
      navigate(`/order/${data.order.orderNumber}`);
    } catch {
      toast('Network error while completing checkout.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 pb-24">
      <div className="mb-8">
        <h1 className="font-display text-3xl font-bold text-gray-900">Checkout</h1>
        <p className="text-sm text-gray-600 mt-1">
          Standard delivery across Bangladesh with bKash Send Money or Cash on Delivery.
        </p>
      </div>

      <form onSubmit={handleCheckout} className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Form Sections */}
        <div className="lg:col-span-7 space-y-6">
          {/* 1. Contact Information */}
          <section className="bg-white border border-gray-200 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-gray-900">
              1. Contact Information
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="chk-name" className="block text-xs font-medium text-gray-700 mb-1">
                  Full Name *
                </label>
                <input
                  id="chk-name"
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Nadia Rahman"
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
                />
                {fieldErrors.customerName && (
                  <p className="text-xs text-red-600 mt-1">{fieldErrors.customerName}</p>
                )}
              </div>
              <div>
                <label htmlFor="chk-email" className="block text-xs font-medium text-gray-700 mb-1">
                  Email Address *
                </label>
                <input
                  id="chk-email"
                  type="email"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="nadia@example.com"
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
                />
                {fieldErrors.customerEmail && (
                  <p className="text-xs text-red-600 mt-1">{fieldErrors.customerEmail}</p>
                )}
              </div>
            </div>
          </section>

          {/* 2. Shipping Address (Bangladesh Fixed) */}
          <section className="bg-white border border-gray-200 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-gray-900">
              2. Shipping Address
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="chk-phone" className="block text-xs font-medium text-gray-700 mb-1">
                  Phone Number *
                </label>
                <input
                  id="chk-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="01712345678"
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg"
                />
                {fieldErrors.phone && (
                  <p className="text-xs text-red-600 mt-1">{fieldErrors.phone}</p>
                )}
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="chk-line1" className="block text-xs font-medium text-gray-700 mb-1">
                  Street Address *
                </label>
                <input
                  id="chk-line1"
                  type="text"
                  value={line1}
                  onChange={(e) => setLine1(e.target.value)}
                  placeholder="House 14, Road 6, Dhanmondi"
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg"
                />
                {fieldErrors.line1 && (
                  <p className="text-xs text-red-600 mt-1">{fieldErrors.line1}</p>
                )}
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="chk-line2" className="block text-xs font-medium text-gray-700 mb-1">
                  Apartment, floor, landmark (optional)
                </label>
                <input
                  id="chk-line2"
                  type="text"
                  value={line2}
                  onChange={(e) => setLine2(e.target.value)}
                  placeholder="Apt 4B"
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="chk-city" className="block text-xs font-medium text-gray-700 mb-1">
                  City *
                </label>
                <input
                  id="chk-city"
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Dhaka"
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg"
                />
                {fieldErrors.city && (
                  <p className="text-xs text-red-600 mt-1">{fieldErrors.city}</p>
                )}
              </div>

              <div>
                <label htmlFor="chk-state" className="block text-xs font-medium text-gray-700 mb-1">
                  Division / Area *
                </label>
                <input
                  id="chk-state"
                  type="text"
                  value={stateRegion}
                  onChange={(e) => setStateRegion(e.target.value)}
                  placeholder="Dhaka"
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg"
                />
                {fieldErrors.state && (
                  <p className="text-xs text-red-600 mt-1">{fieldErrors.state}</p>
                )}
              </div>
              <label className="grid gap-1 text-xs font-medium text-gray-700">District (optional)
                <select value={district} onChange={(event) => setDistrict(event.target.value)} className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg">
                  <option value="">Select district</option>
                  {Object.entries(bangladeshDistricts).map(([division, districts]) => <optgroup key={division} label={division}>{districts.map((name) => <option key={name}>{name}</option>)}</optgroup>)}
                </select>
              </label>

              <div>
                <label htmlFor="chk-zip" className="block text-xs font-medium text-gray-700 mb-1">
                  Postal Code *
                </label>
                <input
                  id="chk-zip"
                  type="text"
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                  placeholder="1205"
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg"
                />
                {fieldErrors.postalCode && (
                  <p className="text-xs text-red-600 mt-1">{fieldErrors.postalCode}</p>
                )}
              </div>

              <div>
                <label htmlFor="chk-country" className="block text-xs font-medium text-gray-700 mb-1">
                  Country *
                </label>
                <input
                  id="chk-country"
                  type="text"
                  value={FIXED_CHECKOUT_COUNTRY}
                  readOnly
                  aria-readonly="true"
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-200 bg-gray-50 text-gray-700 font-medium rounded-lg cursor-not-allowed"
                />
                <p className="text-[11px] text-gray-500 mt-1">Fixed to {FIXED_CHECKOUT_COUNTRY}</p>
              </div>
            </div>

            {/* Account Registration Check + Inline Signup / Login / Guest Option */}
            <div className="mt-2 pt-4 border-t border-gray-100">
              {user ? (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    Signed in as <strong>{user.displayName}</strong> ({user.email}). Your bag items
                    and shipping details are saved and ready for checkout.
                  </span>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-gray-900 flex items-center gap-2">
                      {regCheck?.emailRegistered || regCheck?.phoneRegistered ? (
                        <>
                          <UserCheck className="w-4 h-4 text-[#4F46E5]" />
                          <span>Account found for your contact details</span>
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-4 h-4 text-[#4F46E5]" />
                          <span>
                            {checkingReg
                              ? 'Checking if email & phone are registered...'
                              : regCheck
                                ? 'Email & phone are not registered yet'
                                : 'Account or Guest Checkout'}
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          setInlineAuthTab('signup');
                          setInlineAuthError(null);
                        }}
                        className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                          inlineAuthTab === 'signup'
                            ? 'bg-[#4F46E5] text-white'
                            : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-100'
                        }`}
                      >
                        Create Account
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setInlineAuthTab('login');
                          setInlineAuthError(null);
                        }}
                        className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                          inlineAuthTab === 'login'
                            ? 'bg-[#4F46E5] text-white'
                            : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-100'
                        }`}
                      >
                        Log In
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setInlineAuthTab('guest');
                          setInlineAuthError(null);
                        }}
                        className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                          inlineAuthTab === 'guest'
                            ? 'bg-gray-900 text-white'
                            : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-100'
                        }`}
                      >
                        Order Without Login
                      </button>
                    </div>
                  </div>

                  {regCheck && !regCheck.emailRegistered && !regCheck.phoneRegistered && (
                    <p className="text-xs text-gray-600">
                      Create an account or log in right here while keeping all {cart.length}{' '}
                      {cart.length === 1 ? 'item' : 'items'} in your bag and your entered address, or
                      proceed directly without an account.
                    </p>
                  )}

                  {regCheck && (regCheck.emailRegistered || regCheck.phoneRegistered) && (
                    <p className="text-xs text-gray-600">
                      {regCheck.emailRegistered ? 'This email is registered. ' : ''}
                      {regCheck.phoneRegistered ? 'This phone number is registered. ' : ''}
                      Log in below to keep your cart and checkout details linked, or order as guest.
                    </p>
                  )}

                  {inlineAuthTab !== 'guest' && (
                    <div className="bg-white border border-gray-200 rounded-lg p-3.5 space-y-3">
                      <div className="text-[11px] text-gray-600">
                        Using: <strong>{customerEmail || 'Enter email above'}</strong>
                        {phone ? ` · ${phone}` : ''} (cart & checkout details stay right here)
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="password"
                          aria-label={
                            inlineAuthTab === 'signup'
                              ? 'Create account password'
                              : 'Account password'
                          }
                          value={inlinePassword}
                          onChange={(e) => setInlinePassword(e.target.value)}
                          placeholder={
                            inlineAuthTab === 'signup'
                              ? 'Choose password (min 6 chars)'
                              : 'Enter your password'
                          }
                          className="flex-1 px-3 py-2 text-xs border border-gray-300 rounded-lg"
                        />
                        <button
                          type="button"
                          disabled={inlineAuthBusy}
                          onClick={() =>
                            void (inlineAuthTab === 'signup'
                              ? handleInlineSignup()
                              : handleInlineLogin())
                          }
                          className="px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-50 whitespace-nowrap"
                        >
                          {inlineAuthBusy
                            ? 'Please wait...'
                            : inlineAuthTab === 'signup'
                              ? 'Create Account & Keep Details'
                              : 'Log In & Keep Details'}
                        </button>
                      </div>
                      {inlineAuthError && (
                        <p className="text-xs text-red-600">{inlineAuthError}</p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* 3. Payment Method */}
          <section className="bg-white border border-gray-200 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-gray-900">
              3. Payment Method
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setPaymentMethod('ONLINE')}
                className={`p-4 rounded-xl border text-left transition-colors ${
                  paymentMethod === 'ONLINE'
                    ? 'border-[#4F46E5] bg-indigo-50/40'
                    : 'border-gray-200 hover:border-gray-300'
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-gray-900">
                  <CreditCard className="w-4 h-4 text-[#4F46E5]" />
                  <span>Online Payment (bKash)</span>
                </div>
                <p className="text-xs text-gray-500 mt-1">
                  Send Money via bKash & enter your Transaction ID in Order Summary
                </p>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod('COD')}
                className={`p-4 rounded-xl border text-left transition-colors ${
                  paymentMethod === 'COD'
                    ? 'border-[#4F46E5] bg-indigo-50/40'
                    : 'border-gray-200 hover:border-gray-300'
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-gray-900">
                  <Truck className="w-4 h-4 text-amber-600" />
                  <span>Cash on Delivery (COD)</span>
                </div>
                <p className="text-xs text-gray-500 mt-1">
                  Pay {formatCurrency(totals.total)} in cash upon doorstep delivery
                </p>
              </button>
            </div>

            {paymentMethod === 'COD' && (
              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                Cash on Delivery terms: Total due upon delivery is{' '}
                <strong className="font-mono-num">{formatCurrency(totals.total)}</strong>. Courier
                verifies recipient phone and postal code prior to dispatch.
              </div>
            )}
          </section>
        </div>

        {/* Right: Order Summary */}
        <aside className="lg:col-span-5 bg-white border border-gray-200 rounded-xl p-6 space-y-5 lg:sticky lg:top-24">
          <h2 className="font-display text-lg font-semibold text-gray-900">Order Summary</h2>

          <div className="divide-y divide-gray-100 max-h-80 overflow-y-auto">
            {cart.map((item) => {
              const product = products.find((p) => p.id === item.productId);
              if (!product) return null;
              const variant = product.variants.find((v) => v.id === item.variantId);
              const unitPrice = getEffectiveUnitPrice(product, item.variantId);
              return (
                <div key={`${item.productId}-${item.variantId || 'base'}`} className="py-3 flex gap-3">
                  <div className="w-16 h-16 rounded-lg bg-gray-100 overflow-hidden shrink-0">
                    <ProductVisual
                      src={getVariantImageSource(product, variant)}
                      alt={product.title}
                      className="w-full h-full"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-gray-900 truncate">
                      {product.title}
                    </div>
                    <div className="text-xs text-gray-500">
                      {variant ? `${variant.name} · ` : ''}Qty {item.quantity}
                    </div>
                  </div>
                  <div className="text-sm font-mono-num font-semibold text-gray-900">
                    {formatCurrency(unitPrice * item.quantity)}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="border-t border-gray-200 pt-4 space-y-2 text-sm">
            <div className="flex justify-between text-gray-600">
              <span>Subtotal</span>
              <span className="font-mono-num">{formatCurrency(totals.subtotal)}</span>
            </div>
            {totals.discountAmount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Promo ({appliedCoupon?.code})</span>
                <span className="font-mono-num">-{formatCurrency(totals.discountAmount)}</span>
              </div>
            )}
            <div className="flex justify-between text-gray-600">
              <span>Shipping (Standard)</span>
              <span className="font-mono-num">
                {totals.shippingAmount === 0 ? 'FREE' : formatCurrency(totals.shippingAmount)}
              </span>
            </div>
            <div className="flex justify-between text-gray-600">
              <span>Estimated Tax ({Math.round(settings.taxRate * 100)}%)</span>
              <span className="font-mono-num">{formatCurrency(totals.taxAmount)}</span>
            </div>
            <div className="flex justify-between text-base font-bold text-gray-900 pt-2 border-t border-gray-200">
              <span>Total</span>
              <span className="font-mono-num">{formatCurrency(totals.total)}</span>
            </div>
          </div>

          {/* bKash Send Money Card pulled out below Total Order Value when Online Payment is selected */}
          {paymentMethod === 'ONLINE' && (
            <div className="p-4 rounded-xl bg-pink-50 border border-pink-200 space-y-3">
              <div className="flex items-start gap-2.5">
                <Smartphone className="w-4 h-4 text-pink-700 shrink-0 mt-0.5" />
                <div className="text-xs text-pink-950 space-y-1">
                  <p className="font-semibold">
                    Bkash Send money number:{' '}
                    <span className="font-mono-num font-bold select-all">
                      {BKASH_SEND_MONEY_NUMBER}
                    </span>
                  </p>
                  <p className="text-pink-900">
                    Send exactly <strong className="font-mono-num">{formatCurrency(totals.total)}</strong> via bKash Send Money, then enter the details below and click Payment Completed.
                  </p>
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                <div>
                  <label
                    htmlFor="chk-bkash-number"
                    className="block text-xs font-medium text-pink-950 mb-1"
                  >
                    bKash Number Used *
                  </label>
                  <input
                    id="chk-bkash-number"
                    type="tel"
                    value={bkashNumber}
                    onChange={(e) => setBkashNumber(e.target.value)}
                    placeholder="01XXXXXXXXX"
                    className="w-full px-3 py-2 text-sm bg-white border border-pink-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-pink-500"
                  />
                  {fieldErrors.bkashNumber && (
                    <p className="text-xs text-red-600 mt-1">{fieldErrors.bkashNumber}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="chk-bkash-trx"
                    className="block text-xs font-medium text-pink-950 mb-1"
                  >
                    Transaction ID (TrxID) *
                  </label>
                  <input
                    id="chk-bkash-trx"
                    type="text"
                    value={bkashTransactionId}
                    onChange={(e) => setBkashTransactionId(e.target.value)}
                    placeholder="BL84K92MPX"
                    className="w-full px-3 py-2 text-sm bg-white border border-pink-200 rounded-lg font-mono-num focus:outline-none focus:ring-2 focus:ring-pink-500"
                  />
                  {fieldErrors.bkashTransactionId && (
                    <p className="text-xs text-red-600 mt-1">{fieldErrors.bkashTransactionId}</p>
                  )}
                </div>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3.5 px-5 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
          >
            <Lock className="w-4 h-4" />
            <span>
              {submitting
                ? 'Processing Order...'
                : paymentMethod === 'ONLINE'
                  ? 'Payment Completed'
                  : `Place COD Order (${formatCurrency(totals.total)})`}
            </span>
          </button>
        </aside>
      </form>
    </main>
  );
}
