import { SHIPPING_NOTICE, updateLegacyShippingCopy } from '../lib/shipping.ts';
import { RefreshCw, ShieldCheck, Truck } from 'lucide-react';
import { useStore } from '../context/StoreContext.tsx';
import { ProductCard } from '../components/ProductCard.tsx';
import { RecentlyViewedSection } from '../components/RecentlyViewedSection.tsx';
import { HeroLiveShowcase } from '../components/home/HeroLiveShowcase.tsx';
import { ShopByVibeCarousel } from '../components/home/ShopByVibeCarousel.tsx';
import { ReviewsMediaCarousel } from '../components/home/ReviewsMediaCarousel.tsx';
import { DEFAULT_HOME_SECTION_ORDER } from '../lib/catalog-utils.ts';
import type { HomeSectionKey } from '../lib/types.ts';

export function HomePage() {
  const {
    categories,
    products,
    reviews,
    settings,
    loadingStorefront,
    storefrontError,
    refreshStorefront,
    navigate,
  } = useStore();

  const heroCfg = settings.heroSection;
  const vibeCfg = settings.shopByVibeSection;
  const trendingCfg = settings.trendingSection;
  const reviewsCfg = settings.reviewsSection;
  const trustCfg = settings.trustBarSection;

  const trendingSort = trendingCfg?.sortBy ?? 'best-selling';
  const trendingMax = trendingCfg?.maxItems ?? 6;
  const trendingProducts = products
    .filter((p) => p.status === 'active')
    .sort((a, b) => {
      if (trendingSort === 'newest') return b.createdAt.localeCompare(a.createdAt);
      if (trendingSort === 'featured') {
        const aBoost = a.badge ? 1 : 0;
        const bBoost = b.badge ? 1 : 0;
        if (bBoost !== aBoost) return bBoost - aBoost;
      }
      return b.salesCount - a.salesCount;
    })
    .slice(0, trendingMax);

  const sectionOrder: HomeSectionKey[] =
    settings.sectionOrder && settings.sectionOrder.length > 0
      ? settings.sectionOrder
      : DEFAULT_HOME_SECTION_ORDER;

  const trustIcons = [Truck, RefreshCw, ShieldCheck];

  const renderSection = (key: HomeSectionKey) => {
    switch (key) {
      case 'hero':
        if (heroCfg && !heroCfg.enabled) return null;
        return (
          <HeroLiveShowcase
            key="hero"
            slides={
              heroCfg?.slides && heroCfg.slides.length > 0
                ? heroCfg.slides
                : [
                    {
                      id: 'default-hero',
                      badgeText: 'Flagship Edition · Now Shipping',
                      title: settings.heroTitle,
                      subtitle: settings.heroSubtitle,
                      image: settings.heroImage,
                      ctaText: settings.heroCtaText,
                      ctaLink: settings.heroCtaLink,
                    },
                  ]
            }
            autoplay={heroCfg?.autoplay ?? true}
            intervalMs={heroCfg?.intervalMs ?? 5500}
            onNavigate={navigate}
          />
        );

      case 'shopByVibe':
        if (vibeCfg && !vibeCfg.enabled) return null;
        return (
          <ShopByVibeCarousel
            key="shopByVibe"
            categories={categories}
            title={vibeCfg?.title || 'Shop by Vibe'}
            subtitle={
              vibeCfg?.subtitle ||
              'Sculptural lighting, desk kinetics, and conversation-starting room accents.'
            }
            autoplay={vibeCfg?.autoplay ?? true}
            intervalMs={vibeCfg?.intervalMs ?? 3600}
            onNavigate={navigate}
          />
        );

      case 'trending':
        if (trendingCfg && !trendingCfg.enabled) return null;
        return (
          <section key="trending" aria-labelledby="trending-heading">
            <div className="flex items-end justify-between gap-4 mb-6">
              <div>
                <h2 id="trending-heading" className="font-display text-2xl font-bold text-gray-900">
                  {trendingCfg?.title || 'Trending Now'}
                </h2>
                <p className="text-sm text-gray-600 mt-1">
                  {trendingCfg?.subtitle ||
                    'Most-loved objects from bedrooms, studios, and workspaces this week.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate(`/shop?sort=${trendingSort}`)}
                className="text-sm font-semibold text-[#4F46E5] hover:underline whitespace-nowrap shrink-0"
              >
                Shop best sellers
              </button>
            </div>

            {loadingStorefront && products.length === 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div
                    key={i}
                    className="bg-white border border-gray-200 rounded-xl h-80 animate-pulse"
                  />
                ))}
              </div>
            ) : storefrontError && products.length === 0 ? (
              <div className="bg-white border border-amber-200 rounded-xl p-8 text-center space-y-3">
                <p className="text-sm font-semibold text-gray-900">
                  Store catalog unavailable
                </p>
                <p className="text-xs text-gray-600">{storefrontError}</p>
                <button
                  type="button"
                  onClick={() => void refreshStorefront()}
                  className="px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700"
                >
                  Retry Connection
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {trendingProducts.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>
            )}
          </section>
        );

      case 'reviewsCarousel':
        if (reviewsCfg && !reviewsCfg.enabled) return null;
        return (
          <ReviewsMediaCarousel
            key="reviewsCarousel"
            reviews={reviews}
            products={products}
            title={reviewsCfg?.title || 'Verified Customer Setups & Reviews'}
            subtitle={
              reviewsCfg?.subtitle ||
              'Real photos and video clips shared directly by verified Thingly buyers.'
            }
            maxCards={reviewsCfg?.maxCards ?? 6}
            featuredReviewIds={reviewsCfg?.featuredReviewIds}
            autoplay={reviewsCfg?.autoplay ?? true}
            intervalMs={reviewsCfg?.intervalMs ?? 4500}
            onNavigate={navigate}
          />
        );

      case 'recentlyViewed':
        return <RecentlyViewedSection key="recentlyViewed" context="home" />;

      case 'trustBar':
        if (trustCfg && !trustCfg.enabled) return null;
        {
          const trustItems =
            trustCfg?.items && trustCfg.items.length > 0
              ? trustCfg.items
              : [
                  {
                    id: 'trust-dispatch',
                    title: 'Fast Insured Dispatch',
                    description: SHIPPING_NOTICE + '.',
                  },
                  {
                    id: 'trust-trial',
                    title: '30-Day Studio Trial',
                    description:
                      'Hassle-free returns and instant exchanges if it does not fit your room.',
                  },
                  {
                    id: 'trust-checkout',
                    title: 'Protected Checkout',
                    description:
                      'Encrypted online payments plus Cash on Delivery in eligible zones.',
                  },
                ];
          return (
            <section
              key="trustBar"
              aria-label="Store guarantees"
              className="bg-white border border-gray-200/80 rounded-2xl p-6 sm:p-8"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                {trustItems.map((item, idx) => {
                  const Icon = trustIcons[idx % trustIcons.length];
                  return (
                    <div key={item.id || idx} className="flex items-start gap-3">
                      <Icon className="w-5 h-5 text-[#4F46E5] shrink-0 mt-0.5" />
                      <div>
                        <h3 className="text-sm font-semibold text-gray-900">{item.title}</h3>
                        <p className="text-xs text-gray-600 mt-0.5">{updateLegacyShippingCopy(item.description)}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        }

      default:
        return null;
    }
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 sm:pt-10 pb-8 space-y-16">
      <h1 className="sr-only">Thingly Bangladesh | Ambient lighting and room decor</h1>
      {sectionOrder.map((key) => renderSection(key))}
    </main>
  );
}
