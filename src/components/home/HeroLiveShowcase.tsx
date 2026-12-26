import { useEffect, useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react';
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

  const choices = safeSlides.map((slide,i)=>({slide,i})).filter(({i})=>i!==activeIdx);
  return <section className="exhibit" aria-label="Featured spotlight">
    <div className="poster">
      <ProductVisual src={current.image} alt={current.title}/>
      <div className="poster-controls">
        <span>{current.badgeText}</span>
        {count>1 && <div><button aria-label="Previous spotlight slide" onClick={goPrev}><ChevronLeft/></button>
          <button aria-label="Next spotlight slide" onClick={goNext}><ChevronRight/></button></div>}
      </div>
      <div className="poster-copy">
        <h2>{headline}</h2>
        {rest.length>0&&<p>{rest.join(' — ')}</p>}
        <div><button onClick={()=>onNavigate(current.ctaLink||'/shop')}>{current.ctaText||'View product'} <ArrowUpRight/></button>
        <button onClick={()=>onNavigate('/shop')}>Shop all</button></div>
      </div>
    </div>
    {choices.length>0&&<div className="other-posters">
      {choices.slice(0,2).map(({slide,i})=><button key={slide.id} onClick={()=>setActiveIdx(i)} aria-label={'Show '+slide.title}>
        <ProductVisual src={slide.image} alt=""/>
        <span>{slide.title.split(/\s+—\s+/)[0]}<ArrowUpRight/></span>
      </button>)}
    </div>}
    <div className="caption"><span>{String(activeIdx+1).padStart(2,'0')} / {String(count).padStart(2,'0')}</span><p>{current.subtitle}</p>
      <div>{safeSlides.map((s,i)=><button key={s.id} aria-label={'Slide '+(i+1)} aria-pressed={activeIdx===i} onClick={()=>setActiveIdx(i)}/>)}</div>
    </div>
  </section>
}
