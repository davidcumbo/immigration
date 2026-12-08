import type { CreatorExplorerContent } from './creatorExplorer';
import type { ShortFeedItem } from './shortsClient';

/**
 * Maps a feed Short onto the Creator Explorer featured-tile shape so Home and
 * /creator-explorer draw the same card face (owner: feed Shorts ≡ explorer Shorts).
 */
export function shortFeedItemAsExplorerContent(short: ShortFeedItem): CreatorExplorerContent {
  return {
    id: short.id,
    kind: 'short',
    title: (short.caption || short.page_name || '—').trim() || '—',
    content: null,
    imageUrl: null,
    videoUrl: null,
    backgroundId: null,
    textAlign: null,
    verticalAlign: null,
    posterPath: short.poster_path,
    thumbnailPath: short.thumbnail_path,
    slug: null,
    recommendYesCount: 0,
    engagementScore: 0,
    viewsCount: short.views_count,
    authorId: short.author_user_id,
    authorName: (short.page_name || '—').trim() || '—',
    authorUsername: '',
    authorAvatar: short.page_logo_url,
  };
}
