import React, { useLayoutEffect, useRef, type RefObject } from 'react';
import { AlignCenter, AlignLeft, AlignRight } from 'lucide-react';
import {
  STORY_TEXT_ALIGNS,
  STORY_TEXT_COLORS,
  STORY_TEXT_CSS_SHADOW,
  STORY_TEXT_LINE_HEIGHT,
  STORY_TEXT_MAX_WIDTH,
  STORY_TEXT_OVERLAY_MAX_LENGTH,
  STORY_TEXT_PAD_X,
  STORY_TEXT_PAD_Y,
  STORY_TEXT_RADIUS,
  STORY_TEXT_SIZE_DEFAULT,
  STORY_TEXT_SIZE_MAX,
  STORY_TEXT_SIZE_MIN,
  STORY_TEXT_STYLES,
  clampStoryTextSize,
  paintLineBoxes,
  stackLineBoxes,
  storyTextCssFont,
  storyTextPaint,
  type StoryLineExtent,
  type StoryTextOverlay,
} from '../../lib/storyOverlay';

export interface StoryEditorBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface StoryTextEditorLabels {
  done: string;
  placeholder: string;
  style: string;
  align: string;
  size: string;
  color: string;
}

interface StoryTextEditorProps {
  open: boolean;
  draft: StoryTextOverlay | null;
  /** Where the editor sits, in the composer root's coordinates (above the keyboard on a phone). */
  box: StoryEditorBox;
  frameW: number;
  /** Owned by the composer, which focuses it inside the tap that opens the editor (iOS). */
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onChange: (draft: StoryTextOverlay) => void;
  /** The author is finished; `lines` is the text exactly as it wrapped on screen. */
  onDone: (lines: string[]) => void;
  labels: StoryTextEditorLabels;
}

const ALIGN_ICONS = { center: AlignCenter, left: AlignLeft, right: AlignRight } as const;

/** Keeps the keyboard up: a control tapped while typing must not take the focus from the field. */
const keepFocus = {
  onPointerDown: (event: React.PointerEvent) => event.preventDefault(),
  onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
};

/**
 * Reads the lines exactly as the browser wrapped them, from the mirror's text: one Range per
 * character, a new line wherever a character drops to the next row. Freezing these is what makes
 * the placed block and the posted image break where the author saw it break.
 */
function readWrappedLines(span: HTMLElement, lineHeightPx: number): string[] {
  const node = span.firstChild;
  if (!node || node.nodeType !== Node.TEXT_NODE) return [];
  const text = (node as Text).data;
  const range = document.createRange();
  const lines: string[] = [];
  let current = '';
  let currentTop: number | null = null;
  let offset = 0;
  for (const char of Array.from(text)) {
    const length = char.length;
    if (char === '\n') {
      lines.push(current);
      current = '';
      currentTop = null;
      offset += length;
      continue;
    }
    range.setStart(node, offset);
    range.setEnd(node, offset + length);
    const rects = range.getClientRects();
    const rect = rects.length ? rects[rects.length - 1] : range.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) {
      if (currentTop === null) currentTop = rect.top;
      else if (rect.top > currentTop + lineHeightPx / 2) {
        lines.push(current);
        current = '';
        currentTop = rect.top;
      }
    }
    current += char;
    offset += length;
  }
  lines.push(current);
  // A space the line wrapped at hangs off its end; it is not part of what is drawn.
  return lines.map((line) => line.replace(/\s+$/u, ''));
}

/**
 * Typing a block — Instagram's text mode. The story dims, the words sit in the middle of what
 * the keyboard leaves visible, with Done at the top right, the style and alignment buttons at the
 * top left, the size slider down the left edge and the colours above the keyboard.
 *
 * The words are a real textarea (native caret, selection, autocorrect, dictation). The boxes
 * behind each line are drawn from a hidden mirror that wraps identically, through the same
 * `paintLineBoxes` the placed block and the posted image use.
 */
export function StoryTextEditor({ open, draft, box, frameW, inputRef, onChange, onDone, labels }: StoryTextEditorProps) {
  const blockRef = useRef<HTMLDivElement>(null);
  const spanRef = useRef<HTMLSpanElement>(null);
  const boxesRef = useRef<HTMLCanvasElement>(null);
  const sliderRef = useRef<HTMLDivElement>(null);

  const size = draft?.size ?? STORY_TEXT_SIZE_DEFAULT;
  const fontPx = size * frameW;
  const text = draft?.text ?? '';
  const paint = storyTextPaint({ colorId: draft?.colorId ?? STORY_TEXT_COLORS[0].id, style: draft?.style ?? 'box' });
  const align = draft?.align ?? 'center';
  // Leave the slider its strip on a phone, where the editor is the screen's width.
  const blockWidth = Math.max(80, Math.min(STORY_TEXT_MAX_WIDTH * frameW, box.width - 88));
  const lineHeightPx = STORY_TEXT_LINE_HEIGHT * fontPx;

  // The line boxes, redrawn whenever what they hug changes.
  useLayoutEffect(() => {
    const canvas = boxesRef.current;
    const block = blockRef.current;
    const span = spanRef.current;
    if (!canvas || !block || !span || !open) return;
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    const width = block.offsetWidth;
    const height = block.offsetHeight;
    canvas.width = Math.ceil(width * dpr);
    canvas.height = Math.ceil(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!paint.box || !text) return;

    const origin = block.getBoundingClientRect();
    const padY = STORY_TEXT_PAD_Y * fontPx;
    const count = Math.max(1, Math.round((height - 2 * padY) / lineHeightPx));
    const extents: (StoryLineExtent | null)[] = Array.from({ length: count }, () => null);
    for (const rect of Array.from(span.getClientRects())) {
      if (rect.width < 0.5) continue;
      const index = Math.min(count - 1, Math.max(0, Math.floor((rect.top + rect.height / 2 - origin.top - padY) / lineHeightPx)));
      const left = rect.left - origin.left;
      const right = rect.right - origin.left;
      const current = extents[index];
      extents[index] = current ? { left: Math.min(current.left, left), right: Math.max(current.right, right) } : { left, right };
    }
    ctx.scale(dpr, dpr);
    paintLineBoxes(ctx, stackLineBoxes(extents, fontPx), STORY_TEXT_RADIUS * fontPx, paint.box);
  }, [open, text, fontPx, lineHeightPx, paint.box, align, blockWidth]);

  const update = (patch: Partial<StoryTextOverlay>) => {
    if (draft) onChange({ ...draft, ...patch });
  };

  const finish = () => {
    const span = spanRef.current;
    const lines = span ? readWrappedLines(span, lineHeightPx) : [];
    onDone(lines);
    inputRef.current?.blur();
  };

  const sizeFromPointer = (clientY: number) => {
    const rect = sliderRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return;
    const t = 1 - Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
    update({ size: clampStoryTextSize(STORY_TEXT_SIZE_MIN + t * (STORY_TEXT_SIZE_MAX - STORY_TEXT_SIZE_MIN)) });
  };
  const sizeRatio = (size - STORY_TEXT_SIZE_MIN) / (STORY_TEXT_SIZE_MAX - STORY_TEXT_SIZE_MIN);

  const styleIndex = STORY_TEXT_STYLES.indexOf(draft?.style ?? 'box');
  const alignIndex = STORY_TEXT_ALIGNS.indexOf(align);
  const AlignIcon = ALIGN_ICONS[align];
  const font = storyTextCssFont(fontPx);
  const fieldStyle: React.CSSProperties = {
    font,
    padding: `${STORY_TEXT_PAD_Y}em ${STORY_TEXT_PAD_X}em`,
    textAlign: align,
  };

  return (
    <>
      <div
        className="story-ed-textedit-dim"
        data-open={open ? 'true' : undefined}
        onPointerDown={(event) => { if (open) { event.preventDefault(); finish(); } }}
      />
      <div
        className="story-ed-textedit"
        data-open={open ? 'true' : undefined}
        style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      >
        <div className="story-ed-textedit-top" {...keepFocus}>
          <div className="story-ed-textedit-tools">
            <button
              type="button"
              className="story-ed-disc ui-liquid ui-liquid--dark"
              tabIndex={open ? 0 : -1}
              aria-label={labels.style}
              title={labels.style}
              onClick={() => update({ style: STORY_TEXT_STYLES[(styleIndex + 1) % STORY_TEXT_STYLES.length] })}
            >
              <span className="story-ed-style-mark" data-style={draft?.style ?? 'box'}>A</span>
            </button>
            <button
              type="button"
              className="story-ed-disc ui-liquid ui-liquid--dark"
              tabIndex={open ? 0 : -1}
              aria-label={labels.align}
              title={labels.align}
              onClick={() => update({ align: STORY_TEXT_ALIGNS[(alignIndex + 1) % STORY_TEXT_ALIGNS.length] })}
            >
              <AlignIcon size={20} strokeWidth={2.2} />
            </button>
          </div>
          <button type="button" className="story-ed-done" tabIndex={open ? 0 : -1} onClick={finish}>
            {labels.done}
          </button>
        </div>

        <div
          className="story-ed-textedit-middle"
          onPointerDown={(event) => {
            // A tap beside the words finishes, as on Instagram.
            if (open && event.target === event.currentTarget) { event.preventDefault(); finish(); }
          }}
        >
          <div
            ref={sliderRef}
            className="story-ed-size"
            role="slider"
            tabIndex={open ? 0 : -1}
            aria-label={labels.size}
            aria-orientation="vertical"
            aria-valuemin={Math.round(STORY_TEXT_SIZE_MIN * 1000)}
            aria-valuemax={Math.round(STORY_TEXT_SIZE_MAX * 1000)}
            aria-valuenow={Math.round(size * 1000)}
            onPointerDown={(event) => {
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              sizeFromPointer(event.clientY);
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) sizeFromPointer(event.clientY);
            }}
            onMouseDown={keepFocus.onMouseDown}
            onKeyDown={(event) => {
              const step = (STORY_TEXT_SIZE_MAX - STORY_TEXT_SIZE_MIN) / 20;
              if (event.key === 'ArrowUp') { event.preventDefault(); update({ size: clampStoryTextSize(size + step) }); }
              if (event.key === 'ArrowDown') { event.preventDefault(); update({ size: clampStoryTextSize(size - step) }); }
            }}
          >
            <span className="story-ed-size-knob" style={{ top: `${(1 - sizeRatio) * 100}%` }} />
          </div>

          <div ref={blockRef} className="story-ed-textedit-block" style={{ width: blockWidth }}>
            <canvas ref={boxesRef} className="story-ed-textedit-boxes" aria-hidden />
            <div className="story-ed-textedit-mirror" style={fieldStyle} aria-hidden>
              <span ref={spanRef}>{text}</span>
              {'​'}
            </div>
            <textarea
              ref={inputRef}
              className="story-ed-textedit-input"
              value={text}
              rows={1}
              maxLength={STORY_TEXT_OVERLAY_MAX_LENGTH}
              tabIndex={open ? 0 : -1}
              aria-label={labels.placeholder}
              placeholder={labels.placeholder}
              autoCapitalize="sentences"
              spellCheck
              onChange={(event) => update({ text: event.target.value.slice(0, STORY_TEXT_OVERLAY_MAX_LENGTH) })}
              onKeyDown={(event) => {
                if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(); }
              }}
              style={{
                ...fieldStyle,
                color: paint.text,
                caretColor: paint.box ? paint.text : 'var(--color-accent)',
                textShadow: paint.shadow ? STORY_TEXT_CSS_SHADOW : 'none',
              }}
            />
          </div>
        </div>

        <div className="story-ed-colors" {...keepFocus}>
          {STORY_TEXT_COLORS.map((color, index) => (
            <button
              key={color.id}
              type="button"
              className="story-ed-color"
              tabIndex={open ? 0 : -1}
              aria-label={`${labels.color} ${index + 1}`}
              aria-pressed={(draft?.colorId ?? STORY_TEXT_COLORS[0].id) === color.id}
              style={{ background: color.fill }}
              onClick={() => update({ colorId: color.id })}
            />
          ))}
        </div>
      </div>
    </>
  );
}
