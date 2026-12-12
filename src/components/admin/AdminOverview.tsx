import { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, DollarSign, Package, ShoppingCart, Users } from 'lucide-react';
import { computeAdminAnalytics, computeTotalStock, formatCurrency } from '../../lib/catalog-utils.ts';
import type { Order, Product } from '../../lib/types.ts';

interface AdminOverviewProps {
  orders: Order[];
  products: Product[];
  customersCount: number;
  onInspectOrder: (order: Order) => void;
  onOpenProducts: () => void;
}

export function AdminOverview({
  orders,
  products,
  customersCount,
  onInspectOrder,
  onOpenProducts,
}: AdminOverviewProps) {
  const [range, setRange] = useState<'7d' | '30d' | '12m'>('30d');
  const summary = computeAdminAnalytics(orders, products, customersCount, range);
  const validOrdersCount = orders.filter((o) => o.fulfillmentStatus !== 'CANCELLED').length;

  const kpis = [
    {
      label: 'Total Revenue',
      value: formatCurrency(summary.totalRevenue),
      icon: DollarSign,
      sub: 'Net of refunds & cancellations',
    },
    {
      label: 'Total Orders',
      value: String(summary.totalOrders),
      icon: ShoppingCart,
      sub: `${validOrdersCount} active · ${summary.totalOrders - validOrdersCount} cancelled`,
    },
    {
      label: 'Average Order Value',
      value: formatCurrency(summary.averageOrderValue),
      icon: Package,
      sub: 'Valid orders',
    },
    {
      label: 'Registered Customers',
      value: String(summary.totalCustomers),
      icon: Users,
      sub: 'Active profiles',
    },
    {
      label: 'Low-Stock Alerts',
      value: String(summary.lowStockProducts.length),
      icon: AlertTriangle,
      sub: 'Stock <= 6 units',
      alert: summary.lowStockProducts.length > 0,
    },
  ];

  return (
    <div className="space-y-6">
      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="bg-white border border-gray-200 rounded-xl p-4 flex flex-col justify-between"
            >
              <div className="flex items-center justify-between text-xs text-gray-500">
                <span className="font-medium">{kpi.label}</span>
                <Icon
                  className={`w-4 h-4 ${kpi.alert ? 'text-amber-600' : 'text-gray-400'}`}
                />
              </div>
              <div className="mt-3 text-2xl font-mono-num font-bold text-gray-900">
                {kpi.value}
              </div>
              <div
                className={`mt-1 text-xs ${
                  kpi.alert ? 'text-amber-700 font-medium' : 'text-gray-500'
                }`}
              >
                {kpi.sub}
              </div>
            </div>
          );
        })}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-white border border-gray-200 rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-gray-900">
                Revenue Over Time
              </h2>
              <p className="text-xs text-gray-500">Net order revenue across selected window</p>
            </div>
            <div className="inline-flex bg-gray-100 p-1 rounded-lg">
              {(['7d', '30d', '12m'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRange(r)}
                  className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                    range === r ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600'
                  }`}
                >
                  {r.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={summary.revenueSeries}>
                <defs>
                  <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#4F46E5" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#4F46E5" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#6B7280' }} />
                <YAxis tick={{ fontSize: 12, fill: '#6B7280' }} />
                <Tooltip
                  formatter={(value, _name, item) => [
                    `${formatCurrency(Number(value))} (${item?.payload?.orders ?? 0} orders)`,
                    'Net Revenue',
                  ]}
                />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  stroke="#4F46E5"
                  strokeWidth={2}
                  fill="url(#revGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-4 bg-white border border-gray-200 rounded-xl p-5">
          <h2 className="font-display text-base font-semibold text-gray-900 mb-1">
            Orders by Status
          </h2>
          <p className="text-xs text-gray-500 mb-4">Current fulfillment queue</p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary.ordersByStatus} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#6B7280' }} />
                <YAxis
                  dataKey="status"
                  type="category"
                  width={88}
                  tick={{ fontSize: 11, fill: '#374151' }}
                />
                <Tooltip />
                <Bar dataKey="count" fill="#4F46E5" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Top Selling & Low Stock + Recent Orders */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-gray-200 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-base font-semibold text-gray-900">
                Top-Selling Objects
              </h2>
              <button
                type="button"
                onClick={onOpenProducts}
                className="text-xs font-semibold text-[#4F46E5] hover:underline"
              >
                Manage inventory
              </button>
            </div>
            {summary.topSellingProducts.length === 0 ? (
              <p className="text-xs text-gray-500 py-4">No completed order sales yet.</p>
            ) : (
              <div className="divide-y divide-gray-100">
                {summary.topSellingProducts.map((p) => (
                  <div key={p.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                    <span className="font-medium text-gray-900 truncate">{p.title}</span>
                    <div className="text-right shrink-0 font-mono-num">
                      <div className="text-xs font-semibold text-gray-900">
                        {formatCurrency(p.revenue)}
                      </div>
                      <div className="text-[11px] text-gray-500">{p.sales} units</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-gray-200 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-base font-semibold text-gray-900">
                Low-Stock Watch
              </h2>
              <button
                type="button"
                onClick={onOpenProducts}
                className="text-xs font-semibold text-[#4F46E5] hover:underline"
              >
                Restock
              </button>
            </div>
            {summary.lowStockProducts.length === 0 ? (
              <p className="text-xs text-emerald-700">All products have healthy inventory levels.</p>
            ) : (
              <div className="divide-y divide-gray-100">
                {summary.lowStockProducts.map((item) => {
                  const total = computeTotalStock(item.stock, item.variants);
                  return (
                    <div key={item.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                      <span className="font-medium text-gray-900 truncate">{item.title}</span>
                      <span
                        className={`font-mono-num font-semibold shrink-0 ${
                          total <= 0 ? 'text-red-600' : 'text-amber-700'
                        }`}
                      >
                        {total} left
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-gray-200 rounded-xl p-5 overflow-hidden">
          <h2 className="font-display text-base font-semibold text-gray-900 mb-4">
            Recent Orders
          </h2>
          {orders.length === 0 ? (
            <p className="text-xs text-gray-500 py-4">No orders placed yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-200 text-left text-xs text-gray-500">
                    <th className="pb-2.5 font-medium">Order</th>
                    <th className="pb-2.5 font-medium">Customer</th>
                    <th className="pb-2.5 font-medium">Status</th>
                    <th className="pb-2.5 font-medium text-right">Total</th>
                    <th className="pb-2.5 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {orders.slice(0, 6).map((ord) => (
                    <tr key={ord.id} className="hover:bg-gray-50">
                      <td className="py-2.5 font-mono-num font-semibold text-gray-900">
                        {ord.orderNumber}
                      </td>
                      <td className="py-2.5 text-gray-700 truncate max-w-[160px]">
                        {ord.customerName}
                      </td>
                      <td className="py-2.5 text-xs font-semibold text-gray-700">
                        {ord.fulfillmentStatus}
                      </td>
                      <td className="py-2.5 text-right font-mono-num font-medium text-gray-900">
                        {formatCurrency(ord.total)}
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => onInspectOrder(ord)}
                          className="text-xs font-semibold text-[#4F46E5] hover:underline"
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
