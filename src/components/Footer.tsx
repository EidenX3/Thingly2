import {MetaPreferences} from './MetaPreferences.tsx';
import {contactEmail,profiles} from '../lib/store-info.ts';
import { useStore } from '../context/StoreContext.tsx';
import { ThinglyLogo } from './ThinglyLogo.tsx';

export function Footer() {
  const { route, navigate, categories, settings } = useStore();
  if (route.startsWith('/admin')) return null;

  return (
    <footer className="bg-white border-t border-gray-200 mt-20 pb-20 md:pb-12">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
        <div>
          <ThinglyLogo className="h-7 w-auto" />
          <p className="mt-3 text-sm text-gray-600 leading-relaxed max-w-xs">
            Curated ambient lighting, kinetic desk sculptures, and tactile objects designed to elevate everyday spaces.
          </p>
          <p className="mt-4 text-xs text-gray-500 font-mono-num"><a href={'mailto:'+contactEmail(settings.contactEmail)}>{contactEmail(settings.contactEmail)}</a></p>
          <div className="mt-3 flex gap-4 text-sm">{profiles.map(p=><a key={p.url} rel="me" className="hover:underline" href={p.url}>{p.name}</a>)}</div>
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
                href="/about"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/about');
                }}
                className="hover:text-gray-900 transition-colors"
              >
                About Us
              </a>
            </li>
            <li>
              <a
                href="/track-order"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/track-order');
                }}
                className="hover:text-gray-900 transition-colors"
              >
                Track Your Order
              </a>
            </li>
            <li><a className="hover:underline" href="/contact">Contact us</a></li>
            <li><a className="hover:underline" href="/terms">Terms of sale</a></li>
            <li><a className="hover:underline" href="/terms#shipping">Shipping &amp; Returns</a></li>
          </ul>
        </div>

        <div>
          <h2 className="text-sm font-semibold text-gray-900 mb-3">Store Guarantee</h2>
          <p className="text-sm text-gray-600 mb-3">
            Complimentary shipping over ৳{settings.freeShippingThreshold.toFixed(0)} · 30-day studio trial.
          </p>
          <p className="text-xs text-gray-500">
            Insured packaging and real-time order updates included.
          </p>
        </div>
      </div>
      <div className="border-t border-gray-100 py-5 px-4 sm:px-6 max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-gray-500">
        <span>© {new Date().getFullYear()} Thingly Studio. All rights reserved.</span>
        <MetaPreferences/>
        <span>Secure Online Payment & Cash on Delivery checkout</span>
      </div>
    </footer>
  );
}
