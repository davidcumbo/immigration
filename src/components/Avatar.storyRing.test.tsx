/** @vitest-environment jsdom */
import React from 'react';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Avatar } from './Avatar';
import { markStorySeen } from '../lib/storySeen';

const ringState = vi.fn((_userId: string | null | undefined) => 'none' as 'none' | 'unseen' | 'seen');
const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../index.css'), 'utf8');
const avatarSource = readFileSync(join(dirname(fileURLToPath(import.meta.url)), './Avatar.tsx'), 'utf8');

vi.mock('../lib/ActiveStoryAuthorsContext', () => ({
  useStoryRingState: (userId: string | null | undefined) => ringState(userId),
}));

vi.mock('../lib/platform', () => ({
  mediaSrc: (src: string) => src,
}));

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  ringState.mockReset();
  ringState.mockReturnValue('none');
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('Avatar story ring', () => {
  it('omits the ring when the member has no live story', () => {
    ringState.mockReturnValue('none');
    act(() => {
      root.render(<Avatar src="https://cdn.example/a.jpg" userId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" className="h-10 w-10 rounded-full" />);
    });
    expect(host.querySelector('[data-story-ring]')).toBeNull();
    expect(host.querySelector('img')?.className).toContain('h-10');
  });

  it('honours an explicit storyRing override when the shell owns the rim', () => {
    ringState.mockReturnValue('none');
    act(() => {
      root.render(
        <Avatar
          src="https://cdn.example/a.jpg"
          userId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
          storyRing="unseen"
          className="h-10 w-10 rounded-full"
        />,
      );
    });
    expect(host.querySelector('[data-story-ring="unseen"]')?.className).toContain('avatar-story-ring--unseen');
  });

  it('draws an unseen ultra-colourful ring when stories are live', () => {
    ringState.mockReturnValue('unseen');
    act(() => {
      root.render(<Avatar src="https://cdn.example/a.jpg" userId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" className="h-10 w-10 rounded-full" />);
    });
    const ring = host.querySelector('[data-story-ring="unseen"]');
    expect(ring).toBeTruthy();
    expect(ring?.className).toContain('avatar-story-ring--unseen');
    expect(host.querySelector('.avatar-story-ring-gap')).toBeTruthy();
    expect(host.querySelector('.avatar-story-ring-face')).toBeTruthy();
    expect(host.querySelector('img')?.className).toContain('h-full');
  });

  it('mutes the ring once every live story was opened on this device', () => {
    ringState.mockReturnValue('seen');
    act(() => {
      root.render(<Avatar src={null} userId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" className="h-8 w-8 rounded-full" />);
    });
    expect(host.querySelector('[data-story-ring="seen"]')?.className).toContain('avatar-story-ring--seen');
  });

  it('keeps a thin static rim with a clear gap — never a spinning disc over the face', () => {
    expect(css).toContain('--story-ring-width: 2px');
    expect(css).toContain('--story-ring-gap: 3px');
    expect(css).toContain('.avatar-story-ring-gap');
    expect(css).not.toContain('avatar-story-ring-spin');
    expect(css).not.toMatch(/\.avatar-story-ring--unseen::before \{[^}]*animation:/);
    expect(avatarSource).toContain('avatar-story-ring-gap');
    // Shorts tiles must not force the face to the ring's outer size (that painted over the band).
    expect(css).toContain('.suggestion-avatar .avatar-story-ring-face');
    expect(css).toMatch(/\.suggestion-avatar \{[^}]*overflow:\s*visible/);
  });
});

describe('markStorySeen', () => {
  it('is callable without throwing for Avatar consumers', () => {
    expect(() => markStorySeen('11111111-1111-4111-8111-111111111111')).not.toThrow();
  });
});
