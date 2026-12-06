/**
 * Lightweight preview for the specialist hub's "latest post" card.
 *
 * Preference: Short cover paths → the post's own image → the external video still
 * (mq, ~10 kB) → a CSS-only legacy text-story ground → a short text tile. Never
 * invent media and never pull the Canvas catalog (that would fetch a photo background).
 */

import { externalVideoIdOf, externalVideoStill } from './externalVideo';
import { mediaSrc } from './platform';
import {
  isLegacyStoryGradientId,
  storyBackgroundById,
  storyBackgroundCss,
} from './storyBackgrounds';
import type { HubAnalyticsLatestPost } from './professionalHub';

export type HubLatestPostPreview =
  | { kind: 'short'; shortId: string; posterPath: string | null; thumbnailPath: string | null; excerpt: string }
  | { kind: 'image'; src: string }
  | { kind: 'video'; src: string; srcSet: string }
  | { kind: 'background'; css: string }
  | { kind: 'text'; excerpt: string };

export function hubLatestPostPreview(post: HubAnalyticsLatestPost | null | undefined): HubLatestPostPreview | null {
  if (!post) return null;

  if (post.kind === 'short') {
    const excerpt = (post.title || post.content || '').trim();
    return {
      kind: 'short',
      shortId: post.id,
      posterPath: post.poster_path ?? null,
      thumbnailPath: post.thumbnail_path ?? null,
      excerpt: excerpt.slice(0, 120),
    };
  }

  if (post.image_url) {
    return { kind: 'image', src: mediaSrc(post.image_url) };
  }

  const videoId = externalVideoIdOf(post.youtube_url);
  if (videoId) {
    return {
      kind: 'video',
      src: externalVideoStill(videoId, 'mq'),
      srcSet: `${externalVideoStill(videoId, 'mq')} 320w, ${externalVideoStill(videoId, 'hq')} 480w`,
    };
  }

  if (post.background_id && isLegacyStoryGradientId(post.background_id)) {
    return { kind: 'background', css: storyBackgroundCss(storyBackgroundById(post.background_id)) };
  }

  const excerpt = (post.title || post.content || '').trim();
  if (excerpt) {
    return { kind: 'text', excerpt: excerpt.slice(0, 120) };
  }

  return null;
}
