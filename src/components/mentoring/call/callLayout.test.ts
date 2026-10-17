import { describe, expect, it } from 'vitest';
import { cornerPosition, formatCallClock, formatHours, isTap, nearestCorner, sessionProgress, TAP_SLOP_PX } from './callLayout';
import { cameraSide, mirrorsCamera, nextCamera } from './callDevices';

const BOUNDS = { left: 12, top: 76, right: 378, bottom: 700 };
const SIZE = { width: 112, height: 160 };

describe('a floating window settles in a corner (WhatsApp\'s minimised call, the self view)', () => {
  it('sits flush against the corner it is given, inside the bounds', () => {
    expect(cornerPosition('top-left', SIZE, BOUNDS)).toEqual({ left: 12, top: 76 });
    expect(cornerPosition('top-right', SIZE, BOUNDS)).toEqual({ left: 378 - 112, top: 76 });
    expect(cornerPosition('bottom-left', SIZE, BOUNDS)).toEqual({ left: 12, top: 700 - 160 });
    expect(cornerPosition('bottom-right', SIZE, BOUNDS)).toEqual({ left: 266, top: 540 });
  });

  it('never leaves the bounds when they are smaller than the window: pinned to the top-left edge instead', () => {
    expect(cornerPosition('bottom-right', SIZE, { left: 10, top: 10, right: 60, bottom: 60 })).toEqual({ left: 10, top: 10 });
  });

  it('dropped anywhere, settles in the corner nearest its centre', () => {
    expect(nearestCorner({ left: 20, top: 90 }, SIZE, BOUNDS)).toBe('top-left');
    expect(nearestCorner({ left: 240, top: 100 }, SIZE, BOUNDS)).toBe('top-right');
    expect(nearestCorner({ left: 30, top: 520 }, SIZE, BOUNDS)).toBe('bottom-left');
    expect(nearestCorner({ left: 250, top: 600 }, SIZE, BOUNDS)).toBe('bottom-right');
    // Its centre decides, not its top-left corner: a window mostly on the right half goes right.
    expect(nearestCorner({ left: 150, top: 90 }, SIZE, BOUNDS)).toBe('top-right');
  });

  it('a press that barely moved is a tap (open / swap), anything more a drag', () => {
    expect(isTap(0, 0)).toBe(true);
    expect(isTap(3, 4)).toBe(true);
    expect(isTap(TAP_SLOP_PX, 0)).toBe(false);
    expect(isTap(-5, -5)).toBe(false);
  });
});

describe('the call clock and the session line', () => {
  it('reads like a phone call: m:ss, then h:mm:ss, never negative', () => {
    expect(formatCallClock(0)).toBe('0:00');
    expect(formatCallClock(65_400)).toBe('1:05');
    expect(formatCallClock(12 * 60_000 + 30_000)).toBe('12:30');
    expect(formatCallClock(3_723_000)).toBe('1:02:03');
    expect(formatCallClock(-5_000)).toBe('0:00');
  });

  it('the progress line is the booked session\'s elapsed share, clamped; no line for times it cannot read', () => {
    const starts = '2026-10-17T22:00:00.000Z';
    const ends = '2026-10-17T22:30:00.000Z';
    expect(sessionProgress(starts, ends, Date.parse('2026-10-17T21:55:00.000Z'))).toBe(0);
    expect(sessionProgress(starts, ends, Date.parse('2026-10-17T22:15:00.000Z'))).toBe(0.5);
    expect(sessionProgress(starts, ends, Date.parse('2026-10-17T22:40:00.000Z'))).toBe(1);
    expect(sessionProgress('nope', ends, 0)).toBeNull();
    expect(sessionProgress(ends, starts, 0)).toBeNull();
  });

  it('the hours under the card are the viewer\'s clock in their language', () => {
    const hours = formatHours('2026-10-17T22:00:00.000Z', '2026-10-17T22:30:00.000Z', 'pt-PT');
    expect(hours).toMatch(/^\d{2}:\d{2}–\d{2}:\d{2}$/);
    expect(formatHours('x', '2026-10-17T22:30:00.000Z', 'pt-PT')).toBe('');
    // An unknown locale still reads.
    expect(formatHours('2026-10-17T22:00:00.000Z', '2026-10-17T22:30:00.000Z', 'xx-not-a-locale-!!')).toMatch(/\d{2}:\d{2}–\d{2}:\d{2}/);
  });
});

describe('cameras, for the flip button', () => {
  const cam = (deviceId: string, label: string) => ({ deviceId, label });

  it('tells the side from the label, in the phone\'s language', () => {
    expect(cameraSide('Câmara frontal')).toBe('front');
    expect(cameraSide('Câmara traseira')).toBe('back');
    expect(cameraSide('Back Camera')).toBe('back');
    expect(cameraSide('caméra arrière')).toBe('back');
    expect(cameraSide('Cámara trasera')).toBe('back');
    expect(cameraSide('camera2 1, facing back')).toBe('back');
    expect(cameraSide('FaceTime HD Camera')).toBe('front');
    expect(cameraSide('Integrated Webcam')).toBe('unknown');
    expect(cameraSide('')).toBe('unknown');
  });

  it('mirrors the front camera and a laptop\'s, never the back one', () => {
    expect(mirrorsCamera('Câmara frontal')).toBe(true);
    expect(mirrorsCamera('Integrated Webcam')).toBe(true);
    expect(mirrorsCamera('Câmara traseira')).toBe(false);
  });

  it('flips to the other side\'s main lens rather than through every lens, and cycles when sides are unknown', () => {
    const phone = [cam('f', 'Câmara frontal'), cam('w', 'Câmara traseira ultra grande angular'), cam('d', 'Câmara traseira dupla'), cam('b', 'Câmara traseira')];
    expect(nextCamera(phone, 'f')?.deviceId).toBe('b');
    expect(nextCamera(phone, 'b')?.deviceId).toBe('f');
    expect(nextCamera(phone, 'w')?.deviceId).toBe('f');
    // Only extra lenses on the other side: the first of them, rather than none.
    expect(nextCamera([cam('f', 'Front Camera'), cam('u', 'Back Ultra Wide Camera')], 'f')?.deviceId).toBe('u');
    const desk = [cam('a', 'Webcam A'), cam('b', 'Webcam B')];
    expect(nextCamera(desk, 'a')?.deviceId).toBe('b');
    expect(nextCamera(desk, 'b')?.deviceId).toBe('a');
    expect(nextCamera(desk, undefined)?.deviceId).toBe('a');
    expect(nextCamera([cam('only', 'Câmara frontal')], 'only')).toBeNull();
  });
});
