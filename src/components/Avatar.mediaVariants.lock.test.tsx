/**
 * Speculative `<picture><source>` siblings (`.w150.avif`) 404 for most uploads.
 * Chromium then errors the element without trying `<img src>`, so every face blanked.
 * Avatar must load the canonical `/media/…` URL only.
 */
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Avatar } from './Avatar';

vi.mock('../lib/ActiveStoryAuthorsContext', () => ({
  useStoryRingState: () => 'none' as const,
}));

describe('Avatar media delivery', () => {
  it('renders a plain img to the canonical /media URL — never speculative .w150 sources', () => {
    const html = renderToStaticMarkup(
      <Avatar src="/media/avatars/u1/abc.webp" className="h-8 w-8 rounded-full" />,
    );
    expect(html).toContain('src="/media/avatars/u1/abc.webp"');
    expect(html).not.toContain('.w150.');
    expect(html).not.toContain('<picture');
    expect(html).not.toContain('<source');
  });
});
