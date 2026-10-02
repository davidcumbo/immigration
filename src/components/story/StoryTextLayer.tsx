import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import {
  clampStoryTextOverlay,
  layoutStoryText,
  paintStoryText,
  snapStoryTextPosition,
  type StoryTextOverlay,
} from '../../lib/storyOverlay';

let measureContext: CanvasRenderingContext2D | null | undefined;
/** One offscreen context for every measurement — creating a canvas per render is wasteful. */
function getMeasureContext(): CanvasRenderingContext2D | null {
  if (measureContext === undefined) {
    measureContext = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  }
  return measureContext;
}

function devicePixelRatio(): number {
  return typeof window === 'undefined' ? 1 : Math.min(3, Math.max(1, window.devicePixelRatio || 1));
}

/** Room around the drawing for a bare letter's shadow, in em. */
const BLEED_EM = 0.25;

interface TextBlockProps {
  overlay: StoryTextOverlay;
  frameW: number;
  frameH: number;
  hidden: boolean;
  shrink: boolean;
  label: string;
  onKeyDown: (event: React.KeyboardEvent, overlay: StoryTextOverlay) => void;
}

/**
 * A placed block, drawn by the same code that paints it into the posted image
 * (storyOverlay.ts) at the screen's pixel density — so what sits on the frame is the story.
 */
function TextBlock({ overlay, frameW, frameH, hidden, shrink, label, onKeyDown }: TextBlockProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dpr = devicePixelRatio();
  const fontPx = overlay.size * frameW * dpr;
  const layout = useMemo(() => {
    const ctx = getMeasureContext();
    return ctx ? layoutStoryText(ctx, overlay, fontPx) : null;
    // `overlay` is read for text/lines/size/align only; colour and style never change the layout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlay.text, overlay.lines, overlay.size, overlay.align, fontPx]);

  const bleed = Math.ceil(BLEED_EM * fontPx);
  const bufferW = layout ? Math.ceil(layout.width) + 2 * bleed : 0;
  const bufferH = layout ? Math.ceil(layout.height) + 2 * bleed : 0;

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !layout) return;
    if (canvas.width !== bufferW) canvas.width = bufferW;
    if (canvas.height !== bufferH) canvas.height = bufferH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, bufferW, bufferH);
    ctx.save();
    ctx.translate(bleed, bleed);
    paintStoryText(ctx, layout, overlay);
    ctx.restore();
  }, [layout, overlay.colorId, overlay.style, bufferW, bufferH, bleed]);

  if (!layout) return null;
  const cssW = bufferW / dpr;
  const cssH = bufferH / dpr;
  return (
    <canvas
      ref={canvasRef}
      data-overlay-id={overlay.id}
      role="button"
      tabIndex={hidden ? -1 : 0}
      aria-label={label}
      data-hidden={hidden ? 'true' : undefined}
      className="story-ed-block"
      onKeyDown={(event) => onKeyDown(event, overlay)}
      style={{
        left: overlay.x * frameW - cssW / 2,
        top: overlay.y * frameH - cssH / 2,
        width: cssW,
        height: cssH,
        transform: `rotate(${overlay.rotation}rad) scale(${shrink ? 0.5 : 1})`,
        opacity: shrink ? 0.7 : undefined,
      }}
    />
  );
}

interface Point { x: number; y: number }

interface Gesture {
  id: string;
  pointers: Map<number, Point>;
  start: { x: number; y: number; size: number; rotation: number };
  anchor: { cx: number; cy: number; dist: number; angle: number };
  origin: Point;
  moved: boolean;
  startedAt: number;
}

function centroid(points: Point[]): Point {
  const sum = points.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 });
  return { x: sum.x / points.length, y: sum.y / points.length };
}

export interface StoryTextLayerProps {
  overlays: StoryTextOverlay[];
  frameW: number;
  frameH: number;
  /** The block being typed in the editor — drawn there, not here. */
  hiddenId: string | null;
  onChange: (overlay: StoryTextOverlay) => void;
  onRemove: (id: string) => void;
  /**
   * A tap on a block. Called inside the pointer event itself, so the caller can focus the
   * editor's field synchronously — iOS only raises the keyboard for a focus made during a tap.
   */
  onEdit: (overlay: StoryTextOverlay) => void;
  /** A tap on the story where there is no block (a Canvas story: "tap to type"). */
  onTapEmpty?: () => void;
  onDraggingChange: (dragging: boolean) => void;
  labelFor: (overlay: StoryTextOverlay) => string;
  trashLabel: string;
}

/**
 * The text blocks on the frame and every gesture on them, Instagram's way: drag to move, two
 * fingers to resize and turn (the second finger can land anywhere on the story), a tap to edit,
 * and drop on the bin to delete. Near the centre a block clicks onto a guide line. On a desktop
 * the mouse drags and the wheel resizes.
 */
export function StoryTextLayer({
  overlays,
  frameW,
  frameH,
  hiddenId,
  onChange,
  onRemove,
  onEdit,
  onTapEmpty,
  onDraggingChange,
  labelFor,
  trashLabel,
}: StoryTextLayerProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const emptyTap = useRef<{ pointerId: number; origin: Point; startedAt: number } | null>(null);
  const overlaysRef = useRef(overlays);
  overlaysRef.current = overlays;
  const [dragId, setDragId] = useState<string | null>(null);
  const [guides, setGuides] = useState({ x: false, y: false });
  const [overTrash, setOverTrash] = useState(false);
  const overTrashRef = useRef(false);

  const find = (id: string) => overlaysRef.current.find((overlay) => overlay.id === id) ?? null;

  /** Re-bases the gesture on the block as it is now, whenever a finger is added or lifted. */
  const reanchor = (g: Gesture) => {
    const overlay = find(g.id);
    if (!overlay) return;
    const points = [...g.pointers.values()];
    const c = centroid(points);
    g.start = { x: overlay.x, y: overlay.y, size: overlay.size, rotation: overlay.rotation };
    g.anchor = {
      cx: c.x,
      cy: c.y,
      dist: points.length > 1 ? Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y) : 0,
      angle: points.length > 1 ? Math.atan2(points[1].y - points[0].y, points[1].x - points[0].x) : 0,
    };
  };

  const setTrash = (value: boolean) => {
    if (overTrashRef.current === value) return;
    overTrashRef.current = value;
    setOverTrash(value);
  };

  const endGesture = (g: Gesture) => {
    gesture.current = null;
    setGuides({ x: false, y: false });
    setTrash(false);
    setDragId(null);
    if (g.moved) onDraggingChange(false);
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const layer = layerRef.current;
    if (!layer) return;
    const g = gesture.current;
    if (g) {
      // A second finger joins the gesture wherever it lands: pinch and turn.
      if (g.pointers.size >= 2) return;
      g.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      try { layer.setPointerCapture(event.pointerId); } catch { /* the pointer is already gone */ }
      if (!g.moved) {
        g.moved = true;
        setDragId(g.id);
        onDraggingChange(true);
      }
      reanchor(g);
      return;
    }
    const target = (event.target as Element).closest('[data-overlay-id]');
    const id = target?.getAttribute('data-overlay-id');
    if (!id || !find(id)) {
      emptyTap.current = { pointerId: event.pointerId, origin: { x: event.clientX, y: event.clientY }, startedAt: Date.now() };
      return;
    }
    event.preventDefault();
    try { layer.setPointerCapture(event.pointerId); } catch { /* the pointer is already gone */ }
    const next: Gesture = {
      id,
      pointers: new Map([[event.pointerId, { x: event.clientX, y: event.clientY }]]),
      start: { x: 0, y: 0, size: 0, rotation: 0 },
      anchor: { cx: 0, cy: 0, dist: 0, angle: 0 },
      origin: { x: event.clientX, y: event.clientY },
      moved: false,
      startedAt: Date.now(),
    };
    reanchor(next);
    gesture.current = next;
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || !g.pointers.has(event.pointerId)) return;
    g.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (!g.moved) {
      if (Math.hypot(event.clientX - g.origin.x, event.clientY - g.origin.y) < 6) return;
      g.moved = true;
      setDragId(g.id);
      onDraggingChange(true);
    }
    const overlay = find(g.id);
    if (!overlay || frameW <= 0 || frameH <= 0) return;
    const points = [...g.pointers.values()];
    const c = centroid(points);
    let size = g.start.size;
    let rotation = g.start.rotation;
    if (points.length > 1 && g.anchor.dist > 0) {
      const dist = Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y);
      const angle = Math.atan2(points[1].y - points[0].y, points[1].x - points[0].x);
      size = g.start.size * (dist / g.anchor.dist);
      rotation = g.start.rotation + (angle - g.anchor.angle);
    }
    const snap = snapStoryTextPosition(
      g.start.x + (c.x - g.anchor.cx) / frameW,
      g.start.y + (c.y - g.anchor.cy) / frameH,
      rotation,
    );
    setGuides((prev) => (prev.x === snap.guideX && prev.y === snap.guideY ? prev : { x: snap.guideX, y: snap.guideY }));

    // The bin sits at the bottom centre of the story; only a one-finger drag can drop on it.
    const rect = layerRef.current?.getBoundingClientRect();
    if (rect && points.length === 1) {
      const binX = rect.left + rect.width / 2;
      const binY = rect.bottom - 22 - 26;
      setTrash(Math.hypot(event.clientX - binX, event.clientY - binY) < 56);
    } else {
      setTrash(false);
    }
    onChange(clampStoryTextOverlay({ ...overlay, x: snap.x, y: snap.y, size, rotation: snap.rotation }));
  };

  const onPointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    const empty = emptyTap.current;
    if (empty && empty.pointerId === event.pointerId) {
      emptyTap.current = null;
      const still = Math.hypot(event.clientX - empty.origin.x, event.clientY - empty.origin.y) < 10;
      if (event.type === 'pointerup' && still && Date.now() - empty.startedAt < 500) onTapEmpty?.();
      return;
    }
    const g = gesture.current;
    if (!g || !g.pointers.has(event.pointerId)) return;
    g.pointers.delete(event.pointerId);
    if (g.pointers.size > 0) {
      reanchor(g);
      return;
    }
    const overlay = find(g.id);
    const released = event.type === 'pointerup';
    if (released && overlay && g.moved && overTrashRef.current) {
      onRemove(overlay.id);
    } else if (released && overlay && !g.moved && Date.now() - g.startedAt < 450) {
      onEdit(overlay);
    }
    endGesture(g);
  };

  const onWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    const target = (event.target as Element).closest('[data-overlay-id]');
    const overlay = target ? find(target.getAttribute('data-overlay-id') ?? '') : null;
    if (!overlay) return;
    onChange(clampStoryTextOverlay({ ...overlay, size: overlay.size * Math.exp(-event.deltaY * 0.0015) }));
  };

  const onBlockKeyDown = (event: React.KeyboardEvent, overlay: StoryTextOverlay) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onEdit(overlay);
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      onRemove(overlay.id);
    }
  };

  return (
    <div
      ref={layerRef}
      className="story-ed-layer"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      // A tap here can open the editor and focus its field during pointerup; the mousedown a
      // phone sends after the touch would otherwise move the focus away again (keyboard closes).
      onMouseDown={(event) => event.preventDefault()}
      onWheel={onWheel}
    >
      {guides.x && <div className="story-ed-guide story-ed-guide--x" aria-hidden />}
      {guides.y && <div className="story-ed-guide story-ed-guide--y" aria-hidden />}
      {overlays.map((overlay) => (
        <TextBlock
          key={overlay.id}
          overlay={overlay}
          frameW={frameW}
          frameH={frameH}
          hidden={overlay.id === hiddenId}
          shrink={overlay.id === dragId && overTrash}
          label={labelFor(overlay)}
          onKeyDown={onBlockKeyDown}
        />
      ))}
      {dragId && (
        <div className="story-ed-trash ui-liquid ui-liquid--dark" data-active={overTrash ? 'true' : undefined} aria-label={trashLabel} role="img">
          <Trash2 size={22} strokeWidth={2.2} />
        </div>
      )}
    </div>
  );
}
