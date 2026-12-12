import { ArrowRight, RefreshCw, ShieldCheck, Truck } from 'lucide-react';
import { useStore } from '../context/StoreContext.tsx';
import { ProductCard } from '../components/ProductCard.tsx';
import { ProductVisual } from '../components/ProductVisual.tsx';

export function HomePage() {
  const { categories, products, settings, loadingStorefront, navigate } = useStore();

  const trendingProducts = products
    .filter((p) => p.status === 'active')
    .sort((a, b) => b.salesCount - a.salesCount)
    .slice(0, 6);

  const featuredCategories = categories.filter((c) => c.featured).slice(0, 5);

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 sm:pt-10 space-y-16">
      {/* 1. Storefront Hero Showcase */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch bg-white border border-gray-200/80 rounded-2xl overflow-hidden">
        <div className="lg:col-span-5 p-6 sm:p-10 lg:p-12 flex flex-col justify-center">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#4F46E5] mb-3">
            Flagship Edition · Now Shipping
          </p>
          <h1 className="font-display text-3xl sm:text-4xl lg:text-[42px] font-bold text-[#111827] leading-[1.12] tracking-tight text-balance">
            {settings.heroTitle}
          </h1>
          <p className="mt-4 text-base text-gray-600 leading-relaxed max-w-md">
            {settings.heroSubtitle}
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => navigate(settings.heroCtaLink || '/shop')}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
            >
              <span>{settings.heroCtaText || 'Shop Collection'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => navigate('/shop')}
              className="px-5 py-3 rounded-lg border border-gray-300 bg-white text-gray-900 text-sm font-medium hover:bg-gray-50 transition-colors whitespace-nowrap shrink-0"
            >
              Explore All Objects
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 min-h-[300px] lg:min-h-[460px] relative bg-gray-950">
          <ProductVisual
            src={settings.heroImage}
            alt="Starry Night Galaxy Projector Lamp casting nebula illumination"
            className="w-full h-full object-cover"
          />
        </div>
      </section>

      {/* 2. Shop by Vibe / Category Strip */}
      <section aria-labelledby="categories-heading">
        <div className="flex items-end justify-between gap-4 mb-6">
          <div>
            <h2 id="categories-heading" className="font-display text-2xl font-bold text-gray-900">
              Shop by Vibe
            </h2>
            <p className="text-sm text-gray-600 mt-1">
              Sculptural lighting, desk kinetics, and conversation-starting room accents.
            </p>
          </div>
          <a
            href="/shop"
            onClick={(e) => {
              e.preventDefault();
              navigate('/shop');
            }}
            className="text-sm font-semibold text-[#4F46E5] hover:underline whitespace-nowrap shrink-0"
          >
            View all collections
          </a>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          {featuredCategories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => navigate(`/shop?category=${cat.slug}`)}
              className="group relative aspect-[4/3] rounded-xl overflow-hidden bg-gray-900 text-left focus-visible:outline-2 focus-visible:outline-[#4F46E5]"
            >
              <ProductVisual
                src={cat.coverImage}
                alt={cat.name}
                className="w-full h-full transition-transform duration-300 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-3.5">
                <span className="text-sm font-semibold text-white block">{cat.name}</span>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* 3. Trending Now Collection Grid */}
      <section aria-labelledby="trending-heading">
        <div className="flex items-end justify-between gap-4 mb-6">
          <div>
            <h2 id="trending-heading" className="font-display text-2xl font-bold text-gray-900">
              Trending Now
            </h2>
            <p className="text-sm text-gray-600 mt-1">
              Most-loved objects from bedrooms, studios, and workspaces this week.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/shop?sort=best-selling')}
            className="text-sm font-semibold text-[#4F46E5] hover:underline whitespace-nowrap shrink-0"
          >
            Shop best sellers
          </button>
        </div>

        {loadingStorefront && products.length === 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="bg-white border border-gray-200 rounded-xl h-80 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {trendingProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </section>

      {/* 4. Social Proof ("How You Style Thingly") & Trust Bar */}
      <section className="bg-white border border-gray-200/80 rounded-2xl p-6 sm:p-10">
        <div className="max-w-2xl mb-8">
          <h2 className="font-display text-2xl font-bold text-gray-900">How You Style Thingly</h2>
          <p className="text-sm text-gray-600 mt-1.5">
            Real evening setups shared by architects, photographers, and home-office builders.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[
            {
              quote:
                'Swapped my harsh desk lamp for the Horizon Sunset Lamp and Equilibrium Pendulum—evening editing sessions feel calm now.',
              author: 'Maya Linwood',
              role: 'Product Photographer · Seattle',
              image: '/src/assets/images/product_sunset_lamp_1797063300076.jpg',
              productSlug: 'horizon-sunset-projection-lamp',
            },
            {
              quote:
                'The Aero Levitating Planter hovers silently above our studio shelf. Every guest asks how it floats.',
              author: 'Devon Brooks',
              role: 'Architectural Designer · Portland',
              image: '/src/assets/images/product_levitating_planter_1797063299912.jpg',
              productSlug: 'aero-levitating-ceramic-planter',
            },
            {
              quote:
                'The Chrono Nixie Clock paired with the Lumin Glass Speaker completed our walnut bedside setup.',
              author: 'Elena Vance',
              role: 'Industrial Stylist · Austin',
              image: '/src/assets/images/product_nixie_clock_1797063299945.jpg',
              productSlug: 'chrono-nixie-filament-desk-clock',
            },
          ].map((ugc) => (
            <div key={ugc.author} className="flex flex-col justify-between">
              <div>
                <div className="aspect-[4/3] rounded-xl overflow-hidden bg-gray-100 mb-4">
                  <ProductVisual src={ugc.image} alt={`${ugc.author} setup`} className="w-full h-full" />
                </div>
                <p className="text-sm text-gray-700 leading-relaxed">&ldquo;{ugc.quote}&rdquo;</p>
              </div>
              <div className="mt-4 pt-3 border-t border-gray-100 flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-gray-900">{ugc.author}</div>
                  <div className="text-xs text-gray-500">{ugc.role}</div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(`/product/${ugc.productSlug}`)}
                  className="text-xs font-semibold text-[#4F46E5] hover:underline shrink-0"
                >
                  Shop look
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-10 pt-8 border-t border-gray-200 grid grid-cols-1 sm:grid-cols-3 gap-6">
          <div className="flex items-start gap-3">
            <Truck className="w-5 h-5 text-[#4F46E5] shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold text-gray-900">Fast Insured Dispatch</h3>
              <p className="text-xs text-gray-600 mt-0.5">
                Orders ship within 24 hours; complimentary over ${settings.freeShippingThreshold}.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <RefreshCw className="w-5 h-5 text-[#4F46E5] shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold text-gray-900">30-Day Studio Trial</h3>
              <p className="text-xs text-gray-600 mt-0.5">
                Hassle-free returns and instant exchanges if it does not fit your room.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-[#4F46E5] shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold text-gray-900">Protected Checkout</h3>
              <p className="text-xs text-gray-600 mt-0.5">
                Encrypted online payments plus Cash on Delivery in eligible zones.
              </p>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
