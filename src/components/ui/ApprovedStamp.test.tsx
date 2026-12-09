// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../../test/readSource';
import { APPROVED_STAMP_MS, ApprovedStamp } from './ApprovedStamp';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const draw = (active: boolean, replays = 0) => act(() => root.render(<ApprovedStamp active={active} replays={replays} />));
const stamp = () => host.querySelector<HTMLElement>('.approved-stamp');

describe('ApprovedStamp — a like stamps the post, Short or story', () => {
  it('comes down when the viewer likes, and leaves on its own', () => {
    draw(false);
    expect(stamp()).toBeNull();
    draw(true);
    // The house, the word, and the small signature (the owner, 2026-10-24).
    // In English, whatever the reader's language (the owner, 2026-10-24).
    expect(stamp()!.textContent).toBe('HIMMIH TRIPAPPROVED!Panfilo Puabo Cumbo');
    expect(host.querySelector('.approved-stamp-signature')!.textContent).toBe('Panfilo Puabo Cumbo');
    expect(stamp()!.style.animationDuration).toBe(APPROVED_STAMP_MS + 'ms');
    expect(host.querySelector('.approved-stamp-layer')!.getAttribute('aria-hidden')).toBe('true');
    act(() => { vi.advanceTimersByTime(APPROVED_STAMP_MS); });
    expect(stamp()).toBeNull();
  });

  it('never for a like already there, and gone at once when the like is undone', () => {
    draw(true);
    expect(stamp()).toBeNull();
    draw(false);
    draw(true);
    expect(stamp()).not.toBeNull();
    draw(false);
    expect(stamp()).toBeNull();
  });

  it('stamps again on a double tap of something already liked', () => {
    draw(true);
    expect(stamp()).toBeNull();
    draw(true, 1);
    expect(stamp()).not.toBeNull();
    act(() => { vi.advanceTimersByTime(APPROVED_STAMP_MS); });
    expect(stamp()).toBeNull();
    draw(true, 2);
    expect(stamp()).not.toBeNull();
  });

  it('is a blue stamp, no red, on the post, the Short and the story', () => {
    const css = readSource('src/components/ui/approvedStamp.css');
    expect(css).toContain('color: var(--color-accent);');
    expect(css).toContain('border: 3px solid currentColor;');
    // Real ink: the wear is an SVG filter on the still inner layer, not on the moving one.
    expect(readSource('src/components/ui/ApprovedStamp.tsx')).toContain('<feDisplacementMap');
    // Compact, in the middle: never the post's or the Short's whole width.
    expect(css).toContain('max-width: 58%;');
    // Over everything in the card, under a Short's sheets; the post card isolates it.
    expect(css).toContain('z-index: 35;');
    // Photo/video/slides keep the tall face; voice posts drop aspect-[4/5]. Isolate stays.
    expect(readSource('src/components/PostCard.tsx')).toContain('feed-post-face flex flex-col relative isolate');
    expect(readSource('src/components/PostCard.tsx')).toContain("!isAudioPost && 'aspect-[4/5]'");
    // The rules only: the file's own comment says "No red".
    expect(css.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/#ff|rgb\(255, ?\d+, ?\d+\)|\bred\b/i);
    expect(readSource('src/components/PostCard.tsx')).toContain('<ApprovedStamp active={isStamped} replays={stampReplays} />');
    expect(readSource('src/components/shorts/ShortCard.tsx')).toContain('<ApprovedStamp active={short.viewer_liked} replays={stampReplays} />');
    expect(readSource('src/components/StoryLightbox.tsx')).toContain('<ApprovedStamp active={!!reacted[s.id]} />');
  });
});
