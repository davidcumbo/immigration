// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/platform', () => ({
  mediaSrc: (src: string | null) => src,
}));

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ShortMediaReflect, ShortMediaReflectWash } from './ShortMediaReflect';

const reflectSrc = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'ShortMediaReflect.tsx'),
  'utf8',
);

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('ShortMediaReflectWash', () => {
  it('paints a frosted cover wash of the poster', () => {
    act(() => root.render(<ShortMediaReflectWash src="/p.jpg" />));
    const wash = host.querySelector('[data-testid="short-reflect-wash"]')!;
    expect(wash.getAttribute('src')).toBe('/p.jpg');
    expect(wash.className).toContain('object-cover');
    expect(wash.className).toContain('blur-2xl');
  });
});

describe('ShortMediaReflect', () => {
  it('source never merges relative onto the sharp fit class', () => {
    // Build the forbidden needle so this file does not reintroduce it for the tree lock.
    const badRelativeMerge = ['cn(sharpClassName, ', "'relative z-[1]')"].join('');
    expect(reflectSrc).not.toContain(badRelativeMerge);
    expect(reflectSrc).toContain("cn(sharpClassName, 'z-[1]')");
  });

  it('stacks wash under a sharp contain layer for images', () => {
    act(() => root.render(<ShortMediaReflect src="/p.jpg" sharpClassName="object-contain max-h-full" />));
    expect(host.querySelector('[data-testid="short-reflect-wash"]')).not.toBeNull();
    const sharp = Array.from(host.querySelectorAll('img')).find((img) => img.className.includes('object-contain'))!;
    expect(sharp.className).toContain('object-contain');
    expect(sharp.className).toContain('z-[1]');
  });

  it('keeps absolute from shortFitMediaClass (twMerge must not inject relative)', () => {
    const fit = 'absolute inset-x-0 top-1/2 w-full h-auto -translate-y-1/2 object-contain';
    act(() => root.render(<ShortMediaReflect src="/p.jpg" sharpClassName={fit} />));
    const sharp = Array.from(host.querySelectorAll('img')).find((img) => img.className.includes('object-contain'))!;
    expect(sharp.className).toContain('absolute');
    expect(sharp.className).not.toContain('relative');
    expect(sharp.className).toContain('z-[1]');
  });

  it('uses a muted wash video behind the sharp preview video', () => {
    act(() => root.render(
      <ShortMediaReflect
        as="video"
        src="/clip.mp4"
        sharpClassName="absolute inset-x-0 top-1/2 w-full h-auto -translate-y-1/2 object-contain"
        videoProps={{ muted: true }}
      />,
    ));
    const videos = host.querySelectorAll('video');
    expect(videos).toHaveLength(2);
    expect(videos[0].getAttribute('data-testid')).toBe('short-reflect-wash');
    expect(videos[0].muted).toBe(true);
    expect(videos[1].className).toContain('object-contain');
    expect(videos[1].className).toContain('absolute');
    expect(videos[1].className).not.toContain('relative');
  });
});
