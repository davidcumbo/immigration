/**
 * Cameras, as the call's flip button sees them. Browsers name devices in the phone's language
 * ("Câmara frontal", "Back Camera", "caméra arrière", "Cámara trasera") and give no facing mode
 * before a stream is open, so the label is read for a side: back cameras are not mirrored, and
 * the flip button goes from the front to the back and back again rather than through every lens.
 */

const BACK = /\b(back|rear|environment|traseira|traseir[ao]s?|arri[eè]re|trasera|posterior)\b/i;
const FRONT = /\b(front|user|frontal|facetime|avant|delantera)\b/i;

export type CameraSide = 'front' | 'back' | 'unknown';

export function cameraSide(label: string | undefined | null): CameraSide {
  if (!label) return 'unknown';
  if (BACK.test(label)) return 'back';
  if (FRONT.test(label)) return 'front';
  return 'unknown';
}

/** A front camera — or one whose side cannot be told, which on a laptop is the person's face — is shown as in a mirror. */
export function mirrorsCamera(label: string | undefined | null): boolean {
  return cameraSide(label) !== 'back';
}

/** A phone's extra lenses (ultra-wide, telephoto, the dual and triple virtual cameras): not the one a call wants. */
const EXTRA_LENS = /(ultra|wide|grande[- ]angular|grand[- ]angle|gran angular|tele|dual|dupla|double|doble|triple|tripla)/i;

/**
 * The camera the flip button switches to: on the other side when the sides can be told apart —
 * its main lens rather than an ultra-wide or a telephoto — otherwise the next one in the list.
 * Null with fewer than two cameras.
 */
export function nextCamera<T extends { deviceId: string; label: string }>(cameras: readonly T[], currentId: string | undefined): T | null {
  if (cameras.length < 2) return null;
  const index = cameras.findIndex((camera) => camera.deviceId === currentId);
  const current = index >= 0 ? cameras[index] : null;
  const side = cameraSide(current?.label);
  if (side !== 'unknown') {
    const others = cameras.filter((camera) => cameraSide(camera.label) === (side === 'front' ? 'back' : 'front'));
    const pick = others.find((camera) => !EXTRA_LENS.test(camera.label)) ?? others[0];
    if (pick) return pick;
  }
  return cameras[(index + 1) % cameras.length];
}
