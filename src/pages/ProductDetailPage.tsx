import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Heart,
  Minus,
  Plus,
  ShoppingBag,
  Star,
  ZoomIn,
} from 'lucide-react';
import { useStore } from '../context/StoreContext.tsx';
import { ProductCard } from '../components/ProductCard.tsx';
import { ProductVisual } from '../components/ProductVisual.tsx';
import { formatCurrency } from '../lib/catalog-utils.ts';

interface ProductDetailPageProps {
  slug: string;
}

export function ProductDetailPage({ slug }: ProductDetailPageProps) {
  const {
    products,
    categories,
    reviews,
    navigate,
    addToCart,
    wishlist,
    toggleWishlist,
    user,
    authToken,
    refreshStorefront,
    toast,
  } = useStore();

  const product = products.find((p) => p.slug === slug) || products[0];
  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const [selectedVariantId, setSelectedVariantId] = useState<string | undefined>(
    product?.variants[0]?.id,
  );
  const [quantity, setQuantity] = useState(1);
  const [openAccordion, setOpenAccordion] = useState<'desc' | 'specs' | 'shipping' | 'reviews'>('desc');

  // Review form state
  const [reviewAuthor, setReviewAuthor] = useState(user?.displayName || '');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewPhotoUrl, setReviewPhotoUrl] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  useEffect(() => {
    if (product) {
      setSelectedVariantId(product.variants[0]?.id);
      setSelectedImageIdx(0);
      setQuantity(1);
    }
  }, [product?.id]);

  if (!product) {
    return (
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-20 text-center">
        <h1 className="text-2xl font-bold text-gray-900">Product not found</h1>
        <button
          type="button"
          onClick={() => navigate('/shop')}
          className="mt-4 px-5 py-2.5 rounded-lg bg-[#4F46E5] text-white text-sm font-medium"
        >
          Back to Catalog
        </button>
      </main>
    );
  }

  const category = categories.find((c) => c.id === product.categoryId);
  const selectedVariant =
    product.variants.find((v) => v.id === selectedVariantId) ?? product.variants[0];
  const activePrice = selectedVariant ? selectedVariant.price : product.basePrice;
  const activeSku = selectedVariant ? selectedVariant.sku : product.sku;
  const activeStock = selectedVariant ? selectedVariant.stock : product.stock;
  const isWishlisted = wishlist.includes(product.id);

  useEffect(() => {
    if (activeStock > 0 && quantity > activeStock) {
      setQuantity(activeStock);
    }
  }, [activeStock, quantity]);

  const productReviews = reviews.filter(
    (r) => r.productId === product.id && r.status === 'approved',
  );
  const relatedProducts = products
    .filter((p) => p.id !== product.id && p.status === 'active')
    .slice(0, 3);

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingReview(true);
    try {
      const headers: HeadersInit = { 'Content-Type': 'application/json' };
      if (authToken) headers['Authorization'] = `Bearer ${authToken}`;
      const res = await fetch('/api/reviews', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          productId: product.id,
          authorName: reviewAuthor || user?.displayName || 'Verified Guest',
          rating: reviewRating,
          comment: reviewComment,
          photoUrl: reviewPhotoUrl.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || 'Could not submit review.', 'error');
        return;
      }
      setReviewComment('');
      setReviewPhotoUrl('');
      await refreshStorefront();
      toast('Review published.');
    } catch {
      toast('Could not submit review.', 'error');
    } finally {
      setSubmittingReview(false);
    }
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 pb-24 sm:pb-12">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-gray-500 mb-6">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            navigate('/');
          }}
          className="hover:text-gray-900"
        >
          Home
        </a>
        <ChevronRight className="w-3.5 h-3.5" />
        <a
          href={`/shop?category=${category?.slug || ''}`}
          onClick={(e) => {
            e.preventDefault();
            navigate(category ? `/shop?category=${category.slug}` : '/shop');
          }}
          className="hover:text-gray-900"
        >
          {category?.name || 'Catalog'}
        </a>
        <ChevronRight className="w-3.5 h-3.5" />
        <span className="text-gray-900 font-medium truncate">{product.title}</span>
      </nav>

      {/* Main Split Module */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        {/* Left: Interactive Gallery */}
        <div className="lg:col-span-7 space-y-4 lg:sticky lg:top-24">
          <div
            className="relative aspect-[4/3] bg-white border border-gray-200 rounded-2xl overflow-hidden cursor-zoom-in"
            onClick={() => setZoomed((z) => !z)}
          >
            <ProductVisual
              src={product.images[selectedImageIdx] || product.images[0]}
              alt={product.title}
              sku={activeSku}
              dimensions={product.dimensions}
              className={`w-full h-full transition-transform duration-300 ${
                zoomed ? 'scale-125' : 'scale-100'
              }`}
            />
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setZoomed((z) => !z);
              }}
              aria-label={zoomed ? 'Reset image zoom' : 'Zoom product image'}
              className="absolute bottom-3 right-3 p-2.5 rounded-lg bg-white/90 border border-gray-200 text-gray-800 hover:bg-white shadow-sm"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-3">
            {product.images.map((img, idx) => (
              <button
                key={`${img}-${idx}`}
                type="button"
                onClick={() => {
                  setSelectedImageIdx(idx);
                  setZoomed(false);
                }}
                aria-label={`View gallery frame ${idx + 1}`}
                className={`w-24 h-20 rounded-xl overflow-hidden border-2 transition-all ${
                  selectedImageIdx === idx
                    ? 'border-[#4F46E5]'
                    : 'border-gray-200 opacity-75 hover:opacity-100'
                }`}
              >
                <ProductVisual
                  src={img}
                  alt={`${product.title} view ${idx + 1}`}
                  sku={activeSku}
                  dimensions={product.dimensions}
                  compact
                  className="w-full h-full"
                />
              </button>
            ))}
          </div>
        </div>

        {/* Right: Contiguous Purchase Module */}
        <div className="lg:col-span-5 bg-white border border-gray-200 rounded-2xl p-6 sm:p-8 space-y-6">
          <div>
            <div className="flex items-center gap-2 text-xs text-gray-500">
              <span>{category?.name}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">SKU {activeSku}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-gray-800 font-medium">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                <span className="tabular-nums">{product.rating.toFixed(1)}</span>
                <span>({productReviews.length})</span>
              </span>
            </div>

            <h1 className="font-display text-2xl sm:text-3xl font-bold text-gray-900 mt-2 text-balance">
              {product.title}
            </h1>

            <div className="mt-4 flex items-baseline gap-3 font-mono-num">
              <span className="text-2xl font-bold text-gray-900">
                {formatCurrency(activePrice)}
              </span>
              {product.compareAtPrice && product.compareAtPrice > activePrice && (
                <span className="text-base text-gray-400 line-through">
                  {formatCurrency(product.compareAtPrice)}
                </span>
              )}
            </div>
          </div>

          {/* Stock Urgency */}
          {activeStock > 0 && activeStock <= 6 ? (
            <div className="px-3.5 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold font-mono-num">
              Only {activeStock} left in stock — ready for dispatch
            </div>
          ) : activeStock <= 0 ? (
            <div className="px-3.5 py-2 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
              Currently sold out in this configuration
            </div>
          ) : (
            <div className="text-xs font-medium text-emerald-700 font-mono-num">
              {activeStock} in stock · Ships within 24 hours
            </div>
          )}

          {/* Variant Selector */}
          {product.variants.length > 0 && (
            <div>
              <div className="text-xs font-semibold text-gray-900 mb-2.5">
                Configuration: <span className="font-normal text-gray-600">{selectedVariant?.name}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {product.variants.map((variant) => {
                  const selected = variant.id === selectedVariant?.id;
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => setSelectedVariantId(variant.id)}
                      className={`px-3.5 py-2.5 rounded-lg border text-left transition-colors ${
                        selected
                          ? 'border-[#4F46E5] bg-indigo-50/50 text-gray-900'
                          : 'border-gray-200 hover:border-gray-400 text-gray-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                        <span className="truncate">{variant.colorOption}</span>
                        <span
                          className={`text-[11px] font-mono-num font-normal ${
                            variant.stock <= 0
                              ? 'text-red-600'
                              : variant.stock <= 6
                                ? 'text-amber-700'
                                : 'text-gray-500'
                          }`}
                        >
                          {variant.stock > 0 ? `${variant.stock} left` : 'Sold out'}
                        </span>
                      </div>
                      <div className="text-[11px] text-gray-500 flex items-center justify-between mt-0.5">
                        <span>{variant.plugOption === 'None' ? 'Standard' : variant.plugOption}</span>
                        <span className="font-mono-num">{formatCurrency(variant.price)}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quantity & Actions */}
          <div className="space-y-3 pt-2">
            <div className="flex items-center gap-3">
              <div className="inline-flex items-center border border-gray-300 rounded-lg bg-white">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  aria-label="Decrease quantity"
                  className="p-3 text-gray-600 hover:text-gray-900"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="px-4 text-sm font-mono-num font-semibold">{quantity}</span>
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.min(Math.max(1, activeStock), q + 1))}
                  aria-label="Increase quantity"
                  className="p-3 text-gray-600 hover:text-gray-900"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                disabled={activeStock <= 0}
                onClick={() => addToCart(product.id, selectedVariant?.id, quantity, true)}
                className="flex-1 py-3 px-5 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700 disabled:bg-gray-200 disabled:text-gray-500 transition-colors flex items-center justify-center gap-2"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>{activeStock > 0 ? 'Add to Bag' : 'Out of Stock'}</span>
              </button>

              <button
                type="button"
                onClick={() => toggleWishlist(product.id)}
                aria-label={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
                className="p-3 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50"
              >
                <Heart className={`w-5 h-5 ${isWishlisted ? 'fill-rose-600 text-rose-600' : ''}`} />
              </button>
            </div>

            <button
              type="button"
              disabled={activeStock <= 0}
              onClick={() => {
                addToCart(product.id, selectedVariant?.id, quantity, false);
                navigate('/checkout');
              }}
              className="w-full py-3 px-5 rounded-lg bg-[#111827] text-white text-sm font-semibold hover:bg-gray-800 disabled:bg-gray-200 disabled:text-gray-500 transition-colors"
            >
              Buy It Now
            </button>
          </div>

          {/* Accordion Tabs */}
          <div className="border-t border-gray-200 divide-y divide-gray-200 pt-2">
            {[
              {
                key: 'desc' as const,
                title: 'Description',
                body: <p className="text-sm text-gray-600 leading-relaxed">{product.description}</p>,
              },
              {
                key: 'specs' as const,
                title: 'Specifications & Dimensions',
                body: (
                  <div className="space-y-2 text-sm text-gray-600">
                    <p className="font-mono-num text-xs text-gray-900 font-medium">
                      Dimensions: {product.dimensions}
                    </p>
                    <ul className="list-disc pl-5 space-y-1">
                      {product.specs.map((spec) => (
                        <li key={spec}>{spec}</li>
                      ))}
                    </ul>
                  </div>
                ),
              },
              {
                key: 'shipping' as const,
                title: 'Shipping & Returns Policy',
                body: (
                  <p className="text-sm text-gray-600 leading-relaxed">
                    Dispatched within 24 hours in protective foam packaging. Free standard shipping on orders over $75, backed by our 30-day studio trial and free return label.
                  </p>
                ),
              },
              {
                key: 'reviews' as const,
                title: `Customer Reviews (${productReviews.length})`,
                body: (
                  <div className="space-y-5">
                    {productReviews.length === 0 ? (
                      <p className="text-sm text-gray-500">Be the first to review this object.</p>
                    ) : (
                      <div className="space-y-4">
                        {productReviews.map((rev) => (
                          <div key={rev.id} className="pb-4 border-b border-gray-100 last:border-0">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-gray-900">
                                {rev.authorName}
                                {rev.verifiedPurchase && (
                                  <span className="ml-2 text-emerald-700 font-normal">
                                    · Verified Buyer
                                  </span>
                                )}
                              </span>
                              <span className="font-mono-num text-amber-600 font-semibold">
                                {rev.rating}.0 ★
                              </span>
                            </div>
                            <p className="mt-1.5 text-sm text-gray-600">{rev.comment}</p>
                            {rev.photoUrl && /^https?:\/\//i.test(rev.photoUrl) && (
                              <img
                                src={rev.photoUrl}
                                alt={`Customer setup photo by ${rev.authorName}`}
                                referrerPolicy="no-referrer"
                                className="mt-2.5 w-20 h-20 rounded-lg object-cover border border-gray-200"
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    <form onSubmit={handleReviewSubmit} className="pt-3 border-t border-gray-100 space-y-3">
                      <h3 className="text-xs font-semibold text-gray-900">Write a Review</h3>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          required
                          value={reviewAuthor}
                          onChange={(e) => setReviewAuthor(e.target.value)}
                          placeholder="Your name"
                          aria-label="Reviewer name"
                          className="px-3 py-2 text-xs border border-gray-300 rounded-lg"
                        />
                        <select
                          value={reviewRating}
                          onChange={(e) => setReviewRating(Number(e.target.value))}
                          aria-label="Rating"
                          className="px-3 py-2 text-xs border border-gray-300 rounded-lg bg-white"
                        >
                          <option value={5}>5 Stars — Exceptional</option>
                          <option value={4}>4 Stars — Very Good</option>
                          <option value={3}>3 Stars — Good</option>
                          <option value={2}>2 Stars — Fair</option>
                          <option value={1}>1 Star — Poor</option>
                        </select>
                      </div>
                      <textarea
                        required
                        rows={2}
                        value={reviewComment}
                        onChange={(e) => setReviewComment(e.target.value)}
                        placeholder="Share how you styled it in your room..."
                        aria-label="Review comment"
                        className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg"
                      />
                      <input
                        type="url"
                        value={reviewPhotoUrl}
                        onChange={(e) => setReviewPhotoUrl(e.target.value)}
                        placeholder="Optional photo URL (https://...)"
                        aria-label="Optional review photo URL"
                        className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg"
                      />
                      <button
                        type="submit"
                        disabled={submittingReview}
                        className="px-4 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 disabled:opacity-50"
                      >
                        {submittingReview ? 'Submitting...' : 'Submit Review'}
                      </button>
                    </form>
                  </div>
                ),
              },
            ].map((section) => {
              const isOpen = openAccordion === section.key;
              return (
                <div key={section.key} className="py-3">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenAccordion(section.key)}
                    className="w-full flex items-center justify-between text-left text-sm font-semibold text-gray-900 py-1"
                  >
                    <span>{section.title}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-gray-500 transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && <div className="mt-3">{section.body}</div>}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Frequently Bought Together / Related Products */}
      <section className="mt-20">
        <h2 className="font-display text-2xl font-bold text-gray-900 mb-6">
          Frequently Bought Together
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {relatedProducts.map((rel) => (
            <ProductCard key={rel.id} product={rel} />
          ))}
        </div>
      </section>
    </main>
  );
}
