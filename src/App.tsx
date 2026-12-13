import { StoreProvider, useStore } from './context/StoreContext.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { Navbar } from './components/Navbar.tsx';
import { Footer } from './components/Footer.tsx';
import { DrawersAndModals } from './components/DrawersAndModals.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { ShopPage } from './pages/ShopPage.tsx';
import { AboutPage } from './pages/AboutPage.tsx';
import { ProductDetailPage } from './pages/ProductDetailPage.tsx';
import { CheckoutPage } from './pages/CheckoutPage.tsx';
import { OrderConfirmationPage } from './pages/OrderConfirmationPage.tsx';
import { AccountPage } from './pages/AccountPage.tsx';
import { AdminPage } from './pages/AdminPage.tsx';
import { TrackOrderPage } from './pages/TrackOrderPage.tsx';

function AppShell() {
  const { route } = useStore();
  const pathname = route.split('?')[0];

  const renderPage = () => {
    if (pathname === '/' || pathname === '') return <HomePage />;
    if (pathname === '/shop') return <ShopPage />;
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
    if (pathname.startsWith('/admin')) return <AdminPage />;
    return <HomePage />;
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAFA] text-[#111827] transition-colors">
      <Navbar />
      <div className="flex-1">{renderPage()}</div>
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
