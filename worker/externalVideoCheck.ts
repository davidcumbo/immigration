/**
 * Pre-publish check for an external video link: the id must resolve, and the
 * public title must not promise a guaranteed visa or job.
 */

export const EXTERNAL_VIDEO_CHECK_ROUTE = '/api/social/external-video/check';

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

const CLAIM_PATTERNS = [
  /100\s*%\s*guaranteed\s+visa/i,
  /guaranteed\s+visa/i,
  /visa\s+guarantee/i,
  /guaranteed\s+job/i,
  /visto\s+garantido/i,
  /emprego\s+garantido/i,
  /trabalho\s+garantido/i,
];

export function externalVideoClaim(text: string | null | undefined): boolean {
  const value = (text ?? '').trim();
  if (!value) return false;
  return CLAIM_PATTERNS.some((pattern) => pattern.test(value));
}

export function normalizeExternalVideoId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const id = value.trim();
  return VIDEO_ID.test(id) ? id : null;
}

export async function fetchExternalVideoTitle(
  videoId: string,
  doFetch: typeof fetch = fetch,
): Promise<{ ok: true; title: string } | { ok: false }> {
  try {
    const response = await doFetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(
        `https://www.youtube.com/watch?v=${videoId}`,
      )}&format=json`,
      { signal: AbortSignal.timeout(8000) },
    );
    if (!response.ok) return { ok: false };
    const data = (await response.json()) as { title?: string };
    if (typeof data?.title !== 'string' || !data.title.trim()) return { ok: false };
    return { ok: true, title: data.title.trim() };
  } catch {
    return { ok: false };
  }
}
