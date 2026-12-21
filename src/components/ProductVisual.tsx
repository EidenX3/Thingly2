import { useState } from 'react';
import { LampDesk } from 'lucide-react';

interface ProductVisualProps {
  src?: string;
  alt: string;
  className?: string;
  sku?: string;
  dimensions?: string;
  compact?: boolean;
  fit?: 'cover' | 'contain';
}

function ArchitecturalSvgVisual({
  kind,
  alt,
  sku,
  dimensions,
  compact = false,
}: {
  kind: string;
  alt: string;
  sku?: string;
  dimensions?: string;
  compact?: boolean;
}) {
  if (kind.endsWith('-blueprint')) {
    return (
      <div
        className={`w-full h-full bg-[#111827] text-white flex flex-col justify-between select-none ${
          compact ? 'p-2 items-center justify-center' : 'p-5'
        }`}
        role="img"
        aria-label={`${alt} technical specification`}
      >
        {!compact && (
          <div className="flex items-center justify-between text-[11px] font-mono-num text-gray-400">
            <span>{sku || 'TH-SPEC'}</span>
            <span>STUDIO CAD</span>
          </div>
        )}
        <svg viewBox="0 0 240 160" className={compact ? 'w-full h-full' : 'w-full h-36 mx-auto'} fill="none">
          <rect x="24" y="16" width="192" height="128" rx="4" stroke="#374151" strokeDasharray="4 4" />
          <circle cx="120" cy="76" r="38" stroke="#818CF8" strokeWidth="1.5" />
          <circle cx="120" cy="76" r="24" stroke="#F59E0B" strokeWidth="1" strokeDasharray="3 3" />
          <line x1="60" y1="76" x2="180" y2="76" stroke="#4B5563" strokeWidth="1" />
          <line x1="120" y1="28" x2="120" y2="124" stroke="#4B5563" strokeWidth="1" />
          <path d="M96 118h48l6 10H90l6-10Z" stroke="#E5E7EB" strokeWidth="1.5" />
        </svg>
        {!compact && (
          <div className="flex items-center justify-between text-[11px] font-mono-num text-gray-300 border-t border-gray-800 pt-2">
            <span>DIMENSIONS</span>
            <span>{dimensions || 'PRECISION FIT'}</span>
          </div>
        )}
      </div>
    );
  }

  switch (kind) {
    case 'svg:moon-lamp':
      return (
        <div
          className="w-full h-full bg-[#F4F3EF] flex items-center justify-center p-6"
          role="img"
          aria-label={alt}
        >
          <svg viewBox="0 0 240 180" className="w-full h-full max-h-56" fill="none">
            <defs>
              <radialGradient id="lunaGlow" cx="42%" cy="38%" r="60%">
                <stop offset="0%" stopColor="#FFFDF7" />
                <stop offset="55%" stopColor="#FDE68A" />
                <stop offset="100%" stopColor="#D97706" stopOpacity="0.45" />
              </radialGradient>
            </defs>
            <ellipse cx="120" cy="148" rx="56" ry="12" fill="#D6D3CD" />
            <rect x="74" y="136" width="92" height="14" rx="4" fill="#92400E" />
            <rect x="78" y="133" width="84" height="5" rx="2" fill="#B45309" />
            <circle cx="120" cy="74" r="46" fill="url(#lunaGlow)" stroke="#E5E0D5" strokeWidth="1.5" />
            <circle cx="104" cy="60" r="8" fill="#E7D8B1" fillOpacity="0.45" />
            <circle cx="136" cy="84" r="11" fill="#E7D8B1" fillOpacity="0.35" />
            <circle cx="114" cy="95" r="5" fill="#E7D8B1" fillOpacity="0.4" />
          </svg>
        </div>
      );
    case 'svg:hex-panels':
      return (
        <div
          className="w-full h-full bg-[#F3F4F6] flex items-center justify-center p-6"
          role="img"
          aria-label={alt}
        >
          <svg viewBox="0 0 240 180" className="w-full h-full max-h-56" fill="none">
            <polygon points="90,34 114,48 114,76 90,90 66,76 66,48" fill="#4F46E5" fillOpacity="0.88" stroke="#FFFFFF" strokeWidth="2" />
            <polygon points="142,34 166,48 166,76 142,90 118,76 118,48" fill="#818CF8" fillOpacity="0.82" stroke="#FFFFFF" strokeWidth="2" />
            <polygon points="116,80 140,94 140,122 116,136 92,122 92,94" fill="#F59E0B" fillOpacity="0.85" stroke="#FFFFFF" strokeWidth="2" />
            <polygon points="168,80 192,94 192,122 168,136 144,122 144,94" fill="#FB7185" fillOpacity="0.78" stroke="#FFFFFF" strokeWidth="2" />
            <polygon points="64,80 88,94 88,122 64,136 40,122 40,94" fill="#1F2937" fillOpacity="0.9" stroke="#FFFFFF" strokeWidth="2" />
          </svg>
        </div>
      );
    case 'svg:ferrofluid':
      return (
        <div
          className="w-full h-full bg-[#F5F5F4] flex items-center justify-center p-6"
          role="img"
          aria-label={alt}
        >
          <svg viewBox="0 0 240 180" className="w-full h-full max-h-56" fill="none">
            <rect x="86" y="140" width="68" height="14" rx="3" fill="#1F2937" />
            <path d="M95 52h50l10 88H85l10-88Z" fill="#FFFFFF" fillOpacity="0.85" stroke="#CBD5E1" strokeWidth="2" />
            <rect x="102" y="34" width="36" height="18" rx="3" fill="#111827" />
            <path
              d="M120 74l7 15 16-6-10 14 15 10-17 3 6 17-17-10-17 10 6-17-17-3 15-10-10-14 16 6 7-15Z"
              fill="#111827"
            />
            <rect x="44" y="106" width="10" height="46" rx="5" fill="#9CA3AF" />
            <rect x="44" y="106" width="10" height="14" rx="3" fill="#4F46E5" />
          </svg>
        </div>
      );
    case 'svg:diffuser':
    default:
      return (
        <div
          className="w-full h-full bg-[#F7F3EE] flex items-center justify-center p-6"
          role="img"
          aria-label={alt}
        >
          <svg viewBox="0 0 240 180" className="w-full h-full max-h-56" fill="none">
            <ellipse cx="120" cy="146" rx="48" ry="8" fill="#E7D8C9" />
            <path d="M84 142h72l-8-70c-2-12-12-20-28-20s-26 8-28 20l-8 70Z" fill="#C26D4A" />
            <ellipse cx="120" cy="52" rx="10" ry="3" fill="#7C3F28" />
            <path d="M120 46c0-10 8-14 4-24" stroke="#9CA3AF" strokeWidth="2" strokeLinecap="round" strokeDasharray="2 4" />
            <path d="M128 42c4-8-2-14 2-22" stroke="#CBD5E1" strokeWidth="2" strokeLinecap="round" />
            <rect x="86" y="138" width="68" height="4" rx="2" fill="#FDE68A" />
          </svg>
        </div>
      );
  }
}

export function ProductVisual({
  src,
  alt,
  className = '',
  sku,
  dimensions,
  compact = false,
  fit = 'cover',
}: ProductVisualProps) {
  const [failed, setFailed] = useState(false);

  if (src && src.startsWith('svg:')) {
    return (
      <div className={`overflow-hidden ${className}`}>
        <ArchitecturalSvgVisual
          kind={src}
          alt={alt}
          sku={sku}
          dimensions={dimensions}
          compact={compact}
        />
      </div>
    );
  }

  if (!src || failed) {
    return (
      <div
        className={`w-full h-full bg-gray-100 flex flex-col items-center justify-center gap-2 text-gray-500 p-4 ${className}`}
        role="img"
        aria-label={alt}
      >
        <LampDesk className="w-8 h-8 text-indigo-600/70" />
        <span className="text-xs font-medium text-center text-gray-600 line-clamp-2">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`w-full h-full ${fit === 'contain' ? 'object-contain' : 'object-cover'} ${className}`}
    />
  );
}
