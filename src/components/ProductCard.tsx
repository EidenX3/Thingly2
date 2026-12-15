import { useState } from 'react';
import { Heart, ShoppingBag, Star } from 'lucide-react';
import { useStore } from '../context/StoreContext.tsx';
import {
  computeTotalStock,
  formatCurrency,
  resolveProductBadge,
} from '../lib/catalog-utils.ts';
import type { Product } from '../lib/types.ts';
import { ProductVisual } from './ProductVisual.tsx';

interface ProductCardProps {
  product: Product;
  onOpen?: () => void;
}

export function ProductCard({ product, onOpen }: ProductCardProps) {
  const { categories, settings, navigate, addToCart, trackCartActivity } = useStore();
  const [hovered, setHovered] = useState(false);
  const [saved, setSaved] = useState(() => {
    try { return localStorage.getItem('thingly-wishlist:' + product.id) === '1'; } catch { return false; }
  });
  function toggleWishlist() {
    const next = !saved;
    setSaved(next);
    try { if (next) localStorage.setItem('thingly-wishlist:' + product.id, '1'); else localStorage.removeItem('thingly-wishlist:' + product.id); } catch { /* Storage can be blocked. */ }
    window.dispatchEvent(new Event('thingly:wishlist-change'));
    if (next) void trackCartActivity({ type: 'WISHLIST_ADDED', productId: product.id });
  }

  const category = categories.find((c) => c.id === product.categoryId);
  const hasDiscount = product.compareAtPrice && product.compareAtPrice > product.basePrice;
  const discountPct = hasDiscount
    ? Math.round(((product.compareAtPrice! - product.basePrice) / product.compareAtPrice!) * 100)
    : 0;

  const secondaryImage = product.images[1] || product.images[0];
  const activeVisual = hovered && secondaryImage ? secondaryImage : product.images[0];
  const totalStock = computeTotalStock(product.stock, product.variants);

  const resolvedBadge = resolveProductBadge(product, settings);
  const kickerLabel = resolvedBadge || (hasDiscount ? `Save ${discountPct}%` : null);

  return (
    <article
      className="group bg-white border border-gray-200/80 rounded-xl overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="relative aspect-[4/3] bg-gray-100 overflow-hidden">
        <a
          href={`/product/${product.slug}`}
          onClick={(e) => {
            e.preventDefault();
            onOpen?.();
            navigate(`/product/${product.slug}`);
          }}
          className="block w-full h-full"
          aria-label={`View ${product.title}`}
        >
          <ProductVisual
            src={activeVisual}
            alt={product.title}
            sku={product.sku}
            dimensions={product.dimensions}
            className="w-full h-full transition-transform duration-300 group-hover:scale-[1.03]"
          />
        </a>

        <button type="button" aria-label={saved ? 'Remove from wishlist' : 'Add to wishlist'} aria-pressed={saved}
          onClick={toggleWishlist} className="absolute right-3 top-3 rounded-full bg-white p-2 text-indigo-700 shadow-sm">
          <Heart className={saved ? 'h-4 w-4 fill-current' : 'h-4 w-4'} />
        </button>
        {kickerLabel && (
          <span
            className={`absolute top-3 left-3 px-2.5 py-1 rounded text-[11px] font-semibold tracking-wide pointer-events-none ${
              kickerLabel === 'Viral'
                ? 'bg-[#FF6B6B] text-white'
                : kickerLabel === 'Trending'
                  ? 'bg-[#4F46E5] text-white'
                  : kickerLabel === 'Low Stock'
                    ? 'bg-[#F59E0B] text-gray-950'
                    : 'bg-[#111827] text-white'
            }`}
          >
            {kickerLabel}
          </span>
        )}
      </div>

      <div className="p-4 flex-1 flex flex-col">
        <div className="flex items-center gap-1.5 text-xs text-gray-500">
          <span className="truncate">{category?.name || 'Curated'}</span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1 text-gray-700 font-medium shrink-0">
            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
            <span className="tabular-nums">{product.rating.toFixed(1)}</span>
          </span>
        </div>

        <h3 className="mt-1.5 text-[15px] font-semibold text-gray-900 leading-snug line-clamp-2">
          <a
            href={`/product/${product.slug}`}
            onClick={(e) => {
              e.preventDefault();
              onOpen?.();
              navigate(`/product/${product.slug}`);
            }}
            className="hover:text-[#4F46E5] transition-colors"
          >
            {product.title}
          </a>
        </h3>

        <p
          className={`mt-1.5 text-xs font-mono-num ${
            totalStock <= 0
              ? 'text-red-600 font-medium'
              : totalStock <= 6
                ? 'text-amber-700 font-medium'
                : 'text-gray-500'
          }`}
        >
          {totalStock <= 0
            ? 'Out of stock'
            : totalStock <= 6
              ? `Only ${totalStock} in stock`
              : `${totalStock} in stock`}
        </p>

        <div className="mt-auto pt-3 flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-1.5 font-mono-num min-w-0">
            <span className="text-base font-semibold text-gray-900">
              {formatCurrency(product.basePrice)}
            </span>
            {hasDiscount && (
              <span className="text-xs text-gray-400 line-through">
                {formatCurrency(product.compareAtPrice!)}
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={totalStock <= 0}
            onClick={() => addToCart(product.id, undefined, 1, true)}
            aria-label={`Add ${product.title} to bag`}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#4F46E5] text-white text-xs font-medium hover:bg-indigo-700 disabled:bg-gray-200 disabled:text-gray-500 transition-colors whitespace-nowrap shrink-0"
          >
            <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
            <span>{totalStock > 0 ? 'Add' : 'Sold Out'}</span>
          </button>
        </div>
      </div>
    </article>
  );
}
