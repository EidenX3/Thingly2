import { useCallback, useEffect, useState } from 'react';
import {
  ImagePlus,
  LogOut,
  MapPin,
  Package,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext.tsx';
import { FIXED_CHECKOUT_COUNTRY, formatCurrency } from '../lib/catalog-utils.ts';
import { readReviewMediaFiles } from '../lib/image-upload.ts';
import type { Address, FulfillmentStatus, Order, ReviewMediaItem } from '../lib/types.ts';

const TIMELINE: FulfillmentStatus[] = ['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED'];

export function AccountPage() {
  const {
    route,
    user,
    authToken,
    reviews,
    refreshStorefront,
    setAuthModalOpen,
    logout,
    updateLocalUser,
    navigate,
    toast,
  } = useStore();

  const tabFromRoute = (): 'orders' | 'addresses' | 'profile' => {
    const param = new URLSearchParams(route.split('?')[1] || '').get('tab');
    if (param === 'profile' || param === 'addresses' || param === 'orders') {
      return param;
    }
    return 'orders';
  };

  const [tab, setTab] = useState<'orders' | 'addresses' | 'profile'>(tabFromRoute);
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

  // Profile form
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [profilePhone, setProfilePhone] = useState(user?.phone || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  // Delivered-item review composer
  const [reviewTarget, setReviewTarget] = useState<{
    productId: string;
    title: string;
  } | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewMedia, setReviewMedia] = useState<ReviewMediaItem[]>([]);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [submittingReview, setSubmittingReview] = useState(false);

  const loadAccountData = useCallback(async () => {
    if (!user || !authToken) {
      setOrders([]);
      setAddresses([]);
      return;
    }
    setLoading(true);
    try {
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
        setOrders((ordJson.orders || []) as Order[]);
      }
      if (addrRes.ok) {
        const addrJson = await addrRes.json();
        setAddresses((addrJson.addresses || []) as Address[]);
      }
    } catch (err) {
      console.error('Failed loading account data:', err);
    } finally {
      setLoading(false);
    }
  }, [authToken, user]);

  useEffect(() => {
    if (!user) {
      setOrders([]);
      setAddresses([]);
      return;
    }
    setDisplayName(user.displayName);
    setProfilePhone(user.phone || '');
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
          Sign in to track active orders, manage saved shipping addresses, and update your profile.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="px-6 py-3 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700"
          >
            Sign In / Create Account
          </button>
          <button
            type="button"
            onClick={() => navigate('/track-order')}
            className="px-6 py-3 rounded-lg border border-gray-300 text-gray-800 text-sm font-semibold hover:bg-gray-50"
          >
            Track Order (Phone & OTP)
          </button>
        </div>
      </main>
    );
  }

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authToken) {
      toast('Please sign in again to save addresses.', 'error');
      return;
    }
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
        country: FIXED_CHECKOUT_COUNTRY,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast(data.error || 'Could not save address.', 'error');
      return;
    }
    setAddresses(data.addresses);
    setLine1('');
    setCity('');
    setStateRegion('');
    setPostalCode('');
    toast('Address saved.');
  };

  const handleDeleteAddress = async (id: string) => {
    if (!authToken) return;
    const res = await fetch(`/api/account/addresses/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (res.ok) {
      const data = await res.json();
      setAddresses(data.addresses);
      toast('Address removed.');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = displayName.trim();
    if (trimmed.length < 2) {
      toast('Display name must be at least 2 characters.', 'error');
      return;
    }
    if (!authToken) {
      toast('Please sign in again.', 'error');
      return;
    }
    try {
      const res = await fetch('/api/account/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ displayName: trimmed, phone: profilePhone }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || 'Could not update profile.', 'error');
        return;
      }
      updateLocalUser(data.user);
      toast('Customer profile updated.');
    } catch {
      toast('Could not update profile.', 'error');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      toast('New password must be at least 6 characters.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast('New password confirmation does not match.', 'error');
      return;
    }
    if (!authToken) {
      toast('Please sign in again.', 'error');
      return;
    }
    setSavingPassword(true);
    try {
      const res = await fetch('/api/account/password', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(data.error || 'Could not update password.', 'error');
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast('Password updated.');
    } catch {
      toast('Could not update password.', 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  const openOrderReview = (productId: string, title: string) => {
    setReviewTarget({ productId, title });
    setReviewRating(5);
    setReviewComment('');
    setReviewMedia([]);
  };

  const handleOrderReviewMedia = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploadingMedia(true);
    try {
      const remaining = Math.max(0, 4 - reviewMedia.length);
      if (remaining === 0) {
        toast('Maximum 4 photos or videos per review.', 'error');
        return;
      }
      const encoded = await readReviewMediaFiles(files, remaining, authToken);
      if (encoded.length === 0) {
        toast('Please choose valid PNG, JPG, WebP pictures or MP4/WebM videos.', 'error');
        return;
      }
      setReviewMedia((prev) => [...prev, ...encoded].slice(0, 4));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not process selected media.', 'error');
    } finally {
      setUploadingMedia(false);
      e.target.value = '';
    }
  };

  const handleSubmitOrderReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget || !user) return;
    setSubmittingReview(true);
    try {
      const headers: HeadersInit = { 'Content-Type': 'application/json' };
      if (authToken) headers['Authorization'] = `Bearer ${authToken}`;
      const res = await fetch('/api/reviews', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          productId: reviewTarget.productId,
          authorName: user.displayName || 'Verified Buyer',
          rating: reviewRating,
          comment: reviewComment,
          media: reviewMedia,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || 'Could not submit review.', 'error');
        return;
      }
      await refreshStorefront();
      toast('Review published.');
      setReviewTarget(null);
      setReviewComment('');
      setReviewMedia([]);
    } catch {
      toast('Could not submit review.', 'error');
    } finally {
      setSubmittingReview(false);
    }
  };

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

                    <div className="text-xs text-gray-600 space-y-2 pt-2 border-t border-gray-100">
                      {ord.items.map((item) => {
                        const alreadyReviewed = reviews.some(
                          (r) => r.productId === item.productId && r.userId === user.uid,
                        );
                        return (
                          <div
                            key={`${item.productId}-${item.sku}`}
                            className="flex flex-wrap items-center justify-between gap-2"
                          >
                            <span>
                              {item.title} × {item.quantity}
                            </span>
                            <div className="flex items-center gap-3">
                              {ord.fulfillmentStatus === 'DELIVERED' && (
                                alreadyReviewed ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-medium">
                                    <Star className="w-3 h-3 fill-emerald-600 text-emerald-600" />
                                    Reviewed
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => openOrderReview(item.productId, item.title)}
                                    className="px-2.5 py-1 rounded-md border border-indigo-200 bg-indigo-50 text-[#4F46E5] font-semibold hover:bg-indigo-100 transition-colors"
                                  >
                                    Write Review
                                  </button>
                                )
                              )}
                              <span className="font-mono-num">
                                {formatCurrency(item.price * item.quantity)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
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
                  placeholder="Postal Code (1205)"
                  className="px-3 py-2 text-sm border border-gray-300 rounded-lg"
                />
                <input
                  type="text"
                  readOnly
                  value={FIXED_CHECKOUT_COUNTRY}
                  className="px-3 py-2 text-sm border border-gray-200 bg-gray-50 text-gray-700 rounded-lg cursor-not-allowed"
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
              <div>
                <label htmlFor="prof-phone" className="block text-xs font-medium text-gray-700 mb-1">
                  Phone Number (used for order tracking)
                </label>
                <input
                  id="prof-phone"
                  type="tel"
                  value={profilePhone}
                  onChange={(e) => setProfilePhone(e.target.value)}
                  placeholder="01711000148"
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg"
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

            <form onSubmit={handleChangePassword} className="space-y-4 pt-6 border-t border-gray-100">
              <h3 className="font-display text-base font-semibold text-gray-900">
                Change Password
              </h3>
              <div>
                <label htmlFor="prof-cur-pw" className="block text-xs font-medium text-gray-700 mb-1">
                  Current Password
                </label>
                <input
                  id="prof-cur-pw"
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="prof-new-pw" className="block text-xs font-medium text-gray-700 mb-1">
                    New Password
                  </label>
                  <input
                    id="prof-new-pw"
                    type="password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="prof-conf-pw" className="block text-xs font-medium text-gray-700 mb-1">
                    Confirm New Password
                  </label>
                  <input
                    id="prof-conf-pw"
                    type="password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-lg"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={savingPassword}
                className="px-5 py-2.5 rounded-lg bg-gray-900 text-white text-sm font-semibold hover:bg-gray-800 disabled:opacity-50"
              >
                {savingPassword ? 'Updating...' : 'Update Password'}
              </button>
            </form>
          </div>
        )}
      </div>

      {reviewTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="order-review-modal-title"
        >
          <div className="bg-white border border-gray-200 rounded-2xl max-w-md w-full p-6 shadow-xl relative">
            <button
              type="button"
              onClick={() => setReviewTarget(null)}
              aria-label="Close review dialog"
              className="absolute top-4 right-4 p-2 rounded-lg text-gray-400 hover:text-gray-700"
            >
              <X className="w-4 h-4" />
            </button>
            <h2
              id="order-review-modal-title"
              className="font-display text-lg font-bold text-gray-900 pr-8"
            >
              Review Delivered Product
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">{reviewTarget.title}</p>

            <form onSubmit={handleSubmitOrderReview} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                  Rating
                </label>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((starVal) => (
                    <button
                      key={starVal}
                      type="button"
                      onClick={() => setReviewRating(starVal)}
                      aria-label={`Rate ${starVal} stars`}
                      className="p-1.5 rounded-lg border border-gray-200 hover:border-amber-400"
                    >
                      <Star
                        className={`w-4 h-4 ${
                          starVal <= reviewRating
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-gray-300'
                        }`}
                      />
                    </button>
                  ))}
                  <span className="ml-2 text-xs font-mono-num text-gray-600">
                    {reviewRating}.0 / 5
                  </span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="order-review-comment"
                  className="block text-xs font-semibold text-gray-700 mb-1"
                >
                  Your Review
                </label>
                <textarea
                  id="order-review-comment"
                  required
                  rows={3}
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="Share how this item looks and performs in your space..."
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
                />
              </div>

              <div className="space-y-2">
                <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-gray-300 bg-gray-50 hover:bg-gray-100 text-xs font-medium text-gray-700 cursor-pointer">
                  <ImagePlus className="w-4 h-4 text-[#4F46E5]" />
                  <span>
                    {uploadingMedia
                      ? 'Processing media...'
                      : `Upload Photos or Videos (${reviewMedia.length}/4)`}
                  </span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
                    multiple
                    disabled={uploadingMedia || reviewMedia.length >= 4}
                    onChange={(e) => void handleOrderReviewMedia(e)}
                    className="sr-only"
                  />
                </label>
                {reviewMedia.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {reviewMedia.map((item, idx) => (
                      <div key={item.id || `order-rev-med-${idx}`} className="relative w-20 h-16">
                        {item.type === 'video' ? (
                          <video
                            src={item.url}
                            muted
                            playsInline
                            preload="metadata"
                            className="w-20 h-16 rounded-lg object-cover border border-gray-200 bg-black"
                          />
                        ) : (
                          <img
                            src={item.url}
                            alt={`Selected review photo ${idx + 1}`}
                            className="w-20 h-16 rounded-lg object-cover border border-gray-200"
                          />
                        )}
                        <button
                          type="button"
                          aria-label={`Remove upload ${idx + 1}`}
                          onClick={() =>
                            setReviewMedia((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-gray-900 text-white flex items-center justify-center shadow"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReviewTarget(null)}
                  className="px-4 py-2 rounded-lg border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingReview || uploadingMedia}
                  className="px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-50"
                >
                  {submittingReview ? 'Submitting...' : 'Submit Review'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
