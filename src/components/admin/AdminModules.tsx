import { useEffect, useState } from 'react';
import { Check, EyeOff, ImagePlus, Plus, Trash2, X } from 'lucide-react';
import { formatCurrency, getReviewMediaItems, slugify } from '../../lib/catalog-utils.ts';
import { readReviewMediaFiles, uploadProductImageFiles } from '../../lib/image-upload.ts';
import { AdminSectionCms } from './AdminSectionCms.tsx';
import { useStore } from '../../context/StoreContext.tsx';
import type {
  Category,
  Coupon,
  CustomerSummary,
  FulfillmentStatus,
  Order,
  PaymentStatus,
  Product,
  Review,
  ReviewMediaItem,
  StoreSettings,
} from '../../lib/types.ts';

interface ModuleProps {
  authToken: string | null;
  onChanged: () => Promise<void>;
  toast: (text: string, tone?: 'success' | 'error' | 'info') => void;
}

export function AdminCategories({
  categories,
  authToken,
  onChanged,
  toast,
}: ModuleProps & { categories: Category[] }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [coverImage, setCoverImage] = useState('/products/product_sunset_lamp_1797063300076.jpg');
  const [seoDescription, setSeoDescription] = useState('');
  const [featured, setFeatured] = useState(true);
  const [uploadingCover, setUploadingCover] = useState(false);

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    if (!authToken) {
      toast('Sign in as an admin to upload category images.', 'error');
      return;
    }
    setUploadingCover(true);
    try {
      const results = await uploadProductImageFiles(files, authToken, name.trim() || 'category');
      if (results[0]) {
        setCoverImage(results[0].url);
        toast(`Uploaded ${results[0].fileName}`);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not upload category image.', 'error');
    } finally {
      setUploadingCover(false);
      e.target.value = '';
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin/categories', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        name,
        slug: slugify(name),
        description,
        coverImage,
        seoDescription,
        featured,
      }),
    });
    if (!res.ok) {
      toast('Could not create category.', 'error');
      return;
    }
    setName('');
    setDescription('');
    setSeoDescription('');
    await onChanged();
    toast('Category added.');
  };

  const toggleFeatured = async (cat: Category) => {
    await fetch(`/api/admin/categories/${cat.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ featured: !cat.featured }),
    });
    await onChanged();
    toast('Category visibility updated.');
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/admin/categories/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    await onChanged();
    toast('Category removed.');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-7 bg-white border border-gray-200 rounded-xl divide-y divide-gray-100">
        {categories.map((cat) => (
          <div key={cat.id} className="p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={cat.coverImage}
                alt={cat.name}
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-lg object-cover bg-gray-100 shrink-0"
              />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-gray-900 truncate">{cat.name}</div>
                <div className="text-xs text-gray-500 truncate">{cat.description}</div>
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => void toggleFeatured(cat)}
                className={`px-2.5 py-1 rounded text-xs font-semibold border ${
                  cat.featured
                    ? 'bg-indigo-50 text-[#4F46E5] border-indigo-200'
                    : 'bg-gray-50 text-gray-600 border-gray-200'
                }`}
              >
                {cat.featured ? 'Featured' : 'Hidden'}
              </button>
              <button
                type="button"
                onClick={() => void handleDelete(cat.id)}
                aria-label={`Delete category ${cat.name}`}
                className="p-1.5 text-gray-400 hover:text-red-600"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>

      <form
        onSubmit={handleCreate}
        className="lg:col-span-5 bg-white border border-gray-200 rounded-xl p-5 space-y-3"
      >
        <h2 className="font-display text-base font-semibold text-gray-900 flex items-center gap-2">
          <Plus className="w-4 h-4 text-[#4F46E5]" />
          <span>New Collection</span>
        </h2>
        <input
          type="text"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Category Name"
          className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
        />
        <textarea
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Collection description"
          className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
        />
        <div className="space-y-2">
          <div className="flex gap-2">
            <input
              type="text"
              value={coverImage}
              onChange={(e) => setCoverImage(e.target.value)}
              placeholder="HTTPS image URL or /products/... path"
              className="flex-1 min-w-0 px-3 py-2 text-sm border border-gray-300 rounded-lg"
            />
            <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700 cursor-pointer shrink-0">
              <ImagePlus className="w-3.5 h-3.5" />
              <span>{uploadingCover ? 'Uploading...' : 'Upload'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                disabled={uploadingCover}
                onChange={(e) => void handleCoverUpload(e)}
                aria-label="Upload category cover image"
                className="sr-only"
              />
            </label>
          </div>
        </div>
        <input
          type="text"
          value={seoDescription}
          onChange={(e) => setSeoDescription(e.target.value)}
          placeholder="SEO Meta Description"
          className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
        />
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input
            type="checkbox"
            checked={featured}
            onChange={(e) => setFeatured(e.target.checked)}
            className="accent-[#4F46E5]"
          />
          <span>Feature on homepage</span>
        </label>
        <button
          type="submit"
          className="w-full py-2.5 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700"
        >
          Create Category
        </button>
      </form>
    </div>
  );
}

export function AdminOrders({
  orders,
  selectedOrder,
  onSelectOrder,
  authToken,
  onChanged,
  toast,
}: ModuleProps & {
  orders: Order[];
  selectedOrder: Order | null;
  onSelectOrder: (order: Order | null) => void;
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [preordersOnly, setPreordersOnly] = useState(false);
  const { user } = useStore();
  const canVerifyPayments = user?.permissions?.includes('verify_payments') ?? false;

  const [carrier, setCarrier] = useState(selectedOrder?.trackingCarrier || '');
  const [trackingNum, setTrackingNum] = useState(selectedOrder?.trackingNumber || '');
  const [fulfillment, setFulfillment] = useState<FulfillmentStatus>(
    selectedOrder?.fulfillmentStatus || 'PENDING',
  );
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(
    selectedOrder?.paymentStatus || 'PENDING',
  );
  const [refundAmount, setRefundAmount] = useState('');

  useEffect(() => {
    if (selectedOrder) {
      setCarrier(selectedOrder.trackingCarrier || '');
      setTrackingNum(selectedOrder.trackingNumber || '');
      setFulfillment(selectedOrder.fulfillmentStatus);
      setPaymentStatus(selectedOrder.paymentStatus);
      setRefundAmount('');
    }
  }, [selectedOrder]);

  const openOrder = (ord: Order) => {
    onSelectOrder(ord);
    setCarrier(ord.trackingCarrier || '');
    setTrackingNum(ord.trackingNumber || '');
    setFulfillment(ord.fulfillmentStatus);
    setPaymentStatus(ord.paymentStatus);
    setRefundAmount('');
  };

  const handleUpdateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) return;
    const payload: Record<string, unknown> = {
      fulfillmentStatus: fulfillment,
      trackingCarrier: carrier,
      trackingNumber: trackingNum,
      refundAmount: canVerifyPayments && refundAmount ? Number(refundAmount) : undefined,
      expectedRefundedAmount: canVerifyPayments && refundAmount ? selectedOrder.refundedAmount : undefined,
    };
    if (canVerifyPayments && paymentStatus !== selectedOrder.paymentStatus) {
      if(paymentStatus==='REJECTED' && !window.confirm('Reject payment, cancel this order and restore its stock?')) return;
      payload.paymentStatus = paymentStatus;
    }

    const res = await fetch(`/api/admin/orders/${selectedOrder.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      toast(data.error || 'Failed to update order.', 'error');
      return;
    }
    onSelectOrder(data.order);
    setRefundAmount('');
    await onChanged();
    toast(`Order ${data.order.orderNumber} updated.`);
  };

  const handlePaymentDecision = async (decision: 'PAID' | 'REJECTED') => {
    if (!selectedOrder) return;
    if(decision==='REJECTED' && !window.confirm('Reject payment, cancel this order and restore its stock?')) return;
    const res = await fetch(`/api/admin/payments/${selectedOrder.id}/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ decision }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast(data.error || 'Failed to update payment verification.', 'error');
      return;
    }
    onSelectOrder(data.order);
    setPaymentStatus(data.order.paymentStatus);
    await onChanged();
    toast(
      decision === 'PAID'
        ? `Payment verified for ${data.order.orderNumber}.`
        : `Payment marked rejected for ${data.order.orderNumber}.`,
    );
  };

  const filtered = orders.filter((o) => {
    if (preordersOnly && !o.items.some(item => item.preorder)) return false;
    if (statusFilter !== 'ALL' && o.fulfillmentStatus !== statusFilter) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      o.orderNumber.toLowerCase().includes(q) ||
      o.customerName.toLowerCase().includes(q) ||
      o.customerEmail.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search order ID, customer, email..."
          className="w-full max-w-xs px-3.5 py-2 text-sm bg-white border border-gray-300 rounded-lg"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter orders by fulfillment status"
          className="px-3.5 py-2 text-sm bg-white border border-gray-300 rounded-lg"
        >
          <option value="ALL">All Statuses</option>
          <option value="PENDING">Pending</option>
          <option value="PROCESSING">Processing</option>
          <option value="SHIPPED">Shipped</option>
          <option value="DELIVERED">Delivered</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
        <label className="inline-flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={preordersOnly} onChange={event => setPreordersOnly(event.target.checked)}
            className="accent-indigo-600" />
          Preorders only
        </label>
      </div>

      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs text-gray-500">
                <th className="p-3 font-medium">Order</th>
                <th className="p-3 font-medium">Customer</th>
                <th className="p-3 font-medium">Payment</th>
                <th className="p-3 font-medium">Fulfillment</th>
                <th className="p-3 font-medium text-right">Total</th>
                <th className="p-3 font-medium text-right">Manage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filtered.map((ord) => (
                <tr key={ord.id} className="hover:bg-gray-50">
                  <td className="p-3">
                    <div className="font-mono-num font-semibold text-gray-900">
                      {ord.orderNumber}
                    </div>
                    {ord.items.some(item => item.preorder) && <span className="inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">Preorder</span>}
                    <div className="text-[11px] text-gray-500">
                      {new Date(ord.createdAt).toLocaleDateString()}
                    </div>
                  </td>
                  <td className="p-3">
                    <div className="font-medium text-gray-900">{ord.customerName}</div>
                    <div className="text-xs text-gray-500">{ord.customerEmail}</div>
                  </td>
                  <td className="p-3 text-xs">
                    <span className="font-semibold text-gray-800">{ord.paymentStatus}</span>
                    <span className="text-gray-400">
                      {' '}
                      · {ord.paymentMethod === 'ONLINE' ? 'Online Payment' : 'COD'}
                    </span>
                  </td>
                  <td className="p-3 text-xs font-semibold text-[#4F46E5]">
                    {ord.fulfillmentStatus}
                  </td>
                  <td className="p-3 text-right font-mono-num font-semibold text-gray-900">
                    {formatCurrency(ord.total)}
                  </td>
                  <td className="p-3 text-right">
                    <button
                      type="button"
                      onClick={() => openOrder(ord)}
                      className="text-xs font-semibold text-[#4F46E5] hover:underline"
                    >
                      Open
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Order Detail Drawer */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-black/40" onClick={() => onSelectOrder(null)} />
          <div className="relative z-10 w-full max-w-lg bg-white h-full overflow-y-auto p-6 shadow-2xl space-y-6">
            <div className="flex items-center justify-between border-b border-gray-200 pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-gray-900">
                  Order {selectedOrder.orderNumber}
                </h2>
                <p className="text-xs text-gray-500">
                  {selectedOrder.customerName} · {selectedOrder.customerEmail} ·{' '}
                  {selectedOrder.paymentMethod === 'ONLINE' ? 'Online Payment' : 'Cash on Delivery'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSelectOrder(null)}
                aria-label="Close order drawer"
                className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="text-sm space-y-2">
              <div className="font-semibold text-gray-900">Shipping Address</div>
              <p className="text-gray-600 text-xs leading-relaxed">
                {selectedOrder.shippingAddress.fullName} ({selectedOrder.shippingAddress.phone})
                <br />
                {selectedOrder.shippingAddress.line1}
                <br />
                {[selectedOrder.shippingAddress.city,selectedOrder.shippingAddress.district].filter(Boolean).join(', ')}, {selectedOrder.shippingAddress.state}{' '}
                {selectedOrder.shippingAddress.postalCode}, {selectedOrder.shippingAddress.country}
              </p>
              {selectedOrder.paymentMethod === 'ONLINE' && (
                <div className="mt-2 p-3 rounded-lg bg-pink-50 border border-pink-200 text-xs text-pink-950 space-y-2">
                  <div className="font-mono-num">
                    <div>bKash Sender: {selectedOrder.bkashNumber || '—'}</div>
                    <div>TrxID: {selectedOrder.bkashTransactionId || '—'}</div>
                    {selectedOrder.paymentVerifiedAt && (
                      <div className="text-[11px] text-emerald-800 mt-1">
                        Verified at {new Date(selectedOrder.paymentVerifiedAt).toLocaleString()}
                      </div>
                    )}
                  </div>
                  {canVerifyPayments && selectedOrder.paymentMethod === 'ONLINE' && selectedOrder.paymentStatus === 'PENDING_VERIFICATION' && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handlePaymentDecision('PAID')}
                        className="px-2.5 py-1.5 rounded-md bg-emerald-600 text-white font-semibold hover:bg-emerald-700"
                      >
                        Verify Payment (Mark Paid)
                      </button>
                      <button
                        type="button"
                        onClick={() => void handlePaymentDecision('REJECTED')}
                        className="px-2.5 py-1.5 rounded-md border border-red-300 bg-white text-red-700 font-semibold hover:bg-red-50"
                      >
                        Reject Payment
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="border-t border-gray-200 pt-4 space-y-3">
              <div className="text-sm font-semibold text-gray-900">Order history</div>
              {selectedOrder.statusHistory?.length ? (
                <ol className="space-y-3">
                  {selectedOrder.statusHistory.map((entry) => (
                    <li key={entry.id} className="border-l-2 border-indigo-200 pl-3 text-xs">
                      <div className="font-semibold text-gray-800">
                        {entry.nextFulfillmentStatus || 'Status recorded'}
                        {entry.nextPaymentStatus ? ` · ${entry.nextPaymentStatus}` : ''}
                      </div>
                      <div className="text-gray-500">
                        {new Date(entry.createdAt).toLocaleString()}
                        {entry.actorUserId ? ' · Admin action' : ' · System'}
                      </div>
                      {entry.note && <p className="text-gray-600 mt-1">{entry.note}</p>}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-xs text-gray-500">No status history has been recorded.</p>
              )}
            </div>

            <div className="border-t border-gray-200 pt-4 space-y-2">
              <div className="text-sm font-semibold text-gray-900">Items</div>
              {selectedOrder.items.map((it) => (
                <div key={`${it.productId}-${it.sku}`} className="flex justify-between text-xs">
                  <span className="text-gray-700">
                    {it.title} {it.variantName ? `(${it.variantName})` : ''} × {it.quantity}
                    {it.preorder && <span className="ml-2 font-semibold text-amber-700">Preorder</span>}
                  </span>
                  <span className="font-mono-num">{formatCurrency(it.price * it.quantity)}</span>
                </div>
              ))}
              <div className="flex justify-between text-sm font-bold pt-2 border-t border-gray-100">
                <span>Total (Refunded: {formatCurrency(selectedOrder.refundedAmount)})</span>
                <span className="font-mono-num">{formatCurrency(selectedOrder.total)}</span>
              </div>
            </div>

            <form onSubmit={handleUpdateOrder} className="border-t border-gray-200 pt-4 space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Fulfillment Status
                  </label>
                  <select
                    aria-label="Fulfillment Status"
                    disabled={['CANCELLED', 'DELIVERED'].includes(selectedOrder.fulfillmentStatus)}
                    value={fulfillment}
                    onChange={(e) => setFulfillment(e.target.value as FulfillmentStatus)}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white"
                  >
                    <option value="PENDING">PENDING</option>
                    <option value="PROCESSING">PROCESSING</option>
                    <option value="SHIPPED">SHIPPED</option>
                    <option value="DELIVERED">DELIVERED</option>
                    <option value="CANCELLED">CANCELLED</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Payment Status
                  </label>
                  <select
                    aria-label="Payment Status"
                    disabled={!canVerifyPayments || selectedOrder.paymentMethod !== 'ONLINE' || selectedOrder.paymentStatus !== 'PENDING_VERIFICATION'}
                    value={paymentStatus}
                    onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white"
                  >
                    <option value="PENDING_VERIFICATION">PENDING_VERIFICATION</option>
                    {selectedOrder.paymentStatus === 'UNPAID' && <option value="UNPAID">UNPAID</option>}
                    {selectedOrder.paymentStatus === 'PENDING' && <option value="PENDING">PENDING</option>}
                    <option value="PAID">PAID</option>
                    <option value="REJECTED">REJECTED</option>
                    {selectedOrder.paymentStatus === 'PARTIAL_REFUND' && <option value="PARTIAL_REFUND">PARTIAL_REFUND</option>}
                    {selectedOrder.paymentStatus === 'REFUNDED' && <option value="REFUNDED">REFUNDED</option>}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Carrier</label>
                  <input
                    type="text"
                    value={carrier}
                    onChange={(e) => setCarrier(e.target.value)}
                    placeholder="UPS / FedEx"
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Tracking Number
                  </label>
                  <input
                    type="text"
                    value={trackingNum}
                    onChange={(e) => setTrackingNum(e.target.value)}
                    placeholder="1Z999..."
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono-num"
                  />
                </div>
              </div>
              <p className="text-xs text-gray-600">
                Marking an order Shipped or Delivered queues a customer email. Enter tracking details before saving Shipped to include them in the email.
              </p>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Record a settled refund (৳)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max={Math.max(0, selectedOrder.total - selectedOrder.refundedAmount)}
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                  disabled={!canVerifyPayments || !['PAID', 'PARTIAL_REFUND'].includes(selectedOrder.paymentStatus)}
                  placeholder="Optional refund amount"
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono-num"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700"
              >
                Save Order Changes
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export function AdminCustomers({
  customers,
  orders,
}: {
  customers: CustomerSummary[];
  orders: Order[];
}) {
  const [selectedEmail, setSelectedEmail] = useState<string | null>(null);
  const drillOrders = selectedEmail
    ? orders.filter((o) => o.customerEmail.toLowerCase() === selectedEmail.toLowerCase())
    : [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-7 bg-white border border-gray-200 rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs text-gray-500">
              <th className="p-3 font-medium">Customer</th>
              <th className="p-3 font-medium text-right">Orders</th>
              <th className="p-3 font-medium text-right">Lifetime Spend</th>
              <th className="p-3 font-medium text-right">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {customers.map((c) => (
              <tr key={c.email} className="hover:bg-gray-50">
                <td className="p-3">
                  <div className="font-semibold text-gray-900">{c.displayName}</div>
                  <div className="text-xs text-gray-500">{c.email}</div>
                </td>
                <td className="p-3 text-right font-mono-num">{c.totalOrders}</td>
                <td className="p-3 text-right font-mono-num font-semibold text-gray-900">
                  {formatCurrency(c.lifetimeSpend)}
                </td>
                <td className="p-3 text-right">
                  <button
                    type="button"
                    onClick={() => setSelectedEmail(c.email)}
                    className="text-xs font-semibold text-[#4F46E5] hover:underline"
                  >
                    History
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="lg:col-span-5 bg-white border border-gray-200 rounded-xl p-5">
        <h2 className="font-display text-base font-semibold text-gray-900 mb-3">
          {selectedEmail ? `Orders for ${selectedEmail}` : 'Select a customer'}
        </h2>
        {!selectedEmail ? (
          <p className="text-xs text-gray-500">
            Click History next to any customer row to inspect their orders.
          </p>
        ) : drillOrders.length === 0 ? (
          <p className="text-xs text-gray-500">No orders placed yet.</p>
        ) : (
          <div className="divide-y divide-gray-100">
            {drillOrders.map((ord) => (
              <div key={ord.id} className="py-2.5 flex justify-between text-xs">
                <div>
                  <span className="font-mono-num font-semibold text-gray-900">
                    {ord.orderNumber}
                  </span>
                  <span className="text-gray-500 ml-2">{ord.fulfillmentStatus}</span>
                </div>
                <span className="font-mono-num font-semibold">{formatCurrency(ord.total)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function AdminCoupons({
  coupons,
  authToken,
  onChanged,
  toast,
}: ModuleProps & { coupons: Coupon[] }) {
  const [code, setCode] = useState('');
  const [type, setType] = useState<'PERCENT' | 'FIXED'>('PERCENT');
  const [value, setValue] = useState(15);
  const [minOrderValue, setMinOrderValue] = useState(50);
  const [usageLimit, setUsageLimit] = useState(100);
  const [expiresAt, setExpiresAt] = useState('2027-12-31');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin/coupons', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ code, type, value, minOrderValue, usageLimit, expiresAt, active: true }),
    });
    if (!res.ok) {
      toast('Could not create promo code.', 'error');
      return;
    }
    setCode('');
    await onChanged();
    toast('Promo code created.');
  };

  const toggleActive = async (c: Coupon) => {
    await fetch(`/api/admin/coupons/${c.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ active: !c.active }),
    });
    await onChanged();
    toast('Promo status updated.');
  };

  const deleteCoupon = async (id: string) => {
    await fetch(`/api/admin/coupons/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    await onChanged();
    toast('Promo code deleted.');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-7 bg-white border border-gray-200 rounded-xl divide-y divide-gray-100">
        {coupons.map((c) => (
          <div key={c.id} className="p-4 flex items-center justify-between gap-4">
            <div>
              <div className="font-mono-num text-sm font-bold text-gray-900">{c.code}</div>
              <div className="text-xs text-gray-500 mt-0.5">
                {c.type === 'PERCENT' ? `${c.value}% off` : `${formatCurrency(c.value)} off`} · Min{' '}
                {formatCurrency(c.minOrderValue)} · Used {c.usedCount}/{c.usageLimit}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void toggleActive(c)}
                className={`px-2.5 py-1 rounded text-xs font-semibold border ${
                  c.active
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-gray-50 text-gray-600 border-gray-200'
                }`}
              >
                {c.active ? 'Active' : 'Paused'}
              </button>
              <button
                type="button"
                onClick={() => void deleteCoupon(c.id)}
                aria-label={`Delete coupon ${c.code}`}
                className="p-1.5 text-gray-400 hover:text-red-600"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>

      <form
        onSubmit={handleCreate}
        className="lg:col-span-5 bg-white border border-gray-200 rounded-xl p-5 space-y-3"
      >
        <h2 className="font-display text-base font-semibold text-gray-900">Create Promo Code</h2>
        <input
          type="text"
          required
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="NIGHT20"
          className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono-num"
        />
        <div className="grid grid-cols-2 gap-2">
          <select
            value={type}
            onChange={(e) => setType(e.target.value as 'PERCENT' | 'FIXED')}
            className="px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white"
          >
            <option value="PERCENT">Percentage (%)</option>
            <option value="FIXED">Fixed Amount (৳)</option>
          </select>
          <input
            type="number"
            min="1"
            value={value}
            onChange={(e) => setValue(Number(e.target.value))}
            className="px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono-num"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] text-gray-500 mb-1">Min Order (৳)</label>
            <input
              type="number"
              min="0"
              value={minOrderValue}
              onChange={(e) => setMinOrderValue(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono-num"
            />
          </div>
          <div>
            <label className="block text-[11px] text-gray-500 mb-1">Usage Limit</label>
            <input
              type="number"
              min="1"
              value={usageLimit}
              onChange={(e) => setUsageLimit(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg font-mono-num"
            />
          </div>
        </div>
        <div>
          <label className="block text-[11px] text-gray-500 mb-1">Expiration Date</label>
          <input
            type="date"
            value={expiresAt}
            onChange={(e) => setExpiresAt(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
          />
        </div>
        <button
          type="submit"
          className="w-full py-2.5 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700"
        >
          Create Code
        </button>
      </form>
    </div>
  );
}

export function AdminReviews({
  reviews,
  products,
  authToken,
  onChanged,
  toast,
}: ModuleProps & { reviews: Review[]; products: Product[] }) {
  const [composerOpen, setComposerOpen] = useState(false);
  const [productId, setProductId] = useState(products[0]?.id || '');
  const [authorName, setAuthorName] = useState('');
  const [rating, setRating] = useState(5);
  const [status, setStatus] = useState<'approved' | 'pending' | 'hidden'>('approved');
  const [comment, setComment] = useState('');
  const [featuredOnHome, setFeaturedOnHome] = useState(true);
  const [media, setMedia] = useState<ReviewMediaItem[]>([]);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!productId && products.length > 0) {
      setProductId(products[0].id);
    }
  }, [productId, products]);

  const productMap = new Map(products.map((p) => [p.id, p]));

  const handleMediaUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploadingMedia(true);
    try {
      const remainingSlots = Math.max(0, 4 - media.length);
      if (remainingSlots === 0) {
        toast('Maximum 4 photos or videos per review.', 'error');
        return;
      }
      const uploaded = await readReviewMediaFiles(files, remainingSlots, authToken);
      if (uploaded.length === 0) {
        toast('Select valid PNG, JPG, WebP pictures or MP4/WebM videos.', 'error');
        return;
      }
      setMedia((prev) => [...prev, ...uploaded].slice(0, 4));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not process media.', 'error');
    } finally {
      setUploadingMedia(false);
      e.target.value = '';
    }
  };

  const handleCreateReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productId) {
      toast('Select a product for this review.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/reviews', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          productId,
          authorName,
          rating,
          status,
          comment,
          featuredOnHome,
          media,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(data.error || 'Could not publish review.', 'error');
        return;
      }
      setAuthorName('');
      setRating(5);
      setStatus('approved');
      setComment('');
      setFeaturedOnHome(true);
      setMedia([]);
      setComposerOpen(false);
      await onChanged();
      toast('Review added and published.');
    } finally {
      setSubmitting(false);
    }
  };

  const updateReview = async (
    id: string,
    payload: { status?: 'approved' | 'hidden'; featuredOnHome?: boolean },
    msg: string,
  ) => {
    await fetch(`/api/admin/reviews/${id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify(payload),
    });
    await onChanged();
    toast(msg);
  };

  const removeReview = async (id: string) => {
    await fetch(`/api/admin/reviews/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    await onChanged();
    toast('Review deleted.');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-gray-900">
            Customer & Curated Reviews ({reviews.length})
          </h2>
          <p className="text-xs text-gray-500">
            Add reviews directly, moderate submissions, or pin setups to the homepage carousel.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setComposerOpen((prev) => !prev)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700"
        >
          {composerOpen ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          <span>{composerOpen ? 'Close Form' : 'Add Review'}</span>
        </button>
      </div>

      {composerOpen && (
        <form
          onSubmit={handleCreateReview}
          className="bg-white border border-gray-200 rounded-xl p-5 space-y-4 shadow-xs"
        >
          <div className="flex items-center justify-between border-b border-gray-100 pb-3">
            <h3 className="font-display text-base font-bold text-gray-900">Add New Review</h3>
            <span className="text-xs text-gray-500">Syncs automatically to product rating</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-gray-700 mb-1">Product *</label>
              <select
                required
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
                aria-label="Review product"
                className="w-full min-w-0 px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">
                Reviewer Name *
              </label>
              <input
                type="text"
                required
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                placeholder="e.g. Jordan Patel"
                aria-label="Admin reviewer name"
                className="w-full min-w-0 px-3 py-2 text-sm border border-gray-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Rating *</label>
                <select
                  value={rating}
                  onChange={(e) => setRating(Number(e.target.value))}
                  aria-label="Admin review rating"
                  className="w-full min-w-0 px-2.5 py-2 text-sm border border-gray-300 rounded-lg bg-white"
                >
                  <option value={5}>5 ★</option>
                  <option value={4}>4 ★</option>
                  <option value={3}>3 ★</option>
                  <option value={2}>2 ★</option>
                  <option value={1}>1 ★</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Status</label>
                <select
                  value={status}
                  onChange={(e) =>
                    setStatus(e.target.value as 'approved' | 'pending' | 'hidden')
                  }
                  aria-label="Admin review status"
                  className="w-full min-w-0 px-2.5 py-2 text-sm border border-gray-300 rounded-lg bg-white"
                >
                  <option value="approved">Approved</option>
                  <option value="pending">Pending</option>
                  <option value="hidden">Hidden</option>
                </select>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              Review Comment *
            </label>
            <textarea
              required
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Write detailed feedback on build quality, lighting tone, or desk setup..."
              aria-label="Admin review comment"
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <div className="flex flex-wrap items-center gap-4">
              <span className="text-xs">Curated reviews do not receive a verified purchase badge.</span>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-gray-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={featuredOnHome}
                  onChange={(e) => setFeaturedOnHome(e.target.checked)}
                  className="accent-[#4F46E5]"
                />
                <span>Pin to Homepage Carousel</span>
              </label>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-dashed border-gray-300 bg-gray-50 hover:bg-gray-100 text-xs font-medium text-gray-700 cursor-pointer">
                <ImagePlus className="w-3.5 h-3.5 text-[#4F46E5]" />
                <span>
                  {uploadingMedia ? 'Uploading...' : `Upload Photo/Video (${media.length}/4)`}
                </span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
                  multiple
                  disabled={uploadingMedia || media.length >= 4}
                  onChange={(e) => void handleMediaUpload(e)}
                  className="sr-only"
                />
              </label>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="px-3.5 py-2 rounded-lg border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || uploadingMedia}
                className="px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-50"
              >
                {submitting ? 'Publishing...' : 'Publish Review'}
              </button>
            </div>
          </div>

          {media.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {media.map((item, idx) => (
                <div key={item.id || `admin-rev-med-${idx}`} className="relative w-20 h-16">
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
                      alt={`Admin review media ${idx + 1}`}
                      className="w-20 h-16 rounded-lg object-cover border border-gray-200"
                    />
                  )}
                  <button
                    type="button"
                    aria-label={`Remove media ${idx + 1}`}
                    onClick={() => setMedia((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-gray-900 text-white flex items-center justify-center shadow"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </form>
      )}

      <div className="bg-white border border-gray-200 rounded-xl divide-y divide-gray-100">
        {reviews.map((rev) => {
          const mediaItems = getReviewMediaItems(rev);
          const prod = productMap.get(rev.productId);
          return (
            <div
              key={rev.id}
              className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-gray-900">{rev.authorName}</span>
                  <span className="font-mono-num text-amber-600">{rev.rating}.0 ★</span>
                  {prod && (
                    <>
                      <span className="text-gray-400">·</span>
                      <span className="font-medium text-gray-700">{prod.title}</span>
                    </>
                  )}
                  <span className="text-gray-400">·</span>
                  <span className="font-semibold uppercase text-gray-600">{rev.status}</span>
                  {rev.featuredOnHome && (
                    <>
                      <span className="text-gray-400">·</span>
                      <span className="text-indigo-700 font-semibold">Homepage Carousel</span>
                    </>
                  )}
                </div>
                <p className="text-sm text-gray-700">{rev.comment}</p>
                {mediaItems.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1.5">
                    {mediaItems.map((m, i) =>
                      m.type === 'video' ? (
                        <video
                          key={m.id || `${rev.id}-vid-${i}`}
                          src={m.url}
                          controls
                          muted
                          playsInline
                          preload="metadata"
                          className="w-24 h-16 rounded-lg object-cover border border-gray-200 bg-black"
                        />
                      ) : (
                        <img
                          key={m.id || `${rev.id}-img-${i}`}
                          src={m.url}
                          alt={`Review photo by ${rev.authorName}`}
                          referrerPolicy="no-referrer"
                          className="w-14 h-14 rounded-lg object-cover border border-gray-200"
                        />
                      ),
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {rev.status === 'approved' && (
                  <button
                    type="button"
                    onClick={() =>
                      void updateReview(
                        rev.id,
                        { featuredOnHome: !rev.featuredOnHome },
                        rev.featuredOnHome
                          ? 'Removed from homepage reviews carousel.'
                          : 'Added to homepage reviews carousel.',
                      )
                    }
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium ${
                      rev.featuredOnHome
                        ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                        : 'border-gray-200 text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    <span>{rev.featuredOnHome ? 'Remove Carousel' : 'Add Carousel'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    void updateReview(rev.id, { status: 'approved' }, 'Review marked approved.')
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Approve</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void updateReview(rev.id, { status: 'hidden' }, 'Review marked hidden.')
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-medium text-gray-700 hover:bg-gray-50"
                >
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Hide</span>
                </button>
                <button
                  type="button"
                  onClick={() => void removeReview(rev.id)}
                  aria-label={`Delete review by ${rev.authorName}`}
                  className="p-1.5 rounded-lg text-gray-400 hover:text-red-600"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AdminSettings({
  settings,
  reviews,
  products,
  authToken,
  onChanged,
  toast,
}: ModuleProps & { settings: StoreSettings; reviews: Review[]; products: Product[] }) {
  return (
    <AdminSectionCms
      settings={settings}
      reviews={reviews}
      products={products}
      authToken={authToken}
      onChanged={onChanged}
      toast={toast}
    />
  );
}
