import { InvoiceButton } from '../components/InvoiceButton.tsx';
import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Package, Truck } from 'lucide-react';
import { useStore } from '../context/StoreContext.tsx';
import { formatCurrency } from '../lib/catalog-utils.ts';
import { fetchReadWithRetry } from '../lib/retry-read.ts';
import type { FulfillmentStatus, Order } from '../lib/types.ts';

interface OrderConfirmationPageProps {
  orderNumber: string;
}

const TIMELINE_STEPS: FulfillmentStatus[] = ['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED'];

export function OrderConfirmationPage({ orderNumber }: OrderConfirmationPageProps) {
  const { lastOrder, authToken, authReady, navigate } = useStore();
  const [lookup, setLookup] = useState<{ token: string; number: string; order?: Order; unavailable?: boolean }>();

  const matchedLastOrder =
    lastOrder && lastOrder.orderNumber.toUpperCase() === orderNumber.toUpperCase()
      ? lastOrder
      : null;

  useEffect(() => {
    if (!authToken) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ orderNumber });
    const key = { token: authToken, number: orderNumber };
    fetchReadWithRetry(`/api/orders/lookup?${params.toString()}`, {
      headers: { Authorization: `Bearer ${authToken}` },
      signal: controller.signal,
    })
      .then(async res => {
        const data = res.ok ? await res.json() : null;
        if (!controller.signal.aborted) setLookup({ ...key, order: data?.order, unavailable: res.status >= 500 });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLookup({ ...key, unavailable: true });
      });
    return () => controller.abort();
  }, [authToken, orderNumber]);

  const current = lookup?.token === authToken && lookup.number === orderNumber ? lookup : undefined;
  const order = current?.order ?? matchedLastOrder;

  if (!order && (!authReady || (authToken && !current))) {
    return <p role="status" className="px-4 py-20 text-center text-sm text-gray-600">Loading your order…</p>;
  }

  if (!order) {
    return (
      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-20 text-center">
        <Package className="w-10 h-10 text-gray-400 mx-auto mb-3" />
        <h1 className="font-display text-2xl font-bold text-gray-900">
          Order {orderNumber}
        </h1>
        <p className="text-sm text-gray-600 mt-2 mb-6">
          {current?.unavailable
            ? 'Order details are temporarily unavailable. Please try reloading this page.'
            : 'Sign in with the verified email used at checkout to view your order history.'}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <InvoiceButton orderNumber={orderNumber}/>
          <button
            type="button"
            onClick={() => navigate('/track-order')}
            className="px-5 py-2.5 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold"
          >
            Track Order
          </button>
          <button
            type="button"
            onClick={() => navigate('/account')}
            className="px-5 py-2.5 rounded-lg border border-gray-300 text-sm font-semibold text-gray-800"
          >
            Go to Account
          </button>
        </div>
      </main>
    );
  }

  const currentIdx = Math.max(0, TIMELINE_STEPS.indexOf(order.fulfillmentStatus));
  const paymentMethodLabel =
    order.paymentMethod === 'ONLINE' ? 'Online Payment (bKash)' : 'Cash on Delivery';

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 pt-10 pb-24">
      <div className="bg-white border border-gray-200 rounded-2xl p-6 sm:p-10 space-y-8">
        <div className="flex items-start gap-4">
          <CheckCircle2 className="w-9 h-9 text-emerald-600 shrink-0 mt-0.5" />
          <div>
            <p className="text-xs font-mono-num uppercase tracking-wider text-emerald-700 font-semibold">
              Order {order.orderNumber} Received
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-gray-900 mt-1">
              Thank you, {order.customerName}
            </h1>
            <p className="text-sm text-gray-600 mt-1">
              Checkout email: {order.customerEmail}. Payment status:{' '}
              <span className="font-semibold text-gray-900">{order.paymentStatus}</span> (
              {paymentMethodLabel}).
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <InvoiceButton orderNumber={order.orderNumber}/>
          {!authToken && <p className="text-xs text-gray-500">Download your invoice now, or sign in with your verified checkout email later.</p>}
        </div>
        {order.paymentMethod === 'ONLINE' &&
          (order.paymentStatus === 'PENDING' || order.paymentStatus === 'PENDING_VERIFICATION') && (
          <div
            role="status"
            className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-start gap-3"
          >
            <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-sm">
                Order Verification Notice: It may take up to 1 hour to confirm your order.
              </p>
              <p className="text-amber-900">
                We have received your bKash Send Money submission
                {order.bkashNumber ? ` from ${order.bkashNumber}` : ''}
                {order.bkashTransactionId ? ` (TrxID: ${order.bkashTransactionId})` : ''}.
              </p>
            </div>
          </div>
        )}

        {/* Status Timeline */}
        <div className="border-y border-gray-200 py-6">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-4">
            Fulfillment Timeline
          </h2>
          <div className="grid grid-cols-4 gap-2">
            {TIMELINE_STEPS.map((step, idx) => {
              const reached = idx <= currentIdx;
              return (
                <div key={step} className="space-y-2">
                  <div
                    className={`h-1.5 rounded-full ${
                      reached ? 'bg-[#4F46E5]' : 'bg-gray-200'
                    }`}
                  />
                  <div
                    className={`text-xs font-semibold ${
                      reached ? 'text-gray-900' : 'text-gray-400'
                    }`}
                  >
                    {step}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Receipt Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-sm">
          <div>
            <h3 className="font-semibold text-gray-900 mb-1.5">Shipping To</h3>
            <p className="text-gray-600">
              {order.shippingAddress.fullName} ({order.shippingAddress.phone})
              <br />
              {order.shippingAddress.line1}
              {order.shippingAddress.line2 ? `, ${order.shippingAddress.line2}` : ''}
              <br />
              {[order.shippingAddress.city,order.shippingAddress.district].filter(Boolean).join(', ')}, {order.shippingAddress.state}{' '}
              {order.shippingAddress.postalCode}
              <br />
              {order.shippingAddress.country}
            </p>
          </div>
          <div className="space-y-2">
            <h3 className="font-semibold text-gray-900 mb-1.5">Delivery & Payment</h3>
            <p className="text-gray-600 flex items-center gap-2">
              <Truck className="w-4 h-4 text-[#4F46E5]" />
              <span>Standard Shipping</span>
            </p>
            {order.paymentMethod === 'ONLINE' && (order.bkashNumber || order.bkashTransactionId) && (
              <p className="text-xs text-gray-600 font-mono-num">
                bKash Number: {order.bkashNumber || '—'}
                <br />
                TrxID: {order.bkashTransactionId || '—'}
              </p>
            )}
          </div>
        </div>

        <div className="border-t border-gray-200 pt-5 space-y-3">
          <h3 className="text-sm font-semibold text-gray-900">Items Ordered</h3>
          {order.items.map((item) => (
            <div key={`${item.productId}-${item.sku}`} className="flex justify-between text-sm">
              <span className="text-gray-700">
                {item.title} {item.variantName ? `(${item.variantName})` : ''} × {item.quantity}
                {item.preorder && <span className="ml-2 text-xs font-semibold text-amber-700">Preorder</span>}
              </span>
              <span className="font-mono-num font-medium text-gray-900">
                {formatCurrency(item.price * item.quantity)}
              </span>
            </div>
          ))}
          <div className="border-t border-gray-100 pt-3 space-y-1.5 text-sm">
            <div className="flex justify-between text-gray-600">
              <span>Subtotal</span>
              <span className="font-mono-num">{formatCurrency(order.subtotal)}</span>
            </div>
            {order.discountAmount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount</span>
                <span className="font-mono-num">-{formatCurrency(order.discountAmount)}</span>
              </div>
            )}
            <div className="flex justify-between text-gray-600">
              <span>Shipping</span>
              <span className="font-mono-num">
                {order.shippingAmount === 0 ? 'FREE' : formatCurrency(order.shippingAmount)}
              </span>
            </div>
            <div className="flex justify-between text-gray-600">
              <span>Tax</span>
              <span className="font-mono-num">{formatCurrency(order.taxAmount)}</span>
            </div>
            <div className="flex justify-between text-base font-bold text-gray-900 pt-2 border-t border-gray-200">
              <span>Total</span>
              <span className="font-mono-num">{formatCurrency(order.total)}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 pt-2">
          <button
            type="button"
            onClick={() => navigate('/shop')}
            className="px-5 py-2.5 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700"
          >
            Continue Shopping
          </button>
          <button
            type="button"
            onClick={() => navigate('/track-order')}
            className="px-5 py-2.5 rounded-lg border border-gray-300 text-sm font-semibold text-gray-800 hover:bg-gray-50"
          >
            Track Order
          </button>
        </div>
      </div>
    </main>
  );
}
