import {AgentReview} from './pages/AgentReview.tsx';
import {InformationPage} from './pages/InformationPage.tsx';
import { lazy, Suspense, useEffect } from 'react';
import { StoreProvider, useStore } from './context/StoreContext.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { Navbar } from './components/Navbar.tsx';
import { Footer } from './components/Footer.tsx';
import { DrawersAndModals } from './components/DrawersAndModals.tsx';
import { captureMarketingAttribution, trackAnalyticsEvent } from './lib/analytics.ts';
import { getPageSeo, setSeoMetadata } from './lib/seo.ts';

const HomePage = lazy(() => import('./pages/HomePage.tsx').then((module) => ({ default: module.HomePage })));
const ShopPage = lazy(() => import('./pages/ShopPage.tsx').then((module) => ({ default: module.ShopPage })));
const AboutPage = lazy(() => import('./pages/AboutPage.tsx').then((module) => ({ default: module.AboutPage })));
const ProductDetailPage = lazy(() => import('./pages/ProductDetailPage.tsx').then((module) => ({ default: module.ProductDetailPage })));
const CheckoutPage = lazy(() => import('./pages/CheckoutPage.tsx').then((module) => ({ default: module.CheckoutPage })));
const OrderConfirmationPage = lazy(() => import('./pages/OrderConfirmationPage.tsx').then((module) => ({ default: module.OrderConfirmationPage })));
const AccountPage = lazy(() => import('./pages/AccountPage.tsx').then((module) => ({ default: module.AccountPage })));
const AdminPage = lazy(() => import('./pages/AdminPage.tsx').then((module) => ({ default: module.AdminPage })));
const TrackOrderPage = lazy(() => import('./pages/TrackOrderPage.tsx').then((module) => ({ default: module.TrackOrderPage })));

function PageLoadingState() {
  return (
    <div className="min-h-[50vh] flex items-center justify-center text-sm text-gray-500" role="status" aria-live="polite">
      Loading page…
    </div>
  );
}

function AppShell() {
  const { route, products, settings, isCartOpen, trackCartActivity } = useStore();
  const pathname = route.split(/[?#]/)[0].replace(/\/+$/, '') || '/';

  useEffect(() => {
    setSeoMetadata(getPageSeo(pathname, products,settings.contactEmail));
  }, [pathname, products,settings.contactEmail]);

  useEffect(() => {
    captureMarketingAttribution(window.location.search, pathname, document.referrer);
    trackAnalyticsEvent('page_view', {
      page_path: pathname,
      page_title: document.title,
    });
  }, [pathname]);

  useEffect(() => {
    if (isCartOpen) void trackCartActivity({ type: 'CART_VIEWED' });
  }, [isCartOpen, trackCartActivity]);

  if (/^\/(admin|account|track-order|order)(\/|$)/.test(pathname)) return <main className="p-10">Accounts and orders are unavailable in this preview. <a className="underline" href="/">Back to shop</a></main>;
  if (pathname.startsWith('/admin')) {
    return (
      <Suspense fallback={<PageLoadingState />}>
        <AdminPage />
      </Suspense>
    );
  }

  const renderPage = () => {
    if (pathname === '/' || pathname === '') return <HomePage />;
    if (pathname === '/shop') {
      const share=window.location.hash.match(/^#review=([\w-]{43})$/)?.[1];
      return share?<AgentReview key={share} share={share}/>:<ShopPage />;
    }
    if (pathname==='/contact'||pathname==='/terms') return <InformationPage path={pathname}/>;
    if (pathname === '/about') return <AboutPage />;
    if (pathname.startsWith('/product/')) {
      const slug = pathname.replace('/product/', '').split('/')[0];
      return <ProductDetailPage slug={slug} />;
    }
    if (pathname === '/checkout') return <CheckoutPage />;
    if (pathname === '/track-order') return <TrackOrderPage />;
    if (pathname.startsWith('/order/')) {
      const orderNum = pathname.replace('/order/', '').split('/')[0];
      return <OrderConfirmationPage orderNumber={orderNum} />;
    }
    if (pathname === '/account') return <AccountPage />;
    return <main className="mx-auto max-w-4xl py-20 px-5"><h1>Page not found</h1><a href="/shop">Browse products</a></main>;
  };

  return (
    <div data-storefront="design2" className="min-h-screen flex flex-col bg-[#FAFAFA] text-[#111827] transition-colors">
      <Navbar />
      <div className="flex-1">
        <Suspense fallback={<PageLoadingState />}>{renderPage()}</Suspense>
      </div>
      <Footer />
      <DrawersAndModals />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <StoreProvider>
        <AppShell />
      </StoreProvider>
    </ErrorBoundary>
  );
}
