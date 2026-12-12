import { useEffect, useState } from 'react';
import { CreditCard, Lock, Truck } from 'lucide-react';
import { useStore } from '../context/StoreContext.tsx';
import { ProductVisual } from '../components/ProductVisual.tsx';
import {
  calculateCartTotals,
  formatCurrency,
  getEffectiveUnitPrice,
  validateCheckoutInput,
} from '../lib/catalog-utils.ts';
import { saveOrderToFirestore } from '../lib/firebase.ts';
import type { CheckoutPayload, PaymentMethod, ShippingMethod } from '../lib/types.ts';

export function CheckoutPage() {
  const {
    cart,
    products,
    settings,
    appliedCoupon,
    user,
    authToken,
    authProvider,
    clearCart,
    setLastOrder,
    navigate,
    refreshStorefront,
    toast,
  } = useStore();

  const [customerEmail, setCustomerEmail] = useState(user?.email || '');
  const [customerName, setCustomerName] = useState(user?.displayName || '');
  const [phone, setPhone] = useState('');
  const [line1, setLine1] = useState('');
  const [line2, setLine2] = useState('');
  const [city, setCity] = useState('');
  const [stateRegion, setStateRegion] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [country, setCountry] = useState('United States');
  const [shippingMethod, setShippingMethod] = useState<ShippingMethod>('STANDARD');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('ONLINE');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (user) {
      setCustomerEmail((prev) => prev || user.email);
      setCustomerName((prev) => prev || user.displayName);
    }
  }, [user]);

  const totals = calculateCartTotals(cart, products, settings, shippingMethod, appliedCoupon);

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

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload: CheckoutPayload = {
      customerEmail,
      customerName,
      shippingAddress: {
        fullName: customerName,
        phone,
        line1,
        line2: line2 || undefined,
        city,
        state: stateRegion,
        postalCode,
        country,
      },
      shippingMethod,
      paymentMethod,
      couponCode: appliedCoupon?.code,
      items: cart,
    };

    const errors = validateCheckoutInput(payload);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      toast('Please fill in all required shipping fields.', 'error');
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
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

      if (authProvider === 'firebase' && user) {
        try {
          await saveOrderToFirestore({ ...data.order, userId: user.uid });
        } catch {
          // Order already recorded on backend
        }
      }

      setLastOrder(data.order);
      clearCart();
      await refreshStorefront();
      toast(`Order ${data.order.orderNumber} confirmed.`);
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
          Fast insured shipping and protected payment options.
        </p>
      </div>

      <form onSubmit={handleCheckout} className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Form Sections */}
        <div className="lg:col-span-7 space-y-6">
          {/* Contact Information */}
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
                  placeholder="Alex Mercer"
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
                  placeholder="alex@example.com"
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
                />
                {fieldErrors.customerEmail && (
                  <p className="text-xs text-red-600 mt-1">{fieldErrors.customerEmail}</p>
                )}
              </div>
            </div>
          </section>

          {/* Shipping Address */}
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
                  placeholder="555-0192"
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
                  placeholder="412 Elm Studio Way"
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg"
                />
                {fieldErrors.line1 && (
                  <p className="text-xs text-red-600 mt-1">{fieldErrors.line1}</p>
                )}
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="chk-line2" className="block text-xs font-medium text-gray-700 mb-1">
                  Apartment, suite, etc. (optional)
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
                  placeholder="Portland"
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg"
                />
                {fieldErrors.city && (
                  <p className="text-xs text-red-600 mt-1">{fieldErrors.city}</p>
                )}
              </div>

              <div>
                <label htmlFor="chk-state" className="block text-xs font-medium text-gray-700 mb-1">
                  State / Region *
                </label>
                <input
                  id="chk-state"
                  type="text"
                  value={stateRegion}
                  onChange={(e) => setStateRegion(e.target.value)}
                  placeholder="OR"
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg"
                />
                {fieldErrors.state && (
                  <p className="text-xs text-red-600 mt-1">{fieldErrors.state}</p>
                )}
              </div>

              <div>
                <label htmlFor="chk-zip" className="block text-xs font-medium text-gray-700 mb-1">
                  Postal Code *
                </label>
                <input
                  id="chk-zip"
                  type="text"
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                  placeholder="97205"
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
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg"
                />
              </div>
            </div>
          </section>

          {/* Shipping Method */}
          <section className="bg-white border border-gray-200 rounded-xl p-6 space-y-3">
            <h2 className="font-display text-lg font-semibold text-gray-900">
              3. Shipping Method
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setShippingMethod('STANDARD')}
                className={`p-4 rounded-xl border text-left transition-colors ${
                  shippingMethod === 'STANDARD'
                    ? 'border-[#4F46E5] bg-indigo-50/40'
                    : 'border-gray-200 hover:border-gray-300'
                }`}
              >
                <div className="flex items-center justify-between text-sm font-semibold text-gray-900">
                  <span>Standard Insured</span>
                  <span className="font-mono-num">
                    {totals.freeShippingRemaining === 0
                      ? 'FREE'
                      : formatCurrency(settings.shippingRate)}
                  </span>
                </div>
                <p className="text-xs text-gray-500 mt-1">3–5 business days with tracking</p>
              </button>

              <button
                type="button"
                onClick={() => setShippingMethod('EXPRESS')}
                className={`p-4 rounded-xl border text-left transition-colors ${
                  shippingMethod === 'EXPRESS'
                    ? 'border-[#4F46E5] bg-indigo-50/40'
                    : 'border-gray-200 hover:border-gray-300'
                }`}
              >
                <div className="flex items-center justify-between text-sm font-semibold text-gray-900">
                  <span>Express Air</span>
                  <span className="font-mono-num">
                    {formatCurrency(
                      totals.freeShippingRemaining === 0 ? 9.99 : settings.shippingRate + 10,
                    )}
                  </span>
                </div>
                <p className="text-xs text-gray-500 mt-1">1–2 business days priority handling</p>
              </button>
            </div>
          </section>

          {/* Payment Method */}
          <section className="bg-white border border-gray-200 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-gray-900">
              4. Payment Method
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
                  <span>Online Payment</span>
                </div>
                <p className="text-xs text-gray-500 mt-1">
                  Instant encrypted card or digital wallet payment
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
                  Pay {formatCurrency(totals.total)} in cash or tap at doorstep delivery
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
                    <ProductVisual src={product.images[0]} alt={product.title} className="w-full h-full" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-gray-900 truncate">{product.title}</div>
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
              <span>Shipping ({shippingMethod === 'EXPRESS' ? 'Express' : 'Standard'})</span>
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
                  ? `Pay ${formatCurrency(totals.total)} Online`
                  : `Place COD Order (${formatCurrency(totals.total)})`}
            </span>
          </button>
        </aside>
      </form>
    </main>
  );
}
