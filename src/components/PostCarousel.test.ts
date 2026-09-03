import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PostCarousel } from './PostCarousel';

function renderCarousel(indicatorText?: React.ReactNode) {
  const children = [
    React.createElement('div', { key: 'first' }, 'First'),
    React.createElement('div', { key: 'second' }, 'Second'),
  ];

  return renderToStaticMarkup(React.createElement(PostCarousel, {
    showIndicator: true,
    indicatorText,
    children,
  }));
}

describe('PostCarousel indicator', () => {
  it('replaces the visible counter with caller-provided text', () => {
    const markup = renderCarousel('CLICK!');

    expect(markup).toContain('CLICK!');
    expect(markup).not.toMatch(/>1\/2<\/span>/);
    expect(markup).toContain('aria-label="1 / 2"');
    expect(markup).toContain('aria-label="2 / 2"');
  });

  it('keeps the numeric counter as the default for other callers', () => {
    expect(renderCarousel()).toMatch(/>1\/2<\/span>/);
  });
});
