import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MediaUploadError } from '../resumableUpload';
import type { OutboxMedia, OutboxRecord, StoryPublishDraft } from './outbox';
import {
  cancelPublish, configurePublishQueueForTests, enqueueStoryPublish, restorePublishJobs, retryPublish,
  type PublishDeps,
} from './engine';
import { getPublishJobs, onPublished, resetPublishJobs, subscribePublishJobs, type PublishJob } from './store';

const USER = 'user-a';
const picture = new File(['picture'], 'story.webp', { type: 'image/webp' });
const video = new File(['optimised'], 'story.mp4', { type: 'video/mp4' });
const poster = new Blob(['poster'], { type: 'image/webp' });
const poll = { p_question: 'Lisboa ou Porto?', p_options: ['Lisboa', 'Porto'], p_allow_multiple: false, p_expires_at: '2026-10-11T00:00:00.000Z' };

type VideoOptions = Parameters<PublishDeps['uploadStoryVideo']>[0];

function fakes(overrides: Partial<PublishDeps> = {}) {
  const records = new Map<string, OutboxRecord>();
  const media = new Map<string, OutboxMedia>();
  let n = 0;
  const deps: Partial<PublishDeps> = {
    outbox: {
      put: vi.fn(async (record: OutboxRecord) => { records.set(record.id, structuredClone(record)); return true; }),
      putMedia: vi.fn(async (id: string, value: OutboxMedia) => { media.set(id, value); return true; }),
      getMedia: vi.fn(async (id: string) => media.get(id) ?? null),
      list: vi.fn(async () => [...records.values()]),
      delete: vi.fn(async (id: string) => { records.delete(id); media.delete(id); }),
    },
    isOnline: () => true,
    waitForOnline: vi.fn(async () => undefined),
    waitForRetry: vi.fn(async () => undefined),
    now: () => 10_000_000,
    newId: () => `id-${++n}`,
    exclusive: async (_id, work) => { await work(); },
    capturePosterFrame: vi.fn(async () => null),
    uploadStoryVideo: vi.fn(async (options: VideoOptions) => {
      options.onSession?.({ uploadId: 'story-upload-1', storyId: 'story-1', resumed: false });
      options.onProgress?.({ phase: 'finalizing', progress: 1, partsCompleted: 1, partsTotal: 1 });
      return { storyId: 'story-1', uploadId: 'story-upload-1' };
    }),
    uploadStoryPoster: vi.fn(async () => undefined),
    publishStoryVideo: vi.fn(async () => undefined),
    abortStoryUpload: vi.fn(async () => undefined),
    captureStoryPosition: vi.fn(async () => ({ latitude: -8.83, longitude: 13.24 })),
    uploadStoryImage: vi.fn(async () => 'https://media.example/stories/a.webp'),
    insertStory: vi.fn(async () => undefined),
    createStoryPoll: vi.fn(async () => undefined),
    ...overrides,
  };
  return { deps: deps as PublishDeps, records, media };
}

function settled(id: string): Promise<PublishJob> {
  return new Promise((resolve) => {
    const check = () => {
      const job = getPublishJobs().find((item) => item.id === id);
      if (job && (job.status === 'succeeded' || job.status === 'failed')) {
        unsubscribe();
        resolve(job);
      }
    };
    const unsubscribe = subscribePublishJobs(check);
    check();
  });
}

beforeEach(() => resetPublishJobs());
afterEach(() => {
  resetPublishJobs();
  configurePublishQueueForTests(null);
});

describe('publishing a picture story in the background', () => {
  it('sends the picture, creates the row with its own id and the map pin, and says so', async () => {
    const { deps, records } = fakes();
    configurePublishQueueForTests(deps);
    const published = vi.fn();
    const off = onPublished(published);

    const id = enqueueStoryPublish({ userId: USER, type: 'image', description: 'Luanda à noite', main: picture });
    const job = await settled(id);
    off();

    expect(job.status).toBe('succeeded');
    expect(job.kind).toBe('story');
    expect(deps.uploadStoryImage).toHaveBeenCalledWith(picture);
    const row = vi.mocked(deps.insertStory).mock.calls[0][0];
    expect(row).toMatchObject({
      userId: USER, mediaUrl: 'https://media.example/stories/a.webp', description: 'Luanda à noite',
      mediaType: 'image', position: { latitude: -8.83, longitude: 13.24 },
    });
    expect(job.result).toEqual(expect.objectContaining({
      id: row.id,
      status: 'published',
      mediaUrl: expect.any(String),
    }));
    expect(deps.createStoryPoll).not.toHaveBeenCalled();
    expect(published).toHaveBeenCalledWith(expect.objectContaining({ kind: 'story' }));
    await vi.waitFor(() => expect(records.size).toBe(0));
  });

  it('never posts it twice: a row that went in before its answer was lost counts as done', async () => {
    let calls = 0;
    const { deps } = fakes({
      insertStory: vi.fn(async () => {
        calls++;
        if (calls === 1) throw { message: 'TypeError: Failed to fetch', code: '' };
        throw { message: 'duplicate key value violates unique constraint', code: '23505' };
      }),
    });
    configurePublishQueueForTests(deps);

    const job = await settled(enqueueStoryPublish({ userId: USER, type: 'image', description: '', main: picture }));

    expect(job.status).toBe('succeeded');
    expect(deps.insertStory).toHaveBeenCalledTimes(2);
    const ids = vi.mocked(deps.insertStory).mock.calls.map(([row]) => row.id);
    expect(ids[0]).toBe(ids[1]);
    // The picture went up once: its URL was remembered.
    expect(deps.uploadStoryImage).toHaveBeenCalledTimes(1);
  });

  it('a poll: the row as a poll, then the poll itself — also never twice', async () => {
    let pollCalls = 0;
    const { deps } = fakes({
      createStoryPoll: vi.fn(async () => {
        pollCalls++;
        if (pollCalls === 1) throw new TypeError('Failed to fetch');
        throw { message: 'This post already has a poll', code: '23505' };
      }),
    });
    configurePublishQueueForTests(deps);

    const job = await settled(enqueueStoryPublish({ userId: USER, type: 'poll', description: 'Lisboa ou Porto?', main: picture, poll }));

    expect(job.status).toBe('succeeded');
    const row = vi.mocked(deps.insertStory).mock.calls[0][0];
    expect(row.mediaType).toBe('poll');
    expect(deps.createStoryPoll).toHaveBeenCalledWith(row.id, poll);
    expect(deps.createStoryPoll).toHaveBeenCalledTimes(2);
  });

  it('asks for the position once and posts without a pin when it is refused', async () => {
    let inserts = 0;
    const { deps } = fakes({
      captureStoryPosition: vi.fn(async () => null),
      insertStory: vi.fn(async () => {
        inserts++;
        if (inserts === 1) throw new TypeError('Failed to fetch');
      }),
    });
    configurePublishQueueForTests(deps);

    const job = await settled(enqueueStoryPublish({ userId: USER, type: 'image', description: '', main: picture }));

    expect(job.status).toBe('succeeded');
    expect(deps.captureStoryPosition).toHaveBeenCalledTimes(1);
    expect(vi.mocked(deps.insertStory).mock.calls[1][0].position).toBeNull();
  });

  it('a refused picture is reported in the story wording, and can be tried again', async () => {
    let uploads = 0;
    const { deps } = fakes({
      uploadStoryImage: vi.fn(async () => {
        uploads++;
        if (uploads === 1) throw new Error('File content does not match its type.');
        return 'https://media.example/stories/b.webp';
      }),
    });
    configurePublishQueueForTests(deps);

    const id = enqueueStoryPublish({ userId: USER, type: 'image', description: '', main: picture });
    const failed = await settled(id);
    expect(failed.status).toBe('failed');
    // Magic-byte / type failures keep their wording so the creator can act on them.
    expect(failed.error).toMatch(/match its type/i);
    expect(failed.errorKey).toBeNull();
    expect(failed.canRetry).toBe(true);

    retryPublish(id);
    const done = await settled(id);
    expect(done.status).toBe('succeeded');
  });
});

describe('publishing a video story in the background', () => {
  const prepared = () => vi.fn(async ({ onProgress }: { onProgress: (f: number) => void }) => {
    onProgress(1);
    return { main: video, poster };
  });

  it('optimises (the editor\'s step), uploads, sends the poster and publishes with the pin', async () => {
    const { deps } = fakes();
    configurePublishQueueForTests(deps);
    const prepare = prepared();

    const job = await settled(enqueueStoryPublish({ userId: USER, type: 'video', description: 'Na praia', prepare }));

    expect(job.status).toBe('succeeded');
    expect(job.result).toEqual(expect.objectContaining({
      id: 'story-1',
      status: 'published',
      mediaType: 'video',
      description: 'Na praia',
    }));
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(vi.mocked(deps.uploadStoryVideo).mock.calls[0][0].file).toBe(video);
    expect(deps.uploadStoryPoster).toHaveBeenCalledWith('story-1', poster);
    expect(deps.publishStoryVideo).toHaveBeenCalledWith({
      storyId: 'story-1', description: 'Na praia', latitude: -8.83, longitude: 13.24,
    });
  });

  it('resumes the same upload session after a dropped connection', async () => {
    let calls = 0;
    const { deps } = fakes();
    const ok = deps.uploadStoryVideo;
    deps.uploadStoryVideo = vi.fn(async (options: VideoOptions) => {
      calls++;
      if (calls === 1) throw new MediaUploadError('Falha de rede ao enviar o vídeo.', undefined, true);
      return ok(options);
    });
    configurePublishQueueForTests(deps);

    const job = await settled(enqueueStoryPublish({ userId: USER, type: 'video', description: '', prepare: prepared() }));

    expect(job.status).toBe('succeeded');
    const keys = vi.mocked(deps.uploadStoryVideo).mock.calls.map(([options]) => options.idempotencyKey);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('a refused publish says why; trying again does not re-send the poster', async () => {
    let publishes = 0;
    const { deps } = fakes({
      publishStoryVideo: vi.fn(async () => {
        publishes++;
        if (publishes === 1) throw new MediaUploadError('O vídeo ainda não está pronto.', undefined, false, 409);
      }),
    });
    configurePublishQueueForTests(deps);

    const id = enqueueStoryPublish({ userId: USER, type: 'video', description: '', prepare: prepared() });
    const failed = await settled(id);
    expect(failed.status).toBe('failed');
    expect(failed.error).toBe('O vídeo ainda não está pronto.');

    retryPublish(id);
    const done = await settled(id);
    expect(done.status).toBe('succeeded');
    expect(deps.uploadStoryPoster).toHaveBeenCalledTimes(1);
  });

  it('cancelling releases the server\'s upload session', async () => {
    const { deps } = fakes();
    let started!: () => void;
    const uploading = new Promise<void>((resolve) => { started = resolve; });
    deps.uploadStoryVideo = vi.fn((options: VideoOptions) => new Promise<never>((_, reject) => {
      options.onSession?.({ uploadId: 'story-upload-1', storyId: 'story-1', resumed: false });
      started();
      options.signal?.addEventListener('abort', () => reject(new MediaUploadError('Envio cancelado.')));
    }));
    configurePublishQueueForTests(deps);

    const id = enqueueStoryPublish({ userId: USER, type: 'video', description: '', prepare: prepared() });
    await uploading;
    cancelPublish(id);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(getPublishJobs()).toHaveLength(0);
    expect(deps.abortStoryUpload).toHaveBeenCalledWith('story-upload-1');
    expect(deps.publishStoryVideo).not.toHaveBeenCalled();
  });
});

describe('a story in the outbox, after the app was closed', () => {
  it('carries on from the first step not done — here, only the row is missing', async () => {
    const { deps, records, media } = fakes();
    const story: StoryPublishDraft = {
      type: 'image', description: 'Já enviada', filename: 'story.webp', positionAsked: true, position: null,
      rowId: 'row-1', mediaUrl: 'https://media.example/stories/c.webp', inserted: false, poll: null, pollDone: false,
      posterUploaded: false,
    };
    records.set('s1', {
      id: 's1', userId: USER, createdAt: 10_000_000 - 60_000, kind: 'story', idempotencyKey: 'key-s1', resourceId: null,
      uploadId: null, completeSent: false, hasMedia: true, failure: null, failureKey: null, short: null, story,
    });
    media.set('s1', { main: new Blob(['picture'], { type: 'image/webp' }), poster: null });
    configurePublishQueueForTests(deps);

    await restorePublishJobs(USER);
    const job = await settled('s1');

    expect(job.status).toBe('succeeded');
    expect(deps.uploadStoryImage).not.toHaveBeenCalled();
    expect(deps.captureStoryPosition).not.toHaveBeenCalled();
    expect(deps.insertStory).toHaveBeenCalledWith(expect.objectContaining({ id: 'row-1', mediaUrl: 'https://media.example/stories/c.webp' }));
  });
});
