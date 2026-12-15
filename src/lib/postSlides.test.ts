import { describe, it, expect } from 'vitest';
import {
  SLIDE_THEMES,
  contrastRatio,
  slideTextColor,
  gradeContrast,
  normalizeHex,
  getSlidePalette,
  WCAG_AA,
  WCAG_AAA,
} from './slideThemes';
import {
  resolvePostSlides,
  mapSlideRows,
  toSlidePayload,
  createSlideDraft,
  isBlankHtml,
  slideTextLength,
  splitSlideHtml,
  extractSlideBlocks,
  applySlideSplit,
  SLIDE_VISIBLE_CHARS,
  SLIDE_VISIBLE_LINES,
  getSlidePosition,
  setSlidePosition,
  clearSlidePositions,
  MAX_SLIDES_PER_POST,
  getAdaptiveSlideFontSize,
  notesSlideFontSizeCss,
} from './postSlides';

describe('slide readability', () => {
  it('every preset background clears WCAG AAA with its derived text colour', () => {
    for (const theme of SLIDE_THEMES) {
      const ratio = contrastRatio(theme.hex, slideTextColor(theme.hex));
      expect(ratio, `${theme.label} (${theme.hex})`).toBeGreaterThanOrEqual(WCAG_AAA);
      expect(gradeContrast(theme.hex)).toBe('AAA');
    }
  });

  it('picks white text on dark backgrounds and near-black on light ones', () => {
    expect(slideTextColor('#16243F')).toBe('#FFFFFF');
    expect(slideTextColor('#F5EFE1')).toBe('#000000');
  });

  it('never produces an unreadable slide, whatever colour the author picks', () => {
    // The worst possible background sits where white and black tie, at ~4.58:1 —
    // so AA holds for every colour in the 24-bit space, not just these samples.
    const samples = [
      '#808080', '#767676', '#7F7F7F', '#00FF00', '#FFFF00', '#FF00FF',
      '#000000', '#FFFFFF', '#123456', '#ABCDEF', '#6E6E6E', '#949494',
    ];
    for (const hex of samples) {
      expect(contrastRatio(hex, slideTextColor(hex)), hex).toBeGreaterThanOrEqual(WCAG_AA);
    }
  });

  it('holds AA across a sweep of the whole grey ramp, where contrast is tightest', () => {
    for (let v = 0; v <= 255; v += 1) {
      const hex = `#${v.toString(16).padStart(2, '0').repeat(3)}`;
      expect(contrastRatio(hex, slideTextColor(hex)), hex).toBeGreaterThanOrEqual(WCAG_AA);
    }
  });

  it('normalizes hex input and falls back to the default on garbage', () => {
    expect(normalizeHex('1b4551')).toBe('#1B4551');
    expect(normalizeHex('#abc')).toBe('#AABBCC');
    expect(normalizeHex('not-a-colour')).toBe('#1B4551');
    expect(normalizeHex(null)).toBe('#1B4551');
  });

  it('derives every slide colour from the background alone', () => {
    const dark = getSlidePalette('#16243F');
    expect(dark.isDark).toBe(true);
    expect(dark.text).toBe('#FFFFFF');
    const light = getSlidePalette('#EFE6D6');
    expect(light.isDark).toBe(false);
    expect(light.text).toBe('#000000');
  });
});

describe('legacy post conversion', () => {
  it('turns an old post into one slide holding its full content', () => {
    const slides = resolvePostSlides({ id: 'p1', content: '<p>Conteúdo antigo</p>' });
    expect(slides).toHaveLength(1);
    expect(slides[0].content).toBe('<p>Conteúdo antigo</p>');
    expect(slides[0].position).toBe(0);
  });

  it('leaves video posts alone', () => {
    expect(resolvePostSlides({ id: 'p2', content: '<p>desc</p>', youtube_url: 'https://youtu.be/dQw4w9WgXcQ' })).toHaveLength(0);
    expect(resolvePostSlides({ id: 'p3', content: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' })).toHaveLength(0);
  });

  it('produces no slides for an empty post', () => {
    expect(resolvePostSlides({ id: 'p4', content: '' })).toHaveLength(0);
    expect(resolvePostSlides({ id: 'p5', content: '<p></p>' })).toHaveLength(0);
  });

  // A picked cover (Canvas or the legacy /covers/... picker) already burns `content`
  // onto the photo itself (PostCoverView) — synthesizing a second slide with the same
  // text would show it twice, once on the cover and once as a redundant swipeable panel.
  it('produces no derived slide for a post with a Canvas background_id', () => {
    expect(
      resolvePostSlides({ id: 'p7', content: '<p>caption</p>', backgroundId: 'portugal-lisboa' })
    ).toHaveLength(0);
  });

  it('produces no derived slide for a post with a legacy /covers/... image', () => {
    expect(
      resolvePostSlides({ id: 'p8', content: '<p>caption</p>', image: '/covers/places-praia-tropical.webp' })
    ).toHaveLength(0);
  });

  it('still derives a slide for a plain uploaded photo (not a picked cover)', () => {
    const slides = resolvePostSlides({
      id: 'p9',
      content: '<p>caption</p>',
      image: 'https://immi7.pages.dev/media/uploads/abc.jpg',
    });
    expect(slides).toHaveLength(1);
  });

  it('still derives a slide for a post with no image at all', () => {
    expect(resolvePostSlides({ id: 'p10', content: '<p>plain text post</p>' })).toHaveLength(1);
  });

  it('prefers real slides over skipping entirely, even with a picked cover', () => {
    const real = mapSlideRows([{ id: 's3', position: 0, background_color: '#1B4551', title: 'A', content: '<p>a</p>' }]);
    const slides = resolvePostSlides({ id: 'p11', content: '<p>cover</p>', backgroundId: 'africa-baobab', slides: real });
    expect(slides).toHaveLength(1);
    expect(slides[0].title).toBe('A');
  });

  it('prefers real slides over the derived one', () => {
    const real = mapSlideRows([
      { id: 's2', position: 1, background_color: '#16243F', title: 'B', content: '<p>b</p>' },
      { id: 's1', position: 0, background_color: '#1B4551', title: 'A', content: '<p>a</p>' },
    ]);
    const slides = resolvePostSlides({ id: 'p6', content: '<p>cover</p>', slides: real });
    expect(slides).toHaveLength(2);
    expect(slides.map((s) => s.title)).toEqual(['A', 'B']);
  });

  it('renumbers positions contiguously from zero', () => {
    const mapped = mapSlideRows([
      { id: 'b', position: 7, background_color: null, title: null, content: '<p>b</p>' },
      { id: 'a', position: 3, background_color: null, title: null, content: '<p>a</p>' },
    ]);
    expect(mapped.map((s) => s.position)).toEqual([0, 1]);
    expect(mapped[0].id).toBe('a');
    expect(mapped[0].backgroundColor).toBe('#1B4551');
  });
});

describe('slide payload', () => {
  it('drops slides with neither a title nor content', () => {
    const drafts = [
      { ...createSlideDraft(), title: 'Kept', content: '' },
      { ...createSlideDraft(), title: '', content: '<p></p>' },
      { ...createSlideDraft(), title: '  ', content: '<p>also kept</p>' },
    ];
    const payload = toSlidePayload(drafts);
    expect(payload).toHaveLength(2);
    expect(payload[0].title).toBe('Kept');
    expect(payload[1].title).toBeNull();
  });

  it('never sends more than the maximum number of slides', () => {
    const drafts = Array.from({ length: 25 }, (_, i) => ({
      ...createSlideDraft(),
      title: `S${i}`,
      content: '<p>x</p>',
    }));
    expect(toSlidePayload(drafts)).toHaveLength(MAX_SLIDES_PER_POST);
  });

  it('normalizes the background colour it sends', () => {
    const payload = toSlidePayload([{ ...createSlideDraft('7a3f2d'), title: 'x', content: '' }]);
    expect(payload[0].background_color).toBe('#7A3F2D');
  });
});

describe('text helpers', () => {
  it('detects blank rich text', () => {
    expect(isBlankHtml('<p></p>')).toBe(true);
    expect(isBlankHtml('<p>&nbsp;</p>')).toBe(true);
    expect(isBlankHtml('<p>a</p>')).toBe(false);
  });

  it('measures plain-text length ignoring markup', () => {
    expect(slideTextLength('<p><strong>abc</strong> def</p>')).toBe(7);
  });
});

describe('notes adaptive Aa clamp', () => {
  it('shrinks adaptive px for long slide text', () => {
    const long = `<p>${'palavra '.repeat(200)}</p>`;
    expect(getAdaptiveSlideFontSize('', long)).toBeLessThanOrEqual(10);
    expect(getAdaptiveSlideFontSize('Short', '<p>Hi</p>')).toBeGreaterThanOrEqual(18);
  });

  it('notesSlideFontSizeCss mins Aa rem against adaptive px', () => {
    expect(notesSlideFontSizeCss(10)).toBe('min(var(--notes-font-size, 1.1875rem), 10px)');
    expect(notesSlideFontSizeCss(25)).toBe('min(var(--notes-font-size, 1.1875rem), 25px)');
  });
});

describe('auto-split long slides', () => {
  it('keeps short HTML as a single piece', () => {
    expect(splitSlideHtml('<p>Hello world</p>')).toEqual(['<p>Hello world</p>']);
  });

  it('packs list items into visible-line groups', () => {
    const items = Array.from({ length: 25 }, (_, i) => `<li>Item ${i + 1} with enough words</li>`).join('');
    const html = `<ul>${items}</ul>`;
    const blocks = extractSlideBlocks(html);
    expect(blocks).toHaveLength(25);
    expect(blocks.every((b) => b.kind === 'li')).toBe(true);

    const parts = splitSlideHtml(html, { maxLines: SLIDE_VISIBLE_LINES, maxChars: SLIDE_VISIBLE_CHARS });
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((part) => part.includes('<ul>') && part.includes('<li>'))).toBe(true);
    // Each piece stays within the line budget (last may be shorter).
    for (const part of parts) {
      const count = (part.match(/<li\b/gi) || []).length;
      expect(count).toBeGreaterThan(0);
      expect(count).toBeLessThanOrEqual(SLIDE_VISIBLE_LINES);
    }
    // Words survive the split (chunk boundaries may drop a single collapsed space).
    const strip = (value: string) => value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    expect(parts.map(strip).join(' ')).toBe(strip(html));
  });

  it('word-wraps a single oversized paragraph', () => {
    const words = Array.from({ length: 120 }, (_, i) => `word${i}`).join(' ');
    const parts = splitSlideHtml(`<p>${words}</p>`, { maxChars: 80, maxLines: 3 });
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => slideTextLength(p) <= 80)).toBe(true);
  });

  it('applySlideSplit replaces one draft with several and keeps the title on the first', () => {
    const items = Array.from({ length: 24 }, (_, i) => `<li>Line ${i + 1} enough words here</li>`).join('');
    const draft = {
      ...createSlideDraft('#112233'),
      title: 'Keep me',
      content: `<ul>${items}</ul>`,
      textAlign: 'left' as const,
    };
    const result = applySlideSplit([draft], 0);
    expect(result).not.toBeNull();
    expect(result!.slides.length).toBeGreaterThan(1);
    expect(result!.slides[0].title).toBe('Keep me');
    expect(result!.slides[0].key).toBe(draft.key);
    expect(result!.slides.slice(1).every((s) => s.title === '')).toBe(true);
    expect(result!.activeKey).toBe(draft.key);
  });
});

describe('remembered slide position', () => {
  it('remembers where a reader left each post and resets on clear', () => {
    clearSlidePositions();
    expect(getSlidePosition('post-a')).toBe(0);
    setSlidePosition('post-a', 4);
    expect(getSlidePosition('post-a')).toBe(4);
    expect(getSlidePosition('post-b')).toBe(0);
    setSlidePosition('post-a', 0);
    expect(getSlidePosition('post-a')).toBe(0);
    clearSlidePositions();
    expect(getSlidePosition('post-a')).toBe(0);
  });
});
