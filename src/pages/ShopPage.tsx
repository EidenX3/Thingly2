import { useEffect, useMemo, useRef, useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import { useStore } from '../context/StoreContext.tsx';
import { ProductCard } from '../components/ProductCard.tsx';
import {
  collectAvailableCatalogTags,
  filterAndSortProducts,
  formatCurrency,
} from '../lib/catalog-utils.ts';
import type { ProductFilterState, SortOption } from '../lib/types.ts';

export function ShopPage() {
  const {
    route,
    navigate,
    products,
    categories,
    settings,
    loadingStorefront,
    storefrontError,
    refreshStorefront,
    trackCartActivity,
  } = useStore();

  const urlParams = new URLSearchParams(route.split('?')[1] || '');
  const initialCategory = urlParams.get('category') || 'all';
  const initialQuery = urlParams.get('q') || '';
  const initialSort = (urlParams.get('sort') as SortOption) || 'featured';
  const initialTag = urlParams.get('tag');

  const [filters, setFilters] = useState<ProductFilterState>({
    search: initialQuery,
    categorySlug: initialCategory,
    maxPrice: 0,
    inStockOnly: false,
    minRating: 0,
    tags: initialTag ? [initialTag] : [],
    sort: initialSort,
  });
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(9);
  const [wishlistOnly, setWishlistOnly] = useState(false);
  const [wishlistRevision, setWishlistRevision] = useState(0);

  useEffect(() => {
    const update = () => setWishlistRevision((value) => value + 1);
    window.addEventListener('thingly:wishlist-change',update);
    window.addEventListener('storage',update);
    return () => {
      window.removeEventListener('thingly:wishlist-change',update);
      window.removeEventListener('storage',update);
    };
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(route.split('?')[1] || '');
    const routeTag = params.get('tag');
    setFilters((prev) => ({
      ...prev,
      categorySlug: params.get('category') || 'all',
      search: params.get('q') || '',
      sort: (params.get('sort') as SortOption) || prev.sort,
      tags: routeTag ? [routeTag] : [],
    }));
  }, [route]);

  const availableTags = useMemo(
    () => collectAvailableCatalogTags(products, settings),
    [products, settings],
  );

  const syncUrlParams = (next: ProductFilterState) => {
    const params = new URLSearchParams();
    if (next.categorySlug && next.categorySlug !== 'all') params.set('category', next.categorySlug);
    if (next.search.trim()) params.set('q', next.search.trim());
    if (next.sort !== 'featured') params.set('sort', next.sort);
    if (next.tags.length === 1) params.set('tag', next.tags[0]);
    const qs = params.toString();
    navigate(qs ? `/shop?${qs}` : '/shop');
  };

  const priceCeiling = useMemo(() => products.reduce((highest, product) =>
    Math.max(highest, Math.ceil(product.basePrice)), 1), [products]);

  const filtered = useMemo(() => {
    const matches = filterAndSortProducts(products, filters, categories);
    if (!wishlistOnly) return matches;
    return matches.filter((product) => {
      try { return localStorage.getItem('thingly-wishlist:' + product.id) === '1'; } catch { return false; }
    });
  }, [categories, filters, products, wishlistOnly, wishlistRevision]);

  const visibleProducts = filtered.slice(0, visibleCount);
  const lastSearch = useRef('');
  const searchTerm = filters.search.trim().replace(/\s+/g, ' ').slice(0, 100);
  const searchable = searchTerm.length >= 2 && /^[\p{L}\p{M} \-]+$/u.test(searchTerm);
  useEffect(() => {
    if (!searchable || wishlistOnly) { lastSearch.current = ''; return; }
    if (loadingStorefront || storefrontError || lastSearch.current === searchTerm) return;
    const timer = window.setTimeout(() => {
      lastSearch.current = searchTerm;
      void trackCartActivity({ type: 'SEARCH_PERFORMED', searchTerm, resultCount: filtered.length });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [searchable, searchTerm, filtered.length, loadingStorefront, storefrontError, trackCartActivity, wishlistOnly]);

  const toggleTag = (tag: string) => {
    setFilters((prev) => ({
      ...prev,
      tags: prev.tags.includes(tag) ? prev.tags.filter((t) => t !== tag) : [...prev.tags, tag],
    }));
  };

  const resetFilters = () => {
    const base: ProductFilterState = {
      search: '',
      categorySlug: 'all',
      maxPrice: 0,
      inStockOnly: false,
      minRating: 0,
      tags: [],
      sort: 'featured',
    };
    setFilters(base);
    navigate('/shop');
  };

  const FilterPanel = (
    <div className="space-y-6">
      <div>
        <label htmlFor="plp-search" className="block text-xs font-semibold text-gray-900 mb-2">
          Keyword Search
        </label>
        <input
          id="plp-search"
          type="search"
          value={filters.search}
          onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
          placeholder="Search objects..."
          className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
        />
      </div>

      <div>
        <h3 className="text-xs font-semibold text-gray-900 mb-2.5">Category</h3>
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => {
              const next = { ...filters, categorySlug: 'all' };
              setFilters(next);
              syncUrlParams(next);
            }}
            className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors ${
              filters.categorySlug === 'all'
                ? 'bg-[#4F46E5] text-white font-medium'
                : 'text-gray-700 hover:bg-gray-100'
            }`}
          >
            All Objects
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                const next = { ...filters, categorySlug: cat.slug };
                setFilters(next);
                syncUrlParams(next);
              }}
              className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors ${
                filters.categorySlug === cat.slug
                  ? 'bg-[#4F46E5] text-white font-medium'
                  : 'text-gray-700 hover:bg-gray-100'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between text-xs font-semibold text-gray-900 mb-2">
          <label htmlFor="price-range">Max Price</label>
          <span className="font-mono-num">{filters.maxPrice ? formatCurrency(filters.maxPrice) : 'No limit'}</span>
        </div>
        <input
          id="price-range"
          type="range"
          min={1}
          max={priceCeiling}
          step={1}
          value={filters.maxPrice ? Math.min(filters.maxPrice, priceCeiling) : priceCeiling}
          onChange={(event) => {
            const maxPrice = event.currentTarget.valueAsNumber;
            setFilters((prev) => ({ ...prev, maxPrice: maxPrice < priceCeiling ? maxPrice : 0 }));
          }}
          className="w-full accent-[#4F46E5]"
        />
      </div>

      <div>
        <h3 className="text-xs font-semibold text-gray-900 mb-2.5">Tags</h3>
        <div className="flex flex-wrap gap-2">
          {availableTags.map((tag) => {
            const active = filters.tags.some((t) => t.toLowerCase() === tag.toLowerCase());
            return (
              <button
                key={tag}
                type="button"
                onClick={() => toggleTag(tag)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  active
                    ? 'bg-gray-900 text-white border-gray-900'
                    : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                }`}
              >
                {tag}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-3 pt-2 border-t border-gray-200">
        <label className="flex items-center gap-2.5 text-sm text-gray-700 cursor-pointer">
          <input
            type="checkbox"
            checked={filters.inStockOnly}
            onChange={(e) => setFilters((prev) => ({ ...prev, inStockOnly: e.target.checked }))}
            className="w-4 h-4 rounded accent-[#4F46E5]"
          />
          <span>In stock only</span>
        </label>

        <div>
          <label htmlFor="rating-filter" className="block text-xs font-semibold text-gray-900 mb-1.5">
            Minimum Rating
          </label>
          <select
            id="rating-filter"
            value={filters.minRating}
            onChange={(e) => setFilters((prev) => ({ ...prev, minRating: Number(e.target.value) }))}
            className="w-full px-3 py-2 text-sm bg-white border border-gray-300 rounded-lg"
          >
            <option value={0}>All ratings</option>
            <option value={4.5}>4.5 stars & up</option>
            <option value={4.8}>4.8 stars & up</option>
          </select>
        </div>
      </div>

      <button
        type="button"
        onClick={resetFilters}
        className="w-full py-2 text-xs font-semibold text-gray-700 border border-gray-300 rounded-lg hover:bg-gray-50"
      >
        Reset All Filters
      </button>
    </div>
  );

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-gray-200">
        <div>
          <h1 className="font-display text-3xl font-bold text-gray-900">
            {filters.categorySlug !== 'all'
              ? categories.find((c) => c.slug === filters.categorySlug)?.name || 'Catalog'
              : 'All Objects'}
          </h1>
          <p className="text-sm text-gray-600 mt-1 font-mono-num">
            {filtered.length} {filtered.length === 1 ? 'object' : 'objects'} available
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileFiltersOpen(true)}
            className="lg:hidden inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-gray-300 bg-white text-sm font-medium text-gray-800"
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>Filters</span>
          </button>

          <label htmlFor="sort-select" className="sr-only">
            Sort products
          </label>
          <select
            id="sort-select"
            value={filters.sort}
            onChange={(e) => {
              const next = { ...filters, sort: e.target.value as SortOption };
              setFilters(next);
              syncUrlParams(next);
            }}
            className="px-3.5 py-2 text-sm bg-white border border-gray-300 rounded-lg text-gray-800 font-medium"
          >
            <option value="featured">Sort: Featured</option>
            <option value="best-selling">Sort: Best Selling</option>
            <option value="price-asc">Price: Low to High</option>
            <option value="price-desc">Price: High to Low</option>
            <option value="newest">Sort: Newest</option>
          </select>
        </div>
      </div>

      <button type="button" aria-pressed={wishlistOnly} className="mt-4 rounded-lg border border-gray-300 px-3 py-2 text-sm" onClick={() => {
        setWishlistOnly(!wishlistOnly);
        setVisibleCount(9);
      }}>{wishlistOnly ? 'Show all objects' : 'Show wishlist'}</button>
      <div className="pt-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
        <aside className="hidden lg:block lg:col-span-3">{FilterPanel}</aside>

        <section className="lg:col-span-9">
          {loadingStorefront && products.length === 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-6">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="bg-white border border-gray-200 rounded-xl h-80 animate-pulse" />
              ))}
            </div>
          ) : storefrontError && products.length === 0 ? (
            <div className="bg-white border border-amber-200 rounded-xl p-10 text-center space-y-3">
              <h2 className="text-lg font-semibold text-gray-900">Storefront database unavailable</h2>
              <p className="text-sm text-gray-600">{storefrontError}</p>
              <button
                type="button"
                onClick={() => void refreshStorefront()}
                className="px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700"
              >
                Retry Connection
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="bg-white border border-gray-200 rounded-xl p-12 text-center">
              <h2 className="text-lg font-semibold text-gray-900">No objects match these filters</h2>
              <p className="text-sm text-gray-600 mt-1 mb-5">
                Try broadening your price ceiling or clearing selected tags.
              </p>
              <button
                type="button"
                onClick={resetFilters}
                className="px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-sm font-medium hover:bg-indigo-700"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-6">
                {visibleProducts.map((product) => (
                  <ProductCard key={product.id} product={product} onOpen={searchable && !wishlistOnly ? () => void trackCartActivity({ type: 'SEARCH_PRODUCT_OPENED', productId: product.id }) : undefined} />
                ))}
              </div>

              {filtered.length > visibleCount && (
                <div className="mt-10 text-center">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((prev) => prev + 6)}
                    className="px-6 py-2.5 rounded-lg border border-gray-300 bg-white text-sm font-semibold text-gray-900 hover:bg-gray-50"
                  >
                    Load More Objects
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* Mobile Filter Drawer */}
      {mobileFiltersOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/40" onClick={() => setMobileFiltersOpen(false)} />
          <div className="relative z-10 w-80 max-w-full bg-white h-full p-6 overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between pb-4 mb-5 border-b border-gray-200">
              <h2 className="font-display text-lg font-semibold">Filters</h2>
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                aria-label="Close filters"
                className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {FilterPanel}
          </div>
        </div>
      )}
    </main>
  );
}
