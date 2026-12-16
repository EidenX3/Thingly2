import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, ArrowDown, ArrowUp, Download, ExternalLink, RefreshCw, Search,
  ShoppingBag, ShoppingCart, Timer, TrendingUp, Users, X,
} from 'lucide-react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { useStore } from '../../context/StoreContext.tsx';
import { formatCurrency } from '../../lib/catalog-utils.ts';
import type { CartAnalyticsResponse, ShoppingCartAnalytics } from '../../lib/types.ts';
import type { ReportRange } from '../../lib/business-report-dates.ts';

type CartView = 'overview' | 'carts' | 'products' | 'customers' | 'abandoned';
type Period = 'today' | 'yesterday' | '7d' | '30d' | '90d' | 'custom';

const tabs: { id: CartView; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'carts', label: 'All carts' },
  { id: 'products', label: 'Product demand' },
  { id: 'customers', label: 'Customers' },
  { id: 'abandoned', label: 'Abandoned' },
];
const chartColors = ['#4F46E5', '#F59E0B', '#10B981'];

function localDateInput(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function rangeForPeriod(period: Period, customFrom: string, customTo: string) {
  const now = new Date();
  const start = new Date(now);
  const end = new Date(now);
  start.setHours(0, 0, 0, 0);
  end.setHours(23, 59, 59, 999);
  if (period === 'yesterday') {
    start.setDate(start.getDate() - 1);
    end.setDate(end.getDate() - 1);
  } else if (period === '7d' || period === '30d' || period === '90d') {
    start.setDate(start.getDate() - Number(period.slice(0, -1)) + 1);
  } else if (period === 'custom') {
    const from = customFrom ? new Date(`${customFrom}T00:00:00`) : start;
    const to = customTo ? new Date(`${customTo}T23:59:59.999`) : end;
    return { from: from.toISOString(), to: to.toISOString() };
  }
  return { from: start.toISOString(), to: end.toISOString() };
}

function shortDate(value: string) {
  return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function elapsed(value: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

export function AdminCartAnalytics({ reportDates, previous }: { reportDates?: ReportRange; previous?: CartAnalyticsResponse } = {}) {
  const { authToken, toast, user } = useStore();
  const canExportContacts = user?.permissions?.includes('manage_orders') && user.permissions.includes('manage_customers');
  const [view, setView] = useState<CartView>('overview');
  const [period, setPeriod] = useState<Period>('30d');
  const [customFrom, setCustomFrom] = useState(() => localDateInput(new Date(Date.now() - 29 * 86400000)));
  const [customTo, setCustomTo] = useState(() => localDateInput(new Date()));
  const [sort, setSort] = useState('uniqueCustomers');
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<CartAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedCart, setSelectedCart] = useState<ShoppingCartAnalytics | null>(null);
  const [customerHistory, setCustomerHistory] = useState<{ name: string; carts: ShoppingCartAnalytics[]; truncated: boolean } | null>(null);
  const [customerHistoryLoading, setCustomerHistoryLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [thresholdDraft, setThresholdDraft] = useState(60);
  const [savingThreshold, setSavingThreshold] = useState(false);

  const range = useMemo(() => reportDates ? {
    from: new Date(reportDates.from + 'T00:00:00+06:00').toISOString(),
    to: new Date(reportDates.to + 'T23:59:59.999+06:00').toISOString(),
  } : rangeForPeriod(period, customFrom, customTo), [period, customFrom, customTo, reportDates]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(query.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const load = useCallback(async (quiet = false) => {
    if (!authToken) return;
    if (!quiet) setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      view,
      from: reportDates?.from ?? range.from,
      to: reportDates?.to ?? range.to,
      page: String(page),
      pageSize: '25',
      sort,
    });
    if (search) params.set('search', search);
    if (status && view === 'carts') params.set('status', status);
    try {
      const endpoint = reportDates ? '/api/admin/analytics/cart' : '/api/admin/cart-analytics';
      const res = await fetch(`${endpoint}?${params}`, {
        headers: { Authorization: `Bearer ${authToken}` },
        credentials: 'include',
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not load cart analytics.');
      setData(body as CartAnalyticsResponse);
      setThresholdDraft(body.abandonedAfterMinutes || 60);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load cart analytics.');
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [authToken, view, range.from, range.to, reportDates, page, sort, search, status]);

  useEffect(() => {
    void load();
    const interval = window.setInterval(() => void load(true), 30_000);
    return () => window.clearInterval(interval);
  }, [load]);

  const chooseView = (next: CartView) => {
    setView(next);
    setPage(1);
    setStatus('');
    setSelectedCart(null);
  };

  const openCart = async (cart: ShoppingCartAnalytics) => {
    setSelectedCart(cart);
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/admin/cart-analytics/carts/${encodeURIComponent(cart.id)}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not load cart details.');
      setSelectedCart(body.cart as ShoppingCartAnalytics);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not load cart details.', 'error');
    } finally {
      setDetailLoading(false);
    }
  };

  const openCustomerHistory = async (customer: CartAnalyticsResponse['customers'][number]) => {
    if (!authToken) return;
    setCustomerHistoryLoading(true);
    setCustomerHistory({ name: customer.name, carts: [], truncated: false });
    try {
      const res = await fetch(`/api/admin/cart-analytics/customer-history?key=${encodeURIComponent(customer.customerKey)}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not load this customer’s cart history.');
      setCustomerHistory({ name: customer.name, carts: body.carts || [], truncated: Boolean(body.truncated) });
    } catch (err) {
      setCustomerHistory(null);
      toast(err instanceof Error ? err.message : 'Could not load customer history.', 'error');
    } finally {
      setCustomerHistoryLoading(false);
    }
  };

  const exportCsv = async (type: 'carts' | 'customers') => {
    if (!authToken) return;
    const params = new URLSearchParams({ type, from: range.from, to: range.to });
    if (status && type === 'carts' && view === 'carts') params.set('status', status);
    try {
      const res = await fetch(`/api/admin/cart-analytics/export.csv?${params}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'CSV export failed.');
      }
      const csv = await res.text();
      const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `thingly-cart-${type}-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'CSV export failed.', 'error');
    }
  };

  const saveThreshold = async () => {
    if (!authToken) return;
    setSavingThreshold(true);
    try {
      const res = await fetch('/api/admin/cart-analytics/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ abandonedAfterMinutes: thresholdDraft }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not save the abandonment threshold.');
      setThresholdDraft(body.abandonedAfterMinutes);
      toast('Abandoned-cart threshold saved.');
      await load(true);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save settings.', 'error');
    } finally {
      setSavingThreshold(false);
    }
  };

  const pagination = data?.pagination;
  const fromIndex = pagination && pagination.total > 0 ? (pagination.page - 1) * pagination.pageSize + 1 : 0;
  const toIndex = pagination ? Math.min(pagination.page * pagination.pageSize, pagination.total) : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold text-gray-900">Cart Analytics & Shopping Activity</h2>
          <p className="mt-1 text-sm text-gray-600">Persisted cart activity, product demand, and abandoned shopping sessions.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          {!reportDates && <label className="text-xs font-medium text-gray-600">Date range
            <select value={period} onChange={(event) => { setPeriod(event.target.value as Period); setPage(1); }} className="mt-1 block rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900">
              <option value="today">Today</option><option value="yesterday">Yesterday</option><option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option><option value="90d">Last 90 days</option><option value="custom">Custom range</option>
            </select>
          </label>}
          {!reportDates && period === 'custom' && <>
            <label className="text-xs font-medium text-gray-600">From<input type="date" value={customFrom} onChange={(event) => setCustomFrom(event.target.value)} className="mt-1 block rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm" /></label>
            <label className="text-xs font-medium text-gray-600">To<input type="date" value={customTo} onChange={(event) => setCustomTo(event.target.value)} className="mt-1 block rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm" /></label>
          </>}
          <button type="button" onClick={() => void load()} className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"><RefreshCw className="h-4 w-4" />Refresh</button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-gray-200">
        {tabs.filter((tab) => canExportContacts || ['overview', 'products'].includes(tab.id)).map((tab) => <button key={tab.id} type="button" onClick={() => chooseView(tab.id)} className={`border-b-2 px-3 py-2 text-sm font-semibold transition-colors ${view === tab.id ? 'border-[#4F46E5] text-[#4F46E5]' : 'border-transparent text-gray-500 hover:text-gray-900'}`}>{tab.label}</button>)}
        <span className="ml-auto hidden items-center gap-1.5 pb-2 text-[11px] text-gray-500 sm:inline-flex"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />Refreshes every 30 seconds</span>
      </div>

      {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"><span>{error}</span><button type="button" onClick={() => void load()} className="font-semibold underline">Retry</button></div>}
      {loading && !data ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }).map((_, index) => <div key={index} className="h-28 animate-pulse rounded-xl border border-gray-200 bg-white" />)}</div> : data && <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <Metric label="Active carts" value={data.summary.activeCarts.toLocaleString()} icon={ShoppingCart} caption={previous ? 'Previous period: ' + previous.summary.activeCarts : 'Items in current sessions'} />
          <Metric label="Abandoned carts" value={data.summary.abandonedCarts.toLocaleString()} icon={Timer} caption={previous ? 'Previous period: ' + previous.summary.abandonedCarts : 'After ' + data.abandonedAfterMinutes + ' minutes inactive'} />
          <Metric label="Unique shoppers" value={data.summary.uniqueCustomers.toLocaleString()} icon={Users} caption={previous ? 'Previous period: ' + previous.summary.uniqueCustomers : 'Registered users and anonymous sessions'} />
          <Metric label="Converted carts" value={String(data.cartStatusBreakdown.find((entry) => entry.status === 'CONVERTED')?.count ?? 0)} icon={ShoppingBag} caption={previous ? 'Previous period: ' + (previous.cartStatusBreakdown.find((entry) => entry.status === 'CONVERTED')?.count ?? 0) : 'Carts linked to an order'} />
          <Metric label="Products added" value={data.summary.productsAdded.toLocaleString()} icon={ShoppingBag} caption={`${data.summary.addToCartEvents.toLocaleString()} add actions · ${data.summary.activeCartQuantity} active / ${data.summary.abandonedCartQuantity} abandoned units`} />
          <Metric label="Total open cart value" value={formatCurrency(data.summary.potentialRevenue)} icon={TrendingUp} caption={previous ? 'Previous period: ' + formatCurrency(previous.summary.potentialRevenue) : 'Active and abandoned carts'} />
          <Metric label="Cart conversion" value={`${data.summary.conversionRate.toFixed(1)}%`} icon={Activity} caption={previous ? 'Previous period: ' + previous.summary.conversionRate.toFixed(1) + '%' : 'Converted carts in selected period'} />
        </div>

        {view === 'overview' && <div className="grid gap-4 xl:grid-cols-2">
          <ChartCard title="Cart additions over time" subtitle="Added quantity and order conversions">
            <ResponsiveContainer width="100%" height="100%"><AreaChart data={data.additionsOverTime}><CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" /><XAxis dataKey="date" tick={{ fontSize: 10 }} /><YAxis allowDecimals={false} tick={{ fontSize: 10 }} /><Tooltip /><Area type="monotone" dataKey="additions" name="Quantity added" stroke="#4F46E5" fill="#C7D2FE" /><Area type="monotone" dataKey="conversions" name="Conversions" stroke="#10B981" fill="#D1FAE5" /></AreaChart></ResponsiveContainer>
          </ChartCard>
          <ChartCard title="Most popular products" subtitle="Unique shopper count from cart additions">
            <ResponsiveContainer width="100%" height="100%"><BarChart data={data.products.slice(0, 8)} layout="vertical" margin={{ left: 12, right: 18 }}><CartesianGrid strokeDasharray="3 3" horizontal={false} /><XAxis type="number" allowDecimals={false} tick={{ fontSize: 10 }} /><YAxis type="category" dataKey="productName" width={135} tick={{ fontSize: 10 }} /><Tooltip /><Bar dataKey="uniqueCustomers" name="Unique shoppers" fill="#4F46E5" radius={[0, 5, 5, 0]} /></BarChart></ResponsiveContainer>
          </ChartCard>
          <ChartCard title="Cart status" subtitle="Carts with products in the selected range">
            <ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={data.cartStatusBreakdown} dataKey="count" nameKey="status" innerRadius={55} outerRadius={95} paddingAngle={3} label={({ name, value }) => `${name}: ${value}`}>{data.cartStatusBreakdown.map((entry, index) => <Cell key={entry.status} fill={chartColors[index % chartColors.length]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer>
          </ChartCard>
          <ChartCard title="Cart value distribution" subtitle="Current value in active and abandoned carts">
            <ResponsiveContainer width="100%" height="100%"><BarChart data={data.cartValueDistribution}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="label" tick={{ fontSize: 10 }} /><YAxis allowDecimals={false} tick={{ fontSize: 10 }} /><Tooltip /><Bar dataKey="count" name="Carts" fill="#F59E0B" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer>
          </ChartCard>
          <div className="rounded-xl border border-gray-200 bg-white p-5 xl:col-span-2">
            <div className="mb-3 flex items-center justify-between"><div><h3 className="font-semibold text-gray-900">Top product demand</h3><p className="text-xs text-gray-500">Cart activity is counted separately from purchased units.</p></div><button type="button" onClick={() => chooseView('products')} className="text-xs font-semibold text-[#4F46E5]">View product report <ExternalLink className="inline h-3 w-3" /></button></div>
            <DemandTable rows={data.products.slice(0, 8)} compact />
          </div>
        </div>}

        {(view === 'carts' || view === 'abandoned') && <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 p-4">
            <div><h3 className="font-semibold text-gray-900">{view === 'abandoned' ? 'Abandoned carts' : 'Shopping carts'}</h3><p className="text-xs text-gray-500">{pagination?.total.toLocaleString()} matching carts · updated from persisted activity</p></div>
            <div className="flex flex-wrap items-center gap-2"><SearchField value={query} onChange={setQuery} placeholder="Search customer or cart ID" />{view === 'carts' && <select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs"><option value="">All statuses</option><option value="ACTIVE">Active</option><option value="ABANDONED">Abandoned</option><option value="CONVERTED">Converted</option></select>}{canExportContacts && <button type="button" onClick={() => void exportCsv('carts')} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-xs font-semibold hover:bg-gray-50"><Download className="h-3.5 w-3.5" />Export CSV</button>}</div>
          </div>
          {data.carts.length === 0 ? <EmptyState title="No carts found" text="Cart activity will appear here as shoppers add products." /> : <div className="divide-y divide-gray-100">{data.carts.map((cart) => <button type="button" key={cart.id} onClick={() => void openCart(cart)} className="w-full p-4 text-left transition-colors hover:bg-gray-50">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2"><span className="font-semibold text-gray-900">{cart.customerName || 'Guest shopper'}</span><StatusBadge status={cart.status} /><span className="font-mono-num text-[11px] text-gray-400">{cart.id}</span></div>
                <p className="mt-1 text-xs text-gray-600">{cart.customerEmail || 'No email yet'} · {cart.customerPhone || 'No phone yet'} · {cart.customerType === 'REGISTERED' ? `Customer ID ${cart.userId}` : 'Guest session'}</p>
                <div className="mt-3 flex flex-wrap gap-2">{cart.items.map((item) => <span key={item.id} className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white p-1.5 pr-2.5 text-xs text-gray-700">
                  <img src={item.productImage} alt="" className="h-9 w-9 rounded-md bg-gray-100 object-cover" loading="lazy" /><span className="max-w-52"><span className="block truncate font-medium">{item.productName}{item.variantName ? ` · ${item.variantName}` : ''}</span><span className="text-[11px] text-gray-500">{item.quantity} × {formatCurrency(item.unitPrice)}</span></span>
                </span>)}</div>
              </div>
              <div className="flex shrink-0 flex-wrap gap-x-5 gap-y-2 text-xs text-gray-600 lg:justify-end"><span><strong className="block text-[10px] uppercase tracking-wide text-gray-400">Cart value</strong><span className="font-mono-num font-bold text-gray-900">{formatCurrency(cart.totalValue)}</span></span><span><strong className="block text-[10px] uppercase tracking-wide text-gray-400">Last activity</strong>{elapsed(cart.lastActivityAt)} ago</span><span><strong className="block text-[10px] uppercase tracking-wide text-gray-400">Added</strong>{shortDate(cart.createdAt)}</span>{view === 'abandoned' && <span><strong className="block text-[10px] uppercase tracking-wide text-gray-400">Previous buyer</strong>{cart.hasPreviousPurchase ? 'Yes' : 'No'}</span>}</div>
            </div>
          </button>)}</div>}
          <Pagination from={fromIndex} to={toIndex} total={pagination?.total || 0} page={page} onPage={setPage} />
        </section>}

        {view === 'products' && <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 p-4"><div><h3 className="font-semibold text-gray-900">Product demand ranking</h3><p className="text-xs text-gray-500">Add actions, current carts, abandoned carts, and paid purchases are distinct measures.</p></div><div className="flex flex-wrap gap-2"><select value={sort} onChange={(event) => { setSort(event.target.value); setPage(1); }} className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs"><option value="uniqueCustomers">Most unique shoppers</option><option value="quantity">Highest quantity added</option><option value="activeCarts">Most active carts</option><option value="abandonedCarts">Most abandoned carts</option><option value="potentialRevenue">Highest potential revenue</option><option value="conversionRate">Highest conversion rate</option></select>{canExportContacts && <button type="button" onClick={() => void exportCsv('carts')} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-xs font-semibold hover:bg-gray-50"><Download className="h-3.5 w-3.5" />Export carts</button>}</div></div>
          {data.products.length === 0 ? <EmptyState title="No product additions in this period" text="Choose a wider date range or check again after shoppers add products." /> : <DemandTable rows={data.products} />}
          <Pagination from={fromIndex} to={toIndex} total={pagination?.total || 0} page={page} onPage={setPage} />
        </section>}

        {view === 'customers' && <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 p-4"><div><h3 className="font-semibold text-gray-900">Customer shopping behaviour</h3><p className="text-xs text-gray-500">Guest identity is session-based until the shopper supplies contact details.</p></div><div className="flex flex-wrap gap-2"><SearchField value={query} onChange={setQuery} placeholder="Name, email, phone or ID" />{canExportContacts && <button type="button" onClick={() => void exportCsv('customers')} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-xs font-semibold hover:bg-gray-50"><Download className="h-3.5 w-3.5" />Export CSV</button>}</div></div>
          {data.customers.length === 0 ? <EmptyState title="No shoppers found" text="Try another search or date range." /> : <div className="overflow-x-auto"><table className="w-full min-w-[980px] text-left text-xs"><thead className="bg-gray-50 text-[10px] uppercase tracking-wide text-gray-500"><tr>{['Customer', 'Products added', 'Unique products', 'Current cart', 'Orders', 'Total spent', 'First activity', 'Last activity', 'Status'].map((label) => <th key={label} className="px-4 py-3 font-semibold">{label}</th>)}</tr></thead><tbody className="divide-y divide-gray-100">{data.customers.map((customer) => <tr key={customer.customerKey} className="hover:bg-gray-50"><td className="px-4 py-3"><button type="button" onClick={() => void openCustomerHistory(customer)} className="text-left"><span className="font-semibold text-gray-900 hover:text-[#4F46E5]">{customer.name}</span><span className="block text-gray-500">{customer.email || 'No email'} · {customer.phone || 'No phone'}</span><span className="block font-mono-num text-[10px] text-gray-400">{customer.customerId || customer.customerKey}</span></button></td><td className="px-4 py-3 font-mono-num">{customer.productsAdded}</td><td className="px-4 py-3 font-mono-num">{customer.uniqueProducts}</td><td className="px-4 py-3 font-mono-num">{formatCurrency(customer.currentCartValue)}</td><td className="px-4 py-3 font-mono-num">{customer.totalOrders}</td><td className="px-4 py-3 font-mono-num">{formatCurrency(customer.totalSpent)}</td><td className="px-4 py-3">{shortDate(customer.firstActivityAt)}</td><td className="px-4 py-3">{shortDate(customer.lastActivityAt)}</td><td className="px-4 py-3"><StatusBadge status={customer.status} /></td></tr>)}</tbody></table></div>}
          <Pagination from={fromIndex} to={toIndex} total={pagination?.total || 0} page={page} onPage={setPage} />
        </section>}

        <section className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between"><div><h3 className="text-sm font-semibold text-gray-900">Abandoned cart rule</h3><p className="text-xs text-gray-500">A cart becomes abandoned only after this much inactivity. It can become active again when the shopper returns.</p></div><div className="flex items-center gap-2"><label className="sr-only" htmlFor="cart-abandonment-minutes">Minutes of inactivity</label><input id="cart-abandonment-minutes" type="number" min={10} max={10080} value={thresholdDraft} onChange={(event) => setThresholdDraft(Number(event.target.value))} className="w-28 rounded-lg border border-gray-300 px-3 py-2 text-sm" /><span className="text-xs text-gray-500">minutes</span><button type="button" disabled={savingThreshold || thresholdDraft < 10 || thresholdDraft > 10080} onClick={() => void saveThreshold()} className="rounded-lg bg-gray-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{savingThreshold ? 'Saving…' : 'Save rule'}</button></div></section>
        <p className="text-right text-[10px] text-gray-400">Last updated {shortDate(data.generatedAt)} · Values in Bangladeshi taka</p>
      </>}

      {customerHistory && <div className="fixed inset-0 z-[80] flex justify-end"><button type="button" aria-label="Close customer history" className="absolute inset-0 bg-black/40" onClick={() => setCustomerHistory(null)} /><aside role="dialog" aria-modal="true" aria-labelledby="customer-history-title" className="relative z-10 flex h-full w-full max-w-xl flex-col overflow-y-auto bg-white shadow-2xl"><div className="sticky top-0 flex items-center justify-between border-b border-gray-200 bg-white p-5"><div><h2 id="customer-history-title" className="font-display text-lg font-semibold text-gray-900">Shopping history</h2><p className="text-xs text-gray-500">{customerHistory.name}</p></div><button type="button" onClick={() => setCustomerHistory(null)} aria-label="Close" className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"><X className="h-5 w-5" /></button></div>{customerHistoryLoading ? <div className="p-6 text-sm text-gray-500">Loading customer history…</div> : customerHistory.carts.length === 0 ? <EmptyState title="No cart history" text="This customer has no persisted cart sessions yet." /> : <div className="divide-y divide-gray-100">{customerHistory.truncated && <p className="p-4 text-xs text-amber-800">Showing the 100 most recent cart sessions.</p>}{customerHistory.carts.map((cart) => <button key={cart.id} type="button" onClick={() => { setCustomerHistory(null); void openCart(cart); }} className="block w-full p-4 text-left hover:bg-gray-50"><div className="flex items-center justify-between gap-2"><StatusBadge status={cart.status} /><span className="font-mono-num text-xs font-semibold text-gray-900">{formatCurrency(cart.totalValue)}</span></div><p className="mt-2 text-xs text-gray-700">{cart.items.length} product lines · Last activity {shortDate(cart.lastActivityAt)}</p><p className="mt-1 font-mono-num text-[10px] text-gray-400">{cart.id}{cart.orderNumber ? ` · Order ${cart.orderNumber}` : ''}</p></button>)}</div>}</aside></div>}

      {selectedCart && <div className="fixed inset-0 z-[80] flex justify-end"><button type="button" aria-label="Close cart details" className="absolute inset-0 bg-black/40" onClick={() => setSelectedCart(null)} /><aside role="dialog" aria-modal="true" aria-labelledby="cart-detail-title" className="relative z-10 flex h-full w-full max-w-xl flex-col overflow-y-auto bg-white shadow-2xl"><div className="sticky top-0 flex items-center justify-between border-b border-gray-200 bg-white p-5"><div><h2 id="cart-detail-title" className="font-display text-lg font-semibold text-gray-900">Cart details</h2><p className="font-mono-num text-[11px] text-gray-400">{selectedCart.id}</p></div><button type="button" onClick={() => setSelectedCart(null)} aria-label="Close" className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"><X className="h-5 w-5" /></button></div>{detailLoading ? <div className="p-6 text-sm text-gray-500">Loading cart activity…</div> : <div className="space-y-6 p-5"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold text-gray-900">{selectedCart.customerName || 'Guest shopper'}</p><p className="text-xs text-gray-600">{selectedCart.customerEmail || 'No email'} · {selectedCart.customerPhone || 'No phone'}</p><p className="font-mono-num text-[10px] text-gray-400">{selectedCart.userId || 'Guest session'}</p></div><StatusBadge status={selectedCart.status} /></div><div className="rounded-xl bg-gray-50 p-4"><div className="flex justify-between text-xs"><span>Cart value</span><strong className="font-mono-num text-gray-900">{formatCurrency(selectedCart.totalValue)}</strong></div><div className="mt-2 grid grid-cols-2 gap-2 text-[11px] text-gray-600"><span>Created: {shortDate(selectedCart.createdAt)}</span><span>Last activity: {shortDate(selectedCart.lastActivityAt)}</span><span>Inactive: {elapsed(selectedCart.lastActivityAt)}</span><span>Previous purchase: {selectedCart.hasPreviousPurchase ? 'Yes' : 'No'}</span></div>{selectedCart.orderNumber && <p className="mt-2 text-xs text-emerald-700">Converted to order {selectedCart.orderNumber}</p>}</div><div><h3 className="mb-2 text-sm font-semibold text-gray-900">Products</h3><div className="divide-y divide-gray-100 rounded-xl border border-gray-200">{selectedCart.items.map((item) => <div key={item.id} className="flex items-center gap-3 p-3"><img src={item.productImage} alt="" className="h-14 w-14 rounded-lg bg-gray-100 object-cover" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-gray-900">{item.productName}</p><p className="text-xs text-gray-500">{item.variantName || item.productSku} · Qty {item.quantity} · Added {shortDate(item.firstAddedAt)}</p></div><span className="font-mono-num text-sm font-semibold">{formatCurrency(item.unitPrice * item.quantity)}</span></div>)}</div></div><div><h3 className="mb-2 text-sm font-semibold text-gray-900">Activity history</h3>{selectedCart.activities?.length ? <ol className="space-y-3 border-l border-gray-200 pl-4">{selectedCart.activities.map((event) => <li key={event.id} className="relative text-xs"><span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-indigo-500 ring-4 ring-white" /><p className="font-semibold text-gray-800">{event.type.replaceAll('_', ' ')}</p><p className="text-gray-500">{event.productName || 'Cart'}{event.variantName ? ` · ${event.variantName}` : ''}{event.quantity ? ` · Qty ${event.quantity}` : ''} · {shortDate(event.createdAt)}</p></li>)}</ol> : <p className="text-xs text-gray-500">No activity history recorded.</p>}</div></div>}</aside></div>}
    </div>
  );
}

function Metric({ label, value, icon: Icon, caption }: { label: string; value: string; icon: typeof Activity; caption: string }) {
  return <div className="rounded-xl border border-gray-200 bg-white p-4"><div className="flex items-start justify-between"><div><p className="text-xs font-medium text-gray-500">{label}</p><p className="mt-2 font-mono-num text-2xl font-bold text-gray-900">{value}</p></div><span className="rounded-lg bg-indigo-50 p-2 text-[#4F46E5]"><Icon className="h-4 w-4" /></span></div><p className="mt-2 text-[11px] text-gray-500">{caption}</p></div>;
}

function ChartCard({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return <section className="rounded-xl border border-gray-200 bg-white p-4"><h3 className="text-sm font-semibold text-gray-900">{title}</h3><p className="mb-3 text-[11px] text-gray-500">{subtitle}</p><div className="h-64">{children}</div></section>;
}

function DemandTable({ rows, compact = false }: { rows: CartAnalyticsResponse['products']; compact?: boolean }) {
  return <div className="overflow-x-auto"><table className={`w-full min-w-[940px] text-left text-xs ${compact ? '' : 'min-w-[1200px]'}`}><thead className="bg-gray-50 text-[10px] uppercase tracking-wide text-gray-500"><tr>{['Product', 'Unique shoppers', 'Quantity added', 'Active carts / units', 'Abandoned carts / units', 'Paid orders', 'Conversion', 'Potential revenue'].map((label) => <th key={label} className="px-3 py-2.5 font-semibold">{label}</th>)}</tr></thead><tbody className="divide-y divide-gray-100">{rows.map((row) => <tr key={row.productId} className="hover:bg-gray-50"><td className="px-3 py-2.5"><div className="flex items-center gap-2"><img src={row.productImage} alt="" className="h-9 w-9 rounded-md bg-gray-100 object-cover" /><span className="max-w-52 truncate font-semibold text-gray-900">{row.productName}</span></div></td><td className="px-3 py-2.5 font-mono-num">{row.uniqueCustomers}</td><td className="px-3 py-2.5 font-mono-num">{row.totalQuantityAdded}</td><td className="px-3 py-2.5 font-mono-num">{row.activeCarts}<span className="text-gray-400"> · {row.activeQuantity} units</span></td><td className="px-3 py-2.5 font-mono-num">{row.abandonedCarts}<span className="text-gray-400"> · {row.abandonedQuantity} units</span></td><td className="px-3 py-2.5 font-mono-num">{row.successfulPurchases}<span className="text-gray-400"> · {row.purchasedQuantity} units</span></td><td className="px-3 py-2.5 font-mono-num">{row.conversionRate.toFixed(1)}%</td><td className="px-3 py-2.5 font-mono-num font-semibold">{formatCurrency(row.potentialRevenue)}</td></tr>)}</tbody></table>{rows.length === 0 && <p className="p-5 text-center text-xs text-gray-500">No product demand data for this period.</p>}</div>;
}

function SearchField({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return <label className="relative"><Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" /><input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className="w-56 rounded-lg border border-gray-300 py-2 pl-8 pr-3 text-xs focus:border-indigo-500 focus:outline-none" /></label>;
}

function StatusBadge({ status }: { status: string }) {
  const tone = status === 'ACTIVE' ? 'bg-emerald-50 text-emerald-700' : status === 'ABANDONED' ? 'bg-amber-50 text-amber-800' : status === 'CONVERTED' || status === 'EXISTING_CUSTOMER' ? 'bg-indigo-50 text-indigo-700' : 'bg-gray-100 text-gray-600';
  return <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${tone}`}>{status.replaceAll('_', ' ')}</span>;
}

function Pagination({ from, to, total, page, onPage }: { from: number; to: number; total: number; page: number; onPage: (page: number) => void }) {
  const maxPage = Math.max(1, Math.ceil(total / 25));
  return <div className="flex items-center justify-between border-t border-gray-200 px-4 py-3 text-xs text-gray-500"><span>{from}–{to} of {total.toLocaleString()}</span><div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className="rounded-lg border border-gray-300 px-3 py-1.5 font-semibold text-gray-700 disabled:opacity-40"><ArrowDown className="mr-1 inline h-3 w-3 rotate-90" />Previous</button><button type="button" disabled={page >= maxPage} onClick={() => onPage(page + 1)} className="rounded-lg border border-gray-300 px-3 py-1.5 font-semibold text-gray-700 disabled:opacity-40">Next<ArrowUp className="ml-1 inline h-3 w-3 rotate-90" /></button></div></div>;
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return <div className="p-12 text-center"><ShoppingBag className="mx-auto h-8 w-8 text-gray-300" /><h3 className="mt-3 text-sm font-semibold text-gray-900">{title}</h3><p className="mt-1 text-xs text-gray-500">{text}</p></div>;
}
