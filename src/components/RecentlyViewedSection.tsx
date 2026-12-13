import { Clock, Trash2 } from 'lucide-react';
import { useStore } from '../context/StoreContext.tsx';
import { getRecentlyViewedProducts } from '../lib/catalog-utils.ts';
import { ProductCard } from './ProductCard.tsx';

interface RecentlyViewedSectionProps {
  context: 'home' | 'pdp';
  excludeProductId?: string;
}

export function RecentlyViewedSection({
  context,
  excludeProductId,
}: RecentlyViewedSectionProps) {
  const { products, recentlyViewedIds, clearRecentlyViewed, settings } = useStore();
  const cfg = settings.recentlyViewedSection;

  if (cfg) {
    if (!cfg.enabled) return null;
    if (context === 'home' && !cfg.showOnHome) return null;
    if (context === 'pdp' && !cfg.showOnPdp) return null;
  }

  const maxItems = cfg?.maxItems ?? 4;
  const items = getRecentlyViewedProducts(products, recentlyViewedIds, excludeProductId, maxItems);

  if (items.length === 0) return null;

  return (
    <section
      aria-labelledby={`recently-viewed-${context}-heading`}
      className={context === 'pdp' ? 'mt-16' : ''}
    >
      <div className="flex items-end justify-between gap-4 mb-6">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#4F46E5] mb-1">
            <Clock className="w-3.5 h-3.5" />
            <span>Your History</span>
          </div>
          <h2
            id={`recently-viewed-${context}-heading`}
            className="font-display text-2xl font-bold text-gray-900"
          >
            {cfg?.title || 'Recently Viewed'}
          </h2>
          {cfg?.subtitle && (
            <p className="text-sm text-gray-600 mt-1">{cfg.subtitle}</p>
          )}
        </div>

        <button
          type="button"
          onClick={clearRecentlyViewed}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-500 hover:text-gray-900 transition-colors whitespace-nowrap shrink-0"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Clear history</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {items.map((product) => (
          <ProductCard key={product.id} product={product} />
        ))}
      </div>
    </section>
  );
}
