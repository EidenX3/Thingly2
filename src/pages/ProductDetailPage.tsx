import { SHIPPING_NOTICE } from '../lib/shipping.ts';
import {useMyReviews} from '../lib/useMyReviews.ts';
import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ImagePlus,
  Minus,
  Plus,
  ShoppingBag,
  Star,
  X,
  ZoomIn,
} from 'lucide-react';
import { useStore } from '../context/StoreContext.tsx';
import { ProductCard } from '../components/ProductCard.tsx';
import { ProductVisual } from '../components/ProductVisual.tsx';
import { RecentlyViewedSection } from '../components/RecentlyViewedSection.tsx';
import { ReviewActions } from '../components/ReviewActions.tsx';
import { ReviewMediaGallery } from '../components/ReviewMediaGallery.tsx';
import {
  formatCurrency,
  getEffectiveProductTags,
  getReviewMediaItems,
  hasPurchasedProduct,
  resolveProductBadge,
  resolveVariantImageIndex,
} from '../lib/catalog-utils.ts';
import { readReviewMediaFiles } from '../lib/image-upload.ts';
import { trackAnalyticsEvent } from '../lib/analytics.ts';
import type { Order, ProductVariant, ReviewMediaItem } from '../lib/types.ts';

interface ProductDetailPageProps {
  slug: string;
}

export function ProductDetailPage({ slug }: ProductDetailPageProps) {
  const {
    products,
    categories,
    reviews,
    settings,
    navigate,
    addToCart,
    user,
    authToken,
    setAuthModalOpen,
    refreshStorefront,
    recordProductView,
    trackCartActivity,
    toast,
  } = useStore();

  const product = products.find((p) => p.slug === slug) || products[0];
  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const [selectedVariantId, setSelectedVariantId] = useState<string | undefined>(
    product?.variants[0]?.id,
  );
  const [quantity, setQuantity] = useState(1);
  const [openAccordion, setOpenAccordion] = useState<
    'desc' | 'specs' | 'shipping' | 'reviews' | null
  >('desc');

  // Review form state & buyer verification
  const [userOrders, setUserOrders] = useState<Order[]>([]);
  const [checkingPurchase, setCheckingPurchase] = useState(false);
  const [reviewAuthor, setReviewAuthor] = useState(user?.displayName || '');
  const mine=useMyReviews(authToken);
  const ownReview=mine.items.find(r=>r.productId===product?.id);
  const [anonymous,setAnonymous]=useState(false);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewMedia, setReviewMedia] = useState<ReviewMediaItem[]>([]);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [submittingReview, setSubmittingReview] = useState(false);
  const [editingReviewId, setEditingReviewId] = useState<string | null>(null);

  useEffect(()=>{
    setReviewAuthor(ownReview?.authorName||user?.displayName||'');
    setAnonymous(ownReview?.anonymous??false);
    setReviewRating(ownReview?.rating??5);
    setReviewComment(ownReview?.comment??'');
    setReviewMedia(ownReview ? getReviewMediaItems(ownReview) : []);
    setEditingReviewId(null);
  },[ownReview,product?.id,user?.uid,user?.displayName]);

  useEffect(() => {
    let active = true;
    if (!user || !authToken) {
      setUserOrders([]);
      setCheckingPurchase(false);
      return;
    }
    const fetchOrders = async () => {
      setCheckingPurchase(true);
      try {
        const res = await fetch('/api/account/orders', {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (res.ok && active) {
          const data = await res.json();
          setUserOrders((data.orders || []) as Order[]);
        }
      } catch {
        // Non-fatal
      } finally {
        if (active) setCheckingPurchase(false);
      }
    };
    void fetchOrders();
    return () => {
      active = false;
    };
  }, [authToken, user]);

  useEffect(() => {
    if (product) {
      const requested = new URLSearchParams(window.location.search).get('variant');
      const initialVariant = product.variants.find(v=>v.id===requested) ?? product.variants[0];
      setSelectedVariantId(initialVariant?.id);
      setSelectedImageIdx(resolveVariantImageIndex(product, initialVariant));
      setZoomed(false);
      setQuantity(1);
      setOpenAccordion('desc');
      recordProductView(product.id);
      void trackCartActivity({ type: 'PRODUCT_VIEWED', productId: product.id });
      trackAnalyticsEvent('view_item', {
        currency: 'BDT',
        value: initialVariant?.price ?? product.basePrice,
        items: [{
          item_id: initialVariant?.sku || product.sku,
          item_name: product.title,
          item_brand: 'Thingly',
          item_category: categories.find((category) => category.id === product.categoryId)?.name,
          item_variant: initialVariant?.name,
          price: initialVariant?.price ?? product.basePrice,
          quantity: 1,
        }],
      });
    }
  }, [categories, product?.id, recordProductView, trackCartActivity]);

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

  const handleSelectVariant = (variant: ProductVariant) => {
    setSelectedVariantId(variant.id);
    setSelectedImageIdx(resolveVariantImageIndex(product, variant));
    setZoomed(false);
  };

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

  const canReview = user
    ? hasPurchasedProduct(userOrders, user.uid, user.email, product.id)
    : false;

  const handleMediaFilesChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploadingMedia(true);
    try {
      const remainingSlots = Math.max(0, 4 - reviewMedia.length);
      if (remainingSlots === 0) {
        toast('Maximum 4 photos or videos per review.', 'error');
        return;
      }
      const encoded = await readReviewMediaFiles(files, remainingSlots, authToken);
      if (encoded.length === 0) {
        toast('Please choose valid PNG, JPG, WebP pictures or MP4/WebM videos.', 'error');
        return;
      }
      setReviewMedia((prev) => [...prev, ...encoded].slice(0, 4));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not process selected media.', 'error');
    } finally {
      setUploadingMedia(false);
      e.target.value = '';
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !canReview) {
      toast('Only customers who have purchased this product can submit a review.', 'error');
      return;
    }
    setSubmittingReview(true);
    try {
      const headers: HeadersInit = { 'Content-Type': 'application/json' };
      if (authToken) headers['Authorization'] = `Bearer ${authToken}`;
      const res = await fetch(ownReview?'/api/reviews/'+encodeURIComponent(ownReview.id):'/api/reviews', {
        method: ownReview?'PUT':'POST',
        headers,
        body: JSON.stringify({
          productId: product.id,
          anonymous,
          authorName: reviewAuthor || user.displayName || 'Verified Buyer',
          rating: reviewRating,
          comment: reviewComment,
          media: reviewMedia,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || 'Could not submit review.', 'error');
        return;
      }
      mine.saved(data.review);
      setEditingReviewId(null);
      void refreshStorefront();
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
              src={
                selectedVariant?.imageUrl &&
                !product.images.includes(selectedVariant.imageUrl) &&
                selectedImageIdx === 0
                  ? selectedVariant.imageUrl
                  : product.images[selectedImageIdx] || product.images[0]
              }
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

            {(() => {
              const pdpBadge = resolveProductBadge(product, settings);
              const pdpTags = getEffectiveProductTags(product, settings);
              if (!pdpBadge && pdpTags.length === 0) return null;
              return (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  {pdpBadge && (
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                        pdpBadge === 'Viral'
                          ? 'bg-[#FF6B6B] text-white'
                          : pdpBadge === 'Trending'
                            ? 'bg-[#4F46E5] text-white'
                            : pdpBadge === 'Low Stock'
                              ? 'bg-[#F59E0B] text-gray-950'
                              : 'bg-gray-900 text-white'
                      }`}
                    >
                      {pdpBadge}
                    </span>
                  )}
                  {pdpTags
                    .filter((t) => !pdpBadge || t.toLowerCase() !== pdpBadge.toLowerCase())
                    .map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => navigate(`/shop?tag=${encodeURIComponent(tag)}`)}
                        className="px-2 py-0.5 rounded border border-gray-200 bg-gray-50 text-[11px] font-medium text-gray-700 hover:border-gray-400"
                      >
                        {tag}
                      </button>
                    ))}
                </div>
              );
            })()}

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
          {product.preorder ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900">
              {activeStock > 0 ? 'Available to preorder. Ships when stock arrives.' : 'Preorders are full for this option.'}
            </p>
          ) : activeStock > 0 && activeStock <= 6 ? (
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
                      onClick={() => handleSelectVariant(variant)}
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
                          {variant.stock > 0 ? `${variant.stock} ${product.preorder ? 'preorder slots' : 'left'}` : product.preorder ? 'Preorders full' : 'Sold out'}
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
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="inline-flex items-center border border-gray-300 rounded-lg bg-white shrink-0">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  aria-label="Decrease quantity"
                  className="p-2.5 sm:p-3 text-gray-600 hover:text-gray-900"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="px-3 sm:px-4 text-sm font-mono-num font-semibold">{quantity}</span>
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.min(Math.max(1, activeStock), q + 1))}
                  aria-label="Increase quantity"
                  className="p-2.5 sm:p-3 text-gray-600 hover:text-gray-900"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                disabled={activeStock <= 0}
                onClick={() => addToCart(product.id, selectedVariant?.id, quantity, true)}
                className="flex-1 min-w-0 py-3 px-4 sm:px-5 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700 disabled:bg-gray-200 disabled:text-gray-500 transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <ShoppingBag className="w-4 h-4 shrink-0" />
                <span>{activeStock > 0 ? (product.preorder ? 'Preorder' : 'Add to Bag') : product.preorder ? 'Preorders full' : 'Out of Stock'}</span>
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
              {product.preorder ? 'Preorder now' : 'Buy It Now'}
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
                    {product.preorder ? 'Preorders ship once stock arrives.' : 'Dispatched within 24 hours in protective foam packaging.'} {SHIPPING_NOTICE}. Our 30-day studio trial includes a free return label.
                  </p>
                ),
              },
              {
                key: 'reviews' as const,
                title: `Customer Reviews (${productReviews.length})`,
                body: (
                  <div className="space-y-5">
                    {productReviews.length === 0 ? (
                      <p className="text-sm text-gray-500">No verified reviews for this object yet.</p>
                    ) : (
                      <div className="space-y-4">
                        {productReviews.filter(rev => rev.id !== ownReview?.id).map((rev) => {
                          const reviewMediaList = getReviewMediaItems(rev);

                          return (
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
                              <ReviewMediaGallery items={reviewMediaList} />
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="pt-3 border-t border-gray-100">
                      {!user ? (
                        <div className="rounded-lg bg-gray-50 border border-gray-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <p className="text-xs text-gray-600">
                            Only verified buyers can write a review. Sign in to check your purchase history.
                          </p>
                          <button
                            type="button"
                            onClick={() => setAuthModalOpen(true)}
                            className="shrink-0 px-3.5 py-1.5 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700"
                          >
                            Sign In
                          </button>
                        </div>
                      ) : mine.error ? (<p>Could not load your review. Please refresh.</p>) : checkingPurchase || mine.loading ? (
                        <p className="text-xs text-gray-500">Checking your purchase history...</p>
                      ) : ownReview && editingReviewId !== ownReview.id ? (
                        <div className="rounded-xl border border-gray-200 p-4">
                          <div className="flex items-center justify-between gap-3">
                            <h3 className="text-sm font-semibold text-gray-900">Your review <span className="ml-1 text-amber-600">{ownReview.rating} ★</span></h3>
                            <ReviewActions onEdit={() => {
                              setReviewAuthor(ownReview.authorName);
                              setAnonymous(ownReview.anonymous ?? false);
                              setReviewRating(ownReview.rating);
                              setReviewComment(ownReview.comment);
                              setReviewMedia(getReviewMediaItems(ownReview));
                              setEditingReviewId(ownReview.id);
                            }} onDelete={async () => {
                              try { await mine.remove(ownReview.id); void refreshStorefront(); }
                              catch (error) { toast(error instanceof Error ? error.message : 'Could not delete your review.', 'error'); }
                            }} />
                          </div>
                          <p className="mt-1 whitespace-pre-wrap break-words text-sm text-gray-600">{ownReview.comment}</p>
                          <ReviewMediaGallery items={getReviewMediaItems(ownReview)} />
                        </div>
                      ) : !canReview ? (
                        <div className="rounded-lg bg-gray-50 border border-gray-200 p-3.5 text-xs text-gray-600">
                          Only customers who have purchased this product can write a review. Once delivered, you can also review it from your Order History.
                        </div>
                      ) : (
                        <form onSubmit={handleReviewSubmit} className="space-y-3">
              <label className="flex items-start gap-2 text-sm text-gray-700"><input className="mt-1 accent-indigo-600" type="checkbox" checked={anonymous} onChange={e=>setAnonymous(e.target.checked)}/><span>Hide my full name <small className="block text-gray-500">Only the first and last letters will appear, like Fa***id. Your comment and media remain visible.</small></span></label>
                          <h3 className="text-xs font-semibold text-gray-900">
                            {ownReview?'Edit your review':'Write a Verified Buyer Review'}
                          </h3>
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
                          <div className="space-y-2">
                            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-gray-300 bg-gray-50 hover:bg-gray-100 text-xs font-medium text-gray-700 cursor-pointer">
                              <ImagePlus className="w-4 h-4 text-[#4F46E5]" />
                              <span>
                                {uploadingMedia
                                  ? 'Processing media...'
                                  : `Upload Photos or Videos (${reviewMedia.length}/4)`}
                              </span>
                              <input
                                type="file"
                              accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/ogg,video/quicktime,.mp4,.webm,.mov,.ogg"
                                multiple
                                disabled={uploadingMedia || reviewMedia.length >= 4}
                                onChange={(e) => void handleMediaFilesChange(e)}
                                className="sr-only"
                              />
                            </label>
                            <p className="text-xs text-gray-500">Photos up to 8 MB. Videos up to 60 seconds and 40 MB.</p>
                            {reviewMedia.length > 0 && (
                              <div className="flex flex-wrap gap-2">
                                {reviewMedia.map((item, idx) => (
                                  <div key={item.id || `pdp-upload-${idx}`} className="relative w-20 h-16">
                                    {item.type === 'video' ? (
                                      <video
                                        src={item.url}
                                        muted
                                        playsInline
                                        preload="metadata"
                                        className="w-20 h-16 rounded-lg object-cover border border-gray-200 bg-black"
                                      />
                                    ) : (
                                      <img
                                        src={item.url}
                                        alt={`Selected review photo ${idx + 1}`}
                                        className="w-20 h-16 rounded-lg object-cover border border-gray-200"
                                      />
                                    )}
                                    <button
                                      type="button"
                                      aria-label={`Remove upload ${idx + 1}`}
                                      onClick={() =>
                                        setReviewMedia((prev) => prev.filter((_, i) => i !== idx))
                                      }
                                      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-gray-900 text-white flex items-center justify-center shadow"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                          <button
                            type="submit"
                            disabled={submittingReview || uploadingMedia}
                            className="px-4 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 disabled:opacity-50"
                          >
                            {submittingReview ? 'Saving...' : ownReview ? 'Save Changes' : 'Submit Review'}
                          </button>
                          {ownReview && (
                            <button type="button" disabled={submittingReview || uploadingMedia} onClick={() => setEditingReviewId(null)}
                              className="ml-2 rounded-lg px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-100">Cancel</button>
                          )}
                        </form>
                      )}
                    </div>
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
                    onClick={() =>
                      setOpenAccordion((prev) => (prev === section.key ? null : section.key))
                    }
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

      <RecentlyViewedSection context="pdp" excludeProductId={product.id} />
    </main>
  );
}
