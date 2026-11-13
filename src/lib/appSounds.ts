/**
 * The short tone for an in-app alert. It plays only when Settings › sound effects
 * is on, and only from values this file owns — never from a message or a name.
 * A browser that refuses audio stays silent; the alert itself still appears.
 */
import { appSoundsOn } from './playbackPrefs';

export interface AlertFlags {
  unreadMessages: boolean;
  unreadNotifications: boolean;
  pendingCompliance: boolean;
}

/** True when an alert appeared after one we had already seen. The first reading is never an arrival. */
export function alertArrived(previous: AlertFlags | null, next: AlertFlags): boolean {
  if (!previous) return false;
  return (!previous.unreadMessages && next.unreadMessages)
    || (!previous.unreadNotifications && next.unreadNotifications)
    || (!previous.pendingCompliance && next.pendingCompliance);
}

type ToneContext = {
  state: string;
  currentTime: number;
  resume: () => Promise<void>;
  createOscillator: () => OscillatorNode;
  createGain: () => GainNode;
  destination: AudioNode;
};

let shared: ToneContext | null = null;

function toneContext(): ToneContext | null {
  if (shared) return shared;
  const Ctx = typeof window !== 'undefined'
    ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
    : undefined;
  if (!Ctx) return null;
  try {
    shared = new Ctx() as unknown as ToneContext;
    return shared;
  } catch {
    return null;
  }
}

/** A quiet two-note tone. No-op when the member turned sounds off, or the browser has no audio. */
export function playAppAlert(): void {
  if (!appSoundsOn()) return;
  const ctx = toneContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') void ctx.resume();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.setValueAtTime(1174, now + 0.05);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.04, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.18);
  } catch {
    /* the alert still shows */
  }
}

export function resetAppSoundsForTests(): void {
  shared = null;
}
