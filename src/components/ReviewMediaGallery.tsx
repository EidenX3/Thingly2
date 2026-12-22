import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Expand, Play, X } from 'lucide-react';
import type { ReviewMediaItem } from '../lib/types.ts';

export function ReviewMediaViewer({ items, start, onClose }: {
  items: ReviewMediaItem[]; start: number; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(start);
  const [failed, setFailed] = useState(false);
  const item = items[index];

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (!element.open) element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);

  const step = (delta: number) => {
    setFailed(false);
    setIndex(current => (current + delta + items.length) % items.length);
  };

  return (
    <dialog ref={dialog} aria-label="Review media viewer"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onKeyDown={event => {
        if (items.length < 2 || (event.target as HTMLElement).tagName === 'VIDEO') return;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          step(event.key === 'ArrowLeft' ? -1 : 1);
        }
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none bg-zinc-950 p-0 text-white backdrop:bg-black">
      <div className="flex h-full flex-col">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/15 px-4 py-3 sm:px-6">
          <span className="text-sm text-white/80" aria-live="polite">{item.type === 'video' ? 'Video' : 'Photo'} {index + 1} of {items.length}</span>
          <div className="flex items-center gap-2">
            {typeof document !== 'undefined' && document.fullscreenEnabled && (
              <button type="button" aria-label="Toggle browser full screen" className="rounded-lg p-2 hover:bg-white/15"
                onClick={() => { void (document.fullscreenElement ? document.exitFullscreen() : dialog.current?.requestFullscreen())?.catch(() => {}); }}>
                <Expand size={20} aria-hidden="true" />
              </button>
            )}
            <button type="button" autoFocus aria-label="Close review media" className="rounded-lg p-2 hover:bg-white/15" onClick={onClose}>
              <X size={22} aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 items-center justify-center px-3 py-4 sm:px-12">
          {failed ? <p role="status" className="text-center text-sm text-white/80">This {item.type === 'video' ? 'video' : 'photo'} couldn’t load.</p>
            : item.type === 'video' ? (
              <video key={item.url} src={item.url} controls playsInline preload="metadata" onError={() => setFailed(true)}
                className="max-h-full max-w-full rounded-md bg-black object-contain" aria-label={`Review video ${index + 1}`} />
            ) : (
              <img key={item.url} src={item.url} alt={`Review photo ${index + 1}`} onError={() => setFailed(true)}
                referrerPolicy="no-referrer" className="max-h-full max-w-full rounded-md object-contain" />
            )}
        </div>
        {items.length > 1 && (
          <div className="flex shrink-0 justify-center gap-5 pb-4">
            <button type="button" aria-label="Previous media" onClick={() => step(-1)} className="rounded-lg bg-white/10 p-2 hover:bg-white/20"><ChevronLeft size={22} /></button>
            <button type="button" aria-label="Next media" onClick={() => step(1)} className="rounded-lg bg-white/10 p-2 hover:bg-white/20"><ChevronRight size={22} /></button>
          </div>
        )}
      </div>
    </dialog>
  );
}

export function ReviewMediaGallery({ items }: { items: ReviewMediaItem[] }) {
  const [selected, setSelected] = useState<number | null>(null);
  if (!items.length) return null;
  return (
    <>
      <div className="mt-2 flex flex-wrap gap-2">
        {items.map((item, index) => (
          <button key={item.id || item.url} type="button" onClick={() => setSelected(index)}
            aria-label={`Open review ${item.type === 'video' ? 'video' : 'photo'} ${index + 1}`}
            className="relative h-20 w-24 overflow-hidden rounded-lg border border-gray-200 bg-gray-100 focus-visible:outline-2 focus-visible:outline-indigo-500">
            {item.type === 'video' ? (
              <>
                <video src={item.url} muted playsInline preload="metadata" aria-hidden="true" className="pointer-events-none h-full w-full bg-black object-contain" />
                <span className="absolute inset-0 grid place-items-center"><Play size={24} className="fill-white text-white drop-shadow-md" /></span>
              </>
            ) : (
              <img src={item.url} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-contain" />
            )}
          </button>
        ))}
      </div>
      {selected !== null && items[selected] && <ReviewMediaViewer items={items} start={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
