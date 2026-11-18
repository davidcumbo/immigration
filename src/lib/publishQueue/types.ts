/**
 * Background publishing — what the engine hands a job's driver, and everything it calls out
 * to (swappable, so the tests run without a network, a clock or storage).
 */

import type { abortUpload, startUpload, uploadPoster } from '../shortsUpload';
import type { publishShort } from '../shortsClient';
import type {
  abortStoryUpload, publishUploadedStoryVideo, uploadStoryPoster, uploadStoryVideo,
} from '../storyVideoUpload';
import type { OutboxMedia, OutboxRecord, StoryPollParams } from './outbox';
import type { PublishStatus } from './store';

export interface PublishDeps {
  outbox: {
    put: (record: OutboxRecord) => Promise<boolean>;
    putMedia: (id: string, media: OutboxMedia) => Promise<boolean>;
    getMedia: (id: string) => Promise<OutboxMedia | null>;
    list: () => Promise<OutboxRecord[]>;
    delete: (id: string) => Promise<void>;
  };
  isOnline: () => boolean;
  /** Resolves when the device is online (at once if it already is) or the job is cancelled. */
  waitForOnline: (signal: AbortSignal) => Promise<void>;
  /** Resolves after `ms` — or sooner, when the network returns or the app is shown again. */
  waitForRetry: (ms: number, signal: AbortSignal) => Promise<void>;
  now: () => number;
  newId: () => string;
  /**
   * Runs `work` only if no other tab of this app is running the same job; otherwise calls
   * `elsewhere`. With the app open in two tabs both would otherwise resume the same outbox
   * record and publish the same thing twice.
   */
  exclusive: (id: string, work: () => Promise<void>, elsewhere: () => void) => Promise<void>;
  capturePosterFrame: (file: File) => Promise<Blob | null>;

  // Shorts
  startUpload: typeof startUpload;
  uploadPoster: typeof uploadPoster;
  publishShort: typeof publishShort;
  abortUpload: typeof abortUpload;

  // Stories
  uploadStoryVideo: typeof uploadStoryVideo;
  uploadStoryPoster: typeof uploadStoryPoster;
  publishStoryVideo: typeof publishUploadedStoryVideo;
  abortStoryUpload: typeof abortStoryUpload;
  captureStoryPosition: () => Promise<{ latitude: number; longitude: number } | null>;
  /** Sends a story picture to R2 (compressed on the way, as every upload is) and returns its URL. */
  uploadStoryImage: (file: File) => Promise<string>;
  insertStory: (row: {
    id: string;
    userId: string;
    mediaUrl: string;
    description: string;
    mediaType: 'image' | 'poll';
    position: { latitude: number; longitude: number } | null;
  }) => Promise<void>;
  createStoryPoll: (storyId: string, params: StoryPollParams) => Promise<void>;
}

/** One job, as its driver sees it while it runs. */
export interface JobContext {
  id: string;
  record: OutboxRecord;
  /** The optimised video, or the picture. */
  main: File;
  poster: Blob | null;
  signal: AbortSignal;
  deps: PublishDeps;
  setStatus: (status: PublishStatus, progress?: number) => void;
  setProgress: (progress: number) => void;
  /** Writes the record (not the media) to the outbox. */
  persist: () => void;
  /**
   * Runs `step` until it succeeds: before each attempt it waits for the network, and while it
   * fails for a reason worth repeating it backs off and tries again — at most `attempts`
   * times. Anything else is thrown at once.
   */
  retry: <T>(step: () => Promise<T>, options?: { attempts?: number; status?: PublishStatus }) => Promise<T>;
}

/** What a finished job produced: the Short or story, and whether it is live or in review. */
export interface JobResult {
  id: string;
  status: string;
  /** Durable R2 URL for the stories strip thumbnail. Picture jobs always set this. */
  mediaUrl?: string | null;
  description?: string | null;
  mediaType?: string | null;
}
