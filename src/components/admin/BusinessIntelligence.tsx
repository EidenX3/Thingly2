import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { BusinessAnalyticsService } from '../../../server/business-analytics.ts';
import { useStore } from '../../context/StoreContext.tsx';
import { formatCurrency } from '../../lib/catalog-utils.ts';
import { comparisonRange, periods, reportRange, salesBuckets, type Period, type ReportRange } from '../../lib/business-report-dates.ts';
import type { CartAnalyticsResponse, ShoppingCartAnalytics } from '../../lib/types.ts';
import { AdminCartAnalytics } from './AdminCartAnalytics.tsx';
import { BusinessExportCentre } from './BusinessExportCentre.tsx';
import { BusinessAnalyst } from './BusinessAnalyst.tsx';

const base = '/admin/business-intelligence';
const api = '/api/admin/analytics';
const expenseApi = '/api/admin/expenses';
const input = 'rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm';
const button = 'rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-40';
const panel = 'min-w-0 rounded-xl border border-gray-200 bg-white p-4';
const money = (value: number | null) => value === null ? 'Unavailable' : formatCurrency(value);
const count = (value: number) => value.toLocaleString('en-BD');
const date = (value: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', dateStyle: 'medium' }).format(new Date(value));
type Result<K extends keyof BusinessAnalyticsService> = Awaited<ReturnType<BusinessAnalyticsService[K]>>;
type SalesData = Result<'getSales'>;
type CustomersData = Result<'getCustomers'>;
type Customer = CustomersData['customers'][number];
type OrderData = Omit<Result<'getSalesOrders'>, 'orders'> & {
  orders: (Omit<Result<'getSalesOrders'>['orders'][number], 'createdAt'> & { createdAt: string })[];
};
type Expense = { id: string; categoryId: string; category: { name: string }; amount: string; description: string; reference: string | null; incurredAt: string };
type Params = Record<string, string | number>;
const coreTabs = { overview: 'Overview', sales: 'Sales & Revenue', customers: 'Customer Analytics', products: 'Product Intelligence', cart: 'Cart Analytics', profit: 'Profit & Expenses', exports: 'Reports & Export', analyst: 'AI Business Analyst' };
const advancedViews = {
  funnel: { label: 'Shopping Funnel', options: {} },
  marketing: { label: 'Marketing', options: { campaigns: 'Campaigns', sources: 'Campaign sources and media', coupons: 'Coupons' } },
  inventory: { label: 'Inventory', options: { velocity: 'Sales velocity', stock: 'Current stock', low: 'Low stock', out: 'Out of stock', movements: 'Movement history', restocks: 'Restocks', adjustments: 'Adjustments' } },
  delivery: { label: 'Delivery & Couriers', options: { carriers: 'Couriers', districts: 'Districts' } },
  discovery: { label: 'Search & Wishlist', options: { terms: 'Search terms', products: 'Products opened from search', wishlist: 'Wishlist', options: 'Size and color labels' } },
  returns: { label: 'Returns & Cancellations', options: { trend: 'Daily trend', reasons: 'Recorded reasons', products: 'Returned products' } },
  location: { label: 'Customer Location', options: { districts: 'Districts', divisions: 'Divisions', products: 'Products by district' } },
  ga: { label: 'Website & GA4', options: { sources: 'Traffic sources', channels: 'Channels', landing: 'Landing pages', pages: 'Popular pages', devices: 'Devices', geography: 'Countries', campaigns: 'Campaigns' } },
};
type AdvancedTab = keyof typeof advancedViews;
type AdvancedResult = {
  definition: string; total: number; page: number; pageSize: number;
  metrics: { label: string; current: number | null; previous: number | null; format: 'count' | 'money' | 'percent' | 'days' }[];
  rows: Record<string, string | number | null>[];
};
type GAStatus = { enabled: boolean; propertyId: string; credentialsConfigured: boolean };

function AdvancedReport({ module, range }: { module: AdvancedTab; range: ReportRange }) {
  const { user, authToken } = useStore();
  const [view, setView] = useState(Object.keys(advancedViews[module].options)[0] ?? '');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [sort, setSort] = useState(module === 'inventory' ? 'highest' : module === 'returns' ? 'name' : 'highest');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({ search: '', productId: '', categoryId: '', source: '', campaign: '', device: '' });
  const [selected, setSelected] = useState<number>();
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const statusReport = useReport<GAStatus>(module === 'ga' ? '/api/admin/bi/ga4/status' : null, revision);
  const gaReady = Boolean(statusReport.value?.enabled && statusReport.value.propertyId && statusReport.value.credentialsConfigured);
  const ga = useReport<{ report: AdvancedResult | null }>(module === 'ga' && gaReady ? url('/api/admin/bi/ga4/report', { ...range, view, page }) : null, revision);
  const report = useReport<AdvancedResult>(module === 'ga' ? null : url('/api/admin/bi/' + module, { ...range, view, page, sort, ...filters }), revision);
  const categories = useReport<{ categories: { id: string; name: string }[] }>(module === 'inventory' || module === 'funnel' ? '/api/admin/analytics/product-categories' : null);
  const settings = user?.permissions?.includes('manage_settings');
  const orders = user?.permissions?.includes('manage_orders');

  async function save(path: string, method: string, payload?: object) {
    if (!authToken || busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await request(authToken, '/api/admin/bi/' + path, { method, ...(payload ? { body: JSON.stringify(payload) } : {}) });
      setStatus(path === 'ga4/test' ? 'Google Analytics Data API connected successfully.' : 'Saved.');
      setRevision((current) => current + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  }

  const showReport = (data: AdvancedResult) => {
    const fields = [...new Set(data.rows.flatMap(Object.keys))];
    const label = (key: string) => key === 'label' ? 'Name' : key === 'value' ? ({
      funnel: 'Carts', marketing: view === 'coupons' ? 'Orders' : 'Observed sessions', inventory: view === 'velocity' ? 'Units sold' : 'Units',
      delivery: 'Orders', discovery: 'Events', returns: view === 'products' ? 'Units' : 'Records', location: view === 'products' ? 'Units sold' : 'Orders', ga: 'Sessions',
    }[module]) : key.replace(/[A-Z]/g, (value) => ' ' + value.toLowerCase());
    const format = (key: string, value: string | number | null) => {
      if (value == null) return '—';
      if (typeof value !== 'number') return value;
      if (/revenue|netSales|valuation|cost|refund|discount|averageOrder/i.test(key) && key !== 'unknownCostUnits') return money(value);
      if (/rate|conversion/i.test(key)) return value.toFixed(1) + '%';
      return Number.isInteger(value) ? count(value) : value.toFixed(2);
    };
    const row = selected === undefined ? undefined : data.rows[selected];
    return <div className="space-y-4">
      <p className={panel + ' text-sm text-gray-600'}>{data.definition}</p>
      <Grid>{data.metrics.map((item) => <Metric key={item.label} label={item.label} value={item.current} previous={item.previous} definition={data.definition} kind={item.format === 'days' ? 'count' : item.format} />)}</Grid>
      {module === 'inventory' && Number(data.metrics.find((item) => item.label.startsWith('Low stock'))?.current) > 0 &&
        <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Some products are at or below the low stock threshold.</p>}
      <Chart title={advancedViews[module].label + ' · ' + label('value')} rows={data.rows.slice(0,12)} name="label" series={[
        { key: 'value', label: label('value') }, ...(module === 'funnel' ? [{ key: 'previous', label: 'Previous period' }] : []),
      ]} />
      {row && <section className={panel}><button className={button} onClick={() => setSelected(undefined)}>Close breakdown</button>
        <h3 className="mt-2 font-semibold">{row.label}</h3><dl className="mt-2 grid gap-2 sm:grid-cols-3">{fields.filter((field) => field !== 'label').map((field) => <div key={field}><dt className="text-xs text-gray-600">{label(field)}</dt><dd>{format(field,row[field])}</dd></div>)}</dl>
      </section>}
      <Table title="Report breakdown" headers={fields.map(label)} rows={data.rows.map((row,index) => ({ key: row.label + ':' + index, cells: fields.map((field) =>
        field === 'label' ? <button className="text-indigo-700 underline" onClick={() => setSelected(index)}>{row.label}</button> : format(field,row[field]),
      ) }))} />
      <Pages page={data.page} size={data.pageSize} total={data.total} onPage={(value) => { setSelected(undefined); setPage(value); }} />
    </div>;
  };

  return <section className="space-y-4">
    {(error || status) && <p className={panel} role={error ? 'alert' : 'status'}>{error || status}</p>}
    {module === 'ga' && <Load report={statusReport}>{(data) => <section className={panel + ' space-y-3'}>
      <h3 className="font-semibold">Google Analytics 4 connection</h3>
      <p className="text-sm">{data.credentialsConfigured ? 'Server credentials are configured.' : 'Add GA4_CLIENT_EMAIL and GA4_PRIVATE_KEY in the server environment.'} {data.enabled ? 'Reporting enabled.' : 'Reporting disabled.'}</p>
      {settings && <form key={data.propertyId + String(data.enabled)} className="flex flex-wrap items-end gap-3" onSubmit={(event) => {
        event.preventDefault(); const form = new FormData(event.currentTarget);
        void save('ga4/status','PUT',{ propertyId: form.get('propertyId'), enabled: form.has('enabled') });
      }}>
        <label className="grid gap-1 text-sm">Numeric property ID<input className={input} name="propertyId" required inputMode="numeric" pattern="[0-9]{1,20}" defaultValue={data.propertyId} /></label>
        <label className="pb-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={data.enabled} /> Enable reporting</label>
        <button className={button} disabled={busy}>Save</button>
        <button className={button} type="button" disabled={busy || !data.propertyId || !data.credentialsConfigured} onClick={() => void save('ga4/test','POST')}>Test connection</button>
      </form>}
    </section>}</Load>}
    <div className="flex flex-wrap items-end gap-3">
      {Object.keys(advancedViews[module].options).length > 0 && <Select label="Breakdown" options={advancedViews[module].options} value={view} onChange={(current) => { setPage(1); setView(current); setSelected(undefined); }} />}
      {module !== 'funnel' && module !== 'ga' && <>
        <Select label="Sort" value={sort} onChange={(value) => { setSort(value); setPage(1); setSelected(undefined); }} options={{ highest: 'Highest count or value', lowest: 'Lowest count or value', name: 'Name or date' }} />
        <form className="flex items-end gap-2" onSubmit={(event) => { event.preventDefault(); setPage(1); setSelected(undefined); setFilters({ ...filters, search: search.trim() }); }}>
          <label className="grid gap-1 text-xs">Find in breakdown<input className={input} maxLength={200} value={search} onChange={(event) => setSearch(event.target.value)} /></label><button className={button}>Search</button>
        </form>
      </>}
    </div>
    {(module === 'funnel' || module === 'inventory') && <form key={module} className={panel + ' flex flex-wrap items-end gap-3'} onSubmit={(event) => {
      event.preventDefault(); const form = new FormData(event.currentTarget); setPage(1);
      setFilters((current) => ({ ...current, ...Object.fromEntries(form.entries()) }));
    }}>
      <label className="grid gap-1 text-xs">Product ID<input className={input} name="productId" /></label>
      <label className="grid gap-1 text-xs">Category<select className={input} name="categoryId"><option value="">All categories</option>{categories.value?.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
      {module === 'funnel' && <><label className="grid gap-1 text-xs">Device<select className={input} name="device"><option value="">All devices</option><option>desktop</option><option>mobile</option><option>tablet</option></select></label>
        <label className="grid gap-1 text-xs">Traffic source<input className={input} name="source" /></label><label className="grid gap-1 text-xs">Campaign<input className={input} name="campaign" /></label></>}
      <button className={button}>Apply filters</button>
    </form>}
    {module === 'inventory' && settings && <form className={panel + ' flex flex-wrap items-end gap-3'} onSubmit={(event) => {
      event.preventDefault(); void save('inventory/threshold','PUT',{ threshold: Number(new FormData(event.currentTarget).get('threshold')) });
    }}><label className="grid gap-1 text-xs">Low stock threshold<input className={input} type="number" name="threshold" min="1" max="10000" required /></label><button className={button} disabled={busy}>Save threshold</button></form>}
    {module === 'marketing' && <p className="text-sm text-gray-600">Record advertising costs in Profit &amp; Expenses using the Marketing category. Enter the exact UTM campaign name as the reference.</p>}
    {((module === 'delivery' || module === 'returns') && orders) && <OperationsEntry mode={module} save={save} busy={busy} revision={revision} />}
    {module === 'ga' ? gaReady && <Load report={ga}>{(data) => data.report && showReport(data.report)}</Load> : <Load report={report}>{showReport}</Load>}
  </section>;
}

function OperationsEntry({ mode, save, busy, revision }: {
  mode: 'delivery' | 'returns'; busy: boolean; revision: number; save: (path: string, method: string, payload: object) => Promise<void>;
}) {
  const [orderNumber, setOrderNumber] = useState('');
  const order = useReport<{
    orderNumber: string; trackingCarrier?: string; items: { id: string; productName: string; variantName?: string; quantity: number }[];
    courierReport: { outcome: string; reason?: string; deliveryCost?: string; returnCost?: string; dispatchedAt?: string; resolvedAt?: string } | null;
  }>(orderNumber ? url('/api/admin/bi/courier/order', { orderNumber }) : null, revision);
  const toLocal = (value?: string) => value ? new Date(Date.parse(value) + 21600000).toISOString().slice(0,16) : '';
  return <section className={panel + ' space-y-3'}>
    <h3 className="font-semibold">{mode === 'delivery' ? 'Record courier outcome' : 'Record received return'}</h3>
    <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
      event.preventDefault(); setOrderNumber(String(new FormData(event.currentTarget).get('orderNumber')).trim().toUpperCase());
    }}><label className="grid gap-1 text-xs">Order number<input className={input} name="orderNumber" placeholder="TH-…" required /></label><button className={button}>Find order</button></form>
    {orderNumber && <Load report={order}>{(data) => <form key={data.orderNumber + ':' + revision} className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const get = (key: string) => String(form.get(key) ?? '');
      const timestamp = (key: string) => get(key) ? new Date(get(key) + ':00+06:00').toISOString() : undefined;
      const cost = (key: string) => get(key) ? Number(get(key)) : undefined;
      const reason = get('reason').trim() || undefined;
      if (mode === 'delivery') void save('courier/report','PUT',{ orderNumber, outcome: get('outcome'), reason, dispatchedAt: timestamp('dispatchedAt'), resolvedAt: timestamp('resolvedAt'), deliveryCost: cost('deliveryCost'), returnCost: cost('returnCost') });
      else void save('returns/receive','POST',{ orderNumber, orderItemId: get('orderItemId'), reason, quantity: Number(get('quantity')) });
    }}>
      {mode === 'delivery' ? <>
        <label className="grid gap-1 text-xs">Outcome<select className={input} name="outcome" defaultValue={data.courierReport?.outcome ?? 'PENDING'}>{['PENDING','DELIVERED','FAILED','CANCELLED','RETURNED'].map((state) => <option key={state}>{state}</option>)}</select></label>
        <label className="grid gap-1 text-xs">Dispatched (Dhaka)<input className={input} type="datetime-local" name="dispatchedAt" defaultValue={toLocal(data.courierReport?.dispatchedAt)} /></label>
        <label className="grid gap-1 text-xs">Outcome time (Dhaka)<input className={input} type="datetime-local" name="resolvedAt" defaultValue={toLocal(data.courierReport?.resolvedAt)} /></label>
        <label className="grid gap-1 text-xs">Delivery cost (৳)<input className={input} type="number" step=".01" min="0" name="deliveryCost" defaultValue={data.courierReport?.deliveryCost} /></label>
        <label className="grid gap-1 text-xs">Return cost (৳)<input className={input} type="number" step=".01" min="0" name="returnCost" defaultValue={data.courierReport?.returnCost} /></label>
      </> : <>
        <label className="grid gap-1 text-xs">Order item<select className={input} name="orderItemId" required>{data.items.map((item) => <option key={item.id} value={item.id}>{item.productName} {item.variantName} · {item.quantity} ordered</option>)}</select></label>
        <label className="grid gap-1 text-xs">Quantity received<input className={input} type="number" min="1" max="99" name="quantity" required /></label>
      </>}
      <label className="grid gap-1 text-xs">Reason<input className={input} name="reason" list={mode === 'delivery' ? 'courier-reasons' : undefined} maxLength={200} required={mode === 'returns'} defaultValue={mode === 'delivery' ? data.courierReport?.reason : ''} /></label>
      {mode === 'delivery' && <datalist id="courier-reasons"><option value="Customer refused" /><option value="Recipient unavailable" /><option value="Address incomplete" /><option value="Customer cancelled" /></datalist>}
      <div><button className={button} disabled={busy}>Save {mode === 'delivery' ? 'courier outcome' : 'received return'}</button></div>
    </form>}</Load>}
  </section>;
}
const tabs = { ...coreTabs, ...Object.fromEntries(Object.entries(advancedViews).map(([id, page]) => [id, page.label])) } as typeof coreTabs & Record<AdvancedTab, string>;
type Tab = keyof typeof tabs;

function url(path: string, params: Params) {
  return path + '?' + new URLSearchParams(Object.entries(params).filter(([, value]) => value !== '').map(([key, value]) => [key, String(value)]));
}

async function request<T>(token: string, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...init, headers: { Authorization: 'Bearer ' + token, ...(init?.body ? { 'Content-Type': 'application/json' } : {}) } });
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) throw new Error(data?.error || 'The report could not be loaded.');
  return data as T;
}

function useReport<T>(path: string | null, revision = 0) {
  const { authToken } = useStore();
  const [state, setState] = useState<{ key: string; token: string; value?: T; error?: string }>();
  const [retry, setRetry] = useState(0);
  const key = JSON.stringify([path, revision, retry]);
  useEffect(() => {
    if (!path || !authToken) return;
    const controller = new AbortController();
    request<T>(authToken, path, { signal: controller.signal }).then(
      (value) => { if (!controller.signal.aborted) setState({ key, token: authToken, value }); },
      (error: Error) => { if (!controller.signal.aborted) setState({ key, token: authToken, error: error.message }); },
    );
    return () => controller.abort();
  }, [authToken, key, path]);
  return { ...(state?.key === key && state.token === authToken ? state : undefined), retry: () => setRetry((value) => value + 1) };
}

function Load<T>({ report, children }: { report: ReturnType<typeof useReport<T>>; children: (data: T) => ReactNode }) {
  if (report.error) return <div className={panel} role="alert"><p>{report.error}</p><button className={button} onClick={report.retry}>Retry</button></div>;
  if (report.value === undefined) return <div aria-label="Loading report" role="status" className="grid gap-3 sm:grid-cols-2"><div className={panel + ' h-32 animate-pulse bg-gray-100'} /><div className={panel + ' h-32 animate-pulse bg-gray-100'} /></div>;
  return children(report.value);
}

function Metric({ label, value, previous, definition, href, kind = 'count' }: {
  label: string; value: number | null; previous?: number | null; definition: string; href?: string; kind?: 'count' | 'money' | 'percent';
}) {
  const { navigate } = useStore();
  const show = (number: number | null) => number === null ? 'Unavailable' : kind === 'money' ? money(number) : kind === 'percent' ? number.toFixed(1) + '%' : count(number);
  const change = value === 0 && previous === 0 ? 0
    : value !== null && previous != null && previous !== 0 ? 100 * (value - previous) / Math.abs(previous) : null;
  const content = <><p className="text-xs font-semibold text-gray-600">{label} <span aria-label={definition} title={definition} tabIndex={href ? undefined : 0}>ⓘ</span></p>
    <p className="mt-2 text-xl font-bold text-gray-900">{show(value)}</p>
    {previous !== undefined && <p className="mt-2 text-xs text-gray-600">{change === null ? 'Change unavailable' : (change > 0 ? '↑ ' : change < 0 ? '↓ ' : '→ ') + Math.abs(change).toFixed(1) + '%'} · Previous {show(previous)}</p>}</>;
  return href ? <button title={definition} onClick={() => navigate(base + '/' + href)} className={panel + ' text-left hover:border-indigo-500'}>{content}</button> : <div className={panel}>{content}</div>;
}

function Grid({ children }: { children: ReactNode }) {
  return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{children}</div>;
}

function Chart({ title, rows, name, series, currency }: {
  title: string; rows: Record<string, string | number | null>[]; name: string; series: { key: string; label: string }[]; currency?: boolean;
}) {
  return <section className={panel}><h3 className="mb-3 text-sm font-semibold">{title}</h3>
    {rows.length ? <div role="img" aria-label={title} className="h-64 min-w-0"><ResponsiveContainer width="100%" height="100%">
      <BarChart data={rows} margin={{ left: 8, right: 8, bottom: 12 }}>
        <CartesianGrid vertical={false} strokeDasharray="4 4" /><XAxis dataKey={name} tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 11 }} width={64} />
        <Tooltip formatter={(value) => typeof value === 'number' ? currency ? money(value) : count(value) : 'Unavailable'} />
        {series.length > 1 && <Legend />}
        {series.map(({ key, label }, i) => <Bar key={key} dataKey={key} name={label} fill={i ? '#0f766e' : '#4f46e5'} radius={[3, 3, 0, 0]} isAnimationActive={false} />)}
      </BarChart>
    </ResponsiveContainer></div> : <p className="py-8 text-sm text-gray-500">No data for this period.</p>}
  </section>;
}

function Table({ title, headers, rows }: { title: string; headers: string[]; rows: { key: string; cells: ReactNode[] }[] }) {
  return <section className={panel}><h3 className="mb-3 font-semibold">{title}</h3>{!rows.length ? <p className="py-4 text-sm text-gray-500">No records found.</p> :
    <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-gray-50 text-xs text-gray-700"><tr>{headers.map((header) => <th scope="col" className="whitespace-nowrap px-3 py-2" key={header}>{header}</th>)}</tr></thead>
      <tbody className="divide-y divide-gray-100">{rows.map(({ key, cells }) => <tr key={key}>{cells.map((cell, index) => <td key={index} className="px-3 py-2">{cell}</td>)}</tr>)}</tbody></table></div>}</section>;
}

function Pages({ page, size, total, onPage }: { page: number; size: number; total: number; onPage: (page: number) => void }) {
  const last = Math.max(1, Math.ceil(total / size));
  return <div className="flex items-center justify-end gap-3 text-sm"><button className={button} disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button><span>Page {page} of {last} · {count(total)} records</span><button className={button} disabled={page >= last} onClick={() => onPage(page + 1)}>Next</button></div>;
}

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: Record<string, string> }) {
  return <label className="grid gap-1 text-xs font-medium text-gray-700">{label}<select className={input} value={value} onChange={(event) => onChange(event.target.value)}>{Object.entries(options).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>;
}

function SalesCharts({ data, interval = 'daily' }: { data: SalesData; interval?: 'daily' | 'weekly' | 'monthly' }) {
  const rows = salesBuckets(data.daily, interval);
  return <div className="grid gap-4 xl:grid-cols-2">
    <Chart title="Net revenue over time" rows={rows} name="date" series={[{ key: 'netRevenue', label: 'Net revenue' }]} currency />
    <Chart title="Recognized orders over time" rows={rows} name="date" series={[{ key: 'orders', label: 'Orders' }]} />
    <Chart title="Sales by category" rows={data.categories} name="categoryName" series={[{ key: 'netSales', label: 'Net item sales' }]} currency />
    <Chart title="Units sold for top revenue products" rows={data.topProducts} name="productName" series={[{ key: 'units', label: 'Units sold' }]} />
  </div>;
}

function CustomerCharts({ data }: { data: CustomersData }) {
  return <div className="grid gap-4 xl:grid-cols-2">
    <Chart title="New customers by first purchase date" rows={data.acquisition} name="date" series={[{ key: 'customers', label: 'New customers' }]} />
    <Chart title="New and returning customers" rows={[{ period: 'Selected', ...data.summary }, { period: 'Previous', ...data.previous }]} name="period" series={[{ key: 'newCustomers', label: 'New customers' }, { key: 'returningCustomers', label: 'Returning customers' }]} />
  </div>;
}

function ProfitChart({ data }: { data: Result<'getProfit'> }) {
  return <Chart title="Monthly gross profit and recorded expenses" rows={data.monthly} name="month" series={[{ key: 'grossProfit', label: 'Gross profit' }, { key: 'expenses', label: 'Recorded expenses' }]} currency />;
}

function Overview({ range, previous }: { range: ReportRange; previous: ReportRange }) {
  const sales = useReport<SalesData>(url(api + '/sales', range));
  const customers = useReport<CustomersData>(url(api + '/customers', { ...range, pageSize: 1 }));
  const profit = useReport<Result<'getProfit'>>(url(api + '/profit', range));
  const cart = useReport<CartAnalyticsResponse>(url(api + '/cart', { ...range, pageSize: 1 }));
  const previousCart = useReport<CartAnalyticsResponse>(url(api + '/cart', { ...previous, pageSize: 1 }));
  return <div className="space-y-4">
    <Load report={sales}>{(data) => <Grid>
      <Metric label="Gross revenue" value={data.current.grossRevenue} previous={data.previous.grossRevenue} kind="money" href="sales" definition={data.definitions.grossRevenue} />
      <Metric label="Net revenue" value={data.current.netRevenue} previous={data.previous.netRevenue} kind="money" href="sales" definition={data.definitions.netRevenue} />
      <Metric label="Total orders" value={data.current.totalOrders} previous={data.previous.totalOrders} href="sales" definition="All orders placed during the period, including pending and cancelled orders." />
      <Metric label="Average order value" value={data.current.averageOrderValue} previous={data.previous.averageOrderValue} kind="money" href="sales" definition={data.definitions.averageOrderValue} />
    </Grid>}</Load>
    <Load report={profit}>{(data) => <Grid>
      <Metric label="Gross profit" value={data.current.grossProfit} previous={data.previous.grossProfit} kind="money" href="profit" definition="Net item sales less historical product cost. Requires a cost snapshot on every recognized item." />
      <Metric label="Estimated net profit" value={data.current.estimatedNetProfit} previous={data.previous.estimatedNetProfit} kind="money" href="profit" definition="Estimated gross profit less recorded expenses." />
      <Metric label="Total recorded expenses" value={data.current.recordedExpenses} previous={data.previous.recordedExpenses} kind="money" href="profit" definition="Expenses entered in the ledger for the period." />
    </Grid>}</Load>
    <Load report={customers}>{(data) => <Grid>
      <Metric label="Total purchasing customers" value={data.summary.activeCustomers} previous={data.previous.activeCustomers} href="customers" definition="Distinct customers with a recognized purchase in the period." />
      <Metric label="Returning customers" value={data.summary.returningCustomers} previous={data.previous.returningCustomers} href="customers" definition={data.definitions.returningCustomers} />
    </Grid>}</Load>
    <Load report={cart}>{(data) => <Load report={previousCart}>{(prior) => <Grid>
      <Metric label="Active carts" value={data.summary.activeCarts} previous={prior.summary.activeCarts} href="cart" definition="Carts in the date cohort currently marked active." />
      <Metric label="Abandoned carts" value={data.summary.abandonedCarts} previous={prior.summary.abandonedCarts} href="cart" definition="Carts in the date cohort currently marked abandoned under the inactivity threshold." />
      <Metric label="Cart conversion rate" value={data.summary.conversionRate} previous={prior.summary.conversionRate} kind="percent" href="cart" definition="Conversion rate reported by the Shopping Activity API." />
    </Grid>}</Load>}</Load>
    {sales.value && <SalesCharts data={sales.value} />}
    {customers.value && <CustomerCharts data={customers.value} />}
    {profit.value && <ProfitChart data={profit.value} />}
  </div>;
}

function Orders({ range, customerKey, compact }: { range: ReportRange; customerKey?: string; compact?: boolean }) {
  const { user } = useStore();
  const canSeeOrders = user?.permissions?.includes('manage_orders');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [paymentMethod, setMethod] = useState('');
  const [sort, setSort] = useState('newest');
  const report = useReport<OrderData>(canSeeOrders ? url(api + '/sales/orders', { ...range, page, search: query, status, paymentMethod, sort, customerKey: customerKey ?? '' }) : null);
  if (!canSeeOrders) return null;
  const update = (setter: (next: string) => void) => (next: string) => { setter(next); setPage(1); };
  return <div className="space-y-3">
    {!compact && <div className="flex flex-wrap items-end gap-3">
      <form className="flex items-end gap-2" onSubmit={(event) => { event.preventDefault(); update(setQuery)(search.trim()); }}><label className="grid gap-1 text-xs font-medium">Find an order<input className={input} value={search} maxLength={120} placeholder="Order number, name or email" onChange={(event) => setSearch(event.target.value)} /></label><button className={button}>Search</button></form>
      <Select label="Status" value={status} onChange={update(setStatus)} options={{ '': 'All statuses', PENDING: 'Pending', PROCESSING: 'Processing', SHIPPED: 'Shipped', DELIVERED: 'Delivered', CANCELLED: 'Cancelled' }} />
      <Select label="Payment method" value={paymentMethod} onChange={update(setMethod)} options={{ '': 'All methods', ONLINE: 'Online', COD: 'Cash on delivery' }} />
      <Select label="Sort orders" value={sort} onChange={update(setSort)} options={{ newest: 'Newest', oldest: 'Oldest', amount: 'Highest total' }} />
    </div>}
    <Load report={report}>{(data) => <>
      <Table title={customerKey ? 'Purchase history in selected period' : 'Order details'} headers={['Order', 'Date', 'Customer', 'Items', 'Status', 'Payment', 'Total', 'Refund', 'Gross profit']} rows={data.orders.map((row) => ({
        key: row.id, cells: [row.orderNumber, date(row.createdAt), row.customerName, row.items.map((item) => item.quantity + ' × ' + item.productName + (item.variantName ? ' (' + item.variantName + ')' : '')).join(', '), row.orderStatus, row.paymentMethod + ' · ' + row.paymentStatus, money(row.total), money(row.refundedAmount), money(row.grossProfit)],
      }))} />
      <Pages page={data.page} size={data.pageSize} total={data.total} onPage={setPage} />
    </>}</Load>
  </div>;
}

function Sales({ range }: { range: ReportRange }) {
  const report = useReport<SalesData>(url(api + '/sales', range));
  const [interval, setInterval] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  return <div className="space-y-4"><Load report={report}>{(data) => <>
    <Grid>{(['netRevenue', 'confirmedPayments', 'deliveredCodSales', 'refunds'] as const).map((key) => <Metric key={key} label={{ netRevenue: 'Net revenue', confirmedPayments: 'Confirmed payments', deliveredCodSales: 'Delivered COD sales', refunds: 'Recorded refunds' }[key]} value={data.current[key]} previous={data.previous[key]} kind="money" definition={data.definitions[key]} />)}</Grid>
    <Select label="Breakdown" value={interval} onChange={(value) => setInterval(value as typeof interval)} options={{ daily: 'Daily', weekly: 'Weekly (Monday start)', monthly: 'Monthly' }} />
    <SalesCharts data={data} interval={interval} />
    <Table title="Sales by product" headers={['Product', 'Units', 'Gross item sales', 'Net item sales']} rows={data.topProducts.map((row) => ({ key: row.productId, cells: [row.productName, count(row.units), money(row.grossSales), money(row.netSales)] }))} />
    <Table title="Sales by payment method" headers={['Method', 'Orders', 'Net revenue']} rows={data.paymentMethods.map((row) => ({ key: row.method, cells: [row.method, count(row.orders), money(row.netRevenue)] }))} />
    <Table title="Order status breakdown" headers={['Status', 'Orders', 'Recognized revenue']} rows={data.orderStatuses.map((row) => ({ key: row.status, cells: [row.status, count(row.orders), money(row.recognizedRevenue)] }))} />
  </>}</Load><Orders range={range} /></div>;
}

function CustomerProfile({ customer, range, close }: { customer: Customer; range: ReportRange; close: () => void }) {
  const { user } = useStore();
  const canSeeCarts = user?.permissions?.includes('manage_orders');
  const [showCarts, setShowCarts] = useState(false);
  const report = useReport<{ carts: ShoppingCartAnalytics[]; truncated: boolean }>(canSeeCarts && showCarts ? url('/api/admin/cart-analytics/customer-history', { key: customer.customerKey }) : null);
  return <section className="space-y-3" aria-label="Customer profile">
    <div className={panel}><button className={button} onClick={close}>Back to customers</button><h3 className="mt-3 text-lg font-semibold">{customer.name}</h3><p className="break-all">{customer.email}</p><p>{customer.segment} · {count(customer.orders)} recognized orders · {money(customer.lifetimeValue)} lifetime value</p></div>
    <Orders range={range} customerKey={customer.customerKey} compact />
    {canSeeCarts && <button className={button} onClick={() => setShowCarts(!showCarts)}>{showCarts ? 'Hide cart history' : 'Show cart history'}</button>}
    {showCarts && <Load report={report}>{(data) => <>
      <Table title="Cart history" headers={['Last active', 'Status', 'Items', 'Value']} rows={data.carts.map((cart) => ({ key: cart.id, cells: [date(cart.lastActivityAt), cart.status, cart.items.map((item) => item.productName).join(', '), money(cart.totalValue)] }))} />
      {data.truncated && <p className="text-sm text-gray-600">Showing the 100 most recent carts.</p>}
    </>}</Load>}
  </section>;
}

function Customers({ range }: { range: ReportRange }) {
  const { user } = useStore();
  const canSeeCustomers = user?.permissions?.includes('manage_customers');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState('spent');
  const [customer, setCustomer] = useState<Customer>();
  const report = useReport<CustomersData>(url(api + '/customers', { ...range, page, sort }));
  if (canSeeCustomers && customer) return <CustomerProfile customer={customer} range={range} close={() => setCustomer(undefined)} />;
  return <div className="space-y-4">
    {canSeeCustomers && <Select label="Rank customers by" value={sort} onChange={(value) => { setSort(value); setPage(1); }} options={{ spent: 'Highest lifetime spend', orders: 'Most frequent', lastPurchase: 'Recent purchase' }} />}
    <Load report={report}>{(data) => <>
      <Grid>
        <Metric label="Purchasing customers" value={data.summary.activeCustomers} previous={data.previous.activeCustomers} definition="Distinct customers with a recognized purchase during the period." />
        <Metric label="Returning customers" value={data.summary.returningCustomers} previous={data.previous.returningCustomers} definition={data.definitions.returningCustomers} />
        <Metric label="Average lifetime value" value={data.summary.averageLifetimeValue} previous={data.previous.averageLifetimeValue} kind="money" definition={data.definitions.customerLifetimeValue} />
      </Grid>
      <CustomerCharts data={data} />
      {canSeeCustomers && <><Table title="Customer rankings" headers={['Customer', 'Segment', 'Orders', 'Lifetime value']} rows={data.customers.map((row) => ({ key: row.customerKey, cells: [<button className="text-indigo-700 underline" onClick={() => setCustomer(row)}>{row.name}</button>, row.segment, count(row.orders), money(row.lifetimeValue)] }))} />
      <Pages page={data.page} size={data.pageSize} total={data.total} onPage={setPage} /></>}
    </>}</Load>
  </div>;
}

function Products({ range, profitOnly = false }: { range: ReportRange; profitOnly?: boolean }) {
  const { adminOverview } = useStore();
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState(profitOnly ? 'profit' : 'revenue');
  const [categoryId, setCategory] = useState('');
  const report = useReport<Result<'getProducts'>>(url(api + '/products', { ...range, page, sort, categoryId }));
  const categories = useReport<{ categories: { id: string; name: string }[] }>(!profitOnly && !adminOverview ? '/api/admin/analytics/product-categories' : null);
  return <div className="space-y-3">
    {!profitOnly && <div className="flex flex-wrap gap-3">
      <Select label="Rank products by" value={sort} onChange={(value) => { setSort(value); setPage(1); }} options={{ revenue: 'Revenue', units: 'Units sold', cartAdds: 'Cart additions', customers: 'Unique buyers', conversion: 'Conversion rate', profit: 'Gross profit', stock: 'Lowest stock' }} />
      <Select label="Category" value={categoryId} onChange={(value) => { setCategory(value); setPage(1); }} options={{ '': 'All categories', ...Object.fromEntries((adminOverview?.categories ?? categories.value?.categories ?? []).map((category) => [category.id, category.name])) }} />
      {categories.error && <button className={button} onClick={categories.retry}>Retry category filter</button>}
    </div>}
    <Load report={report}>{(data) => <>
      <Table title={profitOnly ? 'Product gross profit' : 'Product rankings'} headers={['Product', 'SKU', 'Price', 'Current cost', 'Units sold', 'Net item sales', 'Gross profit', 'Stock', 'Cart additions', 'Unique buyers', 'Conversion']} rows={data.products.map((row) => ({
        key: row.productId, cells: [
          <span className="flex items-center gap-2">{row.image && <img className="h-9 w-9 rounded object-cover" src={row.image} alt="" loading="lazy" />}{row.productName}</span>,
          row.sku, money(row.price), row.hasCurrentCost ? 'Recorded' : 'Missing', count(row.unitsSold), <>{money(row.recognizedRevenue)}<small className="block text-gray-500">Previous {money(row.previous.recognizedRevenue)}</small></>, money(row.grossProfit), count(row.stock), count(row.cartAdds), count(row.uniqueCustomers), row.conversionRate.toFixed(1) + '%',
        ],
      }))} />
      <Pages page={data.page} size={data.pageSize} total={data.total} onPage={setPage} />
    </>}</Load>
  </div>;
}

function Expenses({ range }: { range: ReportRange }) {
  const { user, authToken } = useStore();
  const canEdit = user?.permissions?.includes('manage_settings') ?? false;
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<Expense | 'new' | null>(null);
  const [deleting, setDeleting] = useState<string>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const categories = useReport<{ categories: { id: string; name: string; isActive: boolean }[] }>(canEdit ? expenseApi + '/categories' : null);
  const expenses = useReport<{ expenses: Expense[]; page: number; pageSize: number; total: number }>(url(expenseApi, { ...range, page }), revision);
  const profit = useReport<Result<'getProfit'>>(url(api + '/profit', range), revision);
  const selected = editing && editing !== 'new' ? editing : null;
  const selectedDay = selected ? new Date(Date.parse(selected.incurredAt) + 21_600_000).toISOString().slice(0, 10) : reportRange('today').to;
  async function mutate(path: string, init: RequestInit) {
    if (!authToken || !canEdit || busy) return;
    setBusy(true);
    setError('');
    try {
      await request(authToken, path, init);
      setEditing(null);
      setDeleting(undefined);
      if (init.method === 'DELETE' && expenses.value?.expenses.length === 1) setPage(Math.max(1, page - 1));
      setRevision((value) => value + 1);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The expense could not be saved.');
    } finally {
      setBusy(false);
    }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const id = selected?.id;
    const expenseDay = String(fields.get('date'));
    const incurredAt = selected && expenseDay === selectedDay ? selected.incurredAt : new Date(expenseDay + 'T00:00:00+06:00').toISOString();
    void mutate(expenseApi + (id ? '/' + encodeURIComponent(id) : ''), { method: id ? 'PUT' : 'POST', body: JSON.stringify({
      categoryId: fields.get('categoryId'), amount: Number(fields.get('amount')), description: fields.get('description'),
      reference: fields.get('reference'), incurredAt,
    }) });
  }
  return <div className="space-y-4">
    <Load report={profit}>{(data) => <>
      <Grid>
        <Metric label="Gross profit" kind="money" value={data.current.grossProfit} previous={data.previous.grossProfit} definition="Recognized net item sales less historical product cost." />
        <Metric label="Estimated net profit" kind="money" value={data.current.estimatedNetProfit} previous={data.previous.estimatedNetProfit} definition="Estimated gross profit less recorded expenses." />
        <Metric label="Recorded expenses" kind="money" value={data.current.recordedExpenses} previous={data.previous.recordedExpenses} definition="Manually entered expenses incurred in the reporting period." />
      </Grid>
      <p className="text-sm text-gray-600">Historical cost coverage: {data.current.costSnapshotCoveragePercent.toFixed(1)}%. {data.current.actualNetProfitUnavailableReason}</p>
      <ProfitChart data={data} />
      <Table title="Expenses by category" headers={['Category', 'Amount']} rows={data.expenseCategories.filter((row) => row.amount > 0).map((row) => ({ key: row.id, cells: [row.name, money(row.amount)] }))} />
    </>}</Load>
    {canEdit && <button className={button} onClick={() => { setEditing('new'); setError(''); }}>Add expense</button>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {editing && canEdit && <Load report={categories}>{(data) => <form key={selected?.id ?? 'new'} onSubmit={save} className={panel + ' grid gap-3 sm:grid-cols-2'}>
      <label className="grid gap-1 text-sm">Category<select required className={input} name="categoryId" defaultValue={selected?.categoryId ?? ''}><option value="">Choose category</option>{data.categories.filter((row) => row.isActive || row.id === selected?.categoryId).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
      <label className="grid gap-1 text-sm">Amount (৳)<input required className={input} name="amount" type="number" min=".01" max="9999999999" step=".01" defaultValue={selected?.amount} /></label>
      <label className="grid gap-1 text-sm">Date in Dhaka<input required className={input} name="date" type="date" defaultValue={selectedDay} /></label>
      <label className="grid gap-1 text-sm">Reference<input className={input} name="reference" maxLength={120} defaultValue={selected?.reference ?? ''} /></label>
      <label className="grid gap-1 text-sm sm:col-span-2">Description<textarea required className={input} name="description" minLength={2} maxLength={500} defaultValue={selected?.description} /></label>
      <div className="flex gap-2"><button disabled={busy} className={button}>Save expense</button><button type="button" disabled={busy} className={button} onClick={() => setEditing(null)}>Cancel</button></div>
    </form>}</Load>}
    <Load report={expenses}>{(data) => <>
      <Table title="Expense ledger" headers={['Date', 'Category', 'Description', 'Reference', 'Amount', ...(canEdit ? ['Actions'] : [])]} rows={data.expenses.map((row) => ({ key: row.id, cells: [
        date(row.incurredAt), row.category.name, row.description, row.reference || '—', money(Number(row.amount)),
        ...(canEdit ? [<div className="flex flex-wrap gap-2"><button className={button} disabled={busy} onClick={() => { setEditing(row); setError(''); }}>Edit</button>
          {deleting === row.id ? <><button className={button + ' text-red-700'} disabled={busy} onClick={() => void mutate(expenseApi + '/' + encodeURIComponent(row.id), { method: 'DELETE' })}>Confirm delete</button><button className={button} disabled={busy} onClick={() => setDeleting(undefined)}>Cancel</button></> : <button className={button} disabled={busy} onClick={() => setDeleting(row.id)}>Delete</button>}</div>] : []),
      ] }))} />
      <Pages page={data.page} size={data.pageSize} total={data.total} onPage={setPage} />
    </>}</Load>
    <Products range={range} profitOnly />
    <Orders range={range} />
  </div>;
}

function CartReport({ range, previous }: { range: ReportRange; previous: ReportRange }) {
  const report = useReport<CartAnalyticsResponse>(url(api + '/cart', { ...previous, pageSize: 1 }));
  return <div className="space-y-3">
    {report.error && <p role="alert" className="text-sm text-red-700">Comparison unavailable. <button className="underline" onClick={report.retry}>Retry</button></p>}
    <AdminCartAnalytics reportDates={range} previous={report.value} />
  </div>;
}

export function BusinessIntelligence() {
  const { route, navigate, user } = useStore();
  const [period, setPeriod] = useState<Period>('30d');
  const [custom, setCustom] = useState(() => reportRange('30d'));
  const routeTab = route.split('?')[0].split('/')[3];
  const tab: Tab = Object.hasOwn(tabs, routeTab) ? routeTab as Tab : 'overview';
  const range = period === 'custom' ? custom : reportRange(period);
  const previous = comparisonRange(range);
  if (!user?.permissions?.includes('view_analytics')) return <p role="alert" className={panel}>Analytics access requires the View Analytics permission.</p>;
  return <div className="space-y-4">
    <nav aria-label="Business intelligence reports" className="flex flex-wrap gap-2">{Object.entries(tabs).map(([id, label]) => <button key={id} aria-current={tab === id ? 'page' : undefined} className={button + (tab === id ? ' border-indigo-500 bg-indigo-50 text-indigo-700' : ' bg-white')} onClick={() => navigate(base + '/' + id)}>{label}</button>)}</nav>
    {tab !== 'exports' && <div className={panel + ' flex flex-wrap items-end gap-3'}>
      <Select label="Reporting period" value={period} options={periods} onChange={(value) => setPeriod(value as Period)} />
      {period === 'custom' && <><label className="grid gap-1 text-xs">From<input className={input} type="date" value={custom.from} onChange={(event) => setCustom({ ...custom, from: event.target.value })} /></label><label className="grid gap-1 text-xs">To<input className={input} type="date" value={custom.to} onChange={(event) => setCustom({ ...custom, to: event.target.value })} /></label></>}
      {previous && <div className="text-xs text-gray-600"><p>{range.from} to {range.to} · Asia/Dhaka</p><p>Previous period {previous.from} to {previous.to}</p></div>}
    </div>}
    {tab === 'exports' ? <BusinessExportCentre range={range} /> : tab==='analyst' ? <BusinessAnalyst range={range} showConfig={route.includes('config=1')} /> : !previous ? <p role="alert">Choose a valid reporting period of up to 366 days.</p> :
      <div key={tab + range.from + range.to}>
        {tab === 'overview' && <Overview range={range} previous={previous} />}
        {tab === 'sales' && <Sales range={range} />}
        {tab === 'customers' && <Customers range={range} />}
        {tab === 'products' && <Products range={range} />}
        {tab === 'cart' && <CartReport range={range} previous={previous} />}
        {tab === 'profit' && <Expenses range={range} />}
        {Object.hasOwn(advancedViews, tab) && <AdvancedReport module={tab as AdvancedTab} range={range} />}
      </div>}
  </div>;
}
