import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { ProductVisual } from '../ProductVisual.tsx';
import type { Category } from '../../lib/types.ts';

interface ShopByVibeCarouselProps {
  categories: Category[];
  title: string;
  subtitle: string;
  autoplay: boolean;
  intervalMs: number;
  onNavigate: (to: string) => void;
}

export function ShopByVibeCarousel({
  categories,
  title,
  subtitle,
  autoplay,
  intervalMs,
  onNavigate,
}: ShopByVibeCarouselProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [paused, setPaused] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragStateRef = useRef<{
    isDown: boolean;
    startX: number;
    scrollLeft: number;
    moved: boolean;
  }>({ isDown: false, startX: 0, scrollLeft: 0, moved: false });
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  const visibleCategories =
    categories.filter((c) => c.featured).length > 0
      ? categories.filter((c) => c.featured)
      : categories;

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
    const step = firstCard ? firstCard.offsetWidth + 16 : Math.max(260, Math.round(el.clientWidth * 0.5));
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
    if (!autoplay || paused || dragging || prefersReducedMotion || visibleCategories.length <= 1) {
      return;
    }
    const timer = window.setInterval(() => {
      stepScroll(1);
    }, Math.max(2500, intervalMs || 4500));
    return () => window.clearInterval(timer);
  }, [autoplay, dragging, intervalMs, paused, prefersReducedMotion, stepScroll, visibleCategories.length]);

  if (visibleCategories.length === 0) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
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
      aria-labelledby="categories-heading"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => {
        setPaused(false);
        handlePointerUp();
      }}
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <h2 id="categories-heading" className="font-display text-2xl font-bold text-gray-900">
            {title}
          </h2>
          <p className="text-sm text-gray-600 mt-1">{subtitle}</p>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => stepScroll(-1)}
              aria-label="Previous vibes"
              className="p-2 rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => stepScroll(1)}
              aria-label="Next vibes"
              className="p-2 rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <a
            href="/shop"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/shop');
            }}
            className="text-sm font-semibold text-[#4F46E5] hover:underline whitespace-nowrap shrink-0"
          >
            View all collections
          </a>
        </div>
      </div>

      <div
        ref={trackRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`flex gap-4 overflow-x-auto pb-2 select-none ${
          dragging ? 'cursor-grabbing' : 'cursor-grab scroll-smooth snap-x snap-mandatory'
        }`}
        style={{ scrollbarWidth: 'none' }}
      >
        {visibleCategories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => {
              if (dragStateRef.current.moved) return;
              onNavigate(`/shop?category=${cat.slug}`);
            }}
            className="group relative flex-none w-[80%] sm:w-[calc((100%-16px)/2)] md:w-[calc((100%-32px)/3)] lg:w-[calc((100%-48px)/4)] aspect-[4/3] rounded-xl overflow-hidden bg-gray-900 text-left snap-start focus-visible:outline-2 focus-visible:outline-[#4F46E5]"
          >
            <ProductVisual
              src={cat.coverImage}
              alt={cat.name}
              className="w-full h-full transition-transform duration-300 group-hover:scale-105 pointer-events-none"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent pointer-events-none" />
            <div className="absolute inset-x-0 bottom-0 p-4 pointer-events-none">
              <span className="text-sm font-semibold text-white block">{cat.name}</span>
              {cat.description && (
                <span className="text-xs text-gray-200 line-clamp-1 mt-0.5 block">
                  {cat.description}
                </span>
              )}
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
