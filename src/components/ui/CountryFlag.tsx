import React, { useState } from 'react';

/**
 * A country's real flag as a small image — from flagcdn, where the platform's flags come from —
 * never the emoji alone: Chrome on Windows draws 🇵🇹 as the letters "PT" (lib/flagEmoji.ts). One
 * image of ~1 KB, 40px wide, 80px on a denser screen (the browser fetches one of the two), lazy.
 * If it cannot be fetched, the emoji stands in.
 */
const SIZES = {
  sm: { file: 'w40', file2x: 'w80', width: 20, height: 15, className: 'h-[15px] w-5 rounded-[2px]' },
  // A country's row and page on Destinos (the owner, 2026-10-29: "a sua bandeira invés de letras").
  md: { file: 'w40', file2x: 'w80', width: 28, height: 21, className: 'h-[21px] w-7 rounded-[3px]' },
  lg: { file: 'w80', file2x: 'w160', width: 48, height: 36, className: 'h-9 w-12 rounded-[4px]' },
} as const;

export function CountryFlag({ code, emoji, size = 'sm' }: { code: string; emoji: string; size?: keyof typeof SIZES }) {
  const iso = code.toLowerCase();
  const spec = SIZES[size];
  const [failedCode, setFailedCode] = useState<string | null>(null);
  if (!/^[a-z]{2}$/.test(iso) || failedCode === iso) {
    return <span aria-hidden="true" className="shrink-0 leading-none">{emoji}</span>;
  }
  return (
    <img
      src={`https://flagcdn.com/${spec.file}/${iso}.png`}
      srcSet={`https://flagcdn.com/${spec.file2x}/${iso}.png 2x`}
      alt=""
      width={spec.width}
      height={spec.height}
      loading="lazy"
      decoding="async"
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => setFailedCode(iso)}
      className={`${spec.className} shrink-0 object-cover`}
    />
  );
}
