import { Authenticator } from '../components/admin/Authenticator.tsx';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Activity,
  BarChart3,
  FolderTree,
  LogOut,
  MessageSquare,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldAlert,
  ShoppingCart,
  Tag,
  Users,
} from 'lucide-react';
import { useStore } from '../context/StoreContext.tsx';
import { ThinglyLogo } from '../components/ThinglyLogo.tsx';
import { AdminProducts } from '../components/admin/AdminProducts.tsx';
import {
  AdminCategories,
  AdminCoupons,
  AdminCustomers,
  AdminOrders,
  AdminReviews,
  AdminSettings,
} from '../components/admin/AdminModules.tsx';
import type { Order } from '../lib/types.ts';

const AdminOverview = lazy(() => import('../components/admin/AdminOverview.tsx').then((module) => ({ default: module.AdminOverview })));
const AdminCartAnalytics = lazy(() => import('../components/admin/AdminCartAnalytics.tsx').then((module) => ({ default: module.AdminCartAnalytics })));
const BusinessIntelligence = lazy(() => import('../components/admin/BusinessIntelligence.tsx').then((module) => ({ default: module.BusinessIntelligence })));

type AdminSection =
  | 'overview'
  | 'business-intelligence'
  | 'products'
  | 'categories'
  | 'orders'
  | 'cart-analytics'
  | 'customers'
  | 'discounts'
  | 'reviews'
  | 'settings';

export function AdminPage() {
  const {
    route,
    navigate,
    user,
    authToken,
    setAuthModalOpen,
    logout,
    adminOverview,
    loadingAdmin,
    adminError,
    refreshAdminOverview,
    toast,
  } = useStore();

  const [collapsed, setCollapsed] = useState(() => typeof window !== 'undefined' && window.innerWidth < 768);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);

  const products = adminOverview?.products ?? [];
  const categories = adminOverview?.categories ?? [];
  const orders = adminOverview?.orders ?? [];
  const customers = adminOverview?.customers ?? [];
  const coupons = adminOverview?.coupons ?? [];
  const reviews = adminOverview?.reviews ?? [];
  const settings = adminOverview?.settings ?? null;

  const sectionFromRoute = (): AdminSection => {
    const clean = route.split('?')[0].replace(/^\/admin\/?/, '');
    if (clean.split('/')[0] === 'business-intelligence') return 'business-intelligence';
    if (
      clean === 'products' ||
      clean === 'categories' ||
      clean === 'orders' ||
      clean === 'cart-analytics' ||
      clean === 'customers' ||
      clean === 'discounts' ||
      clean === 'reviews' ||
      clean === 'settings'
    ) {
      return clean;
    }
    return 'overview';
  };

  const activeSection = sectionFromRoute();
  const isBusinessIntelligence = activeSection === 'business-intelligence';

  const loadAdminData = useCallback(async () => {
    await refreshAdminOverview();
  }, [refreshAdminOverview]);

  useEffect(() => {
    if (user?.role === 'ADMIN' && !isBusinessIntelligence) {
      void refreshAdminOverview();
    }
  }, [refreshAdminOverview, user?.role, authToken, isBusinessIntelligence]);

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  // Strict RBAC Protection Gate
  if (!user || user.role !== 'ADMIN') {
    return (
      <main className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-gray-200 rounded-2xl p-8 text-center space-y-4">
          <ShieldAlert className="w-10 h-10 text-[#4F46E5] mx-auto" />
          <h1 className="font-display text-2xl font-bold text-gray-900">Administrator Access Required</h1>
          <p className="text-sm text-gray-600">
            {user
              ? `Signed in as ${user.email} (${user.role}). Only administrators can access the Admin Panel.`
              : 'Sign in with a verified Firebase account that has administrator permissions in MySQL.'}
          </p>
          <div className="flex flex-col sm:flex-row gap-3 pt-2 justify-center">
            {user ? (
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="px-5 py-2.5 rounded-lg border border-red-200 text-sm font-medium text-red-600 hover:bg-red-50"
              >
                Log Out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-5 py-2.5 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700"
              >
                Admin Sign In
              </button>
            )}
              <button
                type="button"
                onClick={() => navigate('/')}
                className="px-5 py-2.5 rounded-lg border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Return to Storefront
              </button>
          </div>
        </div>
      </main>
    );
  }

  const navItems: { id: AdminSection; label: string; path: string; icon: typeof BarChart3 }[] = [
    { id: 'overview', label: 'Analytics', path: '/admin', icon: BarChart3 },
    ...(user.permissions?.includes('view_analytics') ? [{ id: 'business-intelligence' as const, label: 'Business Intelligence', path: '/admin/business-intelligence', icon: BarChart3 }] : []),
    { id: 'products', label: 'Products', path: '/admin/products', icon: Package },
    { id: 'categories', label: 'Categories', path: '/admin/categories', icon: FolderTree },
    { id: 'orders', label: 'Orders', path: '/admin/orders', icon: ShoppingCart },
    { id: 'cart-analytics', label: 'Shopping Activity', path: '/admin/cart-analytics', icon: Activity },
    { id: 'customers', label: 'Customers', path: '/admin/customers', icon: Users },
    { id: 'discounts', label: 'Discounts', path: '/admin/discounts', icon: Tag },
    { id: 'reviews', label: 'Reviews', path: '/admin/reviews', icon: MessageSquare },
    { id: 'settings', label: 'CMS & Settings', path: '/admin/settings', icon: Settings },
  ];

  const activeNav = navItems.find((n) => n.id === activeSection) || navItems[0];

  return (
    <div className="min-h-screen bg-[#FAFAFA] flex">
      {/* Collapsible Sidebar */}
      <aside
        className={`bg-white border-r border-gray-200 flex flex-col transition-all duration-200 shrink-0 ${
          collapsed ? 'w-16' : 'w-60'
        }`}
      >
        <div className="h-16 px-4 border-b border-gray-200 flex items-center justify-between">
          {!collapsed && (
            <div className="flex items-center gap-2 min-w-0">
              <ThinglyLogo className="h-6 w-auto" />
              <span className="text-xs font-semibold text-gray-500 whitespace-nowrap">Admin</span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        <nav aria-label="Admin sections" className="flex-1 p-2.5 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.path)}
                title={item.label}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[#4F46E5] text-white'
                    : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="p-2.5 border-t border-gray-200 space-y-1">
          <button
            type="button"
            onClick={() => navigate('/')}
            title="Back to Storefront"
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-gray-700 hover:bg-gray-100"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            {!collapsed && <span>Back to Storefront</span>}
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            title="Log Out"
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!collapsed && <span>Log Out</span>}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-gray-200 px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <span>Admin Panel</span>
            <span>/</span>
            <h1 className="font-semibold text-gray-900">{activeNav.label}</h1>
          </div>
          <div className="flex items-center gap-3">
            <Authenticator/>
            <span className="hidden sm:inline text-xs font-medium text-gray-600">{user.email}</span>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 text-xs font-semibold text-red-600 hover:bg-red-50"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Log Out</span>
            </button>
          </div>
        </header>

        <main className="p-3 sm:p-6 max-w-7xl w-full mx-auto">
          {isBusinessIntelligence ? (
            <Suspense fallback={<div role="status" className="h-32 animate-pulse rounded-xl bg-gray-100" />}>
              <BusinessIntelligence />
            </Suspense>
          ) : loadingAdmin && !adminOverview ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="h-32 bg-white border border-gray-200 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : !adminOverview && adminError ? (
            <div className="bg-white border border-gray-200 rounded-xl p-8 text-center space-y-4">
              <p className="text-sm font-semibold text-gray-900">{adminError}</p>
              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => void loadAdminData()}
                  className="px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700"
                >
                  Retry Loading
                </button>
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  Sign In Again
                </button>
              </div>
            </div>
          ) : (
            <>
              {activeSection === 'overview' && (
                <Suspense fallback={<div className="p-8 text-sm text-gray-500" role="status">Loading analytics…</div>}>
                  <AdminOverview
                    orders={orders}
                    products={products}
                    customersCount={customers.length}
                    onInspectOrder={(ord) => {
                      setSelectedOrder(ord);
                      navigate('/admin/orders');
                    }}
                    onOpenProducts={() => navigate('/admin/products')}
                  />
                </Suspense>
              )}
              {activeSection === 'products' && (
                <AdminProducts
                  products={products}
                  categories={categories}
                  settings={settings}
                  authToken={authToken}
                  onChanged={loadAdminData}
                  toast={toast}
                />
              )}
              {activeSection === 'categories' && (
                <AdminCategories
                  categories={categories}
                  authToken={authToken}
                  onChanged={loadAdminData}
                  toast={toast}
                />
              )}
              {activeSection === 'orders' && (
                <AdminOrders
                  orders={orders}
                  selectedOrder={selectedOrder}
                  onSelectOrder={setSelectedOrder}
                  authToken={authToken}
                  onChanged={loadAdminData}
                  toast={toast}
                />
              )}
              {activeSection === 'cart-analytics' && (
                <Suspense fallback={<div className="p-8 text-sm text-gray-500" role="status">Loading shopping activity…</div>}>
                  <AdminCartAnalytics />
                </Suspense>
              )}
              {activeSection === 'customers' && (
                <AdminCustomers customers={customers} orders={orders} />
              )}
              {activeSection === 'discounts' && (
                <AdminCoupons
                  coupons={coupons}
                  authToken={authToken}
                  onChanged={loadAdminData}
                  toast={toast}
                />
              )}
              {activeSection === 'reviews' && (
                <AdminReviews
                  reviews={reviews}
                  products={products}
                  authToken={authToken}
                  onChanged={loadAdminData}
                  toast={toast}
                />
              )}
              {activeSection === 'settings' && user?.permissions?.includes('manage_settings') && user.permissions.includes('view_analytics') && (
                <button className="mb-4 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium"
                  onClick={() => navigate('/admin/business-intelligence/analyst?config=1')}>AI Configuration</button>
              )}
              {activeSection === 'settings' && settings && (
                <AdminSettings
                  settings={settings}
                  reviews={reviews}
                  products={products}
                  authToken={authToken}
                  onChanged={loadAdminData}
                  toast={toast}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
