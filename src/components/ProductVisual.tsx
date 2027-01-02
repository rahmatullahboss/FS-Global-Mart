import { useEffect, useState } from 'react';
import type { Product } from '../shared/types';

interface ProductVisualProps {
  src?: string;
  alt: string;
  preset: Product['visualPreset'];
  className?: string;
  priority?: boolean;
}

const BACKDROP_BY_PRESET: Record<Product['visualPreset'], string> = {
  sneaker: 'from-[#EDF2F4] to-[#E1EAEE]',
  bag: 'from-[#F1F3F5] to-[#E4E8EC]',
  watch: 'from-[#ECF1F5] to-[#DDE6EE]',
  jewelry: 'from-[#FBF6EE] to-[#F2E9D9]',
  panjabi: 'from-[#E9F2F4] to-[#D8E7EB]',
  beauty: 'from-[#F7F1F3] to-[#ECE2E6]',
  eyewear: 'from-[#F0F2F4] to-[#E2E7EB]',
  gadget: 'from-[#ECF0F3] to-[#DCE4EA]',
  baby: 'from-[#EEF5F2] to-[#DFECE6]',
  women: 'from-[#F8EFF2] to-[#EEDFE5]',
};

export function ProductVisual({ src, alt, preset, className = '', priority = false }: ProductVisualProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        fetchPriority={priority ? 'high' : undefined}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`w-full h-full object-cover ${className}`}
      />
    );
  }

  return (
    <div
      className={`w-full h-full flex items-center justify-center bg-gradient-to-br ${BACKDROP_BY_PRESET[preset]} select-none ${className}`}
      aria-label={alt}
    >
      {preset === 'sneaker' && (
        <svg viewBox="0 0 140 120" className="w-3/4 h-3/4 max-w-[140px]" fill="none">
          <ellipse cx="70" cy="96" rx="48" ry="7" fill="#C9D5DC" />
          <path d="M22 76c0-9 5-19 15-24l15-16 14 10c10 7 21 10 34 12 10 2 18 8 18 18v8H22v-8Z" fill="#FFFFFF" stroke="#1E3642" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M20 82h100c0 5-4 9-10 9H30c-6 0-10-4-10-9Z" fill="#06718B" />
          <path d="M46 49l9 7M56 42l8 6M66 56c10 4 20 5 30 6" stroke="#06718B" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M35 64h16" stroke="#CF2345" strokeWidth="3" strokeLinecap="round" />
        </svg>
      )}
      {preset === 'bag' && (
        <svg viewBox="0 0 120 120" className="w-3/4 h-3/4 max-w-[130px]" fill="none">
          <ellipse cx="60" cy="100" rx="36" ry="6" fill="#CBD5DC" />
          <path d="M44 42V31a16 16 0 0 1 32 0v11" stroke="#11222B" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M26 42h68l-5 51a5 5 0 0 1-5 5H36a5 5 0 0 1-5-5l-5-51Z" fill="#1F3440" />
          <rect x="26" y="42" width="68" height="10" rx="2" fill="#06718B" />
          <rect x="52" y="60" width="16" height="10" rx="2" fill="#DCEEF2" />
          <circle cx="60" cy="65" r="2.5" fill="#11222B" />
        </svg>
      )}
      {preset === 'watch' && (
        <svg viewBox="0 0 120 120" className="w-3/4 h-3/4 max-w-[130px]" fill="none">
          <ellipse cx="60" cy="106" rx="22" ry="5" fill="#C6D2DB" />
          <rect x="46" y="14" width="28" height="24" rx="4" fill="#1F3440" />
          <rect x="46" y="82" width="28" height="24" rx="4" fill="#1F3440" />
          <circle cx="60" cy="60" r="29" fill="#FFFFFF" stroke="#06718B" strokeWidth="3.5" />
          <circle cx="60" cy="60" r="23" fill="#0B3B4A" />
          <line x1="60" y1="60" x2="60" y2="44" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="60" y1="60" x2="72" y2="66" stroke="#F6C86E" strokeWidth="2" strokeLinecap="round" />
          <circle cx="60" cy="60" r="2.5" fill="#FFFFFF" />
          <rect x="89" y="56" width="5" height="8" rx="1.5" fill="#06718B" />
        </svg>
      )}
      {preset === 'jewelry' && (
        <svg viewBox="0 0 120 120" className="w-3/4 h-3/4 max-w-[130px]" fill="none">
          <ellipse cx="60" cy="100" rx="28" ry="5" fill="#DFD2BC" />
          <path d="M32 24c0 28 12 46 28 46s28-18 28-46" stroke="#B78831" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="60" cy="78" r="14" fill="#FFFDF8" stroke="#B78831" strokeWidth="3" />
          <circle cx="60" cy="78" r="6" fill="#E9D6B0" />
          <circle cx="57" cy="75" r="2" fill="#FFFFFF" />
          <circle cx="28" cy="66" r="5" fill="#FFFDF8" stroke="#B78831" strokeWidth="2" />
          <circle cx="92" cy="66" r="5" fill="#FFFDF8" stroke="#B78831" strokeWidth="2" />
        </svg>
      )}
      {preset === 'panjabi' && (
        <svg viewBox="0 0 120 120" className="w-3/4 h-3/4 max-w-[130px]" fill="none">
          <ellipse cx="60" cy="106" rx="30" ry="5" fill="#C4D4DA" />
          <path d="M44 20h32l24 20-12 16-10-8v52H42V48l-10 8-12-16 24-20Z" fill="#06718B" stroke="#044757" strokeWidth="2" strokeLinejoin="round" />
          <path d="M51 20v36" stroke="#BFE9F2" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="51" cy="29" r="2" fill="#FFFFFF" />
          <circle cx="51" cy="39" r="2" fill="#FFFFFF" />
          <circle cx="51" cy="49" r="2" fill="#FFFFFF" />
          <path d="M46 20c4 5 24 5 28 0" stroke="#BFE9F2" strokeWidth="2" />
        </svg>
      )}
      {preset === 'women' && (
        <svg viewBox="0 0 120 120" className="w-3/4 h-3/4 max-w-[130px]" fill="none">
          <ellipse cx="60" cy="106" rx="32" ry="5" fill="#DBC6CE" />
          <path d="M45 20h30l12 16-12 6-5-7 16 65H34l16-65-5 7-12-6 12-16Z" fill="#CF2345" fillOpacity="0.88" stroke="#9B1832" strokeWidth="2" strokeLinejoin="round" />
          <path d="M48 36h24" stroke="#FDE2E7" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M42 86h36" stroke="#FDE2E7" strokeWidth="2" strokeDasharray="4 4" />
        </svg>
      )}
      {preset === 'beauty' && (
        <svg viewBox="0 0 120 120" className="w-3/4 h-3/4 max-w-[130px]" fill="none">
          <ellipse cx="60" cy="100" rx="28" ry="6" fill="#D9CBD1" />
          <rect x="44" y="42" width="32" height="54" rx="8" fill="#FFFFFF" stroke="#06718B" strokeWidth="2.5" />
          <rect x="52" y="28" width="16" height="14" rx="2" fill="#06718B" />
          <path d="M55 28v-8a5 5 0 0 1 10 0v8" fill="#11222B" />
          <rect x="49" y="57" width="22" height="26" rx="2" fill="#E6F4F7" />
          <line x1="53" y1="66" x2="67" y2="66" stroke="#06718B" strokeWidth="2" strokeLinecap="round" />
          <line x1="53" y1="73" x2="63" y2="73" stroke="#5A6D78" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      )}
      {preset === 'eyewear' && (
        <svg viewBox="0 0 120 120" className="w-3/4 h-3/4 max-w-[140px]" fill="none">
          <ellipse cx="60" cy="90" rx="40" ry="6" fill="#CBD5DC" />
          <path d="M16 52h32l-4 22a10 10 0 0 1-10 8H28a10 10 0 0 1-10-8l-2-22Z" fill="#11222B" stroke="#11222B" strokeWidth="2.5" />
          <path d="M72 52h32l-2 22a10 10 0 0 1-10 8h-6a10 10 0 0 1-10-8l-4-22Z" fill="#11222B" stroke="#11222B" strokeWidth="2.5" />
          <path d="M48 56h24" stroke="#06718B" strokeWidth="4" strokeLinecap="round" />
          <path d="M22 58l8 18M78 58l8 18" stroke="#64A9BA" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
        </svg>
      )}
      {preset === 'gadget' && (
        <svg viewBox="0 0 120 120" className="w-3/4 h-3/4 max-w-[130px]" fill="none">
          <ellipse cx="60" cy="98" rx="30" ry="6" fill="#C7D2DB" />
          <rect x="28" y="42" width="64" height="48" rx="20" fill="#172A35" />
          <path d="M28 58h64" stroke="#06718B" strokeWidth="2.5" />
          <circle cx="60" cy="73" r="3.5" fill="#64A9BA" />
          <path d="M44 38a6 6 0 1 1 12 0v8H44v-8Z" fill="#FFFFFF" stroke="#172A35" strokeWidth="2" />
          <path d="M64 38a6 6 0 1 1 12 0v8H64v-8Z" fill="#FFFFFF" stroke="#172A35" strokeWidth="2" />
        </svg>
      )}
      {preset === 'baby' && (
        <svg viewBox="0 0 120 120" className="w-3/4 h-3/4 max-w-[130px]" fill="none">
          <ellipse cx="60" cy="98" rx="36" ry="6" fill="#C4D9D0" />
          <path d="M24 62h72a28 28 0 0 1-28 28H52A28 28 0 0 1 24 62Z" fill="#2A8C78" />
          <ellipse cx="60" cy="62" rx="36" ry="8" fill="#BCE3DA" stroke="#2A8C78" strokeWidth="2" />
          <path d="M44 36l8 22M76 36l-8 22" stroke="#11222B" strokeWidth="3" strokeLinecap="round" />
          <circle cx="43" cy="34" r="5" fill="#F29F7F" />
          <circle cx="77" cy="34" r="5" fill="#F29F7F" />
        </svg>
      )}
    </div>
  );
}
