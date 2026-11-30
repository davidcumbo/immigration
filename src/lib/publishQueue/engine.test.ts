import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShortUploadError } from '../shortsUpload';
import type { OutboxMedia, OutboxRecord } from './outbox';
import {
  cancelPublish, configurePublishQueueForTests, dismissPublish, enqueueShortPublish,
  isRetryable, restorePublishJobs, retryPublish, type PublishDeps,
} from './engine';
import {
  getPublishJobs, onPublished, resetPublishJobs, subscribePublishJobs, type PublishJob,
} from './store';

const USER = 'user-a';
const draft = {
  pageId: 'page-1', pageName: 'Viagens Kubiiko', caption: 'Olá', category: null,
  visibility: 'public' as const, hashtags: ['angola', 'portugal'], routePhrase: 'de Angola para Portugal',
};
const source = new File(['source-bytes'], 'clip.mp4', { type: 'video/mp4' });
const optimised = new File(['optimised'], 'short.mp4', { type: 'video/mp4' });

type StartOptions = Parameters<PublishDeps['startUpload']>[0];

function fakes(overrides: Partial<PublishDeps> = {}) {
  const records = new Map<string, OutboxRecord>();
  const media = new Map<string, OutboxMedia>();
  let n = 0;
  const deps: PublishDeps = {
    startUpload: vi.fn(async (options: StartOptions) => {
      options.onSession?.({ uploadId: 'upload-1', shortId: 'short-1', resumed: false });
      options.onProgress?.({ phase: 'uploading', progress: 0.5, partsCompleted: 1, partsTotal: 2 });
      options.onProgress?.({ phase: 'finalizing', progress: 1, partsCompleted: 2, partsTotal: 2 });
      return { shortId: 'short-1', uploadId: 'upload-1', media: { duration_seconds: 5, width: 720, height: 1280, frame_rate: 30 } };
    }),
    uploadPoster: vi.fn(async () => true),
    capturePosterFrame: vi.fn(async () => new Blob(['poster'], { type: 'image/webp' })),
    publishShort: vi.fn(async () => ({ status: 'published', moderation_status: 'approved' })),
    abortUpload: vi.fn(async () => undefined),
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
    uploadStoryVideo: vi.fn(async (options) => {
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
  return { deps, records, media };
}

/** Resolves when the job reaches a final state. */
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

const prepareTo = (file: File) => vi.fn(async ({ onProgress }: { onProgress: (f: number) => void }) => {
  onProgress(0.5);
  onProgress(1);
  return file;
});

beforeEach(() => {
  resetPublishJobs();
});
afterEach(() => {
  resetPublishJobs();
  configurePublishQueueForTests(null);
});

describe('publishing a Short in the background', () => {
  it('optimises, uploads the OPTIMISED file, publishes and clears the outbox', async () => {
    const { deps, records } = fakes();
    configurePublishQueueForTests(deps);
    const published = vi.fn();
    const off = onPublished(published);
    const prepare = prepareTo(optimised);

    const id = enqueueShortPublish({ userId: USER, source, prepare, draft });
    const job = await settled(id);
    off();

    expect(job.status).toBe('succeeded');
    expect(job.result).toEqual({ id: 'short-1', status: 'published' });
    expect(prepare).toHaveBeenCalledTimes(1);
    const upload = vi.mocked(deps.startUpload).mock.calls[0][0];
    expect(upload.file).toBe(optimised);
    expect(upload.file).not.toBe(source);
    expect(upload.businessPageId).toBe('page-1');
    expect(deps.uploadPoster).toHaveBeenCalledWith('short-1', expect.any(Blob));
    expect(deps.publishShort).toHaveBeenCalledWith(expect.objectContaining({
      shortId: 'short-1', caption: 'Olá', visibility: 'public', hashtags: ['angola', 'portugal'],
      routePhrase: 'de Angola para Portugal',
    }));
    expect(published).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(records.size).toBe(0));
  });

  it('resumes the SAME server session after a dropped connection', async () => {
    const { deps } = fakes();
    const ok = deps.startUpload;
    let calls = 0;
    deps.startUpload = vi.fn(async (options: StartOptions) => {
      calls++;
      if (calls === 1) {
        options.onSession?.({ uploadId: 'upload-1', shortId: 'short-1', resumed: false });
        throw new ShortUploadError('Falha de rede ao enviar o vídeo.', undefined, true);
      }
      return ok(options);
    });
    configurePublishQueueForTests(deps);

    const job = await settled(enqueueShortPublish({ userId: USER, source, prepare: prepareTo(optimised), draft }));

    expect(job.status).toBe('succeeded');
    const keys = vi.mocked(deps.startUpload).mock.calls.map(([options]) => options.idempotencyKey);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
    expect(deps.waitForRetry).toHaveBeenCalledTimes(1);
  });

  it('waits for the network instead of failing while offline', async () => {
    let online = false;
    const statuses: string[] = [];
    const { deps } = fakes({
      isOnline: () => online,
      waitForOnline: vi.fn(async () => { online = true; }),
    });
    configurePublishQueueForTests(deps);
    const off = subscribePublishJobs(() => {
      const status = getPublishJobs()[0]?.status;
      if (status && statuses[statuses.length - 1] !== status) statuses.push(status);
    });

    const job = await settled(enqueueShortPublish({ userId: USER, source, prepare: prepareTo(optimised), draft }));
    off();

    expect(job.status).toBe('succeeded');
    expect(statuses).toContain('waiting_network');
    expect(deps.waitForOnline).toHaveBeenCalled();
  });

  it('opens a NEW session when the old one expired before it was finished', async () => {
    const { deps } = fakes();
    const ok = deps.startUpload;
    let calls = 0;
    deps.startUpload = vi.fn(async (options: StartOptions) => {
      calls++;
      if (calls === 1) throw new ShortUploadError('A sessão de upload expirou.', 'S0013', false, 410);
      return ok(options);
    });
    configurePublishQueueForTests(deps);

    const job = await settled(enqueueShortPublish({ userId: USER, source, prepare: prepareTo(optimised), draft }));

    expect(job.status).toBe('succeeded');
    const keys = vi.mocked(deps.startUpload).mock.calls.map(([options]) => options.idempotencyKey);
    expect(keys[0]).not.toBe(keys[1]);
  });

  it('publishes — never re-uploads — a Short whose finalising answer was lost', async () => {
    const { deps } = fakes();
    let calls = 0;
    deps.startUpload = vi.fn(async (options: StartOptions) => {
      calls++;
      if (calls === 1) {
        options.onSession?.({ uploadId: 'upload-1', shortId: 'short-1', resumed: false });
        options.onProgress?.({ phase: 'finalizing', progress: 1, partsCompleted: 2, partsTotal: 2 });
        throw new TypeError('Failed to fetch');
      }
      throw new ShortUploadError('Este upload já foi finalizado.', 'S0006', false, 409);
    });
    configurePublishQueueForTests(deps);

    const job = await settled(enqueueShortPublish({ userId: USER, source, prepare: prepareTo(optimised), draft }));

    expect(job.status).toBe('succeeded');
    expect(deps.startUpload).toHaveBeenCalledTimes(2);
    expect(deps.publishShort).toHaveBeenCalledWith(expect.objectContaining({ shortId: 'short-1' }));
  });

  it('repeats a publish whose answer was lost (the RPC is idempotent)', async () => {
    const { deps } = fakes();
    let calls = 0;
    deps.publishShort = vi.fn(async () => {
      calls++;
      if (calls === 1) throw { message: 'TypeError: Failed to fetch', code: '' };
      return { status: 'moderation_pending', moderation_status: 'pending' };
    });
    configurePublishQueueForTests(deps);

    const job = await settled(enqueueShortPublish({ userId: USER, source, prepare: prepareTo(optimised), draft }));

    expect(job.status).toBe('succeeded');
    expect(job.result?.status).toBe('moderation_pending');
    expect(deps.publishShort).toHaveBeenCalledTimes(2);
  });

  it('reports a refusal in the server\'s words, and can try again with the same optimised video', async () => {
    const { deps } = fakes();
    const ok = deps.startUpload;
    let calls = 0;
    deps.startUpload = vi.fn(async (options: StartOptions) => {
      calls++;
      if (calls === 1) throw new ShortUploadError('Limite diário de Shorts atingido para esta página.', 'S0008', true, 429);
      return ok(options);
    });
    const prepare = prepareTo(optimised);
    configurePublishQueueForTests(deps);

    const id = enqueueShortPublish({ userId: USER, source, prepare, draft });
    const failed = await settled(id);
    expect(failed.status).toBe('failed');
    expect(failed.error).toBe('Limite diário de Shorts atingido para esta página.');
    expect(failed.canRetry).toBe(true);
    // A rate limit is not hammered automatically.
    expect(deps.startUpload).toHaveBeenCalledTimes(1);

    retryPublish(id);
    const done = await settled(id);
    expect(done.status).toBe('succeeded');
    expect(prepare).toHaveBeenCalledTimes(1);
  });

  it('gives up after a bounded number of sessions', async () => {
    const { deps } = fakes({
      startUpload: vi.fn(async () => { throw new ShortUploadError('Falha de rede ao enviar o vídeo.', undefined, true); }),
    });
    configurePublishQueueForTests(deps);

    const job = await settled(enqueueShortPublish({ userId: USER, source, prepare: prepareTo(optimised), draft }));

    expect(job.status).toBe('failed');
    expect(job.errorKey).toBe('shortsPublishErrNetwork');
    expect(deps.startUpload).toHaveBeenCalledTimes(8);
  });

  it('fails without a retry when the optimisation itself refuses the video', async () => {
    const { deps, records } = fakes();
    configurePublishQueueForTests(deps);
    const prepare = vi.fn(async () => { throw new ShortUploadError('Não foi possível converter a gravação.'); });

    const job = await settled(enqueueShortPublish({ userId: USER, source, prepare, draft }));

    expect(job.status).toBe('failed');
    expect(job.error).toBe('Não foi possível converter a gravação.');
    expect(job.canRetry).toBe(false);
    expect(deps.startUpload).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(records.size).toBe(0));
  });

  it('cancels: stops the upload, releases the server session and forgets the job', async () => {
    const { deps, records } = fakes();
    let started!: () => void;
    const uploading = new Promise<void>((resolve) => { started = resolve; });
    deps.startUpload = vi.fn((options: StartOptions) => new Promise<never>((_, reject) => {
      options.onSession?.({ uploadId: 'upload-1', shortId: 'short-1', resumed: false });
      started();
      options.signal?.addEventListener('abort', () => reject(new ShortUploadError('Envio cancelado.')));
    }));
    configurePublishQueueForTests(deps);

    const id = enqueueShortPublish({ userId: USER, source, prepare: prepareTo(optimised), draft });
    await uploading;
    cancelPublish(id);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(getPublishJobs()).toHaveLength(0);
    expect(deps.abortUpload).toHaveBeenCalledWith('upload-1');
    expect(deps.publishShort).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(records.size).toBe(0));
  });

  it('runs one job at a time, in order', async () => {
    const { deps } = fakes();
    const order: string[] = [];
    const ok = deps.startUpload;
    deps.startUpload = vi.fn(async (options: StartOptions) => {
      order.push(`start:${options.businessPageId}`);
      const result = await ok(options);
      order.push(`end:${options.businessPageId}`);
      return result;
    });
    configurePublishQueueForTests(deps);

    const first = enqueueShortPublish({ userId: USER, source, prepare: prepareTo(optimised), draft });
    const second = enqueueShortPublish({ userId: USER, source, prepare: prepareTo(optimised), draft: { ...draft, pageId: 'page-2' } });
    await settled(first);
    await settled(second);

    expect(order).toEqual(['start:page-1', 'end:page-1', 'start:page-2', 'end:page-2']);
  });

  it('clears a failed card when another upload starts over it', async () => {
    const { deps } = fakes({
      startUpload: vi.fn(async () => { throw new ShortUploadError('Falha de rede ao enviar o vídeo.', undefined, true); }),
    });
    configurePublishQueueForTests(deps);

    const failed = await settled(enqueueShortPublish({ userId: USER, source, prepare: prepareTo(optimised), draft }));
    expect(failed.status).toBe('failed');
    expect(getPublishJobs().some((job) => job.id === failed.id && job.status === 'failed')).toBe(true);

    const nextId = enqueueShortPublish({
      userId: USER, source, prepare: prepareTo(optimised), draft: { ...draft, pageId: 'page-2' },
    });
    expect(getPublishJobs().some((job) => job.id === failed.id)).toBe(false);
    expect(getPublishJobs().some((job) => job.id === nextId)).toBe(true);
    await settled(nextId);
  });
});

describe('the outbox: carrying on after the app was closed', () => {
  const record = (id: string, userId: string, extra: Partial<OutboxRecord> = {}): OutboxRecord => ({
    id, userId, createdAt: 10_000_000 - 60_000, kind: 'short', idempotencyKey: `key-${id}`, resourceId: null,
    uploadId: null, completeSent: false, hasMedia: true, failure: null, failureKey: null, short: draft, story: null,
    ...extra,
  });

  it('resumes only this account\'s jobs and drops other accounts\' and stale ones unread', async () => {
    const { deps, records, media } = fakes();
    const blob = new Blob(['optimised'], { type: 'video/mp4' });
    records.set('mine', record('mine', USER));
    media.set('mine', { main: blob, poster: null });
    records.set('theirs', record('theirs', 'user-b'));
    media.set('theirs', { main: blob, poster: null });
    records.set('old', record('old', USER, { createdAt: 0 }));
    configurePublishQueueForTests(deps);

    await restorePublishJobs(USER);
    const job = await settled('mine');

    expect(job.status).toBe('succeeded');
    expect(deps.outbox.getMedia).not.toHaveBeenCalledWith('theirs');
    expect(vi.mocked(deps.startUpload).mock.calls).toHaveLength(1);
    expect(vi.mocked(deps.startUpload).mock.calls[0][0].idempotencyKey).toBe('key-mine');
    await vi.waitFor(() => expect(records.size).toBe(0));
  });

  it('reports a job that was stopped before its video was ready, once', async () => {
    const { deps, records } = fakes();
    records.set('half', record('half', USER, { hasMedia: false }));
    configurePublishQueueForTests(deps);

    await restorePublishJobs(USER);
    const job = getPublishJobs().find((item) => item.id === 'half');

    expect(job?.status).toBe('failed');
    expect(job?.errorKey).toBe('shortsPublishErrInterrupted');
    expect(job?.canRetry).toBe(false);
    expect(records.size).toBe(0);
    dismissPublish('half');
    expect(getPublishJobs()).toHaveLength(0);
  });

  it('sign-out stops the running job and forgets everything', async () => {
    const { deps } = fakes();
    deps.startUpload = vi.fn((options: StartOptions) => new Promise<never>((_, reject) => {
      options.signal?.addEventListener('abort', () => reject(new ShortUploadError('Envio cancelado.')));
    }));
    configurePublishQueueForTests(deps);

    enqueueShortPublish({ userId: USER, source, prepare: prepareTo(optimised), draft });
    await vi.waitFor(() => expect(deps.startUpload).toHaveBeenCalled());
    resetPublishJobs();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(getPublishJobs()).toHaveLength(0);
    expect(deps.publishShort).not.toHaveBeenCalled();
  });
});

describe('two tabs', () => {
  it('leaves a job another tab is already running to that tab', async () => {
    const { deps, records, media } = fakes({ exclusive: async (_id, _work, elsewhere) => { elsewhere(); } });
    records.set('shared', {
      id: 'shared', userId: USER, createdAt: 10_000_000 - 1000, kind: 'short', idempotencyKey: 'key-shared',
      resourceId: null, uploadId: null, completeSent: false, hasMedia: true, failure: null, failureKey: null,
      short: draft, story: null,
    });
    media.set('shared', { main: new Blob(['x'], { type: 'video/mp4' }), poster: null });
    configurePublishQueueForTests(deps);

    await restorePublishJobs(USER);
    await vi.waitFor(() => expect(getPublishJobs()).toHaveLength(0));

    expect(deps.startUpload).not.toHaveBeenCalled();
    // The record is the other tab's to clear.
    expect(records.has('shared')).toBe(true);
  });
});

describe('isRetryable', () => {
  it('retries the network and the server\'s 5xx, never a refusal or the hourly limit', () => {
    expect(isRetryable(new TypeError('Failed to fetch'))).toBe(true);
    expect(isRetryable(new ShortUploadError('x', undefined, true, 503))).toBe(true);
    expect(isRetryable(new ShortUploadError('x', undefined, true, 429))).toBe(false);
    expect(isRetryable(new ShortUploadError('x', '42501', false, 403))).toBe(false);
    expect(isRetryable({ code: 'S0008', message: 'limit' })).toBe(false);
  });
});
