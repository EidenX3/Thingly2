import { useStore } from '../context/StoreContext.tsx';

export function Footer() {
  const { route, navigate, categories, settings } = useStore();
  if (route.startsWith('/admin')) return null;

  return (
    <footer className="bg-white border-t border-gray-200 mt-20 pb-20 md:pb-12">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
        <div>
          <span className="font-display text-lg font-bold text-gray-900">Thingly</span>
          <p className="mt-3 text-sm text-gray-600 leading-relaxed max-w-xs">
            Curated ambient lighting, kinetic desk sculptures, and tactile objects designed to elevate everyday spaces.
          </p>
          <p className="mt-4 text-xs text-gray-500 font-mono-num">{settings.contactEmail}</p>
        </div>

        <div>
          <h2 className="text-sm font-semibold text-gray-900 mb-3">Collections</h2>
          <ul className="space-y-2 text-sm text-gray-600">
            {categories.map((cat) => (
              <li key={cat.id}>
                <a
                  href={`/shop?category=${cat.slug}`}
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(`/shop?category=${cat.slug}`);
                  }}
                  className="hover:text-gray-900 transition-colors"
                >
                  {cat.name}
                </a>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h2 className="text-sm font-semibold text-gray-900 mb-3">Customer Care</h2>
          <ul className="space-y-2 text-sm text-gray-600">
            <li>
              <a
                href="/shop"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/shop');
                }}
                className="hover:text-gray-900 transition-colors"
              >
                All Products
              </a>
            </li>
            <li>
              <a
                href="/account"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/account');
                }}
                className="hover:text-gray-900 transition-colors"
              >
                Track Your Order
              </a>
            </li>
            <li>
              <a
                href="/checkout"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/checkout');
                }}
                className="hover:text-gray-900 transition-colors"
              >
                Shipping & Returns
              </a>
            </li>
          </ul>
        </div>

        <div>
          <h2 className="text-sm font-semibold text-gray-900 mb-3">Store Operations</h2>
          <p className="text-sm text-gray-600 mb-3">
            Complimentary shipping over ${settings.freeShippingThreshold.toFixed(0)} · 30-day studio trial.
          </p>
          <button
            type="button"
            onClick={() => navigate('/admin')}
            className="text-sm font-medium text-[#4F46E5] hover:underline underline-offset-4"
          >
            Admin Console
          </button>
        </div>
      </div>
      <div className="border-t border-gray-100 py-5 px-4 sm:px-6 max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-gray-500">
        <span>© {new Date().getFullYear()} Thingly Studio. All rights reserved.</span>
        <span>Secure Online Payment & Cash on Delivery checkout</span>
      </div>
    </footer>
  );
}
