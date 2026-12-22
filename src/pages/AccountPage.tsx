import { InvoiceButton } from '../components/InvoiceButton.tsx';
import {useMyReviews} from '../lib/useMyReviews.ts';
import { ShippingLocation } from '../components/ShippingLocation.tsx';
import { useCallback, useEffect, useState } from 'react';
import {
  ImagePlus,
  LogOut,
  MapPin,
  MessageSquareText,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext.tsx';
import { FIXED_CHECKOUT_COUNTRY, formatCurrency, getReviewMediaItems } from '../lib/catalog-utils.ts';
import { readReviewMediaFiles } from '../lib/image-upload.ts';
import type { Address, FulfillmentStatus, Order, ReviewMediaItem } from '../lib/types.ts';

const TIMELINE: FulfillmentStatus[] = ['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED'];
type AccountTab = 'orders' | 'addresses' | 'profile' | 'reviews';

export function AccountPage() {
  const {
    route,
    user,
    authToken,
    authReady,
    products,
    refreshStorefront,
    setAuthModalOpen,
    logout,
    deleteAccount,
    updateLocalUser,
    sendPasswordReset,
    navigate,
    toast,
  } = useStore();

  const tabFromRoute = (): AccountTab => {
    const param = new URLSearchParams(route.split('?')[1] || '').get('tab');
    if (param === 'profile' || param === 'addresses' || param === 'orders' || param === 'reviews') {
      return param;
    }
    return 'orders';
  };

  const [tab, setTab] = useState<AccountTab>(tabFromRoute);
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
  const [district,setDistrict]=useState('');
  const [thana, setThana] = useState('');
  const [stateRegion, setStateRegion] = useState('');
  const [postalCode, setPostalCode] = useState('');

  // Profile form
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [profilePhone, setProfilePhone] = useState(user?.phone || '');
  const [sendingReset, setSendingReset] = useState(false);
  const [confirmDeletion, setConfirmDeletion] = useState(false);
  const [deletionPassword, setDeletionPassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deletionError, setDeletionError] = useState('');

  // Delivered-item review composer
  const [reviewTarget, setReviewTarget] = useState<{
    productId: string;
    title: string;
  } | null>(null);
  const mine=useMyReviews(authToken);
  const ownReview=mine.items.find(r=>r.productId===reviewTarget?.productId);
  const [anonymous,setAnonymous]=useState(false);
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

  if (!authReady) {
    return <p role="status" className="px-4 py-20 text-center text-sm text-gray-600">Loading your account…</p>;
  }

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
            Track Order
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
        city: thana, district,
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
    setDistrict('');
    setThana('');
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

  const handlePasswordReset = async () => {
    if (!user?.email) return;
    setSendingReset(true);
    try {
      await sendPasswordReset(user.email);
      toast('If the address is eligible, Firebase will send a password reset link.');
    } catch {
      toast('Could not send a password reset email.', 'error');
    } finally {
      setSendingReset(false);
    }
  };

  const handleLogout = async () => {
    try {
      await logout();
      navigate('/');
    } catch {
      toast('Could not sign out. Please try again.', 'error');
    }
  };

  const handleAccountDeletion = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!confirmDeletion || deleting) return;
    setDeleting(true);
    setDeletionError('');
    try {
      await deleteAccount(deletionPassword);
      setDeletionPassword('');
      toast('Your account has been deleted.');
      navigate('/');
    } catch (error) {
      setDeletionError(error instanceof Error ? error.message : 'Could not delete your account.');
    } finally {
      setDeleting(false);
    }
  };

  const openOrderReview = (productId: string, title: string) => {
    setReviewTarget({ productId, title });
    const previous=mine.items.find(r=>r.productId===productId);
    setAnonymous(previous?.anonymous??false);
    setReviewRating(previous?.rating??5);
    setReviewComment(previous?.comment??'');
    setReviewMedia(previous ? getReviewMediaItems(previous) : []);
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
      const res = await fetch(ownReview?'/api/reviews/'+encodeURIComponent(ownReview.id):'/api/reviews', {
        method: ownReview?'PUT':'POST',
        headers,
        body: JSON.stringify({
          productId: reviewTarget.productId,
          anonymous,
          authorName: ownReview?.authorName || user.displayName || 'Verified Buyer',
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
      mine.saved(data.review);
      void refreshStorefront();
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
          { id: 'reviews' as const, label: 'Your Reviews', icon: MessageSquareText },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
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
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-mono-num text-sm font-bold text-gray-900">
                          {ord.orderNumber}
                        </span>
                        <span className="text-xs text-gray-500">
                          {new Date(ord.createdAt).toLocaleDateString()}
                        </span>
                        <InvoiceButton orderNumber={ord.orderNumber}/>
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
                        const alreadyReviewed = mine.items.some(
                          (r) => r.productId === item.productId && r.userId === user.uid,
                        );
                        return (
                          <div
                            key={`${item.productId}-${item.sku}`}
                            className="flex flex-wrap items-center justify-between gap-2"
                          >
                            <span>
                              {item.title} × {item.quantity}
                              {item.preorder && <span className="ml-2 text-xs font-semibold text-amber-700">Preorder</span>}
                            </span>
                            <div className="flex items-center gap-3">
                              {ord.fulfillmentStatus === 'DELIVERED' && (
                                mine.error ? <span>Refresh to load reviews</span> : (
                                  <button disabled={mine.loading}
                                    type="button"
                                    onClick={() => openOrderReview(item.productId, item.title)}
                                    className="px-2.5 py-1 rounded-md border border-indigo-200 bg-indigo-50 text-[#4F46E5] font-semibold hover:bg-indigo-100 transition-colors"
                                  >
                                    {mine.loading?'Loading…':alreadyReviewed?'Edit Review':'Write Review'}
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

        {tab === 'reviews' && (
          <section aria-labelledby="your-reviews-heading" className="space-y-4">
            <h2 id="your-reviews-heading" className="font-display text-xl font-bold text-gray-900">Your Reviews</h2>
            {mine.loading ? (
              <p role="status" className="text-sm text-gray-600">Loading your reviews…</p>
            ) : mine.error ? (
              <p role="alert" className="text-sm text-gray-600">Could not load your reviews. Refresh the page to try again.</p>
            ) : mine.items.length === 0 ? (
              <div className="rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600">
                <p>You haven’t written any reviews yet.</p>
                <button type="button" onClick={() => navigate('/account?tab=orders')} className="mt-2 font-semibold text-[#4F46E5] hover:underline">
                  Go to Order History
                </button>
              </div>
            ) : (
              <ul className="grid gap-4 lg:grid-cols-2">
                {mine.items.map(review => {
                  const product = products.find(item => item.id === review.productId);
                  const title = review.productTitle ?? product?.title ??
                    orders.flatMap(order => order.items).find(item => item.productId === review.productId)?.title ?? 'Purchased product';
                  const media = getReviewMediaItems(review);
                  return (
                    <li key={review.id} className="min-w-0 space-y-3 rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="font-semibold text-gray-900 break-words">{title}</h3>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600">
                            <span className="inline-flex items-center gap-1">
                              <Star size={13} className="fill-amber-400 text-amber-500" aria-hidden="true" /> {review.rating} out of 5
                            </span>
                            <time dateTime={review.createdAt}>{new Date(review.createdAt).toLocaleDateString()}</time>
                          </div>
                        </div>
                        <button type="button" onClick={() => openOrderReview(review.productId, title)}
                          aria-label={`Edit review for ${title}`}
                          className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 text-xs font-semibold text-[#4F46E5] hover:bg-indigo-50">
                          <Pencil size={13} aria-hidden="true" /> Edit review
                        </button>
                      </div>
                      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-gray-700">{review.comment}</p>
                      {media.length > 0 && (
                        <div className="grid max-w-md grid-cols-2 gap-2 sm:grid-cols-4">
                          {media.map((item, index) => item.type === 'video' ? (
                            <video key={item.id} src={item.url} controls playsInline preload="none"
                              aria-label={`Review video ${index + 1}`}
                              className="aspect-square w-full rounded-lg bg-black object-contain" />
                          ) : (
                            <img key={item.id} src={item.url} alt={`Review photo ${index + 1} for ${title}`} loading="lazy"
                              referrerPolicy="no-referrer" className="aspect-square w-full rounded-lg bg-gray-50 object-contain" />
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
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
                        {[addr.city,addr.district].filter(Boolean).join(', ')}, {addr.state} {addr.postalCode}, {addr.country}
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
              <div className="grid gap-3"><ShippingLocation division={stateRegion} district={district} thana={thana} onChange={(division,nextDistrict,thana)=>{setStateRegion(division);setDistrict(nextDistrict);setThana(thana);}} /></div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                  aria-label="Postal Code" autoComplete="postal-code" inputMode="numeric" placeholder="Postal Code (1205)"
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

            <section className="space-y-3 pt-6 border-t border-gray-100">
              <h3 className="font-display text-base font-semibold text-gray-900">
                Password & Security
              </h3>
              {user.authProvider === 'google.com' ? (
                <p className="text-sm text-gray-600">You sign in with Google. Manage your password in your Google Account.</p>
              ) : (
                <button
                  type="button"
                  onClick={() => void handlePasswordReset()}
                  disabled={sendingReset}
                  className="px-5 py-2.5 rounded-lg bg-gray-900 text-white text-sm font-semibold hover:bg-gray-800 disabled:opacity-50"
                >
                  {sendingReset ? 'Sending…' : 'Email me a password reset link'}
                </button>
              )}
            </section>
            {user.role === 'CUSTOMER' && (
              <section aria-labelledby="delete-account-heading" className="space-y-3 border-t border-gray-200 pt-6">
                <h3 id="delete-account-heading" className="font-display font-semibold text-gray-900">Delete account</h3>
                <p className="text-sm text-gray-600">This permanently removes your sign-in, saved addresses and submitted reviews. Existing orders and invoices are retained. Deleting your account does not cancel an order.</p>
                {confirmDeletion ? (
                  <form onSubmit={handleAccountDeletion} className="max-w-sm space-y-3">
                    {user.authProvider !== 'google.com' && (
                      <label className="block space-y-1 text-sm text-gray-700">
                        <span>Confirm your password</span>
                        <input type="password" autoComplete="current-password" required value={deletionPassword}
                          onChange={event => setDeletionPassword(event.target.value)} disabled={deleting}
                          className="block w-full rounded-lg border border-gray-300 px-3 py-2" />
                      </label>
                    )}
                    {deletionError && <p role="alert" className="text-sm text-red-600">{deletionError}</p>}
                    <div className="flex flex-wrap gap-2">
                      <button type="submit" disabled={deleting}
                        className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50">
                        {deleting ? 'Deleting…' : user.authProvider === 'google.com' ? 'Verify with Google and delete' : 'Permanently delete account'}
                      </button>
                      <button type="button" disabled={deleting} onClick={() => {
                        setConfirmDeletion(false);
                        setDeletionPassword('');
                        setDeletionError('');
                      }} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700">
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <button type="button" onClick={() => setConfirmDeletion(true)}
                    className="rounded-lg border border-red-200 px-4 py-2 text-sm font-semibold text-red-600 hover:bg-red-50">
                    Delete my account
                  </button>
                )}
              </section>
            )}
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
              {ownReview?'Edit Review':'Review Delivered Product'}
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">{reviewTarget.title}</p>

            <form onSubmit={handleSubmitOrderReview} className="mt-4 space-y-4">
              <label className="flex items-start gap-2 text-sm text-gray-700"><input className="mt-1 accent-indigo-600" type="checkbox" checked={anonymous} onChange={e=>setAnonymous(e.target.checked)}/><span>Hide my full name <small className="block text-gray-500">Only the first and last letters will appear, like Fa***id. Your comment and media remain visible.</small></span></label>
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
                    accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/ogg,video/quicktime"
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
                  {submittingReview ? 'Saving...' : ownReview ? 'Save Changes' : 'Submit Review'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
