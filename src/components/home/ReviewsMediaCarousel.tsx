import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Expand, Play, Star } from 'lucide-react';
import { ProductVisual } from '../ProductVisual.tsx';
import { ReviewMediaViewer } from '../ReviewMediaGallery.tsx';
import { getReviewMediaItems, selectShowcaseReviews } from '../../lib/catalog-utils.ts';
import type { Product, Review, ReviewMediaItem } from '../../lib/types.ts';

interface ReviewsMediaCarouselProps {
  reviews: Review[];
  products: Product[];
  title: string;
  subtitle: string;
  maxCards: number;
  featuredReviewIds?: string[];
  autoplay: boolean;
  intervalMs: number;
  onNavigate: (to: string) => void;
}

export function ReviewsMediaCarousel({
  reviews,
  products,
  title,
  subtitle,
  maxCards,
  featuredReviewIds,
  autoplay,
  intervalMs,
  onNavigate,
}: ReviewsMediaCarouselProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [paused, setPaused] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [viewer, setViewer] = useState<{ items: ReviewMediaItem[]; start: number } | null>(null);
  const dragStateRef = useRef<{
    isDown: boolean;
    startX: number;
    scrollLeft: number;
    moved: boolean;
  }>({ isDown: false, startX: 0, scrollLeft: 0, moved: false });
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  const showcaseReviews = selectShowcaseReviews(reviews, maxCards, featuredReviewIds);
  const productMap = new Map(products.map((p) => [p.id, p]));

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    setPrefersReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  const stepScroll = useCallback((direction: 1 | -1) => {
    const el = trackRef.current;
    if (!el) return;
    const firstCard = el.firstElementChild as HTMLElement | null;
    const step = firstCard ? firstCard.offsetWidth + 20 : Math.max(280, Math.round(el.clientWidth * 0.5));
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    if (maxScroll <= 4) return;

    if (direction === 1) {
      if (el.scrollLeft >= maxScroll - 8) {
        el.scrollTo({ left: 0, behavior: 'smooth' });
      } else {
        el.scrollBy({ left: step, behavior: 'smooth' });
      }
    } else {
      if (el.scrollLeft <= 8) {
        el.scrollTo({ left: maxScroll, behavior: 'smooth' });
      } else {
        el.scrollBy({ left: -step, behavior: 'smooth' });
      }
    }
  }, []);

  useEffect(() => {
    if (!autoplay || paused || dragging || viewer || prefersReducedMotion || showcaseReviews.length <= 1) {
      return;
    }
    const timer = window.setInterval(() => {
      stepScroll(1);
    }, Math.max(2500, intervalMs || 4500));
    return () => window.clearInterval(timer);
  }, [autoplay, dragging, intervalMs, paused, prefersReducedMotion, showcaseReviews.length, stepScroll, viewer]);

  if (showcaseReviews.length === 0) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('video, button, a')) return;
    const el = trackRef.current;
    if (!el || e.button !== 0) return;
    dragStateRef.current = {
      isDown: true,
      startX: e.clientX,
      scrollLeft: el.scrollLeft,
      moved: false,
    };
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = trackRef.current;
    const state = dragStateRef.current;
    if (!state.isDown || !el) return;
    const delta = e.clientX - state.startX;
    if (Math.abs(delta) > 6) {
      state.moved = true;
    }
    el.scrollLeft = state.scrollLeft - delta;
  };

  const handlePointerUp = () => {
    dragStateRef.current.isDown = false;
    setDragging(false);
  };

  return (
    <section
      aria-labelledby="customer-reviews-carousel-heading"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => {
        setPaused(false);
        handlePointerUp();
      }}
      className="bg-white border border-gray-200/80 rounded-2xl p-6 sm:p-10"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div className="max-w-2xl">
          <h2
            id="customer-reviews-carousel-heading"
            className="font-display text-2xl font-bold text-gray-900"
          >
            {title}
          </h2>
          <p className="text-sm text-gray-600 mt-1">{subtitle}</p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="text-xs font-mono-num text-gray-500">
            {showcaseReviews.length} {showcaseReviews.length === 1 ? 'review' : 'reviews'}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => stepScroll(-1)}
              aria-label="Previous customer review"
              className="p-2 rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => stepScroll(1)}
              aria-label="Next customer review"
              className="p-2 rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <div
        ref={trackRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`flex gap-5 overflow-x-auto pb-2 ${
          dragging ? 'cursor-grabbing' : 'cursor-grab scroll-smooth snap-x snap-mandatory'
        }`}
        style={{ scrollbarWidth: 'none' }}
      >
        {showcaseReviews.map((review) => {
          const mediaItems = getReviewMediaItems(review);
          const primaryMedia =
            mediaItems.find((m) => m.type === 'video') || mediaItems[0];
          const prod = productMap.get(review.productId);
          const videoSrc =
            primaryMedia?.type === 'video' &&
            primaryMedia.url.startsWith('/') &&
            !primaryMedia.url.includes('#')
              ? `${primaryMedia.url}#t=0.05`
              : primaryMedia?.url;

          return (
            <article
              key={review.id}
              className="flex-none w-[86%] sm:w-[calc((100%-20px)/2)] lg:w-[calc((100%-40px)/3)] bg-gray-50/70 border border-gray-200/80 rounded-xl overflow-hidden flex flex-col justify-between snap-start"
            >
              <div>
                <div className="aspect-[4/3] bg-gray-900 relative overflow-hidden">
                  {primaryMedia ? (
                    <button type="button" aria-label={`Open review ${primaryMedia.type === 'video' ? 'video' : 'photo'}`}
                      onClick={() => setViewer({ items: mediaItems, start: mediaItems.indexOf(primaryMedia) })}
                      className="absolute inset-0 h-full w-full focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white">
                      {primaryMedia.type === 'video' ? (
                        <video src={videoSrc} muted playsInline preload="metadata" aria-hidden="true" className="pointer-events-none h-full w-full object-contain" />
                      ) : (
                        <ProductVisual src={primaryMedia.url} alt="" fit="contain" className="absolute inset-0" />
                      )}
                      <span className="absolute bottom-3 right-3 rounded-lg bg-black/70 p-2 text-white" aria-hidden="true">
                        {primaryMedia.type === 'video' ? <Play size={19} className="fill-white" /> : <Expand size={19} />}
                      </span>
                    </button>
                  ) : (
                    <ProductVisual
                      src={prod?.images[0]}
                      alt={prod?.title || 'Verified customer review'}
                      className="w-full h-full object-cover opacity-90"
                    />
                  )}
                </div>

                <div className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-0.5 text-amber-500" aria-label={`${review.rating} out of 5 stars`}>
                      {Array.from({ length: 5 }).map((_, i) => (
                        <Star
                          key={i}
                          className={`w-3.5 h-3.5 ${
                            i < review.rating ? 'fill-amber-400 text-amber-400' : 'text-gray-300'
                          }`}
                        />
                      ))}
                    </div>
                    <span className="font-mono-num text-gray-500">
                      {new Date(review.createdAt).toLocaleDateString()}
                    </span>
                  </div>

                  <p className="text-sm text-gray-700 leading-relaxed line-clamp-3">
                    &ldquo;{review.comment}&rdquo;
                  </p>
                </div>
              </div>

              <div className="px-4 py-3 border-t border-gray-200/70 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-gray-900 truncate">
                    {review.authorName}
                  </div>
                  <div className="text-[11px] text-emerald-700 truncate">
                    {review.verifiedPurchase ? 'Verified Buyer' : 'Customer'}
                    {prod ? ` · ${prod.title}` : ''}
                  </div>
                </div>
                {prod && (
                  <button
                    type="button"
                    onClick={() => onNavigate(`/product/${prod.slug}`)}
                    className="text-xs font-semibold text-[#4F46E5] hover:underline whitespace-nowrap shrink-0"
                  >
                    View item
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {viewer && <ReviewMediaViewer {...viewer} onClose={() => setViewer(null)} />}
    </section>
  );
}
