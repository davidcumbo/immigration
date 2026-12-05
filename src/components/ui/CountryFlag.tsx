import React, { useState } from 'react';

/**
 * A country's real flag as a small image — from flagcdn, where the platform's flags come from —
 * never the emoji alone: Chrome on Windows draws 🇵🇹 as the letters "PT" (lib/flagEmoji.ts). One
 * image of ~1 KB, 40px wide, 80px on a denser screen (the browser fetches one of the two), lazy.
 * If it cannot be fetched, the emoji stands in.
 */
const SIZES = {
  sm: { file: 'w40', file2x: 'w80', width: 20, height: 15, className: 'h-[15px] w-5 rounded-[2px]', emojiClassName: '' },
  // Tiny circular flag for the profile Visitas stack under Back (22px).
  avatarXs: { file: 'w40', file2x: 'w80', width: 22, height: 22, className: 'h-[22px] w-[22px] rounded-full', emojiClassName: 'h-[22px] w-[22px] fs-14' },
  // A country's avatar (the owner, 2026-10-29: "a sua bandeira invés de letras", "circular e sem
  // contornos"): the flag fills a circle, cropped at its centre, with no frame or background. The
  // file is tall enough to fill the circle's height on a dense screen.
  avatar: { file: 'w80', file2x: 'w160', width: 40, height: 40, className: 'h-10 w-10 rounded-full', emojiClassName: 'h-10 w-10 fs-26' },
  avatarLg: { file: 'w160', file2x: 'w320', width: 64, height: 64, className: 'h-16 w-16 rounded-full', emojiClassName: 'h-16 w-16 fs-42' },
} as const;

export function CountryFlag({ code, emoji, size = 'sm' }: { code: string; emoji: string; size?: keyof typeof SIZES }) {
  const iso = code.toLowerCase();
  const spec = SIZES[size];
  const [failedCode, setFailedCode] = useState<string | null>(null);
  if (!/^[a-z]{2}$/.test(iso) || failedCode === iso) {
    return <span aria-hidden="true" className={`${spec.emojiClassName} inline-flex shrink-0 items-center justify-center leading-none`}>{emoji}</span>;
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
