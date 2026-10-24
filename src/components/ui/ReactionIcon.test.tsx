// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';
import { ReactionIcon, type ReactionKind } from './ReactionIcon';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const draw = (kind: ReactionKind, active: boolean) =>
  act(() => root.render(<ReactionIcon kind={kind} active={active}><svg /></ReactionIcon>));
const icon = () => host.querySelector('.reaction-icon')!;

describe('ReactionIcon', () => {
  it('plays when the reaction turns on, and again each time it is taken anew', () => {
    draw('like', false);
    expect(icon().className).toBe('reaction-icon');
    draw('like', true);
    expect(icon().className).toBe('reaction-icon reaction-icon--like');
    expect(host.querySelector('.reaction-icon-ring')).not.toBeNull();
    const first = icon();
    draw('like', false);
    draw('like', true);
    // A fresh element, so the animation starts over.
    expect(icon()).not.toBe(first);
    expect(icon().className).toBe('reaction-icon reaction-icon--like');
  });

  it('never plays for a reaction already taken when it appears', () => {
    draw('save', true);
    expect(icon().className).toBe('reaction-icon');
  });

  it('each kind has its own moment; only the like spreads a ring', () => {
    draw('repost', false);
    draw('repost', true);
    expect(icon().className).toBe('reaction-icon reaction-icon--repost');
    expect(host.querySelector('.reaction-icon-ring')).toBeNull();
    const css = readSource('src/components/ui/reactionIcon.css');
    for (const name of ['reaction-icon-like', 'reaction-icon-repost', 'reaction-icon-save', 'reaction-icon-ring']) {
      expect(css).toContain(`@keyframes ${name}`);
    }
    // Transforms and opacity only.
    const keyframes = css.slice(css.indexOf('@keyframes'));
    expect(keyframes).not.toMatch(/(?:^|[\s{;])(?:width|height|top|left|margin|box-shadow|filter):/m);
  });
});
