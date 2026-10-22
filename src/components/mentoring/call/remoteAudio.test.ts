import { describe, expect, it, vi } from 'vitest';
import { RemoteAudio, type AudioSink, type TrackBag } from './remoteAudio';

const track = (id: string) => ({ id }) as unknown as MediaStreamTrack;

function fakes(play: () => Promise<void> = async () => undefined) {
  const tracks: MediaStreamTrack[] = [];
  const stream: TrackBag & MediaProvider = {
    addTrack: (t: MediaStreamTrack) => { tracks.push(t); },
    removeTrack: (t: MediaStreamTrack) => { tracks.splice(tracks.indexOf(t), 1); },
  } as unknown as TrackBag & MediaProvider;
  const sink: AudioSink = { autoplay: false, srcObject: null, play: vi.fn(play), pause: vi.fn(), setSinkId: vi.fn(async () => undefined) };
  return { tracks, stream, sink };
}

describe('the other party\'s sound', () => {
  it('plays every remote track in one stream on one element, autoplaying', () => {
    const { tracks, stream, sink } = fakes();
    const audio = new RemoteAudio(sink, stream, () => undefined);
    expect(sink.autoplay).toBe(true);
    expect(sink.srcObject).toBe(stream);
    audio.add('audio-p1', track('mic'));
    audio.add('screen-p1', track('tab'));
    expect(tracks.map((t) => t.id)).toEqual(['mic', 'tab']);
    expect(sink.play).toHaveBeenCalled();
  });

  it('keeps a track two peer ids share during a reconnection until the last of them lets go', () => {
    const { tracks, stream, sink } = fakes();
    const audio = new RemoteAudio(sink, stream, () => undefined);
    const mic = track('mic');
    audio.add('audio-old', mic);
    audio.add('audio-new', mic);
    expect(tracks).toHaveLength(1);
    audio.remove('audio-old');
    expect(tracks).toHaveLength(1);
    audio.remove('audio-new');
    expect(tracks).toHaveLength(0);
  });

  it('a logical id owns one track: a new one replaces the old', () => {
    const { tracks, stream, sink } = fakes();
    const audio = new RemoteAudio(sink, stream, () => undefined);
    audio.add('audio-p1', track('one'));
    audio.add('audio-p1', track('two'));
    expect(tracks.map((t) => t.id)).toEqual(['two']);
  });

  it('sync leaves exactly what is wanted', () => {
    const { tracks, stream, sink } = fakes();
    const audio = new RemoteAudio(sink, stream, () => undefined);
    const a = track('a');
    audio.sync(new Map([['audio-p1', a], ['screen-p1', track('s')]]));
    audio.sync(new Map([['audio-p1', a]]));
    expect(tracks.map((t) => t.id)).toEqual(['a']);
    audio.sync(new Map());
    expect(tracks).toHaveLength(0);
  });

  it('a browser that refuses sound without a gesture is reported, so the screen can offer "tap to hear"; an AbortError is not', async () => {
    const blocked = vi.fn();
    const refused = fakes(async () => { throw Object.assign(new Error('no'), { name: 'NotAllowedError' }); });
    await new RemoteAudio(refused.sink, refused.stream, blocked).play();
    expect(blocked).toHaveBeenCalledTimes(1);
    const aborted = fakes(async () => { throw Object.assign(new Error('later'), { name: 'AbortError' }); });
    await new RemoteAudio(aborted.sink, aborted.stream, blocked).play();
    expect(blocked).toHaveBeenCalledTimes(1);
  });

  it('sends the sound to the chosen speaker where the browser can, and is silent where it cannot', () => {
    const { stream, sink } = fakes();
    new RemoteAudio(sink, stream, () => undefined).setOutput('speaker-2');
    expect(sink.setSinkId).toHaveBeenCalledWith('speaker-2');
    const plain = fakes();
    delete plain.sink.setSinkId;
    expect(() => new RemoteAudio(plain.sink, plain.stream, () => undefined).setOutput('x')).not.toThrow();
  });

  it('destroy stops and empties everything, and nothing plays after it', async () => {
    const { tracks, stream, sink } = fakes();
    const audio = new RemoteAudio(sink, stream, () => undefined);
    audio.add('audio-p1', track('mic'));
    audio.destroy();
    expect(tracks).toHaveLength(0);
    expect(sink.pause).toHaveBeenCalled();
    expect(sink.srcObject).toBeNull();
    const calls = (sink.play as ReturnType<typeof vi.fn>).mock.calls.length;
    audio.add('audio-p2', track('late'));
    await audio.play();
    expect(tracks).toHaveLength(0);
    expect((sink.play as ReturnType<typeof vi.fn>).mock.calls.length).toBe(calls);
  });
});
