/**
 * The profile owner's live story sequence — same language as the Home feed
 * TurismoFeedCard thumbs, slightly smaller, no contour on the images.
 * Opening a thumb uses StoryLightbox with the loaded tray (same viewer as the feed).
 * Only the first page of thumbs is processed on profile open; more arrive as the
 * filmstrip (or the open viewer) approaches the end.
 * On a computer, side arrows appear while the pointer is over the strip so the
 * filmstrip can be slid with the cursor.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Play } from 'lucide-react';
import { mediaSrc } from '../lib/platform';
import { PROFILE_STORIES_PAGE, type ProfileStory } from '../lib/profileStoriesClient';
import { useLanguage } from '../lib/LanguageContext';
import { StoryLightbox, type LightboxStory } from './StoryLightbox';
import { StorySequenceCreateCard } from './StorySequenceCreateCard';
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

/** How far a desktop side-arrow nudge moves the filmstrip. */
export function sequenceScrollStep(el: HTMLElement): number {
  return Math.max(el.clientWidth * 0.7, 120);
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
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);
  const asking = useRef(false);
  const trackRef = useRef<HTMLDivElement | null>(null);

  const lightboxStories = useMemo(
    () => stories.map((story) => toLightboxStory(story, { name: authorName, avatar: authorAvatar })),
    [stories, authorName, authorAvatar],
  );

  const askedAtLength = useRef(0);
  const askMore = () => {
    if (!hasMore || !onNeedMore || asking.current) return;
    asking.current = true;
    askedAtLength.current = stories.length;
    onNeedMore();
  };

  const updateNav = () => {
    const el = trackRef.current;
    if (!el) {
      setCanPrev(false);
      setCanNext(false);
      return;
    }
    setCanPrev(el.scrollLeft > 2);
    setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  };

  const scrollTrack = (direction: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * sequenceScrollStep(el), behavior: 'smooth' });
  };

  // Clear the ask latch only after the strip actually grew — clearing on every
  // length tick while a fetch was in flight re-armed askMore and burst pages open.
  useEffect(() => {
    if (stories.length > askedAtLength.current) asking.current = false;
    if (!hasMore) asking.current = false;
  }, [stories.length, hasMore]);

  // Near the end of the open viewer — fetch the next page before the reader runs out.
  useEffect(() => {
    if (!openId || !hasMore) return;
    const index = stories.findIndex((story) => story.id === openId);
    if (index >= 0 && index >= stories.length - 2) askMore();
  }, [openId, stories, hasMore, onNeedMore]);

  // Durable ResizeObserver — remounting it on every length tick re-armed askMore
  // mid-open and cascaded pages. Length/hasMore only drive the quiet fill ask.
  useEffect(() => {
    const el = trackRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => { updateNav(); });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    updateNav();
    const el = trackRef.current;
    if (!el) return;
    if (hasMore && sequenceTrackNeedsMore(el)) askMore();
  }, [stories.length, hasMore, onNeedMore]);

  if (stories.length === 0) return null;

  const showDesktopNav = stories.length > 1 || hasMore || canPrev || canNext;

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
            updateNav();
            if (sequenceTrackNeedsMore(event.currentTarget)) askMore();
          }}
        >
          {stories.map((story, index) => (
            <button
              key={story.id}
              type="button"
              role="listitem"
              className="profile-story-sequence-item"
              onClick={(event) => {
                setOriginRect(event.currentTarget.getBoundingClientRect());
                setOpenId(story.id);
              }}
              aria-label={story.description || `${t('stories') || 'Story'} ${index + 1}`}
            >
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
                  <Play size={9} fill="currentColor" />
                </span>
              )}
              <span className="profile-story-sequence-count">
                {index + 1}/{stories.length}{hasMore ? '+' : ''}
              </span>
            </button>
          ))}
          <StorySequenceCreateCard
            compact
            className="profile-story-sequence-create"
            guide="profile-story-sequence-create"
          />
        </div>

        {showDesktopNav && (
          <>
            <button
              type="button"
              className="profile-story-sequence-arrow profile-story-sequence-arrow--prev"
              aria-label={t('previous') || 'Anterior'}
              disabled={!canPrev}
              onClick={() => scrollTrack(-1)}
            >
              <ChevronLeft size={18} strokeWidth={2.4} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="profile-story-sequence-arrow profile-story-sequence-arrow--next"
              aria-label={t('next') || 'Seguinte'}
              disabled={!canNext}
              onClick={() => {
                scrollTrack(1);
                const el = trackRef.current;
                if (el && sequenceTrackNeedsMore(el)) askMore();
              }}
            >
              <ChevronRight size={18} strokeWidth={2.4} aria-hidden="true" />
            </button>
          </>
        )}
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
