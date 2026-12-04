/** @vitest-environment jsdom */
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Avatar } from './Avatar';
import { markStorySeen } from '../lib/storySeen';

const ringState = vi.fn((_userId: string | null | undefined) => 'none' as 'none' | 'unseen' | 'seen');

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

  it('draws an unseen ultra-colourful ring when stories are live', () => {
    ringState.mockReturnValue('unseen');
    act(() => {
      root.render(<Avatar src="https://cdn.example/a.jpg" userId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" className="h-10 w-10 rounded-full" />);
    });
    const ring = host.querySelector('[data-story-ring="unseen"]');
    expect(ring).toBeTruthy();
    expect(ring?.className).toContain('avatar-story-ring--unseen');
    expect(host.querySelector('img')?.className).toContain('h-full');
  });

  it('mutes the ring once every live story was opened on this device', () => {
    ringState.mockReturnValue('seen');
    act(() => {
      root.render(<Avatar src={null} userId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" className="h-8 w-8 rounded-full" />);
    });
    expect(host.querySelector('[data-story-ring="seen"]')?.className).toContain('avatar-story-ring--seen');
  });
});

describe('markStorySeen', () => {
  it('is callable without throwing for Avatar consumers', () => {
    expect(() => markStorySeen('11111111-1111-4111-8111-111111111111')).not.toThrow();
  });
});
