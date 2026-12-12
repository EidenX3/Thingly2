import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Heart,
  Home,
  LogOut,
  Package,
  Search,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  User,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext.tsx';

export function Navbar() {
  const {
    route,
    navigate,
    categories,
    settings,
    cartCount,
    setCartOpen,
    wishlist,
    setWishlistOpen,
    setSearchOpen,
    user,
    setAuthModalOpen,
    logout,
  } = useStore();

  const [bannerDismissed, setBannerDismissed] = useState(false);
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

  const navCategories = categories.slice(0, 4);

  const handleLogout = async () => {
    setAccountMenuOpen(false);
    await logout();
    navigate('/');
  };

  return (
    <>
      {!bannerDismissed && settings.announcementText && (
        <div className="bg-[#111827] text-white text-[11px] sm:text-xs py-2 px-8 flex items-center justify-center relative">
          <p className="text-center leading-snug font-medium tracking-wide">
            {settings.announcementText}
          </p>
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            aria-label="Dismiss announcement"
            className="absolute right-3 p-1 text-gray-300 hover:text-white transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-gray-200/90">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-4 lg:gap-8">
          {/* Zone 1: Single-element Brand Wordmark */}
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              navigate('/');
            }}
            className="font-display text-xl font-bold tracking-tight text-[#111827] whitespace-nowrap shrink-0"
          >
            Thingly
          </a>

          {/* Zone 2: Concise single-line navigation links + mega-menu */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-5 lg:gap-6 text-sm font-medium text-gray-600 relative"
            onMouseLeave={() => setMegaMenuOpen(false)}
          >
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
              className="hover:text-[#111827] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Shop All
            </a>
            {navCategories.slice(0, 3).map((cat) => (
              <a
                key={cat.id}
                href={`/shop?category=${cat.slug}`}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(`/shop?category=${cat.slug}`);
                }}
                className="hover:text-[#111827] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                {cat.name}
              </a>
            ))}

            {megaMenuOpen && (
              <div className="absolute top-full left-0 mt-0 w-[620px] bg-white border border-gray-200 rounded-xl shadow-xl p-5 grid grid-cols-2 gap-4 z-50">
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
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search catalog"
              className="p-2 rounded-lg text-gray-700 hover:bg-gray-100 transition-colors"
            >
              <Search className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setWishlistOpen(true)}
              aria-label={`Open wishlist (${wishlist.length} saved)`}
              className="hidden sm:inline-flex relative p-2 rounded-lg text-gray-700 hover:bg-gray-100 transition-colors"
            >
              <Heart className="w-5 h-5" />
              {wishlist.length > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-gray-900 text-white text-[10px] font-mono-num flex items-center justify-center">
                  {wishlist.length}
                </span>
              )}
            </button>

            {/* Separate Admin Panel Option */}
            <button
              type="button"
              onClick={() => navigate('/admin')}
              aria-label="Open Admin Panel"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-gray-200 text-xs sm:text-sm font-medium text-gray-700 hover:border-[#4F46E5] hover:text-[#4F46E5] transition-colors whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="w-4 h-4 text-[#4F46E5]" />
              <span className="hidden sm:inline">Admin Panel</span>
            </button>

            {/* Customer Profile & Log Out Menu / Sign In */}
            {user ? (
              <div className="relative hidden sm:block" ref={accountMenuRef}>
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((prev) => !prev)}
                  aria-expanded={accountMenuOpen}
                  aria-haspopup="menu"
                  aria-label={`Customer account menu (${user.displayName})`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-gray-800 hover:bg-gray-100 transition-colors whitespace-nowrap shrink-0"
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
                className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-100 transition-colors whitespace-nowrap shrink-0"
              >
                <User className="w-4 h-4" />
                <span>Sign In</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              aria-label={`Open shopping bag (${cartCount} items)`}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#4F46E5] text-white text-sm font-medium hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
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

      {/* Mobile Sticky Bottom Navigation (<= 56px height to respect 15% mobile sticky cap) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 h-14 bg-white/95 backdrop-blur border-t border-gray-200 grid grid-cols-5"
      >
        <button
          type="button"
          onClick={() => navigate('/')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            route === '/' ? 'text-[#4F46E5]' : 'text-gray-600'
          }`}
        >
          <Home className="w-4 h-4" />
          <span>Home</span>
        </button>
        <button
          type="button"
          onClick={() => navigate('/shop')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            route.startsWith('/shop') ? 'text-[#4F46E5]' : 'text-gray-600'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
          <span>Shop</span>
        </button>
        <button
          type="button"
          onClick={() => setWishlistOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-gray-600"
        >
          <Heart className="w-4 h-4" />
          <span>Saved ({wishlist.length})</span>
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
            route.startsWith('/account') ? 'text-[#4F46E5]' : 'text-gray-600'
          }`}
        >
          <User className="w-4 h-4" />
          <span>{user ? 'Profile' : 'Sign In'}</span>
        </button>
      </nav>
    </>
  );
}
