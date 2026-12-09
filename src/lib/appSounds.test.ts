// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { alertArrived, playAppAlert, resetAppSoundsForTests } from './appSounds';
import { setAppSounds } from './playbackPrefs';

const quiet = { unreadMessages: false, unreadNotifications: false, pendingCompliance: false };

afterEach(() => {
  localStorage.clear();
  resetAppSoundsForTests();
  vi.unstubAllGlobals();
});

describe('an alert that arrives while the app is open', () => {
  it('stays quiet for the first reading and for an alert that was already there', () => {
    expect(alertArrived(null, { ...quiet, unreadNotifications: true })).toBe(false);
    expect(alertArrived({ ...quiet, unreadMessages: true }, { ...quiet, unreadMessages: true })).toBe(false);
  });

  it('sounds when a message, a notification or a demand appears', () => {
    expect(alertArrived(quiet, { ...quiet, unreadMessages: true })).toBe(true);
    expect(alertArrived(quiet, { ...quiet, unreadNotifications: true })).toBe(true);
    expect(alertArrived(quiet, { ...quiet, pendingCompliance: true })).toBe(true);
    expect(alertArrived({ ...quiet, unreadNotifications: true }, quiet)).toBe(false);
  });
});

describe('the tone', () => {
  it('does not open audio when sounds are off', () => {
    setAppSounds(false);
    const AudioContext = vi.fn();
    vi.stubGlobal('AudioContext', AudioContext);
    playAppAlert();
    expect(AudioContext).not.toHaveBeenCalled();
  });

  it('plays a short tone the file owns, and stays quiet when the browser has no audio', () => {
    const start = vi.fn();
    const stop = vi.fn();
    const connect = vi.fn();
    const osc = { type: '', frequency: { setValueAtTime: vi.fn() }, connect, start, stop };
    const gain = { gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect };
    // Vitest 4: `new AudioContext()` needs a real constructable (vi.fn(() => ctx) is not).
    class FakeAudioContext {
      state = 'running';
      currentTime = 1;
      resume = vi.fn();
      destination = {};
      createOscillator = () => osc;
      createGain = () => gain;
    }
    vi.stubGlobal('AudioContext', FakeAudioContext);
    playAppAlert();
    expect(start).toHaveBeenCalledWith(1);
    expect(stop).toHaveBeenCalledWith(1.18);
    expect(osc.frequency.setValueAtTime).toHaveBeenCalledWith(880, 1);
    resetAppSoundsForTests();
    vi.stubGlobal('AudioContext', undefined);
    vi.stubGlobal('webkitAudioContext', undefined);
    expect(() => playAppAlert()).not.toThrow();
  });
});
