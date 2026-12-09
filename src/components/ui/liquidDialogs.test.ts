import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

// The owner, 2026-09-29: every modal on the platform is liquid glass, in the new design's card
// format — "incluindo card de comentários, card de fazer post de publicação e story e mais".
const surface = readSource('src/components/ui/surface.css');

describe('liquid dialogs', () => {
  it('draws the liquid material on the dialog panel itself', () => {
    expect(surface).toContain('body .ui-liquid-dialog {');
    expect(surface).toContain('background: var(--lg-veil);');
    expect(surface).toContain('box-shadow: var(--lg-contour), var(--lg-lift);');
    expect(surface).toContain('body .ui-liquid-dialog.ui-liquid-dialog--sheet { border-radius: var(--ui-radius) var(--ui-radius) 0 0; }');
  });

  it('moves a containing overlay blur under the panel, so the glass is not blinded', () => {
    expect(surface).toContain('body [class*="backdrop-blur"]:has(.ui-liquid-dialog) {');
    expect(surface).toContain('body [class*="backdrop-blur"]:has(.ui-liquid-dialog)::before {');
  });

  it('keeps an opaque fallback where the glass cannot render or is unwanted', () => {
    expect(surface).toContain('body .ui-liquid-dialog { background: var(--lg-solid); }');
    expect(surface).toMatch(/prefers-reduced-transparency: reduce\)[\s\S]*body \.ui-liquid-dialog \{ background: var\(--lg-solid\);/);
  });

  // The booking flow draws its panel through the shared Modal (A39), which carries the liquid card.
  it('BookingModal renders through the shared Modal, not a hand-built overlay', () => {
    expect(readSource('src/components/BookingModal.tsx')).toContain('<Modal');
  });

  it.each([
    'src/components/ui/Modal.tsx',
    'src/components/CommentSection.tsx',
    // CreatePostModal is now the /compose Notes page (not a liquid dialog).
    'src/components/StoryComposer.tsx',
    'src/components/PostCard.tsx',
    'src/components/ShareMenu.tsx',
    'src/components/UserActionMenu.tsx',
    'src/components/PollResultsModal.tsx',
    'src/components/ImageCropperModal.tsx',
    'src/components/StoryLightbox.tsx',
  ])('%s renders its dialog panel as the liquid card', (file) => {
    expect(readSource(file)).toContain('ui-liquid-dialog');
  });

  it('CreatePostModal is the Notes /compose page, not a liquid dialog sheet', () => {
    const source = readSource('src/components/CreatePostModal.tsx');
    expect(source).toContain('notes-compose');
    expect(source).not.toContain('ui-liquid-dialog');
  });
});
