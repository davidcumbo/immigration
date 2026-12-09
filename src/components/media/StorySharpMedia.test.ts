import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { containedMediaLayout } from './ReflectiveMediaWash';
import { storySharpBoxStyle } from './StorySharpMedia';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

describe('storySharpBoxStyle', () => {
  it('hides until layout is known (avoids Safari object-contain flash)', () => {
    const style = storySharpBoxStyle(null);
    expect(style.opacity).toBe(0);
  });

  it('pins letterboxed landscape to the same pixels as the wash', () => {
    const layout = containedMediaLayout(390, 780, 1200, 600);
    const style = storySharpBoxStyle(layout);
    expect(style).toMatchObject({
      position: 'absolute',
      left: layout.left,
      top: layout.top,
      width: layout.width,
      height: layout.height,
      zIndex: 1,
    });
    expect(style).not.toHaveProperty('opacity');
  });
});

describe('story sharp media — Safari pixel path', () => {
  it('viewer photo uses StorySharpImage (not inset object-contain fill)', () => {
    const lightbox = read('components/StoryLightbox.tsx');
    expect(lightbox).toContain("from './media/StorySharpMedia'");
    expect(lightbox).toContain('<StorySharpImage');
    const insetContain = ['absolute inset-0 z-[1] ', 'h-full w-full object-contain'].join('');
    expect(lightbox).not.toContain(insetContain);
  });

  it('StoryVideo sharp layers use StorySharpImage / StorySharpVideo', () => {
    const video = read('components/StoryVideo.tsx');
    expect(video).toContain('<StorySharpImage');
    expect(video).toContain('<StorySharpVideo');
    const insetContain = ['absolute inset-0 z-[1] ', 'h-full w-full object-contain'].join('');
    expect(video).not.toContain(insetContain);
  });
});
