/**
 * Desktop publish must close the story card at once, and finishing a caption must
 * bring the photo sequence back (center of the editor or the bottom-left avatar).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./StoryComposer.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('./story/storyEditor.css', import.meta.url), 'utf8');

describe('StoryComposer publish close + sequence reveal', () => {
  it('hands photo slides to the background publisher with prepare and closes without waiting', () => {
    expect(source).toContain('thumbnailFrom: sourceFile');
    expect(source).toContain('prepare: async ({ signal }) => {');
    expect(source).toContain('URL.createObjectURL(sourceFile)');
    // No linger on the desktop card while each slide paints.
    expect(source).not.toMatch(/setHandingOff\(true\)[\s\S]{0,200}renderPicture\(\{ src: slide\.url/);
    expect(source).toMatch(/guideSignal\('story-published'\);\s*close\(\);/);
  });

  it('reveals the sequence when the editor center or the bottom-left avatar is pressed', () => {
    expect(source).toContain('const revealSequenceChrome = () => {');
    expect(source).toContain('setSequenceCollapsed(false)');
    expect(source).toContain('captionRef.current?.blur()');
    expect(source).toContain('if (captionFocused || sequenceCollapsed) revealSequenceChrome()');
    expect(source).toContain('className="story-ed-pill-avatar"');
    expect(source).toContain('onClick={revealSequenceChrome}');
    expect(source).toContain('className="story-ed-pill-action"');
  });

  it('keeps the bottom pill as one visual chip with a separate avatar hit target', () => {
    expect(css).toContain('.story-ed-pill-avatar');
    expect(css).toContain('.story-ed-pill-action');
  });
});
