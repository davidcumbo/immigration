// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/platform', () => ({
  mediaSrc: (src: string | null) => src,
}));

import { ShortMediaReflect, ShortMediaReflectWash } from './ShortMediaReflect';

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
  it('stacks wash under a sharp contain layer for images', () => {
    act(() => root.render(<ShortMediaReflect src="/p.jpg" sharpClassName="object-contain max-h-full" />));
    expect(host.querySelector('[data-testid="short-reflect-wash"]')).not.toBeNull();
    const sharp = Array.from(host.querySelectorAll('img')).find((img) => img.className.includes('object-contain'))!;
    expect(sharp.className).toContain('object-contain');
    expect(sharp.className).toContain('z-[1]');
  });

  it('uses a muted wash video behind the sharp preview video', () => {
    act(() => root.render(
      <ShortMediaReflect
        as="video"
        src="/clip.mp4"
        sharpClassName="object-contain"
        videoProps={{ muted: true }}
      />,
    ));
    const videos = host.querySelectorAll('video');
    expect(videos).toHaveLength(2);
    expect(videos[0].getAttribute('data-testid')).toBe('short-reflect-wash');
    expect(videos[0].muted).toBe(true);
    expect(videos[1].className).toContain('object-contain');
  });
});
