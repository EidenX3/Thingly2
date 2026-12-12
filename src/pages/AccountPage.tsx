import { useCallback, useEffect, useState } from 'react';
import { Heart, LogOut, MapPin, Package, Plus, RefreshCw, Trash2, User } from 'lucide-react';
import { useStore } from '../context/StoreContext.tsx';
import { ProductCard } from '../components/ProductCard.tsx';
import { formatCurrency } from '../lib/catalog-utils.ts';
import {
  loadUserOrdersFromFirestore,
  saveAddressToFirestore,
  updateFirebaseUserDisplayName,
} from '../lib/firebase.ts';
import type { Address, FulfillmentStatus, Order } from '../lib/types.ts';

const TIMELINE: FulfillmentStatus[] = ['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED'];

export function AccountPage() {
  const {
    route,
    user,
    authToken,
    authProvider,
    setAuthModalOpen,
    logout,
    updateLocalUser,
    products,
    wishlist,
    navigate,
    toast,
  } = useStore();

  const tabFromRoute = (): 'orders' | 'addresses' | 'wishlist' | 'profile' => {
    const param = new URLSearchParams(route.split('?')[1] || '').get('tab');
    if (param === 'profile' || param === 'addresses' || param === 'wishlist' || param === 'orders') {
      return param;
    }
    return 'orders';
  };

  const [tab, setTab] = useState<'orders' | 'addresses' | 'wishlist' | 'profile'>(tabFromRoute);
  const [orders, setOrders] = useState<Order[]>([]);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setTab(tabFromRoute());
  }, [route]);

  // Add address form
  const [label, setLabel] = useState('Home');
  const [fullName, setFullName] = useState(user?.displayName || '');
  const [phone, setPhone] = useState('');
  const [line1, setLine1] = useState('');
  const [city, setCity] = useState('');
  const [stateRegion, setStateRegion] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [country, setCountry] = useState('United States');

  // Profile form
  const [displayName, setDisplayName] = useState(user?.displayName || '');

  const loadAccountData = useCallback(async () => {
    if (!user) {
      setOrders([]);
      setAddresses([]);
      return;
    }
    setLoading(true);
    try {
      const mergedByOrderKey = new Map<string, Order>();

      if (authProvider === 'firebase') {
        try {
          const fbOrders = await loadUserOrdersFromFirestore(user.uid);
          for (const ord of fbOrders) {
            mergedByOrderKey.set(ord.orderNumber || ord.id, ord);
          }
        } catch {
          // Non-fatal if Firestore cache is unavailable; backend orders take precedence
        }
      }

      if (authToken) {
        const [ordRes, addrRes] = await Promise.all([
          fetch('/api/account/orders', {
            headers: { Authorization: `Bearer ${authToken}` },
          }),
          fetch('/api/account/addresses', {
            headers: { Authorization: `Bearer ${authToken}` },
          }),
        ]);
        if (ordRes.ok) {
          const ordJson = await ordRes.json();
          for (const ord of (ordJson.orders || []) as Order[]) {
            mergedByOrderKey.set(ord.orderNumber || ord.id, ord);
          }
        }
        if (addrRes.ok) {
          const addrJson = await addrRes.json();
          setAddresses(addrJson.addresses || []);
        }
      }

      const sortedOrders = Array.from(mergedByOrderKey.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
      setOrders(sortedOrders);
    } catch (err) {
      console.error('Failed loading account data:', err);
    } finally {
      setLoading(false);
    }
  }, [authProvider, authToken, user]);

  useEffect(() => {
    if (!user) {
      setOrders([]);
      setAddresses([]);
      return;
    }
    setDisplayName(user.displayName);
    setFullName(user.displayName);
    void loadAccountData();
  }, [loadAccountData, user]);

  useEffect(() => {
    if (!user || tab !== 'orders') return;
    void loadAccountData();
    const onFocus = () => void loadAccountData();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [loadAccountData, tab, user]);

  if (!user) {
    return (
      <main className="max-w-xl mx-auto px-4 sm:px-6 py-20 text-center">
        <User className="w-10 h-10 text-gray-400 mx-auto mb-3" />
        <h1 className="font-display text-2xl font-bold text-gray-900">Your Thingly Account</h1>
        <p className="text-sm text-gray-600 mt-2 mb-6">
          Sign in to track active orders, manage saved shipping addresses, and access your wishlist.
        </p>
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="px-6 py-3 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700"
        >
          Sign In / Create Account
        </button>
      </main>
    );
  }

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authProvider === 'local' && authToken) {
      const res = await fetch('/api/account/addresses', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          label,
          fullName,
          phone,
          line1,
          city,
          state: stateRegion,
          postalCode,
          country,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || 'Could not save address.', 'error');
        return;
      }
      setAddresses(data.addresses);
    } else if (authProvider === 'firebase') {
      const addr: Address = {
        id: `addr-${Date.now()}`,
        label,
        fullName,
        phone,
        line1,
        city,
        state: stateRegion,
        postalCode,
        country,
        isDefault: addresses.length === 0,
        createdAt: new Date().toISOString(),
      };
      await saveAddressToFirestore(user.uid, addr);
      setAddresses((prev) => [...prev, addr]);
    }
    setLine1('');
    setCity('');
    setStateRegion('');
    setPostalCode('');
    toast('Address saved.');
  };

  const handleDeleteAddress = async (id: string) => {
    if (authProvider === 'local' && authToken) {
      const res = await fetch(`/api/account/addresses/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setAddresses(data.addresses);
      }
    } else {
      setAddresses((prev) => prev.filter((a) => a.id !== id));
    }
    toast('Address removed.');
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = displayName.trim();
    if (trimmed.length < 2) {
      toast('Display name must be at least 2 characters.', 'error');
      return;
    }
    if (authProvider === 'local' && authToken) {
      const res = await fetch('/api/account/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ displayName: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || 'Could not update profile.', 'error');
        return;
      }
      updateLocalUser(data.user);
      toast('Customer profile updated.');
    } else if (authProvider === 'firebase' && user) {
      try {
        await updateFirebaseUserDisplayName(user.uid, trimmed);
        if (authToken) {
          await fetch('/api/account/profile', {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${authToken}`,
            },
            body: JSON.stringify({ displayName: trimmed }),
          });
        }
        updateLocalUser({ ...user, displayName: trimmed, updatedAt: new Date().toISOString() });
        toast('Customer profile updated.');
      } catch {
        toast('Could not update profile.', 'error');
      }
    } else if (user) {
      updateLocalUser({ ...user, displayName: trimmed, updatedAt: new Date().toISOString() });
      toast('Customer profile updated.');
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  const wishlistedProducts = products.filter((p) => wishlist.includes(p.id));

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 pb-24">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-gray-200">
        <div>
          <h1 className="font-display text-3xl font-bold text-gray-900">
            Welcome, {user.displayName}
          </h1>
          <p className="text-sm text-gray-600 mt-0.5">{user.email}</p>
        </div>
        <div className="flex items-center gap-3">
          {user.role === 'ADMIN' && (
            <button
              type="button"
              onClick={() => navigate('/admin')}
              className="px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700"
            >
              Admin Panel
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-300 bg-white text-sm font-medium text-gray-800 hover:bg-gray-50"
          >
            <LogOut className="w-4 h-4" />
            <span>Log Out</span>
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto py-4 border-b border-gray-200">
        {[
          { id: 'orders' as const, label: 'Order History', icon: Package },
          { id: 'addresses' as const, label: 'Saved Addresses', icon: MapPin },
          { id: 'wishlist' as const, label: `Wishlist (${wishlistedProducts.length})`, icon: Heart },
          { id: 'profile' as const, label: 'Customer Profile', icon: User },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                navigate(`/account?tab=${item.id}`);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-gray-900 text-white'
                  : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      <div className="pt-8">
        {tab === 'orders' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-xs text-gray-500">
                Showing {orders.length} {orders.length === 1 ? 'order' : 'orders'}
              </p>
              <button
                type="button"
                onClick={() => void loadAccountData()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-medium text-gray-700 hover:bg-gray-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh Status</span>
              </button>
            </div>
            {loading && orders.length === 0 ? (
              <div className="h-40 bg-white border border-gray-200 rounded-xl animate-pulse" />
            ) : orders.length === 0 ? (
              <div className="bg-white border border-gray-200 rounded-xl p-10 text-center">
                <p className="text-sm font-medium text-gray-900">No orders placed yet</p>
                <button
                  type="button"
                  onClick={() => navigate('/shop')}
                  className="mt-4 px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-sm font-medium"
                >
                  Start Shopping
                </button>
              </div>
            ) : (
              orders.map((ord) => {
                const stepIdx = Math.max(0, TIMELINE.indexOf(ord.fulfillmentStatus));
                return (
                  <div
                    key={ord.id}
                    className="bg-white border border-gray-200 rounded-xl p-6 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <span className="font-mono-num text-sm font-bold text-gray-900">
                          {ord.orderNumber}
                        </span>
                        <span className="mx-2 text-gray-300">·</span>
                        <span className="text-xs text-gray-500">
                          {new Date(ord.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                      <div className="flex items-center gap-4 text-sm">
                        <span className="font-mono-num font-bold text-gray-900">
                          {formatCurrency(ord.total)}
                        </span>
                        <span className="text-xs font-medium text-gray-500">
                          {ord.paymentStatus}
                        </span>
                        <span
                          className={`text-xs font-semibold ${
                            ord.fulfillmentStatus === 'CANCELLED'
                              ? 'text-red-600'
                              : ord.fulfillmentStatus === 'DELIVERED'
                                ? 'text-emerald-700'
                                : 'text-[#4F46E5]'
                          }`}
                        >
                          {ord.fulfillmentStatus}
                        </span>
                      </div>
                    </div>

                    {ord.fulfillmentStatus === 'CANCELLED' ? (
                      <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2">
                        This order has been cancelled.
                        {ord.refundedAmount > 0 && (
                          <span className="ml-1">
                            Refunded: {formatCurrency(ord.refundedAmount)}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="grid grid-cols-4 gap-2 pt-1">
                        {TIMELINE.map((st, idx) => (
                          <div key={st}>
                            <div
                              className={`h-1.5 rounded-full ${
                                idx <= stepIdx ? 'bg-[#4F46E5]' : 'bg-gray-200'
                              }`}
                            />
                            <span
                              className={`text-[11px] font-medium block mt-1 ${
                                idx <= stepIdx ? 'text-gray-900' : 'text-gray-400'
                              }`}
                            >
                              {st}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {ord.trackingNumber && (
                      <div className="text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded-lg px-3.5 py-2 flex items-center justify-between">
                        <span>
                          Carrier: <strong>{ord.trackingCarrier || 'Courier'}</strong>
                        </span>
                        <span className="font-mono-num font-medium text-gray-900">
                          Tracking #{ord.trackingNumber}
                        </span>
                      </div>
                    )}

                    <div className="text-xs text-gray-600 space-y-1 pt-2 border-t border-gray-100">
                      {ord.items.map((item) => (
                        <div key={`${item.productId}-${item.sku}`} className="flex justify-between">
                          <span>
                            {item.title} × {item.quantity}
                          </span>
                          <span className="font-mono-num">{formatCurrency(item.price * item.quantity)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {tab === 'addresses' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-7 space-y-4">
              {addresses.length === 0 ? (
                <div className="bg-white border border-gray-200 rounded-xl p-8 text-center text-sm text-gray-600">
                  No saved shipping addresses yet.
                </div>
              ) : (
                addresses.map((addr) => (
                  <div
                    key={addr.id}
                    className="bg-white border border-gray-200 rounded-xl p-5 flex items-start justify-between gap-4"
                  >
                    <div className="text-sm">
                      <div className="font-semibold text-gray-900">
                        {addr.label}{' '}
                        {addr.isDefault && (
                          <span className="text-xs text-[#4F46E5] font-medium ml-2">Default</span>
                        )}
                      </div>
                      <p className="text-gray-600 mt-1">
                        {addr.fullName} · {addr.phone}
                        <br />
                        {addr.line1}
                        {addr.line2 ? `, ${addr.line2}` : ''}
                        <br />
                        {addr.city}, {addr.state} {addr.postalCode}, {addr.country}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteAddress(addr.id)}
                      aria-label={`Delete address ${addr.label}`}
                      className="p-2 text-gray-400 hover:text-red-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={handleAddAddress}
              className="lg:col-span-5 bg-white border border-gray-200 rounded-xl p-6 space-y-3"
            >
              <h2 className="font-display text-base font-semibold text-gray-900 flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#4F46E5]" />
                <span>Add Shipping Address</span>
              </h2>
              <input
                type="text"
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Label (Home, Studio)"
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
              />
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Recipient Name"
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
              />
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Phone"
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
              />
              <input
                type="text"
                required
                value={line1}
                onChange={(e) => setLine1(e.target.value)}
                placeholder="Street Address"
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="City"
                  className="px-3 py-2 text-sm border border-gray-300 rounded-lg"
                />
                <input
                  type="text"
                  required
                  value={stateRegion}
                  onChange={(e) => setStateRegion(e.target.value)}
                  placeholder="State"
                  className="px-3 py-2 text-sm border border-gray-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                  placeholder="Postal Code"
                  className="px-3 py-2 text-sm border border-gray-300 rounded-lg"
                />
                <input
                  type="text"
                  required
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  placeholder="Country"
                  className="px-3 py-2 text-sm border border-gray-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700"
              >
                Save Address
              </button>
            </form>
          </div>
        )}

        {tab === 'wishlist' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {wishlistedProducts.length === 0 ? (
              <div className="sm:col-span-2 lg:col-span-3 bg-white border border-gray-200 rounded-xl p-10 text-center text-sm text-gray-600">
                Your wishlist is empty.
              </div>
            ) : (
              wishlistedProducts.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))
            )}
          </div>
        )}

        {tab === 'profile' && (
          <div className="max-w-xl bg-white border border-gray-200 rounded-xl p-6 space-y-6">
            <div className="flex items-center justify-between gap-4 pb-4 border-b border-gray-100">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-full bg-indigo-50 text-[#4F46E5] font-display font-bold text-lg flex items-center justify-center">
                  {user.displayName.charAt(0).toUpperCase()}
                </div>
                <div>
                  <h2 className="font-display text-lg font-semibold text-gray-900">
                    Customer Profile
                  </h2>
                  <p className="text-xs text-gray-500">
                    {user.role === 'ADMIN' ? 'Administrator Account' : 'Customer Account'} · Member since{' '}
                    {new Date(user.createdAt).toLocaleDateString()}
                  </p>
                </div>
              </div>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div>
                <label htmlFor="prof-name" className="block text-xs font-medium text-gray-700 mb-1">
                  Display Name
                </label>
                <input
                  id="prof-name"
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="prof-email" className="block text-xs font-medium text-gray-700 mb-1">
                  Email Address
                </label>
                <input
                  id="prof-email"
                  type="email"
                  disabled
                  value={user.email}
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-200 bg-gray-50 text-gray-500 rounded-lg"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700"
                >
                  Save Profile
                </button>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-red-200 text-sm font-medium text-red-600 hover:bg-red-50"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Log Out</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </main>
  );
}
