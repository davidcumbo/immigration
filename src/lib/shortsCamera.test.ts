import { describe, it, expect } from 'vitest';
import {
  canDeliverRecording,
  cameraDurationOptions,
  pickRecorderMimeType,
  recordedFileName,
  recordingNeeds,
} from './shortsCamera';

const supports = (...types: string[]) => (type: string) => types.includes(type);
const probe = (avc: boolean, aac: boolean) => ({ avc: async () => avc, aac: async () => aac });

describe('cameraDurationOptions', () => {
  it('offers 15 s, 60 s and 3 min when the platform accepts three minutes', () => {
    expect(cameraDurationOptions(180)).toEqual([15, 60, 180]);
  });

  it('never offers a length the platform would refuse', () => {
    expect(cameraDurationOptions(90)).toEqual([15, 60]);
    expect(cameraDurationOptions(10)).toEqual([10]);
  });

  it('falls back to the shortest length for a missing limit', () => {
    expect(cameraDurationOptions(0)).toEqual([15]);
    expect(cameraDurationOptions(Number.NaN)).toEqual([15]);
  });
});

describe('pickRecorderMimeType', () => {
  it('prefers MP4 with H.264 and AAC, the delivery codecs', () => {
    expect(pickRecorderMimeType(supports('video/webm', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4')))
      .toBe('video/mp4;codecs=avc1.42E01E,mp4a.40.2');
  });

  it('falls back to WebM where MP4 cannot be recorded', () => {
    expect(pickRecorderMimeType(supports('video/webm;codecs=vp8,opus', 'video/webm'))).toBe('video/webm;codecs=vp8,opus');
  });

  it('reports no recorder rather than guessing', () => {
    expect(pickRecorderMimeType(null)).toBeNull();
    expect(pickRecorderMimeType(supports())).toBeNull();
    expect(pickRecorderMimeType(() => { throw new Error('bad codecs string'); })).toBeNull();
  });
});

describe('recordedFileName', () => {
  it('names the file after the container that was recorded', () => {
    expect(recordedFileName('video/mp4')).toBe('short-camera.mp4');
    expect(recordedFileName('video/webm')).toBe('short-camera.webm');
  });
});

describe('recordingNeeds / canDeliverRecording', () => {
  it('needs no encoder for an H.264/AAC recording', async () => {
    const mime = 'video/mp4;codecs=avc1.42E01E,mp4a.40.2';
    expect(recordingNeeds(mime, supports(mime))).toEqual({ avcEncoder: false, aacEncoder: false });
    expect(await canDeliverRecording(mime, probe(false, false), supports(mime))).toBe(true);
  });

  it('needs both encoders to turn a WebM into the delivery profile', async () => {
    const mime = 'video/webm;codecs=vp9,opus';
    expect(await canDeliverRecording(mime, probe(true, true), supports(mime))).toBe(true);
    expect(await canDeliverRecording(mime, probe(false, true), supports(mime))).toBe(false);
    expect(await canDeliverRecording(mime, probe(true, false), supports(mime))).toBe(false);
  });

  it('needs an AAC encoder when plain MP4 would carry Opus', async () => {
    const opus = supports('video/mp4', 'video/mp4;codecs=avc1', 'video/mp4;codecs=avc1,opus');
    expect(recordingNeeds('video/mp4', opus)).toEqual({ avcEncoder: false, aacEncoder: true });
    expect(await canDeliverRecording('video/mp4', probe(false, false), opus)).toBe(false);
    const safari = supports('video/mp4', 'video/mp4;codecs=avc1');
    expect(await canDeliverRecording('video/mp4', probe(false, false), safari)).toBe(true);
  });

  it('needs an H.264 encoder when plain MP4 cannot be H.264 (a browser without the codec)', () => {
    const vp9 = supports('video/mp4', 'video/mp4;codecs=vp9,opus');
    expect(recordingNeeds('video/mp4', vp9)).toEqual({ avcEncoder: true, aacEncoder: true });
  });

  it('answers no when the browser cannot be asked', async () => {
    const failing = { avc: async () => { throw new Error('probe failed'); }, aac: async () => true };
    expect(await canDeliverRecording('video/webm', failing, supports('video/webm'))).toBe(false);
  });
});
