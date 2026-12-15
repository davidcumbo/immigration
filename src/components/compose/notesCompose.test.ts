import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';
import {
  COMPOSE_EDITOR_COLORS,
  COMPOSE_MODE_COLORS,
  DEFAULT_COMPOSE_EDITOR_COLOR_ID,
  composeEditorColor,
  composeEditorColorIdForDocument,
  composeModeBackgroundHex,
  composeEditorContrastRatio,
  isComposeEditorColorId,
} from '../../lib/composeEditorColors';
import {
  COMPOSE_EDITOR_FONTS,
  DEFAULT_COMPOSE_EDITOR_FONT_ID,
  composeEditorFont,
  isComposeEditorFontId,
} from '../../lib/composeEditorFonts';
import {
  COMPOSE_EDITOR_SIZES,
  DEFAULT_COMPOSE_EDITOR_SIZE_ID,
  composeEditorSize,
  isComposeEditorSizeId,
} from '../../lib/composeEditorSizes';

/**
 * Owner lock (2026-12-09): publication editor is a Notes-style `/compose` page —
 * not a modal — with colour fills from the current-colour circle and Canva cover
 * after writing (or via ⋯ → Capa). Extended (2026-12-10): 30+ readable
 * backgrounds, fonts, and video/poll/audio type switches on the bottom dock.
 * Extended (2026-12-14): share control replaced by colour circle; ⋯ opens a
 * vertical Capa / Slide 1… / + rail that switches the open page.
 */
describe('Notes-style publication composer', () => {
  it('exposes 30+ solid editor colours with WCAG AA letter contrast', () => {
    expect(DEFAULT_COMPOSE_EDITOR_COLOR_ID).toBe('black');
    expect(COMPOSE_EDITOR_COLORS.length).toBeGreaterThan(30);
    expect(COMPOSE_EDITOR_COLORS.map((c) => c.id)).toEqual(
      expect.arrayContaining(['black', 'blue', 'gray', 'pink']),
    );
    expect(composeEditorColor('blue').bg).toBe('#0B2F6B');
    // Mode grounds = page canvas (Escuro / Claro / Rosa)
    expect(composeEditorColor('black').bg).toBe(COMPOSE_MODE_COLORS.black);
    expect(composeEditorColor('gray').bg).toBe(COMPOSE_MODE_COLORS.gray);
    expect(composeEditorColor('pink').bg).toBe(COMPOSE_MODE_COLORS.pink);
    expect(COMPOSE_MODE_COLORS.black).toBe('#000000');
    expect(COMPOSE_MODE_COLORS.gray).toBe('#FFFFFF');
    expect(COMPOSE_MODE_COLORS.pink).toBe('#FDE7F0');
    expect(isComposeEditorColorId('blue')).toBe(true);
    expect(isComposeEditorColorId('nope')).toBe(false);
    for (const color of COMPOSE_EDITOR_COLORS) {
      expect(composeEditorContrastRatio(color)).toBeGreaterThanOrEqual(4.5);
    }
    const root = { dataset: {} as DOMStringMap } as HTMLElement;
    root.dataset.theme = 'dark';
    expect(composeEditorColorIdForDocument(root)).toBe('black');
    root.dataset.mode = 'mono';
    expect(composeEditorColorIdForDocument(root)).toBe('black');
    delete root.dataset.mode;
    root.dataset.theme = 'light';
    expect(composeEditorColorIdForDocument(root)).toBe('gray');
    root.dataset.mode = 'pink';
    expect(composeEditorColorIdForDocument(root)).toBe('pink');
    expect(composeModeBackgroundHex(root)).toBe(COMPOSE_MODE_COLORS.pink);
    delete root.dataset.mode;
    root.dataset.theme = 'light';
    expect(composeModeBackgroundHex(root)).toBe(COMPOSE_MODE_COLORS.gray);
    root.dataset.theme = 'dark';
    expect(composeModeBackgroundHex(root)).toBe(COMPOSE_MODE_COLORS.black);
  });

  it('exposes readable system font stacks for the writing canvas', () => {
    expect(DEFAULT_COMPOSE_EDITOR_FONT_ID).toBe('system');
    expect(COMPOSE_EDITOR_FONTS.length).toBeGreaterThanOrEqual(6);
    expect(isComposeEditorFontId('serif')).toBe(true);
    expect(isComposeEditorFontId('nope')).toBe(false);
    expect(composeEditorFont('serif').family.toLowerCase()).toContain('georgia');
    expect(composeEditorFont('mono').family.toLowerCase()).toContain('monospace');
  });

  it('exposes Aa size steps without a typeface picker on /compose', () => {
    expect(DEFAULT_COMPOSE_EDITOR_SIZE_ID).toBe('md');
    expect(COMPOSE_EDITOR_SIZES.map((s) => s.id)).toEqual(['sm', 'md', 'lg', 'xl']);
    expect(isComposeEditorSizeId('lg')).toBe(true);
    expect(isComposeEditorSizeId('nope')).toBe(false);
    expect(composeEditorSize('xl').rem).toBe('1.875rem');
    const composer = readSource('src/components/CreatePostModal.tsx');
    expect(composer).toContain('COMPOSE_EDITOR_SIZES');
    expect(composer).toContain('notes-compose-size');
    expect(composer).not.toContain('COMPOSE_EDITOR_FONTS.map');
    expect(composer).toContain('--notes-font-size');
  });

  it('is a full /compose page with Notes chrome, not a portal modal', () => {
    const page = readSource('src/pages/CreatePostPage.tsx');
    const app = readSource('src/App.tsx');
    const composer = readSource('src/components/CreatePostModal.tsx');
    const css = readSource('src/components/compose/notesCompose.css');

    expect(page).toContain('<CreatePostModal');
    expect(page).toContain('/compose');
    expect(app).toMatch(/path="\/compose"/);
    expect(app).toContain('isComposeRoute');
    expect(app).toContain('CreatePostPage');

    expect(composer).not.toContain('createPortal');
    expect(composer).not.toContain('useScrollLock');
    expect(composer).not.toContain('ui-liquid-dialog');
    expect(composer).toContain('notes-compose');
    expect(composer).toContain("step === 'cover'");
    expect(composer).toContain("setStep('cover')");
    expect(composer).toContain('composeCanvaCover');
    expect(composer).toContain('composeSkipCover');
    expect(composer).toContain('COMPOSE_EDITOR_COLORS');
    expect(composer).toContain('COMPOSE_EDITOR_SIZES');
    expect(composer).not.toContain('COMPOSE_EDITOR_FONTS.map');
    expect(composer).toContain('Youtube');
    // Nota/Vídeo/Sondagem/Áudio only via FAB menu — not repeated as dock icons.
    expect(composer).toContain('notes-compose-fab');
    expect(composer).toContain("['video', Youtube");
    expect(composer).toContain("['poll', BarChart3");
    expect(composer).toContain("['audio', Mic");
    expect(composer).toContain('setPostType(id)');
    expect(composer).not.toContain('notes-compose-tools-sep');
    // Vídeo / sondagem / áudio: mode canvas only — no colour picker.
    expect(composer).toContain('modeLockedType');
    expect(composer).toContain("postType === 'video' || postType === 'poll' || postType === 'audio'");
    expect(composer).toContain('notes-compose-color--locked');
    // External video compose: no community-group picker / insert.
    expect(composer).not.toContain('selectGroups');
    expect(composer).not.toContain('selectedGroupIds');
    expect(composer).not.toContain('post_community_groups');
    expect(composer).not.toContain('showGroupsPanel');
    expect(readSource('supabase/migrations/20261214210000_video_posts_no_community_groups.sql'))
      .toContain('reject_video_post_community_groups');
    // Audio compose: no optional caption field / API content.
    expect(composer).not.toContain('optionalCaption');
    expect(composer).not.toContain('content: newPostContent.trim() || undefined');
    expect(composer).toContain('audioPostApi.create({ audioUrl: url })');
    expect(readSource('src/lib/socialApi.ts')).not.toMatch(/audioPostApi[\s\S]{0,200}content\?:/);
    expect(readSource('worker/index.ts')).toContain('Audio posts cannot include a caption.');
    expect(readSource('supabase/migrations/20261214220000_audio_posts_no_caption.sql'))
      .toContain('reject_audio_post_caption');
    // Audio: colour swatch replaced by circular play/pause for the recording.
    expect(composer).toContain("postType === 'audio'");
    expect(composer).toContain('notes-compose-audio-play');
    expect(composer).toContain('toggleAudioPreview');
    expect(composer).toContain('<Play');
    expect(composer).toContain('<Pause');
    // Compose strip: no duplicate play/send — header play + ✓ publish own those.
    expect(composer).toContain('hidePlay');
    expect(composer).not.toMatch(/VoiceNoteComposer[\s\S]{0,400}onSend=/);
    expect(readSource('src/components/voice/VoiceNoteComposer.tsx')).toContain('hidePlay');
    expect(readSource('src/components/voice/VoiceNotePlayer.tsx')).toContain('hidePlay');
    // Poll: circular header + adds options; colours control is gone on Poll.
    expect(composer).toContain("postType === 'poll'");
    expect(composer).toContain('pollAddOption');
    expect(composer).toContain('notes-compose-poll-add');
    expect(composer).toContain('<span aria-hidden="true">+</span>');
    expect(composer).toContain('MAX_POLL_OPTIONS');
    expect(composer).toContain('hideInlineAddOption');
    expect(css).toContain('.notes-compose-poll-add');
    expect(readSource('src/components/PollComposer.tsx')).toContain('hideInlineAddOption');
    expect(composer).toContain("postType === 'image' && showColorMenu");
    expect(composer).toContain('notes-compose-check');
    expect(composer).toContain('MoreHorizontal');
    expect(composer).not.toContain('ArrowUpFromLine');
    expect(composer).toContain('notes-compose-color');
    expect(composer).toContain('showColorMenu');
    expect(composer).toContain('showPagesMenu');
    expect(composer).toContain('notes-compose-menu--pages');
    expect(composer).toContain('openDeckPage');
    expect(composer).toContain('addDeckSlide');
    expect(composer).toContain('finishWriting');
    expect(composer).toContain('showCoverPicker');

    expect(css).toContain('.notes-compose');
    expect(css).toContain('position: fixed');
    expect(css).toContain('inset: 0');
    expect(css).toContain('.notes-compose-pill');
    expect(css).toContain('.notes-compose-check');
    expect(css).toContain('.notes-compose-color-dot');
    expect(css).toContain('.notes-compose-menu--pages');
    expect(css).toContain('.notes-compose-page');
    expect(css).toContain('.notes-compose-swatch');
    expect(css).toContain('.notes-compose-size');
    expect(css).toContain('--notes-font');
    expect(css).toContain('--notes-font-size');
    expect(css).toContain('.notes-compose-form');
    expect(css).toMatch(/\.notes-compose-form[\s\S]*?\.ui-field-label[\s\S]*?var\(--notes-fg/);
    expect(css).toMatch(/\.notes-compose-form[\s\S]*?\.text-muted-foreground[\s\S]*?--notes-fg/);
    expect(css).toMatch(/\.notes-compose-form[\s\S]*?\.text-danger[\s\S]*?#ffd60a/);
    expect(css).toContain('.notes-compose-slides');
    expect(css).toContain('.notes-slides-stage');
    expect(css).toContain('.notes-slides-add');
    expect(css).toContain('.post-cover-empty');
    expect(css).toContain('.notes-compose-body--cover');
    expect(css).toMatch(/\.notes-compose-cover-hint[\s\S]*?--notes-fg/);
    expect(composer).toContain('notes-compose-form');
    expect(composer).toContain('notes-compose-field');
    expect(composer).toContain('notes-compose-slides');
    expect(composer).toContain('notes-compose-body--cover');
    expect(composer).toContain('variant="notes"');
    expect(composer).toContain('externalNav');
    expect(composer).toContain('composeModeBackgroundHex');
    expect(composer).toContain('defaultBackgroundColor');
    expect(composer).toContain('openingSlideDraft');
    expect(composer).toContain('openingDeck');
    expect(composer).toContain('ensureOpeningSlide');
    expect(composer).toContain('applyEditorColor');
    // New note opens on slide 1 (mode fill); edit also uses cover/slides (not empty write).
    expect(composer).toContain("useState<ComposeStep>('cover')");
    expect(composer).toContain('editPostId ? [] : openingDeck.slides');
    expect(composer).toContain('firstWithBody');
    expect(composer).toContain("setStep('cover')");
    expect(readSource('src/components/RichTextEditor.tsx')).toContain('emitUpdate: false');
    expect(readSource('src/components/RichTextEditor.tsx')).toContain('Hydrate when content arrives');
    expect(readSource('src/components/PostSlidesEditor.tsx')).toContain("variant === 'notes'");
    expect(readSource('src/components/PostSlidesEditor.tsx')).toContain('externalNav');
    expect(readSource('src/components/PostSlidesEditor.tsx')).toContain('defaultBackgroundColor');
    expect(readSource('src/components/PostSlidesEditor.tsx')).toContain('notes-slides-add');
    // Swipe left/right between Capa and slides when chrome pager is hidden (externalNav).
    expect(readSource('src/components/PostSlidesEditor.tsx')).toContain('onSlideSwipePointerDown');
    expect(readSource('src/components/PostSlidesEditor.tsx')).toContain('onSlideSwipePointerUp');
    expect(css).toMatch(/\.notes-slides-stage[\s\S]*?touch-action:\s*pan-y/);
    expect(readSource('src/lib/composeEditorColors.ts')).toContain('composeModeBackgroundHex');
    expect(readSource('src/components/PostCoverEditor.tsx')).toContain('post-cover-empty');
    expect(readSource('src/components/PostCoverEditor.tsx')).toContain("variant === 'notes'");
    expect(readSource('src/components/PostCoverEditor.tsx')).toContain('post-cover-editor--notes');
    // Notes cover has no overlay alignment / Choose-cover chrome (bottom actions own that).
    expect(readSource('src/components/PostCoverEditor.tsx')).toContain('{!notes && (');
    expect(css).toContain('.notes-compose-body--cover .notes-slides-canvas');
    expect(composer).toContain('pageFill');
    expect(composer).toContain('applyEditorColor');
    // Choose cover uses fundo do modo (not a white empty card).
    expect(composer).toContain('coverChoosing');
    expect(composer).toContain('modeLockedType || coverChoosing');
    expect(css).not.toMatch(/post-cover-empty[\s\S]*?#ffffff 90%/);
    expect(css).toMatch(/\.notes-compose-body--cover \.notes-slides-canvas--cover[\s\S]*?--notes-bg/);
    expect(css).toMatch(/\.post-cover-empty[\s\S]*?background:\s*transparent\s*!important/);
    // Cover title sits on the photo like the description — no inputPill capsule.
    expect(readSource('src/components/PostCoverEditor.tsx')).toContain('post-cover-title');
    expect(readSource('src/components/PostCoverEditor.tsx')).toContain('notes-slides-title');
    expect(css).toContain('input.post-cover-title');
    expect(css).toMatch(/input\.post-cover-title[\s\S]*?border-radius:\s*0\s*!important/);
    expect(css).toMatch(/input\.post-cover-title[\s\S]*?text-shadow/);
    // Alignment lives in the shared Notes dock — no second slides tools bar.
    const slidesEditor = readSource('src/components/PostSlidesEditor.tsx');
    const notesStart = slidesEditor.indexOf("if (variant === 'notes')");
    const defaultReturn = slidesEditor.indexOf('\n  return (', notesStart);
    const notesBlock = slidesEditor.slice(notesStart, defaultReturn > notesStart ? defaultReturn : undefined);
    expect(notesBlock).not.toContain('{notesAlignTools}');
    expect(notesBlock).not.toContain('{slideAlignTools}');
    expect(notesBlock).not.toContain('notes-slides-tools');
    expect(notesBlock).not.toContain('SLIDE_THEMES.map');
    expect(notesBlock).not.toContain('<Palette');
    expect(composer).toContain('notes-compose-align');
    expect(composer).not.toContain('notes-compose-align-bar');
    expect(composer).not.toContain('notes-compose-dock-stack');
    expect(composer).toContain('AlignLeft');
    expect(composer).toContain('AlignVerticalJustifyStart');
    expect(css).toContain('.notes-compose-align');
    expect(css).not.toContain('.notes-compose-align-bar');
    expect(css).not.toContain('.notes-compose-dock-stack');
    expect(css).not.toContain('.notes-compose-dock--over-slide');
    // Exactly one bottom tools pill (align mixed in) — never a second strip.
    expect(composer).toContain('One mixed glass bar');
    // Dock: list + Aa + align only — no T, table, or paperclip (those live in Aa / nowhere).
    const toolsStart = composer.indexOf('className="notes-compose-tools"');
    const toolsEnd = composer.indexOf('Type switch lives only on the FAB');
    const toolsBlock = composer.slice(toolsStart, toolsEnd > toolsStart ? toolsEnd : undefined);
    expect(toolsBlock).toContain('ListChecks');
    expect(toolsBlock).toContain('ALargeSmall');
    expect(toolsBlock).toContain('notes-compose-align');
    expect(toolsBlock).not.toContain('<Type');
    expect(toolsBlock).not.toContain('TableIcon');
    expect(toolsBlock).not.toContain('insertTable');
    expect(toolsBlock).not.toContain('Paperclip');
    expect(toolsBlock).not.toContain('showArticlePicker');
    expect(css).toContain('caret-color: #ffd60a');
    expect(css).toContain('.notes-compose-body .ui-card');
    expect(composer).toContain('composeEditorColorIdForDocument');
    expect(composer).toContain('composeEditorColorForDocument');
    expect(composer).not.toContain("composeEditorColorIdForDocument() : 'blue'");
    expect(composer).toContain('visualViewport');
    expect(composer).toContain('keyboardInset');
    expect(composer).toContain('keyboardOpen');
    expect(composer).toContain('viewportKeyboardPx');
    expect(composer).toContain('softKeyboardOpen');
    expect(composer).toContain('notes-compose--writing');
    expect(composer).toContain('notes-compose--selecting');
    expect(composer).toContain('hideDockForTyping');
    expect(composer).toContain('hasTextSelection');
    expect(composer).toContain('selectionUpdate');
    expect(composer).toContain('selectionchange');
    expect(composer).toContain('domHasRangeInEditor');
    expect(composer).toContain('IOS_ACCESSORY_PX');
    expect(composer).toContain('focusin');
    expect(composer).toContain("focus('end')");
    expect(composer).toContain('overscrollBehavior');
    expect(composer).toContain('Never call element.scrollIntoView');
    expect(composer).toContain('ensureCaretVisible');
    expect(composer).toContain('coordsAtPos');
    expect(composer).toContain('--notes-kb');
    expect(composer).toContain('scroller.scrollTop');
    expect(css).toMatch(/\.notes-compose-body[\s\S]*?var\(--notes-kb/);
    // Range selection must not open / keep the soft keyboard (format via dock / Aa).
    expect(composer).toContain('dismissKeyboardForRange');
    expect(composer).toContain("setAttribute('inputmode', 'none')");
    expect(composer).toContain('keyboardSuppressedForSelection');
    // Dock stays visible while selecting (focus alone must not trigger --writing).
    expect(composer).toContain('softKeyboardOpen && !hasTextSelection');
    expect(css).toContain('.notes-compose--selecting .notes-compose-dock');
    expect(css).toMatch(/\.notes-compose--selecting[\s\S]*?visibility:\s*visible\s*!important/);
    // Aa panel: Limpar a seleção beside Tamanho deletes the highlighted range.
    expect(composer).toContain('notes-compose-format-head');
    expect(composer).toContain('notes-compose-clear-selection');
    expect(composer).toContain('composeClearSelection');
    expect(composer).toContain('deleteSelection');
    expect(css).toContain('.notes-compose-format-head');
    expect(css).toContain('.notes-compose-clear-selection');
    expect(readSource('src/lib/i18n/locales/en.ts')).toContain('composeClearSelection');
    expect(readSource('src/lib/i18n/locales/pt.ts')).toContain('"composeClearSelection": "Limpar a seleção"');
    // Aa S/M/L/XL preferred; long slides clamp to adaptive (smaller) size via min().
    expect(readSource('src/components/PostSlidesEditor.tsx')).toContain('notesSlideFontSizeCss');
    expect(readSource('src/lib/postSlides.ts')).toContain('notesSlideFontSizeCss');
    expect(readSource('src/lib/postSlides.ts')).toContain('min(var(--notes-font-size');
    expect(css).toContain('.notes-compose .post-slide-editor-text');
    expect(css).toMatch(/\.notes-compose \.post-slide-editor-text[\s\S]*?min\(var\(--notes-font-size/);
    expect(css).toContain('--notes-adaptive-font-size');
    expect(composer).toContain('Live-resize the Notes canvas');
    expect(readSource('src/index.css')).toContain('input.notes-slides-title');
    expect(composer).toContain('html.style.backgroundColor');
    expect(app).toContain('(isBareRoute || isShortsRoute || isConversationChat || isJourneyPanfiloStage) ? \'bg-transparent\' : \'bg-background\'');
    // Dock glued to shell bottom; layout viewport pinned (no mid-canvas float).
    // Writing hides dock; a text range clears --writing so format tools return.
    expect(css).toContain('.notes-compose--writing .notes-compose-dock');
    expect(composer).toContain('hideDockForTyping && \'notes-compose--writing\'');
    expect(css).toMatch(/\.notes-compose-dock[\s\S]*?bottom:\s*0/);
    // Dock stays glued to the shell bottom — keyboard inset pads the body, not the dock.
    expect(css).not.toMatch(/\.notes-compose-dock\s*\{[^}]*--notes-kb/);
    expect(css).toContain('touch-action: manipulation');
    // Slide title must not inherit the form glass border / focus ring.
    expect(readSource('src/components/PostSlidesEditor.tsx')).toContain('notes-slides-title');
    expect(css).toContain(".notes-slides-canvas input:not([type='checkbox']):not([type='radio'])");
    expect(css).toMatch(/\.notes-slides-canvas input[\s\S]*?border:\s*0\s*!important/);
    // Long slide → modal + persistent Dividir after the text (survives Cancel).
    expect(slidesEditor).toContain('ConfirmDialog');
    expect(slidesEditor).toContain('applySlideSplit');
    expect(slidesEditor).toContain('slideSplit');
    expect(slidesEditor).toContain('slideTooLongTitle');
    expect(slidesEditor).toContain('splitActiveSlide');
    expect(slidesEditor).toContain('notes-slides-split');
    expect(slidesEditor).toContain('slideSplitControl');
    expect(slidesEditor).toContain('SquareSplitVertical');
    expect(slidesEditor).not.toMatch(/tooLong && \(\s*<p/);
    expect(readSource('src/lib/postSlides.ts')).toContain('splitSlideHtml');
    expect(readSource('src/lib/postSlides.ts')).toContain('applySlideSplit');
    expect(readSource('src/lib/postSlides.ts')).toContain('SLIDE_VISIBLE_LINES');
    expect(readSource('src/lib/i18n/locales/en.ts')).toContain('slideSplit');
    expect(readSource('src/lib/i18n/locales/pt.ts')).toContain('"slideSplit": "Dividir"');
    expect(css).toContain('.notes-slides-split-btn');
    // Dock keeps Dividir when the active slide is still too long (after modal Cancel).
    expect(composer).toContain('activeDeckTooLong');
    expect(composer).toContain('splitActiveDeckSlide');
    expect(composer).toContain('SquareSplitVertical');
    // Table size popover opens above the bottom format bar (not below / clipped).
    const richToolbar = readSource('src/components/RichTextEditor.tsx');
    expect(richToolbar).toContain('placeTablePopover');
    expect(richToolbar).toContain('rect.top - height - gap');
    expect(richToolbar).toContain('data-table-size-popover');
    expect(richToolbar).not.toContain('rect.bottom + 8');
    // Leave sheet: Discard + Keep editing only — never Save draft.
    expect(composer).toContain('showLeaveConfirm');
    expect(composer).toContain('requestLeave');
    expect(composer).toContain('composeDiscardPost');
    expect(composer).toContain('composeKeepEditing');
    expect(composer).toContain('never a draft option');
    expect(composer).not.toContain('composeSaveDraft');
    expect(composer).not.toContain('"Save draft"');
    expect(css).toContain('.notes-compose-leave');
    expect(css).toContain('.notes-compose-leave-btn--danger');
  });

  it('routes create/edit entry points to /compose instead of mounting a modal', () => {
    const feed = readSource('src/components/Feed.tsx');
    const profile = readSource('src/pages/ProfilePage.tsx');
    const hub = readSource('src/components/hub/ContentSection.tsx');
    const blog = readSource('src/pages/BlogPage.tsx');
    const card = readSource('src/components/PostCard.tsx');

    expect(feed).toContain("navigate('/compose')");
    expect(feed).not.toContain('<CreatePostModal');
    expect(profile).toContain('navigate(`/compose?');
    expect(profile).not.toContain('<CreatePostModal');
    expect(hub).toContain("navigate('/compose')");
    expect(hub).not.toContain('<CreatePostModal');
    expect(blog).toContain('/compose?refArticle=');
    expect(card).toContain('/compose?edit=');
  });

  it('locks every owner requirement from the Notes publication goal', () => {
    const composer = readSource('src/components/CreatePostModal.tsx');
    const css = readSource('src/components/compose/notesCompose.css');
    const app = readSource('src/App.tsx');
    // Full page, not modal
    expect(app).toMatch(/path="\/compose"/);
    expect(composer).not.toContain('createPortal');
    // Floating circular back + colour-circle+⋯ capsule + yellow ✓
    expect(css).toContain('.notes-compose-circle');
    expect(css).toContain('.notes-compose-pill');
    expect(css).toContain('.notes-compose-color');
    expect(css).toContain('.notes-compose-check');
    expect(css).toMatch(/\.notes-compose-check[\s\S]*?#ffd60a/);
    // Full canvas body + floating bottom formatting capsule + glass
    expect(css).toContain('.notes-compose-body');
    expect(css).toContain('.notes-compose-tools');
    expect(css).toContain('backdrop-filter');
    expect(css).toMatch(/\.notes-compose-body[\s\S]*?padding:\s*64px 18px calc\(72px \+ var\(--notes-kb/);
    // Cover after writing or via ⋯ → Capa; Canva optional
    expect(composer).toContain("setStep('cover')");
    expect(composer).toContain('composeCanvaCover');
    expect(composer).toContain('composeSkipCover');
    expect(composer).toContain('optionalLabel');
    // Background colours from the colour circle; pages from ⋯
    expect(composer).toContain('showColorMenu');
    expect(composer).toContain('showPagesMenu');
    expect(composer).toContain('COMPOSE_EDITOR_COLORS');
    expect(composer).toContain('--notes-bg');
    expect(css).toContain('.notes-compose-swatch');
    expect(css).toContain('.notes-compose-menu--pages');
  });
});
