/**
 * Background publishing — a story.
 *
 * Two shapes, as the composer stores them:
 *  - VIDEO: the optimised video in resumable parts (the server resumes the same session for
 *    the same key, even one already finalised), the poster (required — it is what every
 *    thumbnail shows), then the publish call, which updates the same row to the same state
 *    however many times it is repeated.
 *  - PICTURE (a photo, a Canvas, a poll — already painted to one image by the editor): the
 *    picture to R2 through the one upload path (compressed on the way, measured by the
 *    Worker), then the story row — with an id chosen here, so a repeat after a lost answer
 *    finds its own row (23505) instead of posting the story twice — and, for a poll, the
 *    poll, which the database also refuses to create twice.
 *
 * Every step records that it is done, so a job resumed after a reload starts from the first
 * one that is not.
 */

import { errorCode, clamp } from './errors';
import { MAX_SESSION_ATTEMPTS } from './shortJob';
import type { StoryPublishDraft } from './outbox';
import type { JobContext, JobResult } from './types';

/** Share of the progress bar given to optimising a video (it happens before the upload). */
export const STORY_OPTIMIZE_SHARE = 0.3;
const UPLOAD_END = 0.9;

/** A step that may have succeeded before its answer was lost: "already there" is success. */
const unlessDuplicate = async (step: () => Promise<void>) => {
  try {
    await step();
  } catch (error) {
    if (errorCode(error) === '23505') return;
    throw error;
  }
};

async function runVideo(ctx: JobContext, draft: StoryPublishDraft): Promise<JobResult> {
  const { record, deps, signal } = ctx;
  const storyId = await ctx.retry(async () => {
    const uploaded = await deps.uploadStoryVideo({
      file: ctx.main,
      idempotencyKey: record.idempotencyKey,
      signal,
      onSession: ({ uploadId, storyId: id }) => {
        if (record.resourceId === id && record.uploadId === uploadId) return;
        record.resourceId = id;
        record.uploadId = uploadId;
        ctx.persist();
      },
      onProgress: (progress) => {
        if (progress.phase === 'finalizing' && !record.completeSent) {
          record.completeSent = true;
          ctx.persist();
        }
        ctx.setProgress(STORY_OPTIMIZE_SHARE + (UPLOAD_END - STORY_OPTIMIZE_SHARE) * clamp(progress.progress));
      },
    });
    return uploaded.storyId;
  }, { attempts: MAX_SESSION_ATTEMPTS, status: 'uploading' });

  if (!draft.posterUploaded) {
    const poster = ctx.poster;
    if (!poster) throw new Error('missing story poster');
    await ctx.retry(() => deps.uploadStoryPoster(storyId, poster), { status: 'publishing' });
    draft.posterUploaded = true;
    ctx.persist();
  }

  ctx.setStatus('publishing', 0.95);
  await ctx.retry(() => deps.publishStoryVideo({
    storyId,
    description: draft.description,
    latitude: draft.position?.latitude ?? null,
    longitude: draft.position?.longitude ?? null,
  }), { status: 'publishing' });
  return {
    id: storyId,
    status: 'published',
    description: draft.description,
    mediaType: 'video',
  };
}

async function runPicture(ctx: JobContext, draft: StoryPublishDraft): Promise<JobResult> {
  const { record, deps } = ctx;

  if (!draft.mediaUrl) {
    ctx.setStatus('uploading', 0.1);
    draft.mediaUrl = await ctx.retry(() => deps.uploadStoryImage(ctx.main), { status: 'uploading' });
    ctx.persist();
  }
  const mediaUrl = draft.mediaUrl;

  if (!draft.inserted) {
    ctx.setStatus('publishing', 0.85);
    await ctx.retry(() => unlessDuplicate(() => deps.insertStory({
      id: draft.rowId,
      userId: record.userId,
      mediaUrl,
      description: draft.description,
      mediaType: draft.type === 'poll' ? 'poll' : 'image',
      position: draft.position,
    })), { status: 'publishing' });
    draft.inserted = true;
    ctx.persist();
  }

  if (draft.type === 'poll' && draft.poll && !draft.pollDone) {
    const poll = draft.poll;
    ctx.setStatus('publishing', 0.95);
    await ctx.retry(() => unlessDuplicate(() => deps.createStoryPoll(draft.rowId, poll)), { status: 'publishing' });
    draft.pollDone = true;
    ctx.persist();
  }

  return {
    id: draft.rowId,
    status: 'published',
    mediaUrl,
    description: draft.description,
    mediaType: draft.type === 'poll' ? 'poll' : 'image',
  };
}

export async function runStory(ctx: JobContext): Promise<JobResult> {
  const draft = ctx.record.story!;
  // The map pin. Asked once, as the job starts — while the creator is most likely still
  // here — and kept; a refusal (or no answer within the browser's timeout) posts the story
  // without a pin, exactly as before.
  if (!draft.positionAsked) {
    ctx.setStatus('uploading');
    draft.position = await ctx.deps.captureStoryPosition().catch(() => null);
    draft.positionAsked = true;
    ctx.persist();
  }
  return draft.type === 'video' ? runVideo(ctx, draft) : runPicture(ctx, draft);
}
