/**
 * The profile owner's live story sequence — same language as the Home feed
 * TurismoFeedCard thumbs, slightly smaller, with the live-story conic ring
 * (same wash as Avatar). Sits tight under the toolbar above the avatar.
 */

import { Play } from 'lucide-react';
import { mediaSrc } from '../lib/platform';
import { openStory } from '../lib/storyOpen';
import type { ProfileStory } from '../lib/profileStoriesClient';
import { useLanguage } from '../lib/LanguageContext';
import './profileStorySequence.css';

export function ProfileStorySequence({ stories }: { stories: readonly ProfileStory[] }) {
  const { t } = useLanguage();
  if (stories.length === 0) return null;
  return (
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
            onClick={() => openStory(story.id)}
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
  );
}
