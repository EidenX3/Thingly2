import { useEffect, useState } from 'react';
import { Clock, Package, Truck } from 'lucide-react';
import { useStore } from '../context/StoreContext.tsx';
import { formatCurrency } from '../lib/catalog-utils.ts';
import type { FulfillmentStatus, Order } from '../lib/types.ts';

const TIMELINE_STEPS: FulfillmentStatus[] = ['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED'];

export function TrackOrderPage() {
  const { navigate, user, authToken, authReady, setAuthModalOpen } = useStore();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [orders, setOrders] = useState<Order[] | null>(null);

  useEffect(() => {
    let active = true;
    if (!authReady) return;
    if (!user || !authToken) {
      setOrders(null);
      setError(null);
      setLoading(false);
      return () => { active = false; };
    }

    setLoading(true);
    setError(null);
    fetch('/api/account/orders', {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Unable to load your orders.');
        if (active) setOrders((data.orders || []) as Order[]);
      })
      .catch((err: unknown) => {
        if (active) {
          setOrders(null);
          setError(err instanceof Error ? err.message : 'Unable to load your orders.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [authReady, authToken, user]);

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 pt-10 pb-24">
      <div className="mb-8">
        <h1 className="font-display text-3xl font-bold text-gray-900">Track Your Order</h1>
        <p className="text-sm text-gray-600 mt-1">
          {user
            ? 'Your orders are shown below.'
            : 'Sign in with the verified email used at checkout to view your orders.'}
        </p>
      </div>

      {!authReady ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-6 text-sm text-gray-600">Checking sign-in status…</div>
      ) : user ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-gray-900">Signed in as {user.email}</p>
            <p className="text-xs text-gray-600 mt-1">Loading order history securely from your account.</p>
          </div>
          <button type="button" onClick={() => navigate('/account')} className="text-xs font-semibold text-[#4F46E5] hover:underline">Open account</button>
        </div>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-100 bg-indigo-50 p-5">
            <div>
              <p className="text-sm font-semibold text-gray-900">Have an account?</p>
              <p className="mt-1 text-xs text-gray-600">Use your checkout email, including for guest purchases.</p>
            </div>
            <button type="button" onClick={() => setAuthModalOpen(true)} className="rounded-lg bg-[#4F46E5] px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700">Log in</button>
          </div>

        </>
      )}

      {loading && user && <p className="mt-5 text-sm text-gray-600">Loading your orders…</p>}
      {error && user && <div role="alert" className="mt-5 p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">{error}</div>}

      {orders && user && !loading && (
        <section className="mt-8 space-y-5" aria-label="Tracked orders">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-gray-900">
              Found {orders.length} {orders.length === 1 ? 'Order' : 'Orders'}
            </h2>
            <span className="text-xs text-gray-500 font-mono-num">{user.email}</span>
          </div>

          {orders.map((order) => {
            const currentIdx = Math.max(0, TIMELINE_STEPS.indexOf(order.fulfillmentStatus));
            const isOnlinePending =
              order.paymentMethod === 'ONLINE' &&
              (order.paymentStatus === 'PENDING' || order.paymentStatus === 'PENDING_VERIFICATION');
            return (
              <article
                key={order.id}
                className="bg-white border border-gray-200 rounded-2xl p-6 space-y-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <Package className="w-4 h-4 text-[#4F46E5]" />
                      <span className="font-mono-num text-base font-bold text-gray-900">
                        {order.orderNumber}
                      </span>
                    </div>
                    <p className="text-xs text-gray-500 mt-1">
                      Placed {new Date(order.createdAt).toLocaleString()} · {order.customerName}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="font-mono-num text-base font-bold text-gray-900">
                      {formatCurrency(order.total)}
                    </div>
                    <div className="text-xs text-gray-600 mt-0.5">
                      Payment: <span className="font-semibold">{order.paymentStatus}</span> ·{' '}
                      <span className="font-semibold text-[#4F46E5]">
                        {order.fulfillmentStatus}
                      </span>
                    </div>
                  </div>
                </div>

                {isOnlinePending && (
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
                    <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">
                        bKash verification in progress — it may take up to 1 hour to confirm your order.
                      </p>
                      {(order.bkashNumber || order.bkashTransactionId) && (
                        <p className="mt-1 font-mono-num text-[11px]">
                          bKash: {order.bkashNumber || '—'} · TrxID: {order.bkashTransactionId || '—'}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {order.fulfillmentStatus === 'CANCELLED' ? (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                    This order has been cancelled.
                  </div>
                ) : (
                  <div className="grid grid-cols-4 gap-2">
                    {TIMELINE_STEPS.map((step, idx) => {
                      const reached = idx <= currentIdx;
                      return (
                        <div key={step}>
                          <div
                            className={`h-1.5 rounded-full ${
                              reached ? 'bg-[#4F46E5]' : 'bg-gray-200'
                            }`}
                          />
                          <div
                            className={`text-[11px] font-semibold mt-1.5 ${
                              reached ? 'text-gray-900' : 'text-gray-400'
                            }`}
                          >
                            {step}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {order.trackingNumber && (
                  <div className="text-xs text-gray-700 bg-gray-50 border border-gray-200 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5">
                      <Truck className="w-3.5 h-3.5 text-[#4F46E5]" />
                      Carrier: <strong>{order.trackingCarrier || 'Courier'}</strong>
                    </span>
                    <span className="font-mono-num font-semibold text-gray-900">
                      Tracking #{order.trackingNumber}
                    </span>
                  </div>
                )}

                <div className="border-t border-gray-100 pt-3 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-gray-600">
                  <div>
                    <div className="font-semibold text-gray-900 mb-1">Shipping Destination</div>
                    <p>
                      {order.shippingAddress.line1}
                      {order.shippingAddress.line2 ? `, ${order.shippingAddress.line2}` : ''}
                      <br />
                      {[order.shippingAddress.city,order.shippingAddress.district].filter(Boolean).join(', ')}, {order.shippingAddress.state}{' '}
                      {order.shippingAddress.postalCode}, {order.shippingAddress.country}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <div className="font-semibold text-gray-900 mb-1">Items</div>
                    {order.items.map((item) => (
                      <div
                        key={`${item.productId}-${item.sku}`}
                        className="flex justify-between gap-2"
                      >
                        <span className="truncate">
                          {item.title} {item.variantName ? `(${item.variantName})` : ''} ×{' '}
                          {item.quantity}
                          {item.preorder && <span className="ml-2 font-semibold text-amber-700">Preorder</span>}
                        </span>
                        <span className="font-mono-num shrink-0 font-medium text-gray-900">
                          {formatCurrency(item.price * item.quantity)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </main>
  );
}
