import { useEffect, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { ProductVisual } from '../ProductVisual.tsx';
import type { HeroSlide } from '../../lib/types.ts';

interface HeroLiveShowcaseProps {
  slides: HeroSlide[];
  autoplay: boolean;
  intervalMs: number;
  onNavigate: (to: string) => void;
}

export function HeroLiveShowcase({
  slides,
  autoplay,
  intervalMs,
  onNavigate,
}: HeroLiveShowcaseProps) {
  const [activeIdx, setActiveIdx] = useState(0);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  const safeSlides = slides.length > 0 ? slides : [];
  const count = safeSlides.length;

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    setPrefersReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  useEffect(() => {
    if (activeIdx >= count && count > 0) {
      setActiveIdx(0);
    }
  }, [activeIdx, count]);

  useEffect(() => {
    if (!autoplay || prefersReducedMotion || count <= 1) return;
    const timer = window.setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % count);
    }, Math.max(2500, intervalMs || 5500));
    return () => window.clearInterval(timer);
  }, [autoplay, count, intervalMs, prefersReducedMotion]);

  if (count === 0) return null;

  const current = safeSlides[activeIdx] || safeSlides[0];

  const goPrev = () => setActiveIdx((prev) => (prev - 1 + count) % count);
  const goNext = () => setActiveIdx((prev) => (prev + 1) % count);

  return (
    <section
      aria-label="Featured spotlight"
      className="grid grid-cols-1 lg:grid-cols-12 gap-0 items-stretch bg-white border border-gray-200/80 rounded-2xl overflow-hidden shadow-xs"
    >
      <div className="lg:col-span-5 p-6 sm:p-10 lg:p-12 flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between gap-2 mb-3">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#4F46E5] flex items-center gap-2">
              {count > 1 && (
                <span
                  aria-hidden="true"
                  className={`inline-block w-2 h-2 rounded-full ${
                    autoplay ? 'bg-emerald-500 animate-pulse' : 'bg-indigo-400'
                  }`}
                />
              )}
              <span>{current.badgeText || 'Flagship Edition · Now Shipping'}</span>
            </p>
            {count > 1 && (
              <span className="text-[11px] font-mono-num text-gray-500 shrink-0">
                {activeIdx + 1} / {count}
              </span>
            )}
          </div>

          <h1
            key={current.id}
            className="font-display text-3xl sm:text-4xl lg:text-[42px] font-bold text-[#111827] leading-[1.12] tracking-tight text-balance transition-opacity duration-300"
          >
            {current.title}
          </h1>
          <p className="mt-4 text-base text-gray-600 leading-relaxed max-w-md">
            {current.subtitle}
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate(current.ctaLink || '/shop')}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
            >
              <span>{current.ctaText || 'Shop Collection'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/shop')}
              className="px-5 py-3 rounded-lg border border-gray-300 bg-white text-gray-900 text-sm font-medium hover:bg-gray-50 transition-colors whitespace-nowrap shrink-0"
            >
              Explore All Objects
            </button>
          </div>
        </div>

        {count > 1 && (
          <div className="mt-8 pt-5 border-t border-gray-100 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2" role="tablist" aria-label="Spotlight slides">
              {safeSlides.map((slide, idx) => {
                const selected = idx === activeIdx;
                return (
                  <button
                    key={slide.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    aria-label={`Show spotlight slide ${idx + 1}: ${slide.title}`}
                    onClick={() => setActiveIdx(idx)}
                    className={`h-2 rounded-full transition-all ${
                      selected
                        ? 'w-8 bg-[#4F46E5]'
                        : 'w-2.5 bg-gray-300 hover:bg-gray-400'
                    }`}
                  />
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={goPrev}
                aria-label="Previous spotlight slide"
                className="p-2 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-100 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={goNext}
                aria-label="Next spotlight slide"
                className="p-2 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-100 transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="lg:col-span-7 min-h-[300px] lg:min-h-[460px] relative bg-gray-950 overflow-hidden">
        {safeSlides.map((slide, idx) => (
          <div
            key={slide.id}
            aria-hidden={idx !== activeIdx}
            className={`absolute inset-0 transition-all duration-700 ${
              idx === activeIdx
                ? 'opacity-100 scale-100 z-10'
                : 'opacity-0 scale-[1.03] z-0 pointer-events-none'
            }`}
          >
            <ProductVisual
              src={slide.image}
              alt={slide.title}
              className="w-full h-full object-cover"
            />
          </div>
        ))}
      </div>
    </section>
  );
}
