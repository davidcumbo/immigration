// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CONTENT_QUALITY_SAVE_AFTER_MS, adoptAccountContentQuality, deviceContentQuality, onContentQualityPicked,
  parseAccountContentQuality, resetAccountContentQualityForTests, settleAccountContentQuality,
} from './accountContentQuality';
import { dataSaverChosen, hdrPresentationOff, setDataSaver, uploadHighQuality } from './dataUsage';

beforeEach(() => {
  localStorage.clear();
  resetAccountContentQualityForTests();
  delete document.documentElement.dataset.hdr;
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  setDataSaver(false);
  localStorage.clear();
  delete document.documentElement.dataset.hdr;
});

describe('the account value', () => {
  it('reads the three booleans and fills the ones that were left out', () => {
    expect(parseAccountContentQuality({ less_mobile_data: true })).toEqual({
      less_mobile_data: true, high_upload: false, hdr_off: false, auto_manage: true,
      app_sounds: true, shorts_sound: true, stories_sound: true, shorts_advance: false,
    });
    expect(parseAccountContentQuality({})).toEqual({
      less_mobile_data: false, high_upload: false, hdr_off: false, auto_manage: true,
      app_sounds: true, shorts_sound: true, stories_sound: true, shorts_advance: false,
    });
    expect(parseAccountContentQuality({ auto_manage: false, shorts_advance: true, app_sounds: false })).toEqual({
      less_mobile_data: false, high_upload: false, hdr_off: false, auto_manage: false,
      app_sounds: false, shorts_sound: true, stories_sound: true, shorts_advance: true,
    });
  });

  it('ignores anything else whole', () => {
    for (const bad of [null, undefined, 'x', [], { less_mobile_data: 'true' }, { less_mobile_data: 1 }, { other: true }, { shorts_advance: 'true' }, { app_sounds: '<script>' }]) {
      expect(parseAccountContentQuality(bad), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe('when a session starts', () => {
  it('adopts the account on this phone and does not ask to save it again', () => {
    setDataSaver(true);
    expect(settleAccountContentQuality({ less_mobile_data: false, high_upload: true, hdr_off: true })).toBeNull();
    expect(dataSaverChosen()).toBe(false);
    expect(uploadHighQuality()).toBe(true);
    expect(hdrPresentationOff()).toBe(true);
    expect(document.documentElement.dataset.hdr).toBe('off');
  });

  it('leaves a value it cannot read untouched', () => {
    setDataSaver(true);
    expect(settleAccountContentQuality({ html: '<b>' })).toBeNull();
    expect(dataSaverChosen()).toBe(true);
  });

  it('offers this phone choices when the account has never saved any', () => {
    expect(settleAccountContentQuality(null)).toBeNull();
    setDataSaver(true);
    resetAccountContentQualityForTests();
    expect(settleAccountContentQuality(null)).toEqual({
      less_mobile_data: true, high_upload: false, hdr_off: false, auto_manage: true,
      app_sounds: true, shorts_sound: true, stories_sound: true, shorts_advance: false,
    });
  });
});

describe('after a change', () => {
  it('saves once the member stops, and not again for the same choice', () => {
    settleAccountContentQuality(null);
    const save = vi.fn();
    const stop = onContentQualityPicked(save);
    setDataSaver(true);
    setDataSaver(true);
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(CONTENT_QUALITY_SAVE_AFTER_MS);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(deviceContentQuality());
    setDataSaver(false);
    setDataSaver(true);
    vi.advanceTimersByTime(CONTENT_QUALITY_SAVE_AFTER_MS);
    expect(save).toHaveBeenCalledTimes(1);
    stop();
  });

  it('does not save a choice that adopt just applied', () => {
    const save = vi.fn();
    const stop = onContentQualityPicked(save);
    adoptAccountContentQuality({
      less_mobile_data: true, high_upload: false, hdr_off: false, auto_manage: true,
      app_sounds: true, shorts_sound: true, stories_sound: true, shorts_advance: false,
    });
    vi.advanceTimersByTime(CONTENT_QUALITY_SAVE_AFTER_MS);
    expect(save).not.toHaveBeenCalled();
    stop();
  });
});
