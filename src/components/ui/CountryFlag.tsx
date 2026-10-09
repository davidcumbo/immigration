import React, { useState } from 'react';

/**
 * A country's real flag as a small image — from flagcdn, where the platform's flags come from —
 * never the emoji alone: Chrome on Windows draws 🇵🇹 as the letters "PT" (lib/flagEmoji.ts). One
 * image of ~1 KB, 40px wide, 80px on a denser screen (the browser fetches one of the two), lazy.
 * If it cannot be fetched, the emoji stands in.
 */
export function CountryFlag({ code, emoji }: { code: string; emoji: string }) {
  const iso = code.toLowerCase();
  const [failedCode, setFailedCode] = useState<string | null>(null);
  if (!/^[a-z]{2}$/.test(iso) || failedCode === iso) {
    return <span aria-hidden="true" className="shrink-0 leading-none">{emoji}</span>;
  }
  return (
    <img
      src={`https://flagcdn.com/w40/${iso}.png`}
      srcSet={`https://flagcdn.com/w80/${iso}.png 2x`}
      alt=""
      width={20}
      height={15}
      loading="lazy"
      decoding="async"
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => setFailedCode(iso)}
      className="h-[15px] w-5 shrink-0 rounded-[2px] object-cover"
    />
  );
}
