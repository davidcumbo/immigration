import React, { useCallback, useEffect, useRef, useState } from 'react';

const PAD_SIZE = 118;
const KNOB_SIZE = 46;
const MAX_TRAVEL = (PAD_SIZE - KNOB_SIZE) / 2;
/** Ignore tiny thumb noise so idle fingers don't creep the avatar. */
const DEADZONE = 0.14;

export type WalkVector = { x: number; y: number; magnitude: number };

/**
 * Virtual analog stick for walking the map avatar.
 * Vector: x = screen-right, y = screen-up, magnitude 0..1 after deadzone.
 */
export function AvatarWalkStick({
  label,
  onVector,
}: {
  label: string;
  onVector: (vector: WalkVector) => void;
}) {
  const padRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef(false);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const onVectorRef = useRef(onVector);
  onVectorRef.current = onVector;

  const emitZero = useCallback(() => {
    onVectorRef.current({ x: 0, y: 0, magnitude: 0 });
  }, []);

  const applyPointer = useCallback((clientX: number, clientY: number) => {
    const pad = padRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > MAX_TRAVEL && dist > 0) {
      dx = (dx / dist) * MAX_TRAVEL;
      dy = (dy / dist) * MAX_TRAVEL;
    }
    setKnob({ x: dx, y: dy });

    let nx = dx / MAX_TRAVEL;
    let ny = -dy / MAX_TRAVEL;
    let mag = Math.hypot(nx, ny);
    if (mag < DEADZONE) {
      emitZero();
      return;
    }
    // Remap past deadzone so full throw still reaches 1.
    mag = Math.min(1, (mag - DEADZONE) / (1 - DEADZONE));
    // Ease-in: gentle start, full speed near the rim (more natural gait).
    const eased = mag * mag;
    const inv = mag > 0 ? eased / Math.hypot(nx, ny) : 0;
    nx *= inv;
    ny *= inv;
    onVectorRef.current({ x: nx, y: ny, magnitude: eased });
  }, [emitZero]);

  const endPointer = useCallback(() => {
    if (!activeRef.current) return;
    activeRef.current = false;
    setKnob({ x: 0, y: 0 });
    emitZero();
  }, [emitZero]);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      if (!activeRef.current) return;
      event.preventDefault();
      applyPointer(event.clientX, event.clientY);
    };
    const onUp = () => endPointer();
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [applyPointer, endPointer]);

  return (
    <div
      ref={padRef}
      className="himmih-walk-stick"
      role="application"
      aria-label={label}
      onPointerDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
        activeRef.current = true;
        padRef.current?.setPointerCapture?.(event.pointerId);
        applyPointer(event.clientX, event.clientY);
      }}
    >
      <div className="himmih-walk-stick-ring" aria-hidden />
      <div
        className="himmih-walk-stick-knob"
        style={{
          transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))`,
        }}
      />
    </div>
  );
}
