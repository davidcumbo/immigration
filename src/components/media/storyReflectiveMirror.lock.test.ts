/**
 * Editor + viewer + publish export must share one story reflective-mirror system.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { STORY_LETTERBOX_MIRROR, STORY_PILLARBOX_WASH } from './storyReflectiveMirror';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

describe('story reflective mirror — one shared system', () => {
  it('editor photo and video both use ReflectiveMediaWash (no legacy CSS wash)', () => {
    const composer = read('components/StoryComposer.tsx');
    expect(composer).toContain("from './media/ReflectiveMediaWash'");
    expect(composer).toContain('<ReflectiveMediaWash src={mediaUrl} />');
    expect(composer).toContain('<ReflectiveMediaWash src={videoWashUrl} />');
    expect(composer).not.toContain('story-ed-fill--reflect-wash');
    expect(composer).not.toContain('story-ed-reflect-frost');
  });

  it('viewer photo and video use ReflectiveMediaWash', () => {
    const lightbox = read('components/StoryLightbox.tsx');
    const video = read('components/StoryVideo.tsx');
    expect(lightbox).toContain("from './media/ReflectiveMediaWash'");
    expect(lightbox).toContain('<ReflectiveMediaWash src={s.media_url} />');
    expect(video).toContain("from './media/ReflectiveMediaWash'");
    expect(video).toContain('<ReflectiveMediaWash src={posterUrl} />');
  });

  it('story sharp media uses pixel StorySharp* (Safari cube breaks inset object-contain)', () => {
    const lightbox = read('components/StoryLightbox.tsx');
    const video = read('components/StoryVideo.tsx');
    const editor = read('components/story/storyEditor.css');
    expect(lightbox).toContain('<StorySharpImage');
    expect(video).toContain('<StorySharpImage');
    expect(video).toContain('<StorySharpVideo');
    const insetContain = ['absolute inset-0 z-[1] ', 'h-full w-full object-contain'].join('');
    expect(lightbox).not.toContain(insetContain);
    expect(video).not.toContain(insetContain);
    expect(lightbox).not.toContain('max-h-full max-w-full -translate-x-1/2 -translate-y-1/2 object-contain');
    expect(video).not.toContain('max-h-full max-w-full -translate-x-1/2 -translate-y-1/2 object-contain');
    // Editor CSS fallback: margin-auto contain (no translate centering).
    expect(editor).toMatch(/\.story-ed-fill--photo\s*\{[^}]*margin:\s*auto/s);
    expect(editor).not.toMatch(/\.story-ed-fill--photo\s*\{[^}]*translate\(-50%,\s*-50%\)/s);
  });

  it('publish canvas paints through paintStoryReflectiveWash', () => {
    const canvas = read('lib/canvas/renderStoryCanvas.ts');
    expect(canvas).toContain("from '../../components/media/storyReflectiveMirror'");
    expect(canvas).toContain('paintStoryReflectiveWash');
    expect(canvas).not.toContain("filter = 'blur(48px) brightness(0.72) saturate(1.5)'");
  });

  it('DOM wash and shared constants stay in lockstep', () => {
    const wash = read('components/media/ReflectiveMediaWash.tsx');
    expect(wash).toContain(`blur-[${STORY_LETTERBOX_MIRROR.blurPx}px]`);
    expect(wash).toContain(`brightness-[${STORY_LETTERBOX_MIRROR.brightness}]`);
    expect(wash).toContain(`blur-[${STORY_PILLARBOX_WASH.blurPx}px]`);
    expect(wash).toContain('scaleY(-1)');
    expect(STORY_LETTERBOX_MIRROR.blurPx).toBe(28);
    expect(STORY_LETTERBOX_MIRROR.brightness).toBe(0.78);
    expect(STORY_PILLARBOX_WASH.blurPx).toBe(48);
  });

  it('photo stories without text keep natural aspect (live wash in editor and viewer)', () => {
    const composer = read('components/StoryComposer.tsx');
    expect(composer).toContain("from '../lib/imageCompression'");
    expect(composer).toContain('prepareImageForUpload');
    expect(composer).toContain('if (!hasStoryText(slideOverlays))');
    expect(composer).toContain('natural aspect so the viewer');
  });
});
