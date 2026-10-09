/**
 * Background publishing — a Short.
 *
 * Sent in resumable parts, given its poster, published. What makes it survive real phones:
 *  - a dropped or suspended request re-opens the SAME server session by its idempotency key
 *    and sends only the parts the server does not have;
 *  - a session the server will no longer resume (it expired while the phone slept) is replaced
 *    by a new one — unless the old one was already being finalised, in which case the Short
 *    exists and is published instead of being uploaded a second time;
 *  - the publish call is idempotent (shorts_publish answers a repeat with the same result).
 */

import { Cancelled, clamp, errorCode, isRetryable, retryDelay } from './errors';
import type { JobContext, JobResult } from './types';

/** Share of the progress bar given to optimising; the upload fills the rest up to publishing. */
export const SHORT_OPTIMIZE_SHARE = 0.3;
const UPLOAD_END = 0.95;
/**
 * Upload sessions one job may open before it gives up. Each is a call the Worker rate-limits
 * (20 an hour per account), so this stays well under it even with a few jobs in a row.
 */
export const MAX_SESSION_ATTEMPTS = 8;
const MAX_PUBLISH_ATTEMPTS = 5;

async function uploadWithResume(ctx: JobContext): Promise<string> {
  const { record, deps, signal } = ctx;
  const draft = record.short!;
  for (let attempt = 1; ; attempt++) {
    if (!deps.isOnline()) {
      ctx.setStatus('waiting_network');
      await deps.waitForOnline(signal);
    }
    if (signal.aborted) throw new Cancelled();
    ctx.setStatus('uploading');
    try {
      const result = await deps.startUpload({
        file: ctx.main,
        businessPageId: draft.pageId,
        idempotencyKey: record.idempotencyKey,
        signal,
        onSession: ({ uploadId, shortId }) => {
          if (record.resourceId === shortId && record.uploadId === uploadId) return;
          record.resourceId = shortId;
          record.uploadId = uploadId;
          ctx.persist();
        },
        onProgress: (progress) => {
          if (progress.phase === 'finalizing' && !record.completeSent) {
            record.completeSent = true;
            ctx.persist();
          }
          ctx.setProgress(SHORT_OPTIMIZE_SHARE + (UPLOAD_END - SHORT_OPTIMIZE_SHARE) * clamp(progress.progress));
        },
      });
      return result.shortId;
    } catch (error) {
      if (signal.aborted) throw new Cancelled();
      const code = errorCode(error);
      if (code === 'S0006' || code === 'S0013') {
        // The server will not resume this session any more.
        if (record.completeSent && record.resourceId) {
          // It was being finalised when the answer was lost: the Short is there. Publish it
          // rather than upload it a second time.
          return record.resourceId;
        }
        // It expired unfinished (a long time in the background): open a new one.
        record.idempotencyKey = deps.newId();
        record.resourceId = null;
        record.uploadId = null;
        record.completeSent = false;
        ctx.persist();
        if (attempt < MAX_SESSION_ATTEMPTS) continue;
        throw error;
      }
      if (!isRetryable(error) || attempt >= MAX_SESSION_ATTEMPTS) throw error;
      ctx.setStatus(deps.isOnline() ? 'retrying' : 'waiting_network');
      await deps.waitForRetry(retryDelay(attempt), signal);
    }
  }
}

export async function runShort(ctx: JobContext): Promise<JobResult> {
  const draft = ctx.record.short!;
  const shortId = await uploadWithResume(ctx);

  // Best-effort, as before: a missing poster falls back to the first frame in the feed.
  if (ctx.poster) await ctx.deps.uploadPoster(shortId, ctx.poster).catch(() => false);

  ctx.setStatus('publishing', UPLOAD_END);
  const published = await ctx.retry(() => ctx.deps.publishShort({
    shortId,
    caption: draft.caption,
    category: draft.category,
    countryId: null,
    visibility: draft.visibility,
    language: null,
    hashtags: draft.hashtags,
    routePhrase: draft.routePhrase,
  }), { attempts: MAX_PUBLISH_ATTEMPTS, status: 'publishing' });
  return { id: shortId, status: published.status };
}
