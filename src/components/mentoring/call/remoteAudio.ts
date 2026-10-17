/**
 * The other party's sound: every remote audio track in ONE MediaStream on ONE <audio> element,
 * as the RealtimeKit UI kit plays it (its lib/audio.ts — this is the same bookkeeping without the
 * kit). The element is never attached to the page; an <audio> plays without that.
 *
 * Tracks are added under a logical id — `audio-<peer>` for a microphone, `screen-<peer>` for a
 * shared tab's sound. During a reconnection the old and the new peer id of one person can own the
 * SAME track for a moment, so a track leaves the stream only when its last owner is gone.
 *
 * A browser that refuses to start sound without a gesture (NotAllowedError) is reported through
 * `onBlocked`; the call screen then shows "Tap to hear", whose tap calls `play()` again.
 */

/** What this class needs of an <audio> element (a fake one in the tests). */
export interface AudioSink {
  autoplay: boolean;
  srcObject: MediaProvider | null;
  play(): Promise<void> | undefined;
  pause(): void;
  setSinkId?: (deviceId: string) => Promise<void>;
}

/** What it needs of a MediaStream. */
export interface TrackBag {
  addTrack(track: MediaStreamTrack): void;
  removeTrack(track: MediaStreamTrack): void;
}

export class RemoteAudio {
  private readonly trackByAudioId = new Map<string, string>();
  private readonly owners = new Map<string, { track: MediaStreamTrack; audioIds: Set<string> }>();
  private destroyed = false;

  constructor(
    private readonly sink: AudioSink,
    private readonly stream: TrackBag & MediaProvider,
    private readonly onBlocked: () => void,
  ) {
    this.sink.autoplay = true;
    this.sink.srcObject = this.stream;
  }

  add(audioId: string, track: MediaStreamTrack): void {
    if (this.destroyed) return;
    const current = this.trackByAudioId.get(audioId);
    if (current === track.id) {
      void this.play();
      return;
    }
    // A logical id owns one track: its previous one is released first.
    if (current) this.remove(audioId);
    this.trackByAudioId.set(audioId, track.id);
    const owned = this.owners.get(track.id);
    if (owned) {
      owned.audioIds.add(audioId);
    } else {
      this.owners.set(track.id, { track, audioIds: new Set([audioId]) });
      this.stream.addTrack(track);
    }
    void this.play();
  }

  remove(audioId: string): void {
    const trackId = this.trackByAudioId.get(audioId);
    if (!trackId) return;
    this.trackByAudioId.delete(audioId);
    const owned = this.owners.get(trackId);
    if (!owned) return;
    owned.audioIds.delete(audioId);
    if (owned.audioIds.size > 0) return;
    this.stream.removeTrack(owned.track);
    this.owners.delete(trackId);
  }

  /** Makes the stream hold exactly `wanted` (logical id → track): what is gone leaves, what is new joins. */
  sync(wanted: ReadonlyMap<string, MediaStreamTrack>): void {
    for (const audioId of [...this.trackByAudioId.keys()]) if (!wanted.has(audioId)) this.remove(audioId);
    for (const [audioId, track] of wanted) this.add(audioId, track);
  }

  async play(): Promise<void> {
    if (this.destroyed) return;
    this.sink.srcObject = this.stream;
    try {
      await this.sink.play();
    } catch (error) {
      if ((error as { name?: unknown } | null)?.name === 'NotAllowedError') this.onBlocked();
      // AbortError: a newer play() or a pause took over — nothing to report.
    }
  }

  /** The speaker chosen in the call's devices sheet; a browser without output selection keeps its default. */
  setOutput(deviceId: string): void {
    if (this.destroyed || typeof this.sink.setSinkId !== 'function') return;
    void this.sink.setSinkId(deviceId).catch(() => undefined);
  }

  destroy(): void {
    this.destroyed = true;
    for (const { track } of this.owners.values()) this.stream.removeTrack(track);
    this.owners.clear();
    this.trackByAudioId.clear();
    this.sink.pause();
    this.sink.srcObject = null;
  }
}
