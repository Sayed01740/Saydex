import React, { useId } from 'react';

/** The Saydex crystal. No backing shape: whatever is behind it shows through the facets. */
export const BrandMark: React.FC<{ className?: string; glass?: boolean }> = ({ className = '', glass = false }) => {
  const id = useId().replace(/:/g, '');
  const facet = glass ? 'brand-facet' : undefined;
  return (
    <svg viewBox="-3 -3 344 436" className={className} aria-hidden="true" opacity={glass ? 0.86 : 1}>
      <defs>
        <linearGradient id={`${id}c`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--logo-ice)" />
          <stop offset=".38" stopColor="#18D8D1" />
          <stop offset="1" stopColor="#0877E8" />
        </linearGradient>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0B8DFF" />
          <stop offset=".55" stopColor="#2449E8" />
          <stop offset="1" stopColor="#6526FF" />
        </linearGradient>
        <linearGradient id={`${id}p`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3158FF" />
          <stop offset=".5" stopColor="#6E2DEB" />
          <stop offset="1" stopColor="#D51DFF" />
        </linearGradient>
      </defs>
      <polygon points="170,0 338,112 310,295 170,430 28,295 0,112" fill="#0DD8E0" fillOpacity=".22" />
      <g fillOpacity={glass ? 0.8 : 1}>
        <polygon points="170,0 0,112 170,152" fill={`url(#${id}c)`} className={facet} />
        <polygon points="170,0 170,152 242,112" fill="#0A5DB8" />
        <polygon points="170,0 242,112 338,112" fill="#21D7DF" />
        <polygon points="242,112 338,112 324,205 170,152" fill="var(--logo-ice)" opacity=".78" className={facet} style={{ animationDelay: '-2s' }} />
        <polygon points="0,112 170,152 92,220 28,295" fill="#16BFCF" />
        <polygon points="170,152 242,112 324,205 170,255" fill="#243EBA" />
        <polygon points="92,220 170,152 170,255 28,295" fill="#1266C7" className={facet} style={{ animationDelay: '-4s' }} />
        <polygon points="170,152 170,255 324,205 310,295" fill="#2638B5" />
        <polygon points="28,295 170,255 170,430" fill={`url(#${id}b)`} />
        <polygon points="170,255 310,295 170,430" fill={`url(#${id}p)`} />
        <polygon points="28,295 92,220 170,255 170,430" fill="#2456D9" opacity=".6" />
        <polygon points="170,255 324,205 310,295 170,430" fill="#7130D7" opacity=".6" className={facet} style={{ animationDelay: '-3s' }} />
      </g>
      <g fill="none" stroke="#CFFFFF" strokeOpacity=".5" strokeWidth="2">
        <path d="M170 0V430M0 112L170 152L338 112M28 295L92 220L170 255L324 205M28 295L170 255L310 295" />
      </g>
      <polygon points="170,0 338,112 310,295 170,430 28,295 0,112" fill="none" stroke="#0DD8E0" strokeWidth="2.5" />
    </svg>
  );
};

/** The name drawn as strokes, so it looks the same whichever fonts have loaded. */
const Letters: React.FC<{ gradient: string }> = ({ gradient }) => (
  <g fill="none" strokeWidth="14" strokeMiterlimit="8">
    <g stroke="currentColor">
      <path d="M76 15C69 5 57 0 42 0C22 0 9 8 9 21C9 34 21 37 42 40C64 43 76 47 76 60C76 73 62 80 42 80C25 80 11 74 4 63" />
      <path transform="translate(122)" d="M-3 87L40 0L83 87M14 56H66" />
      <path transform="translate(244)" d="M-3 -7L39 42L81 -7M39 40V87" />
      <path transform="translate(366)" d="M7 0H34C60 0 77 16 77 40C77 64 60 80 34 80H7Z" />
      <path transform="translate(488)" d="M0 0H80M0 40H80M0 80H80" />
    </g>
    <path transform="translate(610)" d="M-3 -7L81 87M81 -7L-3 87" stroke={`url(#${gradient})`} />
    <defs>
      <linearGradient id={gradient} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="78" y2="80">
        <stop offset="0" stopColor="var(--primary)" />
        <stop offset="1" stopColor="var(--logo-x)" />
      </linearGradient>
    </defs>
  </g>
);

export const BrandWordmark: React.FC<{ className?: string }> = ({ className = '' }) => {
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox="-4 -8 704 96" className={`text-[var(--text-primary)] ${className}`} role="img" aria-label="Saydex">
      <Letters gradient={`${id}x`} />
    </svg>
  );
};

/** Crystal and name side by side, for the navbar, menus and sidebars. */
export const BrandLogo: React.FC<{ size?: 'sm' | 'md'; className?: string }> = ({ size = 'md', className = '' }) => (
  <span className={`inline-flex items-center select-none ${size === 'sm' ? 'gap-2' : 'gap-2.5'} ${className}`}>
    <BrandMark className={`w-auto shrink-0 ${size === 'sm' ? 'h-7' : 'h-8 sm:h-9'}`} />
    <BrandWordmark className={`w-auto shrink-0 ${size === 'sm' ? 'h-[11px]' : 'h-3 sm:h-[13px]'}`} />
  </span>
);

/** The large see-through crystal that opens the home page and the docs. */
export const BrandHero: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`brand-hero relative inline-flex flex-col items-center select-none ${className}`}>
    <span aria-hidden="true" className="brand-hero-glow" />
    <BrandMark glass className="brand-float relative h-28 sm:h-36 w-auto" />
    <BrandWordmark className="relative mt-6 h-4 sm:h-5 w-auto" />
  </div>
);
