import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Contrast,
  Home,
  LogOut,
  Moon,
  Package,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Sun,
  User,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext.tsx';
import { ThinglyLogo } from './ThinglyLogo.tsx';

export function Navbar() {
  const {
    route,
    navigate,
    theme,
    cycleTheme,
    categories,
    settings,
    cartCount,
    setCartOpen,
    setSearchOpen,
    user,
    setAuthModalOpen,
    logout,
  } = useStore();

  const [bannerDismissed, setBannerDismissed] = useState(() => {
    try {
      return sessionStorage.getItem('thingly_banner_dismissed_v1') === '1';
    } catch {
      return false;
    }
  });
  const [megaMenuOpen, setMegaMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAccountMenuOpen(false);
        setMegaMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const isAdminRoute = route.startsWith('/admin');
  if (isAdminRoute) return null;

  const pathname = route.split('?')[0];

  const handleLogout = async () => {
    setAccountMenuOpen(false);
    await logout();
    navigate('/');
  };

  const themeLabel = theme === 'grey' ? 'Grey' : theme === 'dark' ? 'Dark' : 'Light';
  const nextThemeLabel = theme === 'grey' ? 'Dark' : theme === 'dark' ? 'Light' : 'Grey';
  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Contrast;

  const announcementCopy =
    settings.announcementText?.trim() ||
    `Free shipping on all orders over ৳${settings.freeShippingThreshold.toFixed(0)} · Use code THINGLY15 for 15% off`;

  return (
    <>
      {!bannerDismissed && settings.announcementEnabled !== false && (
        <div
          role="region"
          aria-label="Store announcement"
          className="thingly-marquee-wrapper bg-[#111827] text-white text-[11px] sm:text-xs py-2 pr-10 pl-2 overflow-hidden relative border-b border-gray-800"
        >
          <div className="thingly-marquee-track items-center font-medium tracking-wide whitespace-nowrap">
            <div className="flex items-center shrink-0">
              <span className="px-6">{announcementCopy}</span>
              <span aria-hidden="true" className="text-indigo-400">·</span>
              <span className="px-6">
                Free shipping on orders over ৳{settings.freeShippingThreshold.toFixed(0)}
              </span>
              <span aria-hidden="true" className="text-indigo-400">·</span>
              <span className="px-6">{announcementCopy}</span>
              <span aria-hidden="true" className="text-indigo-400">·</span>
            </div>
            <div className="flex items-center shrink-0" aria-hidden="true">
              <span className="px-6">{announcementCopy}</span>
              <span className="text-indigo-400">·</span>
              <span className="px-6">
                Free shipping on orders over ৳{settings.freeShippingThreshold.toFixed(0)}
              </span>
              <span className="text-indigo-400">·</span>
              <span className="px-6">{announcementCopy}</span>
              <span className="text-indigo-400">·</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setBannerDismissed(true);
              try {
                sessionStorage.setItem('thingly_banner_dismissed_v1', '1');
              } catch {
                // Ignore storage errors
              }
            }}
            aria-label="Dismiss announcement"
            className="absolute right-0 top-0 bottom-0 px-3 bg-[#111827] text-gray-300 hover:text-white transition-colors flex items-center justify-center z-10 border-l border-gray-800/80"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-gray-200/90">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-3 lg:gap-8">
          {/* Zone 1: Brand Wordmark */}
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              navigate('/');
            }}
            aria-label="Thingly home"
            className="inline-flex items-center whitespace-nowrap shrink-0 py-1"
          >
            <ThinglyLogo className="h-7 sm:h-8 w-auto" />
          </a>

          {/* Zone 2: Desktop & Tablet Primary Nav: Home, Collections, Shop All, About Us */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-5 lg:gap-7 text-sm font-medium text-gray-600 relative"
            onMouseLeave={() => setMegaMenuOpen(false)}
          >
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                navigate('/');
              }}
              className={`hover:text-[#111827] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${
                pathname === '/' || pathname === '' ? 'text-[#111827] font-semibold' : ''
              }`}
            >
              Home
            </a>

            <button
              type="button"
              onMouseEnter={() => setMegaMenuOpen(true)}
              onClick={() => setMegaMenuOpen((prev) => !prev)}
              aria-expanded={megaMenuOpen}
              className="flex items-center gap-1 hover:text-[#111827] transition-colors whitespace-nowrap shrink-0 py-2"
            >
              <span>Collections</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>

            <a
              href="/shop"
              onClick={(e) => {
                e.preventDefault();
                navigate('/shop');
              }}
              className={`hover:text-[#111827] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${
                pathname === '/shop' ? 'text-[#111827] font-semibold' : ''
              }`}
            >
              Shop All
            </a>

            <a
              href="/about"
              onClick={(e) => {
                e.preventDefault();
                navigate('/about');
              }}
              className={`hover:text-[#111827] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${
                pathname === '/about' ? 'text-[#111827] font-semibold' : ''
              }`}
            >
              About Us
            </a>

            {megaMenuOpen && (
              <div className="absolute top-full left-0 mt-0 w-[600px] bg-white border border-gray-200 rounded-xl shadow-xl p-5 grid grid-cols-2 gap-4 z-50">
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setMegaMenuOpen(false);
                      navigate(`/shop?category=${cat.slug}`);
                    }}
                    className="flex items-start gap-3 p-2.5 rounded-lg hover:bg-gray-50 text-left transition-colors"
                  >
                    <img
                      src={cat.coverImage}
                      alt={cat.name}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-md object-cover shrink-0 bg-gray-100"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-gray-900">{cat.name}</div>
                      <p className="text-xs text-gray-500 line-clamp-2 mt-0.5">{cat.description}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </nav>

          {/* Zone 3: Action Cluster */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search catalog"
              className="p-2 rounded-lg text-gray-700 hover:bg-gray-100 transition-colors"
            >
              <Search className="w-5 h-5" />
            </button>

            {/* Theme Switcher: Grey (default) -> Dark -> Light */}
            <button
              type="button"
              onClick={cycleTheme}
              aria-label={`Theme: ${themeLabel}. Switch to ${nextThemeLabel} theme`}
              title={`Theme: ${themeLabel} (click for ${nextThemeLabel})`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-medium text-gray-700 hover:bg-gray-100 transition-colors whitespace-nowrap shrink-0"
            >
              <ThemeIcon className="w-4 h-4 text-[#4F46E5]" />
              <span className="hidden lg:inline">{themeLabel}</span>
            </button>

            {/* Customer Profile & Log Out Menu / Sign In */}
            {user ? (
              <div className="relative hidden md:block" ref={accountMenuRef}>
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((prev) => !prev)}
                  aria-expanded={accountMenuOpen}
                  aria-haspopup="menu"
                  aria-label={`Customer account menu (${user.displayName})`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-sm font-medium text-gray-800 hover:bg-gray-100 transition-colors whitespace-nowrap shrink-0"
                >
                  <User className="w-4 h-4 text-gray-600" />
                  <span>{user.displayName.split(' ')[0]}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-gray-500" />
                </button>

                {accountMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Account options"
                    className="absolute right-0 mt-2 w-60 bg-white border border-gray-200 rounded-xl shadow-xl py-2 z-50"
                  >
                    <div className="px-4 py-2.5 border-b border-gray-100">
                      <div className="text-sm font-semibold text-gray-900 truncate">
                        {user.displayName}
                      </div>
                      <div className="text-xs text-gray-500 truncate">{user.email}</div>
                    </div>

                    <div className="py-1">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          navigate('/account?tab=profile');
                        }}
                        className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2.5"
                      >
                        <User className="w-4 h-4 text-gray-500" />
                        <span>Customer Profile</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          navigate('/account?tab=orders');
                        }}
                        className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2.5"
                      >
                        <Package className="w-4 h-4 text-gray-500" />
                        <span>My Orders</span>
                      </button>
                    </div>

                    <div className="border-t border-gray-100 pt-1">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => void handleLogout()}
                        className="w-full px-4 py-2 text-left text-sm text-red-600 font-medium hover:bg-red-50 flex items-center gap-2.5"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>Log Out</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                aria-label="Sign in or open account"
                className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-100 transition-colors whitespace-nowrap shrink-0"
              >
                <User className="w-4 h-4" />
                <span>Sign In</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              aria-label={`Open shopping bag (${cartCount} items)`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-lg bg-[#4F46E5] text-white text-sm font-medium hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>Bag</span>
              <span className="font-mono-num text-xs bg-white/20 px-1.5 py-0.5 rounded">
                {cartCount}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Sticky Bottom Navigation (Home, Shop, Bag, Profile) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 h-14 bg-white/95 backdrop-blur border-t border-gray-200 grid grid-cols-4"
      >
        <button
          type="button"
          onClick={() => navigate('/')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            pathname === '/' || pathname === '' ? 'text-[#4F46E5]' : 'text-gray-600'
          }`}
        >
          <Home className="w-4 h-4" />
          <span>Home</span>
        </button>
        <button
          type="button"
          onClick={() => navigate('/shop')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            pathname.startsWith('/shop') ? 'text-[#4F46E5]' : 'text-gray-600'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
          <span>Shop</span>
        </button>
        <button
          type="button"
          onClick={() => setCartOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-gray-600"
        >
          <ShoppingBag className="w-4 h-4" />
          <span>Bag ({cartCount})</span>
        </button>
        <button
          type="button"
          onClick={() => (user ? navigate('/account?tab=profile') : setAuthModalOpen(true))}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            pathname.startsWith('/account') ? 'text-[#4F46E5]' : 'text-gray-600'
          }`}
        >
          <User className="w-4 h-4" />
          <span>Profile</span>
        </button>
      </nav>
    </>
  );
}
