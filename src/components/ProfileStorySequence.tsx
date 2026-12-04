/**
 * The profile owner's live story sequence — same language as the Home feed
 * TurismoFeedCard thumbs, slightly smaller, with the live-story conic ring.
 * Opening a thumb uses StoryLightbox with the loaded tray (same viewer as the feed).
 * Only the first page of thumbs is processed on profile open; more arrive as the
 * filmstrip (or the open viewer) approaches the end.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { mediaSrc } from '../lib/platform';
import { PROFILE_STORIES_PAGE, type ProfileStory } from '../lib/profileStoriesClient';
import { useLanguage } from '../lib/LanguageContext';
import { StoryLightbox, type LightboxStory } from './StoryLightbox';
import './profileStorySequence.css';

function toLightboxStory(
  story: ProfileStory,
  author: { name?: string | null; avatar?: string | null },
): LightboxStory {
  return {
    id: story.id,
    user_id: story.user_id,
    media_url: story.media_url,
    description: story.description ?? null,
    created_at: story.created_at ?? new Date(0).toISOString(),
    expires_at: story.expires_at ?? null,
    reactions_count: null,
    views_count: null,
    full_name: author.name ?? null,
    avatar_url: author.avatar ?? null,
    media_type: story.media_type ?? null,
  };
}

/** True when the filmstrip has scrolled near its trailing edge. */
export function sequenceTrackNeedsMore(el: HTMLElement, thresholdPx = 80): boolean {
  return el.scrollLeft + el.clientWidth >= el.scrollWidth - thresholdPx;
}

export function ProfileStorySequence({
  stories,
  authorName,
  authorAvatar,
  hasMore = false,
  onNeedMore,
}: {
  stories: readonly ProfileStory[];
  authorName?: string | null;
  authorAvatar?: string | null;
  /** More pages may exist beyond the thumbs already held. */
  hasMore?: boolean;
  onNeedMore?: () => void;
}) {
  const { t } = useLanguage();
  const [openId, setOpenId] = useState<string | null>(null);
  const [originRect, setOriginRect] = useState<DOMRect | null>(null);
  const asking = useRef(false);
  const trackRef = useRef<HTMLDivElement | null>(null);

  const lightboxStories = useMemo(
    () => stories.map((story) => toLightboxStory(story, { name: authorName, avatar: authorAvatar })),
    [stories, authorName, authorAvatar],
  );

  const askMore = () => {
    if (!hasMore || !onNeedMore || asking.current) return;
    asking.current = true;
    onNeedMore();
  };

  // A finished fetch clears the latch so the next slide can ask again.
  useEffect(() => {
    asking.current = false;
  }, [stories.length, hasMore]);

  // Near the end of the open viewer — fetch the next page before the reader runs out.
  useEffect(() => {
    if (!openId || !hasMore) return;
    const index = stories.findIndex((story) => story.id === openId);
    if (index >= 0 && index >= stories.length - 2) askMore();
  }, [openId, stories, hasMore, onNeedMore]);

  if (stories.length === 0) return null;

  return (
    <>
      <div
        className="profile-story-sequence"
        role="list"
        aria-label={t('profileStorySequence') || 'Stories'}
      >
        <div
          ref={trackRef}
          className="profile-story-sequence-track"
          onScroll={(event) => {
            if (sequenceTrackNeedsMore(event.currentTarget)) askMore();
          }}
        >
          {stories.map((story, index) => (
            <button
              key={story.id}
              type="button"
              role="listitem"
              className="profile-story-sequence-item avatar-story-ring avatar-story-ring--unseen"
              data-story-ring="unseen"
              onClick={(event) => {
                setOriginRect(event.currentTarget.getBoundingClientRect());
                setOpenId(story.id);
              }}
              aria-label={story.description || `${t('stories') || 'Story'} ${index + 1}`}
            >
              <span className="profile-story-sequence-face">
                <img
                  src={mediaSrc(story.media_url)}
                  alt=""
                  className="profile-story-sequence-media"
                  loading={index < PROFILE_STORIES_PAGE ? 'eager' : 'lazy'}
                  decoding="async"
                  referrerPolicy="no-referrer"
                />
                {story.media_type === 'video' && (
                  <span className="profile-story-sequence-play" aria-hidden="true">
                    <Play size={12} fill="currentColor" />
                  </span>
                )}
                <span className="profile-story-sequence-count">
                  {index + 1}/{stories.length}{hasMore ? '+' : ''}
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>

      <StoryLightbox
        stories={lightboxStories}
        activeId={openId}
        originRect={originRect}
        onActiveIdChange={setOpenId}
        endPrompt
        onClose={() => setOpenId(null)}
      />
    </>
  );
}
