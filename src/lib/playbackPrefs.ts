/**
 * Settings › Sons e ecrã. The phone remembers the switches so they apply before the
 * profile arrives. The account (profiles.content_quality) is what another phone receives.
 *
 * A switch that starts on is off only when this phone stored the exact word "false".
 * Automatic advance starts off, and only the exact word "true" turns it on.
 * Anything else, including a missing key, is the default. A storage that refuses is ignored.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

const SOUNDS_KEY = 'himmih-app-sounds';
const SHORTS_SOUND_KEY = 'himmih-shorts-sound';
const STORIES_SOUND_KEY = 'himmih-stories-sound';
const ADVANCE_KEY = 'himmih-shorts-advance';

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function stored(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeDefaultOn(key: string, on: boolean): void {
  try {
    if (on === true) localStorage.removeItem(key);
    else localStorage.setItem(key, 'false');
  } catch {
    /* no storage: this page still follows the choice */
  }
  notify();
}

function writeExactTrue(key: string, on: boolean): void {
  try {
    if (on === true) localStorage.setItem(key, 'true');
    else localStorage.removeItem(key);
  } catch {
    /* no storage: this page still follows the choice */
  }
  notify();
}

/** In-app sounds and alerts. On unless the exact word "false" is stored. */
export function appSoundsOn(): boolean {
  return stored(SOUNDS_KEY) !== 'false';
}

export function setAppSounds(on: boolean): void {
  writeDefaultOn(SOUNDS_KEY, on);
}

/** A Short opens with sound. On unless the exact word "false" is stored. */
export function shortsStartWithSound(): boolean {
  return stored(SHORTS_SOUND_KEY) !== 'false';
}

export function setShortsStartWithSound(on: boolean): void {
  writeDefaultOn(SHORTS_SOUND_KEY, on);
}

/** A story opens with sound. On unless the exact word "false" is stored. */
export function storiesStartWithSound(): boolean {
  return stored(STORIES_SOUND_KEY) !== 'false';
}

export function setStoriesStartWithSound(on: boolean): void {
  writeDefaultOn(STORIES_SOUND_KEY, on);
}

/** The next Short arrives on its own. Off unless the exact word "true" is stored. */
export function shortsAutoAdvance(): boolean {
  return stored(ADVANCE_KEY) === 'true';
}

export function setShortsAutoAdvance(on: boolean): void {
  writeExactTrue(ADVANCE_KEY, on);
}

export function subscribePlayback(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * Mute for a player that opens from a "start with sound" switch.
 * A tap on the speaker is for this visit. Changing the switch later still applies
 * until that tap.
 */
export function usePlaybackMuted(startsWithSound: () => boolean): [
  boolean,
  (next: boolean | ((value: boolean) => boolean)) => void,
] {
  const [muted, setMuted] = useState(() => startsWithSound() !== true);
  const touched = useRef(false);
  useEffect(() => subscribePlayback(() => {
    if (!touched.current) setMuted(startsWithSound() !== true);
  }), [startsWithSound]);
  const set = useCallback((next: boolean | ((value: boolean) => boolean)) => {
    touched.current = true;
    setMuted(next);
  }, []);
  return [muted, set];
}
