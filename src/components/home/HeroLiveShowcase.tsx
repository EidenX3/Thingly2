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

  const [headline, ...rest] = current.title.split(/\s+—\s+/);
  const number = (i: number) => String(i + 1).padStart(2, '0');
  return (
    <section aria-label="Featured spotlight" className="spotlight">
      <div className="stage">
      {safeSlides.map((slide, idx) => (
        <div key={slide.id} aria-hidden={idx !== activeIdx} className="spotlight-photo">
          <ProductVisual src={slide.image} alt={slide.title} className="w-full h-full object-cover" />
        </div>
      ))}
        <span className="counter">{number(activeIdx)} / {number(count - 1)}</span>
      </div>
      <div className="spotlight-copy" key={current.id}>
        {current.badgeText && <p className="edition">{current.badgeText}</p>}
        <h2>{headline}</h2>
        {rest.length > 0 && <h3>{rest.join(' — ')}</h3>}
        <p className="standfirst">{current.subtitle}</p>
        <div className="shop-links">
          <button onClick={() => onNavigate(current.ctaLink || '/shop')}>
            {current.ctaText || 'Shop Collection'} <ArrowRight size={18} />
          </button>
          <button onClick={() => onNavigate('/shop')}>Explore All Objects</button>
        </div>
      </div>
      {count > 1 && (
        <div className="spotlight-controls">
          <div role="group" aria-label="Spotlight slides">

            {safeSlides.map((slide, idx) => (
              <button key={slide.id} aria-pressed={activeIdx === idx}
                aria-label={`Show spotlight slide ${idx + 1}: ${slide.title}`}
                onClick={() => setActiveIdx(idx)}><ProductVisual src={slide.image} alt="" /></button>
            ))}

          </div>
          <div>
            <button onClick={goPrev} aria-label="Previous spotlight slide"><ChevronLeft size={20}/></button>
            <button onClick={goNext} aria-label="Next spotlight slide"><ChevronRight size={20}/></button>
          </div>
        </div>
      )}
    </section>
  );
}
