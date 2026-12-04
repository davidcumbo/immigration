/**
 * The profile owner's live story sequence — same language as the Home feed
 * TurismoFeedCard thumbs, slightly smaller, with the live-story conic ring.
 * Opening a thumb uses StoryLightbox with the whole sequence (same viewer as the feed).
 */

import { useMemo, useState } from 'react';
import { Play } from 'lucide-react';
import { mediaSrc } from '../lib/platform';
import type { ProfileStory } from '../lib/profileStoriesClient';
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

export function ProfileStorySequence({
  stories,
  authorName,
  authorAvatar,
}: {
  stories: readonly ProfileStory[];
  authorName?: string | null;
  authorAvatar?: string | null;
}) {
  const { t } = useLanguage();
  const [openId, setOpenId] = useState<string | null>(null);
  const [originRect, setOriginRect] = useState<DOMRect | null>(null);

  const lightboxStories = useMemo(
    () => stories.map((story) => toLightboxStory(story, { name: authorName, avatar: authorAvatar })),
    [stories, authorName, authorAvatar],
  );

  if (stories.length === 0) return null;

  return (
    <>
      <div
        className="profile-story-sequence"
        role="list"
        aria-label={t('profileStorySequence') || 'Stories'}
      >
        <div className="profile-story-sequence-track">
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
                  loading={index < 3 ? 'eager' : 'lazy'}
                  decoding="async"
                  referrerPolicy="no-referrer"
                />
                {story.media_type === 'video' && (
                  <span className="profile-story-sequence-play" aria-hidden="true">
                    <Play size={12} fill="currentColor" />
                  </span>
                )}
                <span className="profile-story-sequence-count">
                  {index + 1}/{stories.length}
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
