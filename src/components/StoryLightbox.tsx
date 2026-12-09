import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, ChevronUp, Eye, Heart, Loader2, MessageCircle, MoreHorizontal, Plus, Send, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import { ReactionIcon } from './ui/ReactionIcon';
import { ApprovedStamp } from './ui/ApprovedStamp';
import { STORY_VIDEO_FORMAT } from '../lib/storyVideoUpload';
import { supabase } from '../lib/supabase';
import { messageApi, describeSocialError } from '../lib/socialApi';
import { useStoryPlaybackTokens } from '../hooks/useStoryPlaybackTokens';
import { storyPlaybackWindow } from '../lib/storyPlaybackWindow';
import { StoryVideo } from './StoryVideo';
import { StoryText } from './StoryText';
import { StoryPoll } from './StoryPoll';
import { ReflectiveMediaWash } from './media/ReflectiveMediaWash';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { useToast } from '../lib/ToastContext';
import { formatRelativeTime } from '../lib/utils';
import { formatCount } from '../lib/formatCount';
import { Avatar } from './Avatar';
import { UserActionMenu } from './UserActionMenu';
import { recordRecEvent } from '../lib/recommendations/signals';
import { useAdInventory } from '../lib/ads/inventory';
import { useAdViewer } from '../lib/ads/viewer';
import {
  buildAdsOnlySeedTray,
  buildStorySlides,
  seedStoryAdIndex,
  seedStoryAdSlide,
  type StorySlide,
} from '../lib/ads/storiesPlan';
import {
  interleaveStorySuggestionSlides,
  type StoryTrayWithSuggestions,
} from '../lib/ads/storySuggestions';
import { usePeopleSuggestionFrequency } from '../hooks/usePeopleSuggestionFrequency';
import { useCommunitySuggestionFrequency } from '../hooks/useCommunitySuggestionFrequency';
import { useTopicSuggestionFrequency } from '../hooks/useTopicSuggestionFrequency';
import { usePeopleSuggestions } from '../hooks/usePeopleSuggestions';
import { useCommunitySuggestions } from '../hooks/useCommunitySuggestions';
import { useGroupTopicFeed } from '../hooks/useGroupTopicFeed';
import { ShortPeopleSuggestions, ShortCommunitySuggestions } from './shorts/ShortSuggestions';
import { GroupTopicFeedCard } from './GroupTopicFeedCard';
import {
  applyPageCommands,
  beginPageTurn,
  finishPageTurn,
  fingerLanding,
  fingerTravelTop,
  flickPageDir,
  reportPageScroll,
  snapPage,
  storyPageAt,
  storyPageIndex,
  storySeamCubes,
  turnTo,
  type PageResult,
} from '../lib/ads/storyPage';
import { releaseUnseenSlots } from '../lib/ads/delivery';
import { openAdTarget } from '../lib/ads/adDetailNav';
import type { AdSlotChoice } from '../lib/ads/types';
import { StoryAdSlide } from './ads/StoryAdSlide';
import { markStorySeen } from '../lib/storySeen';
import { StoryEndSlide } from './StoryEndSlide';
import { useStoryBox } from './story/useStoryBox';
import { fetchCompanions } from '../lib/recommendations/accompany';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { fetchStoryComments, type StoryCommentRow } from '../lib/storyCommentsClient';
import { useSessionBlocks } from '../hooks/useSessionBlocks';
import { lightboxStoriesAllowed, type StoryAllowance } from '../lib/storiesStrip';
import { HOME_STRIP_LIMIT } from '../lib/homeStrips';
import {
  markStoryRemovedFromStrip,
  removeStoryFromRanking,
  removeStoryFromStrip,
  type StoryRankingCache,
} from '../lib/publishStoryStrip';
import { freshAccessToken } from '../lib/freshAccessToken';
import { storiesStartWithSound, usePlaybackMuted } from '../lib/playbackPrefs';
import { mediaSrc } from '../lib/platform';
import { blogMentionsFromPlainText } from '../lib/blogMentions';
import { RichTextBody } from './RichTextBody';

/** Coverflow opened an ads-only strip card — no organic story id to anchor on. */
export const STORIES_AD_PREVIEW_ID = '__stories_ad_preview__';

// Opened by very few stories on screen (only poll stories, and only their
// creator ever taps into it) — same lazy pattern PostCard uses for its own
// heavier, rarely-opened modals.
const PollResultsModal = React.lazy(() => import('./PollResultsModal').then(m => ({ default: m.PollResultsModal })));

// Same lazy pattern, for the same reason: opened by a small fraction of stories, and
// carries its own thread-fetching/posting logic that a viewer who never taps the comment
// field should not have to download.
const CommentSection = React.lazy(() => import('./CommentSection').then(m => ({ default: m.CommentSection })));

// Only ever mounted from the end-of-tray prompt, after the reader has already picked a file.
const StoryComposer = React.lazy(() => import('./StoryComposer').then(m => ({ default: m.StoryComposer })));

interface StoryViewer {
  viewer_id: string;
  viewed_at: string;
  full_name: string | null;
  avatar_url: string | null;
}

export interface LightboxStory {
  id: string;
  user_id: string;
  media_url: string;
  description: string | null;
  created_at: string;
  /**
   * When this story stops being visible. `get_paginated_turismo_posts` has
   * always returned it; this type simply did not declare it, so every caller
   * was structurally discarding the one field that makes a story ephemeral.
   * Nullable because the column is — see storyExpiry.ts, which owns the rule.
   */
  expires_at: string | null;
  reactions_count: number | null;
  views_count: number | null;
  full_name: string | null;
  avatar_url: string | null;
  /**
   * 'image' | 'video'. Absent on rows read from a cache written before video stories
   * existed, which is why every check below is `=== 'video'` rather than `!== 'image'`:
   * an unknown media type renders as the photo it has always been.
   */
  media_type?: string | null;
  /**
   * R2 object key, NOT a URL — the video is only reachable through the token-gated
   * /story-media route. `media_url` still holds a poster image for video stories, which is
   * what lets the strip, the feed card and the map pin render one without knowing it is a
   * video.
   */
  video_path?: string | null;
  duration_seconds?: number | null;
  width?: number | null;
  height?: number | null;
  /**
   * Text stories only: names a background preset. `description` carries the story itself
   * rather than a caption, and `media_url` holds the rendered image the thumbnail surfaces
   * use — this viewer draws the text natively instead.
   */
  background_id?: string | null;
  /**
   * Set only on the auto-generated Community Help story
   * (community_help_sync_content_tag, supabase/migrations/20260910290000).
   * Tapping the story navigates to its canonical detail page instead of
   * doing nothing — the same way tapping the author avatar already goes to
   * their profile.
   */
  help_request_id?: string | null;
}

interface StoryLightboxProps {
  stories: LightboxStory[];
  /** Story to show. `null` closes the lightbox. */
  activeId: string | null;
  /**
   * Where the story sat on screen when it was opened. The panel grows out of
   * that box and shrinks back into it on close; without one it just fades.
   */
  originRect?: DOMRect | null;
  onActiveIdChange: (id: string) => void;
  onClose: () => void;
  /**
   * Adds a final slide after the last story that invites the reader to post their own —
   * for the feed's tray, where reaching the end is a natural moment to. Off for a single
   * story opened out of context (a DM reply's thumbnail), where it would be a non sequitur.
   */
  endPrompt?: boolean;
  /**
   * What the caller's block rule lets be shown NOW (the Home stories strip: lib/storiesStrip.ts):
   * every story it does not cover is left out even of the list frozen when a story was opened —
   * see `stories` below — including one the caller no longer holds.
   */
  allowance?: StoryAllowance;
  /**
   * Strip-tapped STORIES unit: open as StoryAdSlide preview (CTA → `/publicidade`).
   * Organic story viewing is unchanged when this is null.
   */
  seedAd?: AdSlotChoice | null;
  /**
   * Coverflow order (stories + ads) frozen as the viewer tray — same paging model as
   * TurismoStories (`activeId` for stories, `offSlide` for ads between them).
   */
  seedStripTray?: readonly StorySlide<LightboxStory>[] | null;
}

/**
 * Puts one author's stories next to each other, keeping the order people first appear in and
 * each person's own order. The callers' lists are ranked story by story, so one person's
 * stories can be interleaved with others' — which would make the cube (see applyCube) fire on
 * every other turn and break the "these are one person's" reading it exists to give.
 */
function groupByAuthor(list: LightboxStory[]): LightboxStory[] {
  const order: string[] = [];
  const byAuthor = new Map<string, LightboxStory[]>();
  for (const s of list) {
    let bucket = byAuthor.get(s.user_id);
    if (!bucket) {
      bucket = [];
      byAuthor.set(s.user_id, bucket);
      order.push(s.user_id);
    }
    bucket.push(s);
  }
  return order.flatMap((id) => byAuthor.get(id) as LightboxStory[]);
}

/** Photo/text/poll auto-advance timing, in ms — a poll gets longer to leave room to vote. */
/** Same clocks for turismo stories and Stories ads (image ads use `image`). */
const AUTO_ADVANCE_MS: Record<string, number> = { text: 5000, poll: 7000, image: 5000 };

/**
 * Drives one slide's progress-bar fill via `requestAnimationFrame`, advancing (or looping
 * back to 0 on a dependency change) when `durationMs` elapses. NOT used for video — a video
 * story's fill instead tracks the real `<video>` element's own playback (see `onProgress` on
 * `StoryVideo`), because playback is user-initiated (no autoplay) and a fixed timer would run
 * whether or not anyone ever pressed play.
 */
function useAutoAdvanceProgress({
  active,
  durationMs,
  paused,
  resetKey,
  onComplete,
}: {
  active: boolean;
  durationMs: number;
  paused: boolean;
  resetKey: string | undefined;
  onComplete: () => void;
}) {
  const [progress, setProgress] = useState(0);
  const elapsedRef = useRef(0);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    setProgress(0);
    elapsedRef.current = 0;
  }, [resetKey]);

  useEffect(() => {
    if (!active || paused || durationMs <= 0) return;
    let cancelled = false;
    let raf = 0;
    const start = performance.now() - elapsedRef.current;
    const tick = (now: number) => {
      if (cancelled) return;
      elapsedRef.current = now - start;
      const ratio = Math.min(1, elapsedRef.current / durationMs);
      setProgress(ratio);
      if (ratio >= 1) {
        onCompleteRef.current();
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
    // `resetKey` has to be a dependency here too, not just on the reset effect above: two
    // consecutive stories of the same type (the overwhelmingly common case — plain photo
    // to plain photo, whether same author or the next one) leave `active`/`paused`/
    // `durationMs` all unchanged, so without `resetKey` this effect would never re-run for
    // the new story. The old run had already returned (its `ratio >= 1` branch stops
    // rescheduling `requestAnimationFrame`) after firing `onComplete` once, so the new
    // story would get no timer at all — auto-advance fires exactly once, into whatever
    // comes after the first story, then freezes there forever.
  }, [active, paused, durationMs, resetKey]);

  return progress;
}

/**
 * The platform's one story viewer: the Home stories, the feed's story cards, the stories page
 * (/turismo) and a story opened by id (StoryOpenHost: the publish tray's "Ver", a DM thumbnail).
 *
 * On a phone the viewer is a full-bleed rounded card on a black stage (top clears the
 * status bar, side inset 0, bottom ~101px for the reply/react row outside the card —
 * owner's delimitation reference, measured 2026-12-09). At/above the desktop breakpoint a
 * full-bleed story stretched across an entire browser window looked broken rather than
 * immersive, so there it stays a centred, phone-proportioned card over a dimmed backdrop
 * (see `useStoryBox`). The open/close animation is computed from the tapped thumbnail's
 * rect either way, rather than left to a layout animation (the transform that
 * scales/translates the target box onto the thumbnail is known on the very first frame),
 * because that thumbnail lives inside the coverflow's `preserve-3d` stage, where a measured
 * layout animation has a rotated, perspective-projected ancestor to reason about and does
 * not reliably land where it should.
 *
 * Paging is a vertical scroll-snap list. Every story
 * keeps its snap slot; only the active story and its neighbours mount content.
 * Scroll position is the single source of truth for which one is
 * "active" (an `onScroll` handler reports it upward via `onActiveIdChange`, and a
 * ref-as-effect callback corrects the scroll position back to `activeId` whenever
 * they drift apart — e.g. right after opening, or after an arrow/keyboard turn).
 * This used to be its own drag-threshold/wheel-lock scheme, which is what let a
 * paused video's tap-to-play control swallow the swipe meant to turn the page —
 * real scrolling has no threshold to fight.
 *
 * Auto-advance: each slide fills a segmented progress bar (one
 * segment per story the SAME author currently has loaded) and turns the page on its
 * own — a fixed timer for photo/text/poll slides, real playback progress for video
 * (which still never autoplays; the bar simply sits at 0 until someone taps play).
 * It pauses while a sheet/menu is open, while typing a reply, or while the tab is
 * hidden. Running past the last story in the list closes the viewer, the way
 * finishing the last story of a tray returns the reader to the feed.
 */
export function StoryLightbox({
  stories: liveStories,
  activeId,
  originRect,
  onActiveIdChange,
  onClose,
  endPrompt = false,
  allowance,
  seedAd = null,
  seedStripTray = null,
}: StoryLightboxProps) {
  // The list is FROZEN for as long as a story stays open. Callers hand down a list that
  // is recomputed under the reader — a refetch on window focus, a personalised ranking
  // that resolves late, an expiry sweep, a block filter — and `index` is derived from
  // `activeId` by looking it up in that list. If the story being read drops out of a
  // fresh list, the lookup fails, `story` becomes null and the whole viewer unmounts:
  // from the outside, it "closes by itself" mid-gesture. A reader's session should not
  // change shape because a background query landed. The snapshot follows the live list
  // while nothing is open, and is replaced if the open id is not in it (a story opened
  // that arrived after the snapshot was taken).
  const adsOnlyPreview = activeId === STORIES_AD_PREVIEW_ID && !!seedAd;
  const groupedLive = useMemo(() => groupByAuthor(liveStories), [liveStories]);
  const frozenStories = useRef<LightboxStory[]>(groupedLive);
  if (
    activeId === null
    || adsOnlyPreview
    || (!adsOnlyPreview && !frozenStories.current.some((s) => s.id === activeId))
  ) {
    // Ads-only strip: no organic id — keep an empty freeze so the original story path is untouched.
    frozenStories.current = adsOnlyPreview ? [] : groupedLive;
  } else if (
    !adsOnlyPreview
    && groupedLive.some((s) => s.id === activeId)
    && groupedLive.length > frozenStories.current.length
    && frozenStories.current.every((s, index) => groupedLive[index]?.id === s.id)
  ) {
    // Prefix-stable growth (profile sequence paging while a story is open): adopt the longer tray.
    frozenStories.current = groupedLive;
  }
  // Frozen against everything but a block (lightboxStoriesAllowed).
  const frozen = frozenStories.current;
  const sessionBlocked = useSessionBlocks();
  const stories = useMemo(
    () => lightboxStoriesAllowed(frozen, sessionBlocked, allowance),
    [frozen, sessionBlocked, allowance],
  );
  // The story being read is one of them: the viewer leaves it, as it does after the reader acts on it.
  const activeWithdrawn = activeId !== null && !adsOnlyPreview
    && frozen.some((s) => s.id === activeId) && !stories.some((s) => s.id === activeId);
  useEffect(() => {
    if (activeWithdrawn) onClose();
  }, [activeWithdrawn, onClose]);

  const { t, language } = useLanguage();
  const { user, session, profile } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const box = useStoryBox();

  // Sponsored slides (HIMMIH Ads, placement STORIES) between people — see storiesPlan.ts. A tray
  // (`endPrompt`) loads the ad data while it is still closed, so it is there when a story opens;
  // they are the same shared queries the Feed uses, so on Home this costs nothing. A single story
  // opened out of context (a DM thumbnail) never asks. Decided when the viewer opens and frozen
  // with the story list above: a slide that appeared or vanished under the reader would shift
  // every scroll position after it. If the data lands only after opening, sponsored slides are
  // added AFTER the story being read and nowhere before it (see the effect further down).
  const adsEnabled = !!session && (endPrompt || activeId !== null);
  const { inventory: adInventory } = useAdInventory(adsEnabled);
  const adViewer = useAdViewer(adsEnabled);
  // People / community / topic rails between authors — same discovery cadence as
  // Shorts/Search; ranking is Worker-queued (`/api/rec/suggest`, `/api/feed/group-topics`).
  const suggestionsEnabled = Boolean(user?.id) && activeId !== null && !adsOnlyPreview;
  const peopleVisit = usePeopleSuggestionFrequency(user?.id, suggestionsEnabled);
  const communityVisit = useCommunitySuggestionFrequency(user?.id, suggestionsEnabled);
  const topicVisit = useTopicSuggestionFrequency(user?.id, suggestionsEnabled);
  const peopleSuggestions = usePeopleSuggestions(peopleVisit.enabled, 'stories');
  const communitySuggestions = useCommunitySuggestions(communityVisit.enabled, 'stories');
  const topicSuggestions = useGroupTopicFeed(topicVisit.enabled);
  const suggestionPeopleRef = useRef(peopleSuggestions.people);
  const suggestionCommunitiesRef = useRef(communitySuggestions.communities);
  const suggestionTopicsRef = useRef(topicSuggestions.topics);
  suggestionPeopleRef.current = peopleSuggestions.people;
  suggestionCommunitiesRef.current = communitySuggestions.communities;
  suggestionTopicsRef.current = topicSuggestions.topics;
  const slidesRef = useRef<{
    forStories: LightboxStory[];
    slides: StoryTrayWithSuggestions<LightboxStory>[];
    adsReady: boolean;
    seedKey: string;
  } | null>(null);
  const seedKey = seedStripTray && seedStripTray.length > 0
    ? `tray:${seedStripTray.map((s) => s.key).join(',')}`
    : seedAd
      ? `ad:${seedAd.unit.id}`
      : '';
  if (activeId === null) {
    slidesRef.current = null;
  } else if (
    !slidesRef.current
    || slidesRef.current.forStories !== stories
    || slidesRef.current.seedKey !== seedKey
  ) {
    let built: StorySlide<LightboxStory>[];
    if (seedStripTray && seedStripTray.length > 0) {
      // Same idea as TurismoStories: the caller's ordered list IS the tray.
      built = [...seedStripTray];
    } else if (adsOnlyPreview && seedAd) {
      built = buildAdsOnlySeedTray([seedAd]);
    } else {
      built = buildStorySlides(stories, adInventory, adViewer, Date.now());
      if (seedAd) built = seedStoryAdSlide(built, seedAd, activeId);
    }
    const withSuggestions = seedStripTray?.length || adsOnlyPreview
      ? built
      : interleaveStorySuggestionSlides(
        built,
        suggestionPeopleRef.current,
        suggestionCommunitiesRef.current,
        { onlyAfterStoryId: activeId, topics: suggestionTopicsRef.current },
      );
    slidesRef.current = {
      forStories: stories,
      slides: withSuggestions,
      adsReady: !!seedStripTray?.length || adsOnlyPreview || (!!adInventory && !!adViewer),
      seedKey,
    };
  }
  const [, setSlidesVersion] = useState(0);
  const slides: StoryTrayWithSuggestions<LightboxStory>[] = slidesRef.current?.slides
    ?? stories.map((story) => ({ kind: 'story' as const, key: story.id, story }));
  const slideIndexById = useMemo(() => {
    const map = new Map<string, number>();
    slides.forEach((slide, i) => { if (slide.kind === 'story') map.set(slide.story.id, i); });
    return map;
  }, [slides]);
  const [adMenuOpen, setAdMenuOpen] = useState(false);
  // Closing the viewer lets go of the sponsored slides the reader never reached (delivery.ts):
  // left counted, they would keep the Feed underneath from showing those ads.
  const viewerOpen = activeId !== null;

  // The end page (StoryEndSlide): the member, and a few of the companions waiting for their
  // story — one small read (list_companions, block-filtered server-side), only while a viewer
  // with that page is open, per viewer, never persisted.
  const endMe = useMemo(
    () => ({
      id: user?.id ?? null,
      name: profile?.full_name || t('user'),
      avatarUrl: (profile?.avatar_url as string | null | undefined) ?? null,
    }),
    [user?.id, profile?.full_name, profile?.avatar_url, t],
  );
  const { data: endCompanionRows } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: [...queryKeys.accompany.companions(user?.id, user?.id ?? ''), 'story-end'] as const,
    queryFn: () => fetchCompanions(user?.id as string, 4),
    enabled: endPrompt && viewerOpen && Boolean(user?.id),
  });
  const endCompanions = useMemo(
    () => (endCompanionRows ?? []).slice(0, 4).map((c) => ({ id: c.id, name: c.fullName, avatarUrl: c.avatarUrl })),
    [endCompanionRows],
  );
  useEffect(() => (viewerOpen ? () => releaseUnseenSlots('STORIES') : undefined), [viewerOpen]);

  // The latest comment shown over the story on screen: the same cached Worker route the thread
  // itself reads (storyCommentsClient), for the ACTIVE story only, kept a minute — light. With
  // the token supabase-js holds now (lib/freshAccessToken.ts), not React state's expired copy.
  const peekStoryId = viewerOpen && !adsOnlyPreview ? activeId : null;
  const { data: peekThread } = useQuery({
    queryKey: ['story-comments-peek', peekStoryId],
    queryFn: async () => {
      const token = user ? await freshAccessToken(user.id) : null;
      return token ? fetchStoryComments(peekStoryId as string, token) : null;
    },
    enabled: Boolean(peekStoryId && user),
    staleTime: 60_000,
  });
  const lastComment = useMemo(() => {
    const rows = peekThread ?? [];
    let latest: StoryCommentRow | null = null;
    for (const row of rows) if (!latest || row.created_at > latest.created_at) latest = row;
    return latest;
  }, [peekThread]);

  const goToProfile = (userId: string) => {
    onClose();
    navigate(`/profile/${userId}`);
  };

  const goToHelpRequest = (id: string) => {
    onClose();
    navigate(`/ajuda-comunidade/${id}`);
  };

  // Counted locally so a reaction and a view register immediately; the strip's
  // own poll brings the authoritative numbers back within the minute.
  const [reacted, setReacted] = useState<Record<string, boolean>>({});
  const [bumps, setBumps] = useState<Record<string, number>>({});

  // Single draft, not per-slide: only the active slide ever renders the input
  // (see the `slideIsActive` gate below), so there is never more than one to type into.
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const [viewersOpen, setViewersOpen] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Public comments, visible to anyone — a separate concept from `replyText`/`sendReply`
  // below, which stays a private DM to the story's owner. Tapping the (read-only) comment
  // field or the send icon opens this; CommentSection reads/writes the thread itself.
  const [commentsOpen, setCommentsOpen] = useState(false);
  // The bottom bar defaults to "compose a public comment" (tap opens `commentsOpen`).
  // Tapping the message icon swaps it, in place, for the private-DM form this bar used to
  // show unconditionally — same `replyText`/`sendReply` plumbing as before, just no longer
  // the default action.
  const [dmComposerOpen, setDmComposerOpen] = useState(false);
  // The whole story (not just an id) so the menu targets whichever SLIDE's button was
  // actually clicked. Several slides are mounted at once in the scroll-snap list, so
  // capturing the per-slide `s` here — rather than reading the single, currently-"active"
  // `story` derived from activeId at render time — is what keeps a tap on an off-screen
  // neighbour's button from opening the menu against the wrong person.
  const [userActionsTarget, setUserActionsTarget] = useState<LightboxStory | null>(null);

  // Settings › Sons e ecrã. Stories open with sound unless the member turned that off.
  // The speaker button is for this visit. A tap still starts the video, so a browser
  // that wants a gesture already has one.
  const [muted, setMuted] = usePlaybackMuted(storiesStartWithSound);

  // Press-and-hold anywhere on the story holds it still, and lets go when the finger or
  // button does. Released from `window` rather than from the element that was pressed: a
  // finger that slides off the photo before lifting (onto the reply bar, past the edge of
  // the screen) would otherwise never deliver its `pointerup` here, and the story would
  // stay frozen with nothing left to un-freeze it.
  const [holding, setHolding] = useState(false);
  useEffect(() => {
    if (!holding) return;
    const release = () => setHolding(false);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    return () => {
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
    };
  }, [holding]);

  // Auto-advance pauses while typing a reply, so the story does not
  // turn the page underneath someone mid-sentence.
  const [replyFocused, setReplyFocused] = useState(false);
  // ...and while the tab itself is in the background, so a story left open on an unfocused
  // tab does not silently burn through every slide before anyone comes back to it.
  const [tabHidden, setTabHidden] = useState(
    typeof document === 'undefined' ? false : document.hidden
  );
  useEffect(() => {
    const onVisibility = () => setTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const index = useMemo(
    () => stories.findIndex((s) => s.id === activeId),
    [stories, activeId]
  );
  const story = index >= 0 ? stories[index] : null;
  const isOwner = !!user && !!story && user.id === story.user_id;
  // The active story's position among the slides (sponsored slides before it shift it).
  const storySlide = story ? (slideIndexById.get(story.id) ?? index) : -1;

  // All keyed to whichever story was open when they were shown — turning the
  // page underneath them (arrow keys, swipe) would otherwise leave a stale
  // panel open over the new story's photo.
  useEffect(() => {
    setViewersOpen(false);
    setShowMenu(false);
    setConfirmDelete(false);
    setReplyText('');
    setSendingReply(false);
    setCommentsOpen(false);
    setDmComposerOpen(false);
  }, [story?.id]);

  // Deferred until the owner actually swipes up to see it — counts and the viewer list are
  // hidden by default, so fetching them on every open of every own story
  // was a query nobody was about to look at most of the time.
  const { data: viewers, isLoading: viewersLoading } = useQuery({
    queryKey: ['turismo-post-viewers', story?.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_turismo_post_viewers', {
        p_post_id: story!.id,
      });
      if (error) throw error;
      return (data ?? []) as StoryViewer[];
    },
    enabled: isOwner && !!story && viewersOpen,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const { tokens: playbackTokens, retryOnError } = useStoryPlaybackTokens(stories, activeId);
  const isVideoStory = story?.media_type === 'video';
  const isTextStory = story?.media_type === 'text';

  // Resolves story_id -> poll_id in the same bounded window as playback tokens.
  // Deliberately NOT embedded into
  // get_paginated_turismo_posts's cached output: vote counts are highly mutable and that
  // RPC sits behind the Worker cache, so StoryPoll fetches the live poll itself instead —
  // this query only needs the id mapping.
  const pollStoryIds = useMemo(
    () => storyPlaybackWindow(stories, activeId).filter((s) => s.media_type === 'poll').map((s) => s.id),
    [stories, activeId],
  );
  const { data: pollIdByStoryId } = useQuery({
    queryKey: ['story-poll-ids', pollStoryIds.slice().sort().join(',')],
    queryFn: async () => {
      const { data, error } = await supabase.from('polls').select('id, story_id').in('story_id', pollStoryIds);
      if (error) throw error;
      return new Map((data || []).map((row: any) => [row.story_id as string, row.id as string]));
    },
    enabled: pollStoryIds.length > 0,
    placeholderData: (previous) => previous && new Map(
      [...previous].filter(([storyId]) => pollStoryIds.includes(storyId)),
    ),
    staleTime: 1000 * 60,
  });

  const [pollResultsFor, setPollResultsFor] = useState<string | null>(null);

  const deleteStory = async () => {
    if (!story) return;
    const deletedId = story.id;
    const authorId = story.user_id;
    setDeleting(true);
    try {
      const { error } = await supabase.from('turismo_posts').delete().eq('id', deletedId);
      if (error) throw error;
      // Cache-write first (same idea as publishStoryStrip): do not wait on invalidate /
      // refetch — the strip is often aggregator-seeded with mayFetch:false.
      markStoryRemovedFromStrip(deletedId);
      queryClient.setQueryData(['turismo-stories-strip'], (held: LightboxStory[] | undefined) =>
        removeStoryFromStrip(held, deletedId));
      if (user?.id) {
        const rankingKey = queryKeys.recommendations.surface(user.id, 'stories', HOME_STRIP_LIMIT);
        queryClient.setQueryData(rankingKey, (held: StoryRankingCache | undefined) =>
          removeStoryFromRanking(held, deletedId));
        queryClient.setQueryData(
          queryKeys.feed.activeStoryAuthors(user.id),
          (held: { id: string; storyIds: string[] }[] | undefined) => {
            if (!held) return held;
            return held
              .map((row) => (row.id !== authorId
                ? row
                : { ...row, storyIds: row.storyIds.filter((id) => id !== deletedId) }))
              .filter((row) => row.storyIds.length > 0);
          },
        );
      }
      // Profile sequence thumbs (any limit the page may hold).
      queryClient.setQueriesData(
        { queryKey: queryKeys.profiles.stories(authorId) },
        (held: { id: string }[] | undefined) =>
          Array.isArray(held) ? held.filter((row) => row.id !== deletedId) : held,
      );
      // Close before toast so the ring/tray redraws without the deleted card in the same turn.
      onClose();
      addToast(t('storyDeleted'), 'success');
      void queryClient.invalidateQueries({ queryKey: ['turismo-posts'] });
    } catch (err) {
      console.error('Error deleting story:', err);
      addToast(t('toastErrDeleteStory'), 'error');
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const fingerRef = useRef(false);
  const dragRef = useRef<{ y: number; top: number } | null>(null);
  const controlRef = useRef(false);
  const scrollElRef = useRef<HTMLDivElement | null>(null);
  const tapRef = useRef<{ x: number; y: number; t: number; moved: boolean } | null>(null);

  /**
   * The cube between one person's stories and the next person's — vertical, top to bottom,
   * like the scrolling it rides on. Between two stories by the SAME person nothing changes:
   * an ordinary slide. Where the author changes (or the end-of-tray slide follows the last
   * story) the two slides turn about the edge they share, like two faces of a cube, and that
   * edge — the seam — is what tells the reader "these are someone else's".
   *
   * Driven by the scroll position and written straight to the DOM (never React state — it
   * runs every scroll frame), so it follows a finger, a wheel or a smooth `go()` alike and
   * cannot lag behind them. A slide below centre swings about its TOP edge, one above about
   * its BOTTOM edge, `d * 90deg` each, so the pair always meet at a right angle at the seam.
   * The far face dims as it recedes, which is most of what makes it read as solid.
   *
   * `perspective()` sits INSIDE the transform, not on the scroller: the property only
   * reaches an element's direct children and the face is a grandchild, so a rotation would be
   * flattened. As a function it projects from the face's own transform-origin — the seam.
   * The transform goes on an inner face, never the snap element: scroll-snap measures a snap
   * area AFTER transforms, so rotating the snapping box would move the snap points mid-swipe.
   */
  const applyCube = useCallback(() => {
    const el = scrollElRef.current;
    if (!el || !el.clientHeight) return;
    const pos = el.scrollTop / el.clientHeight;
    const authorAt = (k: number) => {
      const slide = k >= 0 ? slides[k] : undefined;
      if (!slide) return '__end_of_tray__';
      return slide.kind === 'story' ? slide.story.user_id : `__sponsored_${k}`;
    };
    Array.from(el.children).forEach((slide, k) => {
      const offset = k - pos;
      if (Math.abs(offset) > 1.2) return;
      const face = (slide as HTMLElement).firstElementChild as HTMLElement | null;
      if (!face) return;
      const shade = face.querySelector<HTMLElement>('[data-cube-shade]');
      const d = Math.max(-1, Math.min(1, offset));
      const seamNeighbour = d > 0 ? k - 1 : k + 1;
      const kindAt = (index: number): 'story' | 'ad' | 'end' => {
        const item = index >= 0 ? slides[index] : undefined;
        if (!item) return 'end';
        // People / community rails are their own author group — cube on the seam like ads.
        return item.kind === 'story' ? 'story' : 'ad';
      };
      const flat = Math.abs(d) < 0.002 || !storySeamCubes(kindAt(k), kindAt(seamNeighbour), authorAt(k), authorAt(seamNeighbour));
      if (flat) {
        face.style.transform = '';
        face.style.transformOrigin = '';
        if (shade) shade.style.opacity = '0';
        return;
      }
      face.style.transformOrigin = d > 0 ? 'center top' : 'center bottom';
      face.style.transform = `perspective(1100px) rotateX(${-d * 90}deg)`;
      if (shade) shade.style.opacity = String(Math.min(0.7, Math.abs(d) * 0.75));
    });
  }, [slides]);

  /**
   * The measured height of the scroll viewport, which every slide is then sized to IN
   * PIXELS.
   *
   * A slide used to be `h-full` — `height: 100%` — which only resolves the way this list
   * needs it to if every ancestor between it and the panel hands down a definite height.
   * Through a `flex-1` card that is not reliable, and when it under-resolves the slides end
   * up SHORTER than the viewport scrolling them: two stories then fit on screen at once,
   * the reader sees the tail of one with the head of the next (progress bar, avatar and
   * all) below it, and `scrollTop` — a pixel offset that assumes slide == viewport — points
   * at neither. Measuring once and sizing the slides explicitly makes that impossible by
   * construction: slide height IS viewport height, so exactly one is ever on screen at rest.
   */
  const [slideHeight, setSlideHeight] = useState(0);

  // True while the reader is on the end-of-tray slide (one slot past the last story). The
  // active STORY does not change when they get there — `activeId` stays on the last one, so
  // `story` stays valid and the viewer never unmounts — this only records where the scroll
  // position is. A ref mirrors it for the scroll helpers below, which must read the current
  // value without being re-created (and re-fired as effect dependencies) every time it flips.
  // Generalised from "on the end slide" to any slide that is not a story: a sponsored slide (its
  // index in `slides`) or the end prompt (`slides.length`). `activeId` stays on the last story
  // read either way, exactly as it always did for the end slide.
  const [offSlide, setOffSlide] = useState<number | null>(null);
  const offSlideRef = useRef<number | null>(null);
  offSlideRef.current = offSlide;
  // One page for a story and for an ad. `dest` is set only while that one scroll is moving.
  const pageRef = useRef(storyPageAt(Math.max(0, storySlide)));
  const pageStoryId = useRef<string | null>(null);
  if (pageRef.current.dest === null && offSlide === null && activeId !== pageStoryId.current && storySlide >= 0) {
    pageStoryId.current = activeId;
    pageRef.current = storyPageAt(storySlide);
  } else if (activeId !== pageStoryId.current && offSlide === null && pageRef.current.dest === null) {
    pageStoryId.current = activeId;
  }
  // Original viewer clears offSlide when there is no story — but ads-only preview has no story
  // for the whole session, so clearing here would wipe every page turn on the ad tray.
  useEffect(() => {
    if (!story && !adsOnlyPreview) {
      setOffSlide(null);
      setAdMenuOpen(false);
    }
  }, [!!story, adsOnlyPreview]);
  const atEnd = endPrompt && offSlide === slides.length;
  const adSlide = offSlide !== null && offSlide < slides.length && slides[offSlide]?.kind === 'ad' ? slides[offSlide] : null;
  const suggestionSlide = offSlide !== null && offSlide < slides.length
    && (slides[offSlide]?.kind === 'people'
      || slides[offSlide]?.kind === 'communities'
      || slides[offSlide]?.kind === 'topic')
    ? slides[offSlide]
    : null;

  // The ad data arrived after the viewer opened: add sponsored slides, but only after the story
  // being read — the slides up to and including it keep their places, so the scroll position
  // (a pixel offset into them) stays exactly where the reader is. Once per opening.
  useEffect(() => {
    const current = slidesRef.current;
    if (!current || current.adsReady || !adInventory || !adViewer || activeId === null || adsOnlyPreview) return;
    if (offSlideRef.current !== null) return; // on the end slide: leave the layout alone
    const at = current.forStories.findIndex((s) => s.id === activeId);
    if (at < 0) return;
    let built = buildStorySlides(current.forStories, adInventory, adViewer, Date.now(), { onlyAfterStoryIndex: at });
    if (seedAd) built = seedStoryAdSlide(built, seedAd, activeId);
    const withSuggestions = interleaveStorySuggestionSlides(
      built,
      suggestionPeopleRef.current,
      suggestionCommunitiesRef.current,
      { onlyAfterStoryId: activeId, topics: suggestionTopicsRef.current },
    );
    slidesRef.current = {
      forStories: current.forStories,
      slides: withSuggestions,
      adsReady: true,
      seedKey,
    };
    setSlidesVersion((v) => v + 1);
  }, [adInventory, adViewer, activeId, adsOnlyPreview, seedAd, seedKey]);

  // Suggestion rails arrived after open: insert only ahead of the story being read.
  useEffect(() => {
    const current = slidesRef.current;
    if (!current || activeId === null || adsOnlyPreview || seedStripTray?.length) return;
    if (offSlideRef.current !== null) return;
    const base = current.slides.filter((slide): slide is StorySlide<LightboxStory> => (
      slide.kind === 'story' || slide.kind === 'ad'
    ));
    const next = interleaveStorySuggestionSlides(
      base,
      peopleSuggestions.people,
      communitySuggestions.communities,
      { onlyAfterStoryId: activeId, topics: topicSuggestions.topics },
    );
    const prevKeys = current.slides.map((slide) => slide.key).join('|');
    const nextKeys = next.map((slide) => slide.key).join('|');
    if (prevKeys === nextKeys) return;
    slidesRef.current = { ...current, slides: next };
    setSlidesVersion((v) => v + 1);
  }, [peopleSuggestions.people, communitySuggestions.communities, topicSuggestions.topics, activeId, adsOnlyPreview, seedStripTray]);

  // Strip opened on an ad: land once on that StoryAdSlide. Token is the unit only — if it
  // included activeId, paging onto the next turismo story would re-land on the ad (yank back).
  const seedLanded = useRef<string | null>(null);
  const needSeedSnap = useRef(false);
  useEffect(() => {
    if (!seedAd) {
      seedLanded.current = null;
      needSeedSnap.current = false;
      return;
    }
    const token = seedAd.unit.id;
    if (seedLanded.current === token) return;
    const i = seedStoryAdIndex(slides, seedAd.unit.id);
    if (i < 0) return;
    seedLanded.current = token;
    needSeedSnap.current = true;
    pageRef.current = storyPageAt(i);
    setOffSlide(i);
  }, [seedAd, slides]);

  // The end prompt hands the composer a file the reader picked before it opened.
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerFile, setComposerFile] = useState<File | null>(null);

  useEffect(() => {
    const el = scrollElRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setSlideHeight(el.clientHeight));
    observer.observe(el);
    setSlideHeight(el.clientHeight);
    return () => observer.disconnect();
    // Re-attached only when the panel itself mounts/unmounts — the scroll element does not
    // exist while the viewer is closed.
  }, [!!story || adsOnlyPreview]);

  const snapToActive = useCallback(() => {
    const el = scrollElRef.current;
    if (!el) return;
    // The finger owns the scroll until it lifts. Snapping then is what shook advance:
    // the page had moved forward, and this pulled it back.
    if (fingerRef.current) {
      applyCube();
      return;
    }
    applyPageCommands(el, snapPage(pageRef.current, el.scrollTop, el.clientHeight));
    applyCube();
  }, [applyCube]);

  useEffect(() => {
    if (!needSeedSnap.current || offSlide === null) return;
    needSeedSnap.current = false;
    snapToActive();
  }, [offSlide, snapToActive]);

  // Whether the index change React is about to render came from the reader's own scrolling.
  // If it did, the effect below MUST leave the scroll alone: the browser is mid-gesture and
  // yanking `scrollTop` to the new slide's exact top is what made scrolling feel stuck.
  const indexFromScroll = useRef(false);

  // Every other reason the active story changes — opening the viewer, an arrow or keyboard
  // turn, the parent handing down a different activeId — has no scroll position behind it
  // yet, so it snaps.
  useEffect(() => {
    if (indexFromScroll.current) {
      indexFromScroll.current = false;
      return;
    }
    snapToActive();
  }, [index, snapToActive]);

  // A height change silently invalidates `scrollTop` (a pixel offset into slides that just
  // changed size), so re-snap whenever the measurement moves — a mobile browser collapsing
  // its URL bar, the on-screen keyboard, an orientation change, a desktop window resize.
  // This runs AFTER the render that applied the new height to the slides, so the arithmetic
  // is against the layout the reader is actually looking at.
  //
  // Depends on `slideHeight` ONLY, via a ref rather than `snapToActive` itself: that
  // callback's identity changes on every `index` change too (it closes over `index`), and
  // listing it here as a dependency made this effect re-fire on every page turn — including
  // ones the reader had just made themselves by scrolling — yanking `scrollTop` right back
  // an instant after the browser had already settled it there. That is what turned scrolling
  // BACKWARD (the direction most likely to still be settling when this fired) into what
  // looked like the viewer closing: the fight over `scrollTop` could leave `onScroll` firing
  // for an index the reader never actually landed on.
  const snapToActiveRef = useRef(snapToActive);
  snapToActiveRef.current = snapToActive;
  useEffect(() => {
    if (!slideHeight) return;
    snapToActiveRef.current();
  }, [slideHeight]);

  // Whether the index change React is about to render came from the reader's own scrolling.
  // If it did, the effect below MUST leave the scroll alone: the browser is mid-gesture and
  // yanking `scrollTop` to the new slide's exact top is what made scrolling feel stuck.
  const commitSlide = useCallback((at: number) => {
    const slide = slides[at];
    if (!slide) {
      if (endPrompt && at >= slides.length) setOffSlide(slides.length);
      return;
    }
    if (
      slide.kind === 'ad'
      || slide.kind === 'people'
      || slide.kind === 'communities'
      || slide.kind === 'topic'
    ) {
      setOffSlide(at);
      return;
    }
    setOffSlide(null);
    if (slide.story.id !== activeId) {
      indexFromScroll.current = true;
      onActiveIdChange(slide.story.id);
    }
  }, [slides, endPrompt, activeId, onActiveIdChange]);

  const publish = useCallback((result: PageResult) => {
    const previous = pageRef.current.at;
    pageRef.current = result.page;
    const el = scrollElRef.current;
    if (el && result.commands.length > 0) applyPageCommands(el, result.commands);
    if (result.page.dest === null && result.page.at !== previous) commitSlide(result.page.at);
  }, [commitSlide]);

  const go = useCallback(
    (dir: number, motion: 'smooth' | 'auto' = 'smooth') => {
      const el = scrollElRef.current;
      const height = el?.clientHeight ?? 0;
      if (!el || height <= 0) return;
      const lastSlot = endPrompt ? slides.length : slides.length - 1;
      const from = pageRef.current.dest ?? pageRef.current.at;
      // From the end page, "next" carries on to the first slide again (the owner, 2026-10-09).
      const result = endPrompt && dir > 0 && from >= lastSlot
        ? turnTo(pageRef.current, 0, height, el.scrollTop, motion)
        : beginPageTurn(pageRef.current, dir, lastSlot, height, el.scrollTop, motion);
      publish(result);
      const dest = result.page.dest;
      if (dest === null) return;
      window.setTimeout(() => {
        const node = scrollElRef.current;
        if (!node || pageRef.current.dest !== dest) return;
        publish(finishPageTurn(pageRef.current, node.scrollTop, node.clientHeight));
      }, 600);
    },
    [slides.length, endPrompt, publish]
  );

  // The finger owns the scroll (1.0.144 / 1.0.145). Mandatory snap forces a short forward
  // move back onto the current slide in the same instant, so snap stays off until the
  // finger has landed on one line for two frames — turning snap on one pixel early is the
  // shake that came back after the cube.
  const releaseFinger = useCallback((dir: -1 | 0 | 1) => {
    const el = scrollElRef.current;
    dragRef.current = null;
    const height = el?.clientHeight ?? 0;
    const lastSlot = endPrompt ? slides.length : slides.length - 1;
    const from = pageRef.current.dest ?? pageRef.current.at;
    const index = height > 0 ? fingerLanding(from, dir, lastSlot, endPrompt) : from;
    if (el && height > 0) {
      el.style.scrollSnapType = 'none';
      el.scrollTop = index * height;
    }
    pageRef.current = storyPageAt(index);
    if (index !== from) commitSlide(index);
    fingerRef.current = false;
    const seat = () => {
      const node = scrollElRef.current;
      if (!node || fingerRef.current || pageRef.current.dest !== null) return;
      const h = node.clientHeight;
      if (!(h > 0)) return;
      const top = pageRef.current.at * h;
      if (Math.abs(node.scrollTop - top) > 1) node.scrollTop = top;
      if (Math.abs(node.scrollTop - top) <= 1) {
        applyCube();
        node.style.scrollSnapType = '';
      }
    };
    requestAnimationFrame(() => requestAnimationFrame(seat));
  }, [slides.length, endPrompt, commitSlide, applyCube]);

  useEffect(() => {
    const el = scrollElRef.current;
    if (!el) return;
    const onEnd = () => {
      publish(finishPageTurn(pageRef.current, el.scrollTop, el.clientHeight));
    };
    el.addEventListener('scrollend', onEnd);
    return () => el.removeEventListener('scrollend', onEnd);
  }, [publish, !!story || adsOnlyPreview]);

  /** What auto-advance calls when a slide's timer (or video) runs out: turn the page. Past
   *  the LAST story it goes on to the end-of-tray prompt when there is one, and otherwise
   *  just stops, bar full, and stays put. It used to close the viewer here, but nobody
   *  asked for that, and to a reader who stopped on the last story to
   *  look at it (or who was about to scroll back) a viewer that shuts itself after five
   *  seconds reads as a bug. Closing is always the reader's own act: the X, Escape, or a
   *  tap outside. (`go` refuses to step past the last slot, so this needs no bounds check.) */
  const advanceOrClose = useCallback(() => {
    if (index < 0 && !adsOnlyPreview) return;
    go(1);
  }, [index, go, adsOnlyPreview]);

  // Paused for any reason a person is doing something OTHER than reading the current
  // slide: a sheet/menu/dialog is open over it, or they are typing a reply, or the tab
  // isn't even visible.
  const advancePaused = showMenu || confirmDelete || viewersOpen || !!pollResultsFor || replyFocused || tabHidden || holding || commentsOpen || atEnd || composerOpen || adMenuOpen || !!suggestionSlide;

  const onAd = !!adSlide;
  const adIsVideo = !!(adSlide && adSlide.choice.unit.video);
  const autoAdvanceDurationMs = !onAd && isTextStory
    ? AUTO_ADVANCE_MS.text
    : !onAd && story?.media_type === 'poll'
      ? AUTO_ADVANCE_MS.poll
      : AUTO_ADVANCE_MS.image;

  const [adVideoPlaying, setAdVideoPlaying] = useState(false);
  const [adVideoProgress, setAdVideoProgress] = useState(0);
  useEffect(() => {
    setAdVideoPlaying(false);
    setAdVideoProgress(0);
  }, [offSlide]);

  // A video ad keeps the image-ad clock until the reader plays it (StoryAdSlide). From then
  // on the bar is the video. Treating every video ad as already playing left the bar at 0
  // and the page never turned on its own.
  const adFollowsVideo = onAd && adIsVideo && adVideoPlaying;

  const timedProgress = useAutoAdvanceProgress({
    // Same clocks as turismo stories. Ads-only waits until the seeded ad is on screen
    // (`onAd`) so the bar does not burn before land and "disappear" the creative.
    // A story video follows playback. An unplayed video ad stays on the clock.
    active: (adsOnlyPreview ? onAd : !!story) && !adFollowsVideo && (onAd || !isVideoStory),
    durationMs: autoAdvanceDurationMs,
    paused: advancePaused,
    // Different on the end slide, so stepping BACK to the last story restarts its timer at
    // zero instead of resuming from a full bar — which would complete instantly and carry
    // the reader straight back to the end slide they just left. Ads reset by unit id the
    // same way stories reset by story id.
    resetKey: onAd && adSlide
      ? `ad:${adSlide.choice.unit.id}`
      : story
        ? (atEnd ? `${story.id}:end` : story.id)
        : undefined,
    onComplete: advanceOrClose,
  });

  // Video's own fill: real playback progress, reported by StoryVideo's onProgress. Reset
  // whenever the active story changes so a new video starts its bar at 0, not wherever the
  // previous one left off.
  const [videoProgress, setVideoProgress] = useState(0);
  useEffect(() => { setVideoProgress(0); }, [story?.id]);

  const activeProgress = adFollowsVideo
    ? adVideoProgress
    : !onAd && isVideoStory
      ? videoProgress
      : timedProgress;

  /** The reader opened a sponsored slide's CTA: the ad's own page, out of the viewer. */
  const openAd = (choice: AdSlotChoice) => {
    onClose();
    openAdTarget(choice, user?.id ?? null, navigate);
  };

  // Deliberately does NOT toggle `no-nav` — same as StoryComposer, which this
  // panel is dressed to match. That class forces `main`'s left rail padding to
  // 0 and hides the fixed sidebar/nav (see index.css), a layout recalculation
  // across the whole page that on desktop (a 392px rail collapsing, a sticky
  // sidebar disappearing) is heavy enough to read as a flash. Unnecessary
  // regardless of panel size: this dialog is a fixed, full-viewport z-[100]
  // layer, so the nav underneath is already fully covered without hiding it.
  useEffect(() => {
    if (!story && !adsOnlyPreview) return;
    const onKey = (e: KeyboardEvent) => {
      // The composer is open over the viewer: its keys are not the viewer's.
      if (composerOpen) return;
      // The reply box is a real text input now: without this guard, moving the
      // cursor with the arrow keys turns the page underneath whatever is being typed,
      // and Escape closes the whole viewer instead of just losing focus.
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') go(1);
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [story, adsOnlyPreview, go, onClose, composerOpen]);

  // One view per story per opening. Still non-blocking — a view counter is not worth
  // interrupting someone's reading over — but no longer SILENT.
  //
  // This used to be `.then(undefined, () => {})`, which discarded the error object entirely.
  // That is how the counter managed to fail 100% of the time, for the entire life of the
  // feature, without anyone noticing: the RPC raised on every call from a non-author (an
  // ambiguous `post_id` in its ON CONFLICT clause — fixed in 20260906090000), PostgREST
  // returned 400, and this threw it away. A write that is allowed to fail quietly still has
  // to say so somewhere.
  useEffect(() => {
    if (!story) return;
    // This device has now seen it: the Home strip opens on the newest story NOT seen yet.
    markStorySeen(story.id);
    supabase.rpc('increment_turismo_views', { post_id: story.id }).then(({ error }) => {
      if (error) console.error('increment_turismo_views failed', error);
    }, (error) => console.error('increment_turismo_views failed', error));
  }, [story?.id]);

  // A swipe up on the viewers chip opens the full list, same gesture as
  // dismissing pulls a sheet down elsewhere in the app. A plain tap still
  // works too (onClick fires normally when the pointer barely moves).
  const viewersDragStart = useRef<number | null>(null);
  const onViewersPointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    viewersDragStart.current = e.clientY;
  };
  const onViewersPointerUp = (e: React.PointerEvent) => {
    e.stopPropagation();
    const start = viewersDragStart.current;
    viewersDragStart.current = null;
    if (start !== null && start - e.clientY > 20) setViewersOpen(true);
  };

  /**
   * Reacting is per-SLIDE now (`target`), not the single `story` this closed over before
   * scrolling replaced drag-based paging — several slides are mounted at once, so each
   * one's own button has to name which story it belongs to.
   */
  const react = async (target: LightboxStory) => {
    if (!user) { addToast(t('needLoginToReact'), 'info'); return; }
    if (reacted[target.id]) return;
    setReacted((r) => ({ ...r, [target.id]: true }));
    setBumps((b) => ({ ...b, [target.id]: (b[target.id] ?? 0) + 1 }));
    const { error } = await supabase.rpc('increment_turismo_reactions', { post_id: target.id });
    if (error) {
      setReacted((r) => ({ ...r, [target.id]: false }));
      setBumps((b) => ({ ...b, [target.id]: Math.max(0, (b[target.id] ?? 1) - 1) }));
    } else {
      // A reaction is a real, deliberate act — no recommendation signal was ever emitted
      // for it before this. The weight lives server-side (recommendation_settings.
      // event_weights.story_reaction); this call only reports that it happened.
      recordRecEvent({ type: 'story_reaction', kind: 'story', id: target.id }, 'stories');
    }
  };

  /**
   * The story reply: the typed text is sent as an ordinary direct
   * message to the story's owner, through the same rate-limited Worker route
   * MessagesPage itself uses — not a distinct "story reply" concept in the schema,
   * just another way to start/continue that DM.
   */
  const sendReply = async (target: LightboxStory) => {
    if (!user) { addToast(t('needLoginToMessage'), 'info'); return; }
    const text = replyText.trim();
    if (!text || sendingReply) return;
    setSendingReply(true);
    try {
      await messageApi.sendDirect({
        id: crypto.randomUUID(),
        receiverId: target.user_id,
        text,
        storyId: target.id,
        storyPreviewUrl: target.media_url || undefined,
      });
      setReplyText('');
      addToast(t('storyReplySent'), 'success');
    } catch (err) {
      console.error('Error sending story reply:', err);
      addToast(describeSocialError(err, t('toastMessageSendFailed'), t('accountLockedApi')), 'error');
    } finally {
      setSendingReply(false);
    }
  };

  /**
   * Dwell -> completion vs. quick-skip, per story shown.
   *
   * Photo/text stories have no timer to watch end, so "completed" here means "stayed on
   * it long enough to have actually looked" rather than "a progress bar filled up" — the
   * same 2-second-class threshold this codebase already uses for a glance-length surface
   * (see QUICK_ABANDON_SECONDS in the generic signals module, tuned for longer content;
   * stories are read in a couple of seconds, so the bar here is lower on purpose).
   *
   * One pair of events per story shown (open, then complete-or-skip on the way out) —
   * never a stream while it's on screen, so scrolling through ten stories in this session
   * writes ten small batches, not a running tally of intermediate states.
   */
  const QUICK_SKIP_MS = 1500;
  useEffect(() => {
    if (!story) return;
    const id = story.id;
    const openedAt = Date.now();
    recordRecEvent({ type: 'story_open', kind: 'story', id }, 'stories');
    return () => {
      const dwellMs = Date.now() - openedAt;
      recordRecEvent(
        { type: dwellMs < QUICK_SKIP_MS ? 'story_skip' : 'story_complete', kind: 'story', id },
        'stories'
      );
    };
  }, [story?.id]);

  // The transform that lays the panel exactly over the thumbnail. Scaling about
  // the centre means only the two centres have to be matched up.
  //
  // Opacity stays at 1 throughout: the panel grows out of the card and shrinks
  // back onto it at full strength, so it reads as the photo itself moving rather
  // than as one image cross-fading into another.
  const from = originRect
    ? {
        opacity: 1,
        scale: originRect.width / box.width,
        x: originRect.left + originRect.width / 2 - (box.left + box.width / 2),
        y: originRect.top + originRect.height / 2 - (box.top + box.height / 2),
      }
    : { opacity: 0, scale: 0.92, x: 0, y: 0 };

  // Same easing the coverflow itself moves on, so opening a card and turning one
  // feel like the same object. A tween rather than a spring because the backdrop
  // has to fade on exactly the same clock — a spring's settle time is not a
  // number you can hand to a duration.
  const MOVE = { duration: 0.34, ease: [0.22, 1, 0.36, 1] as const };

  const showViewer = !!story || adsOnlyPreview;

  const body = (
    <AnimatePresence>
      {showViewer && (
        <div
          key="story-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={t('story') || 'Story'}
          onClick={(event) => event.stopPropagation()}
          onWheel={(event) => event.stopPropagation()}
          className="fixed inset-0 z-[100] overscroll-none"
        >
          {/* The backdrop is a sibling of the panel, not its parent. As a parent
              its exit fade multiplied into the panel underneath, so the shrink
              was running invisibly behind an already-transparent layer and the
              close read as a plain fade. */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={MOVE}
            onClick={onClose}
            // Opaque on mobile, dimmed-and-blurred only for the desktop modal. The panel
            // is sized from `window.innerHeight`, which SHRINKS when the on-screen keyboard
            // opens — so on a phone there is a live strip of screen the panel no longer
            // covers, and a translucent backdrop there showed the page (or another story)
            // blurred through it. Black is black.
            // On a phone it also reaches 2px past each side: an iPhone showed the page behind (a Pink
            // account's light pink) as a one-pixel line down the right edge of the screen, the
            // viewer's layer ending a device pixel short of it (the owner, 2026-11-07: "remova a
            // linha ao lado direito"). Overflow of a fixed layer scrolls nothing.
            className={box.isDesktop ? 'absolute inset-0 bg-black/70 backdrop-blur-md' : 'absolute inset-y-0 -left-[2px] -right-[2px] bg-black'}
          />

          <motion.div
            initial={from}
            animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
            exit={from}
            transition={MOVE}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              left: box.left,
              top: box.top,
              width: box.width,
              height: box.height,
              // Phone delimitation: full-bleed width (side inset 0), top = status-bar/safe-area,
              // bottom black stage for the reply row OUTSIDE the card. Corner radius matches
              // the feed post face (`--ui-radius` / `.ui-card`). Bottom padding lives on the
              // actions row (gap + pill + home-indicator), not here — so the card floor lands
              // on the measured line. Top floor `max(..., 1.75rem)` because a non-notch
              // install can report inset 0 while still drawing under the status bar.
              paddingTop: box.isDesktop ? undefined : 'max(env(safe-area-inset-top), 1.75rem)',
              paddingLeft: 0,
              paddingRight: 0,
              paddingBottom: box.isDesktop ? undefined : 0,
            }}
            className="flex flex-col bg-black"
          >
            {/* Rounded story card: wash + header + media clip here. Reply/react sit on the
                black stage below — not over the wash — so the card's bottom curve reads.
                Radius matches the feed post (`--ui-radius`). */}
            <div
              data-testid="story-viewer-card"
              className="relative min-h-0 flex-1 overflow-hidden rounded-[var(--ui-radius)] bg-black"
            >
            {/* The paging surface keeps a slot for every story and mounts content only
                near the active slide, on a scroll-snap list. The
                browser does the actual scrolling/momentum/snapping, and onScroll below
                only reports which slide it settled on. This replaced a drag-threshold +
                wheel-lock scheme of its own, which is what let a paused video's
                tap-to-play control (StoryVideo) swallow the swipe meant to turn the page:
                with real scrolling there is no threshold to fight, a swipe just scrolls.
                Only the slide matching `activeId` gets a live <video> (see StoryVideo's
                own `active` prop) — a page full of decoders is what kills a mid-range
                Android device. */}
            <div
              ref={scrollElRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                applyCube();
                if (fingerRef.current) return;
                publish(reportPageScroll(pageRef.current, el.scrollTop, el.clientHeight));
              }}
              onClick={(e) => {
                const moved = tapRef.current?.moved ?? false;
                tapRef.current = null;
                if (moved) return;
                const target = e.target as HTMLElement | null;
                if (!target || target.closest('button, a, input, textarea, label')) return;
                const rect = e.currentTarget.getBoundingClientRect();
                if (rect.width <= 0) return;
                const x = e.clientX - rect.left;
                if (x < rect.width * 0.28) go(-1);
                else if (x > rect.width * 0.72) go(1);
              }}
              onPointerDown={(e) => {
                setHolding(true);
                fingerRef.current = true;
                tapRef.current = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
                const el = e.currentTarget;
                // Before the first pixel. A partial forward position cannot exist while this is on.
                el.style.scrollSnapType = 'none';
                const target = e.target as HTMLElement | null;
                controlRef.current = !!target?.closest('button, a, input, textarea, label');
                if (pageRef.current.dest !== null) {
                  const nearest = storyPageIndex(el.scrollTop, el.clientHeight);
                  pageRef.current = storyPageAt(nearest ?? pageRef.current.at);
                }
                dragRef.current = controlRef.current ? null : { y: e.clientY, top: el.scrollTop };
                if (controlRef.current) return;
                try { el.setPointerCapture(e.pointerId); } catch { /* already released */ }
              }}
              onPointerMove={(e) => {
                const tap = tapRef.current;
                const drag = dragRef.current;
                if (!tap || !drag) return;
                if (Math.abs(e.clientX - tap.x) > 12 || Math.abs(e.clientY - tap.y) > 12) tap.moved = true;
                const el = e.currentTarget;
                const height = el.clientHeight;
                if (!(height > 0)) return;
                const lastSlot = endPrompt ? slides.length : slides.length - 1;
                const maxTop = Math.max(0, lastSlot) * height;
                el.scrollTop = fingerTravelTop(drag.top, e.clientY - drag.y, maxTop);
                applyCube();
              }}
              onPointerUp={(e) => {
                if (controlRef.current) {
                  controlRef.current = false;
                  fingerRef.current = false;
                  dragRef.current = null;
                  const node = scrollElRef.current;
                  if (node) node.style.scrollSnapType = '';
                  return;
                }
                const tap = tapRef.current;
                if (!tap) {
                  fingerRef.current = false;
                  return;
                }
                const dir = flickPageDir({
                  dx: e.clientX - tap.x,
                  dy: e.clientY - tap.y,
                  dt: performance.now() - tap.t,
                  height: e.currentTarget.clientHeight,
                  scrollTop: e.currentTarget.scrollTop,
                  pageAt: pageRef.current.dest ?? pageRef.current.at,
                });
                releaseFinger(dir);
              }}
              onPointerCancel={() => {
                controlRef.current = false;
                releaseFinger(0);
              }}
              // `absolute inset-0`, not `h-full w-full`: against the card's `relative` box
              // this is a definite size with no percentage chain to resolve, so the viewport
              // the slides are measured against can never come out wrong. `select-none`
              // only while held: a press long enough to pause the story is also long enough
              // for a browser to start selecting the caption under the finger, but a text
              // story is meant to stay selectable the rest of the time.
              // `overscroll-contain`: scrolling past the first or last story must stop dead
              // here, never chain to whatever is behind the panel (the backdrop, or on
              // desktop the page underneath it) — a scroll that leaks past this element is
              // exactly the kind of thing a browser can mistake for a dismiss/back gesture.
              className={
                'absolute inset-0 overflow-y-scroll overscroll-contain snap-y snap-mandatory scrollbar-hide touch-none [overflow-anchor:none]' +
                (holding ? ' select-none' : '')
              }
            >
              {slides.map((slide, slideIndex) => {
                // Preserve snap geometry; only the current slide and neighbours mount media/UI.
                // Ad slots retain their exposure lifecycle: revisiting must not count twice.
                if (slide.kind === 'story' && Math.abs(slideIndex - (offSlide ?? storySlide)) > 1) return <div key={slide.key}
                  style={slideHeight ? { height: slideHeight } : undefined}
                  className="relative h-full w-full snap-start" aria-hidden="true" />;
                if (slide.kind === 'ad') {
                  return (
                    <StoryAdSlide
                      key={slide.key}
                      choice={slide.choice}
                      viewerId={user?.id ?? null}
                      height={slideHeight}
                      active={offSlide === slideIndex}
                      progress={activeProgress}
                      onClose={onClose}
                      onOpen={openAd}
                      onMenuOpenChange={setAdMenuOpen}
                      muted={muted}
                      onToggleMute={() => setMuted((m) => !m)}
                      holdPaused={holding || adMenuOpen}
                      onVideoPlay={() => setAdVideoPlaying(true)}
                      onVideoProgress={setAdVideoProgress}
                      onVideoEnded={advanceOrClose}
                    />
                  );
                }
                if (slide.kind === 'people' || slide.kind === 'communities' || slide.kind === 'topic') {
                  const active = offSlide === slideIndex;
                  const continueNext = () => go(1);
                  const peopleForSlide = slide.kind === 'people'
                    ? peopleSuggestions.people.filter((person) => slide.ids.includes(person.id))
                    : [];
                  const communitiesForSlide = slide.kind === 'communities'
                    ? communitySuggestions.communities.filter((community) => slide.ids.includes(community.id))
                    : [];
                  return (
                    <div
                      key={slide.key}
                      style={slideHeight ? { height: slideHeight } : undefined}
                      className="relative h-full w-full snap-start bg-black"
                    >
                      <div className="absolute inset-0 flex flex-col justify-center">
                        {slide.kind === 'people' && user?.id ? (
                          <ShortPeopleSuggestions
                            people={peopleForSlide}
                            viewerId={user.id}
                            active={active}
                            onDismiss={peopleSuggestions.dismiss}
                            dismissingId={peopleSuggestions.dismissingId}
                            onContinue={continueNext}
                            surface="stories"
                            continueLabel="peopleSuggestionsContinueStories"
                            borderless
                            pageSize={1}
                          />
                        ) : slide.kind === 'communities' && user?.id ? (
                          <ShortCommunitySuggestions
                            communities={communitiesForSlide}
                            viewerId={user.id}
                            active={active}
                            onContinue={continueNext}
                            surface="stories"
                            continueLabel="peopleSuggestionsContinueStories"
                            onDismiss={communitySuggestions.dismiss}
                            onJoin={communitySuggestions.join}
                            busy={communitySuggestions.busy}
                            dismissingId={communitySuggestions.dismissingId}
                            joiningId={communitySuggestions.joiningId}
                          />
                        ) : slide.kind === 'topic' ? (
                          <div className="mx-auto w-full max-w-md px-5">
                            <GroupTopicFeedCard topic={slide.topic} viewerId={user?.id} priority={active} />
                            <button
                              type="button"
                              onClick={continueNext}
                              className="mx-auto mt-4 flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold text-white hover:bg-white/10"
                            >
                              {t('peopleSuggestionsContinueStories')}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  );
                }
                const s = slide.story;
                const slideIsVideo = s.media_type === 'video';
                const slideIsText = s.media_type === 'text';
                const slideIsPoll = s.media_type === 'poll';
                const slidePollId = slideIsPoll ? pollIdByStoryId?.get(s.id) : undefined;
                const slideIsOwner = !!user && user.id === s.user_id;
                const slideIsActive = s.id === activeId;
                // The progress bar is segmented by AUTHOR, not by the whole (mixed-author)
                // list — one segment per story this same person currently has loaded, the
                // segmented progress of the story tray. A solo story still renders, just as a single
                // full-width segment.
                const authorGroup = stories.filter((x) => x.user_id === s.user_id);
                const groupIndex = authorGroup.findIndex((x) => x.id === s.id);
                return (
                  <div
                    key={s.id}
                    // Explicit pixels once measured — see `slideHeight`. `h-full` stays only
                    // as the first-paint fallback, before the measurement exists.
                    style={slideHeight ? { height: slideHeight } : undefined}
                    className="relative h-full w-full snap-start"
                  >
                  {/* The FACE: what the cube rotates (see applyCube). Everything the slide
                      shows lives inside it, so photo, header and caption turn as one. */}
                  <div className="absolute inset-0 will-change-transform [backface-visibility:hidden]">
                    <ApprovedStamp active={!!reacted[s.id]} />
                    {slideIsText ? (
                      <StoryText text={s.description} backgroundId={s.background_id} />
                    ) : slideIsPoll && slidePollId ? (
                      <StoryPoll
                        pollId={slidePollId}
                        active={slideIsActive}
                        isOwner={slideIsOwner}
                        viewerId={user?.id}
                        onOpenResults={() => setPollResultsFor(slidePollId)}
                      />
                    ) : slideIsVideo ? (
                      <StoryVideo
                        storyId={s.id}
                        posterUrl={s.media_url}
                        token={playbackTokens[s.id]}
                        active={slideIsActive}
                        muted={muted}
                        onError={retryOnError}
                        alt={s.description || t('storyVideoAlt')}
                        playLabel={t('playStoryVideo')}
                        onProgress={slideIsActive ? setVideoProgress : undefined}
                        onEnded={slideIsActive ? advanceOrClose : undefined}
                        holdPaused={holding || offSlide !== null}
                      />
                    ) : (
                      <>
                        <ReflectiveMediaWash src={s.media_url} />
                        {/* inset + object-contain: Safari mishandles absolute + max-h% +
                            translate centering (landscape photos squash into a thin strip). */}
                        <img
                          src={mediaSrc(s.media_url)}
                          decoding="async"
                          alt={s.description || t('storyAlt')}
                          referrerPolicy="no-referrer"
                          className="absolute inset-0 z-[1] h-full w-full object-contain"
                        />
                      </>
                    )}

                    {/* From here down each slide is dressed as a full-screen story
                        reader: a segmented progress bar, a plain (no chip background) header
                        row, and everything else sitting directly on the photo under one
                        top/bottom scrim — no frame around the panel and no surfaces of its
                        own, so growing one into the other stays continuous. */}
                    {/* Chrome-only scrims (match editor caption/top readability). Do not paint a
                       full-card veil — that would darken the shared ReflectiveMediaWash. */}
                    <div className="pointer-events-none absolute inset-x-0 top-0 z-[2] h-[22%] bg-gradient-to-b from-black/40 to-transparent" />
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[2] h-[26%] bg-gradient-to-t from-black/[0.34] to-transparent" />

                    {/* Straight onto the wash, near the card's own top edge — the card
                        already starts below the status bar (see the panel's paddingTop), so
                        nothing here needs its own safe-area offset. Always above the mirror. */}
                    <div className="pointer-events-none absolute inset-x-2 top-[7px] z-20 flex gap-1">
                      {authorGroup.map((gs, i) => (
                        <div key={gs.id} className="h-0.5 flex-1 overflow-hidden rounded-full bg-white/30">
                          <div
                            className="h-full bg-white"
                            style={{
                              width:
                                i < groupIndex
                                  ? '100%'
                                  : i === groupIndex && slideIsActive
                                    ? `${activeProgress * 100}%`
                                    : '0%',
                            }}
                          />
                        </div>
                      ))}
                    </div>

                    <div className="absolute inset-x-3 top-6 z-20 flex items-start justify-between gap-2">
                      <div className="relative z-20 flex min-w-0 items-center gap-2">
                        <button
                          onClick={() => goToProfile(s.user_id)}
                          className="relative z-20 flex min-w-0 items-center gap-2"
                        >
                          <Avatar
                            src={s.avatar_url}
                            userId={s.user_id}
                            className="h-8 w-8 shrink-0 rounded-full border border-white/25"
                          />
                          <span className="truncate text-sm font-bold text-white hover:underline">
                            {s.full_name || t('anonymous')}
                          </span>
                        </button>
                        <span className="relative z-20 shrink-0 text-xs font-semibold text-white/70">
                          {formatRelativeTime(s.created_at, language)}
                        </span>
                      </div>

                      <div className="relative z-20 flex shrink-0 items-center gap-2.5">
                        {slideIsVideo && slideIsActive && (
                          <button
                            onClick={() => setMuted((m) => !m)}
                            aria-label={muted ? t('unmute') : t('mute')}
                            aria-pressed={!muted}
                            className="p-1 text-white transition-opacity hover:opacity-70"
                          >
                            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
                          </button>
                        )}
                        {slideIsOwner ? (
                          <button
                            onClick={() => setShowMenu(true)}
                            aria-label={t('more')}
                            className="p-1 text-white transition-opacity hover:opacity-70"
                          >
                            <MoreHorizontal size={18} />
                          </button>
                        ) : (
                          user && (
                            <button
                              onClick={() => setUserActionsTarget(s)}
                              aria-label={t('more')}
                              className="p-1 text-white transition-opacity hover:opacity-70"
                            >
                              <MoreHorizontal size={18} />
                            </button>
                          )
                        )}
                        <button
                          onClick={onClose}
                          aria-label={t('close')}
                          className="p-1 text-white transition-opacity hover:opacity-70"
                        >
                          <X size={20} />
                        </button>
                      </div>
                    </div>

                    {/* Caption and help CTA above the mirror, near the card's bottom curve
                        (the reply row lives outside the card on the black stage). */}
                    <div className="absolute inset-x-3 bottom-4 z-20 flex flex-col gap-3">
                      {/* Not for a text or poll story: there `description`/the question IS the
                          story, already filling the panel above, and repeating it as a caption
                          would show it twice. */}
                      {s.description && !slideIsText && !slideIsPoll && (
                        <p className="scrollbar-hide max-h-24 overflow-y-auto text-sm font-bold leading-tight text-white">
                          <RichTextBody
                            text={s.description}
                            blogMentions={blogMentionsFromPlainText(s.description)}
                            className="text-inherit"
                            blogClassName="text-blog-mention hover:underline"
                          />
                        </p>
                      )}
                      {s.help_request_id && (
                        <button
                          onClick={() => goToHelpRequest(s.help_request_id as string)}
                          className="flex items-center justify-center gap-2 rounded-sm bg-cta px-4 py-2.5 text-xs font-semibold text-cta-foreground transition-all hover:opacity-90 active:scale-95"
                        >
                          {t('cmHelpViewRequestCta')}
                        </button>
                      )}
                    </div>
                  {/* Dims the face as the cube turns it away — opacity is set by applyCube. */}
                  <div
                    data-cube-shade
                    aria-hidden
                    className="pointer-events-none absolute inset-0 z-[40] bg-black opacity-0"
                  />
                  </div>
                  </div>
                );
              })}

              {/* The end-of-tray slide: one more snap position past the last story — the
                  member's own photo with their companions asking for news (StoryEndSlide, the
                  owner's reference, 2026-10-09). The photo library itself can never be listed
                  from a web page (a browser only ever exposes files the reader chooses, through
                  its own picker), so its buttons open that picker — which on a phone IS the
                  reader's gallery — and the chosen file goes straight into the composer. */}
              {endPrompt && (
                <div
                  style={slideHeight ? { height: slideHeight } : undefined}
                  className="relative h-full w-full snap-start"
                >
                <div className="absolute inset-0 will-change-transform [backface-visibility:hidden]">
                  <StoryEndSlide
                    me={endMe}
                    companions={endCompanions}
                    active={atEnd}
                    onClose={onClose}
                    onNext={() => go(1)}
                    t={t}
                  />
                  <div
                    data-cube-shade
                    aria-hidden
                    className="pointer-events-none absolute inset-0 z-[40] bg-black opacity-0"
                  />
                </div>
                </div>
              )}
            </div>

            {/* Arrows are siblings of the scroll list, not inside it: a navigation control
                has to stay in the same spot regardless of scroll position. Clicking one
                scrolls the container (see `go`) rather than jumping straight to a
                different activeId, so a click settles exactly like a real swipe would. */}
            {/* The story's latest comment, over the wash near the card floor — tap
                it for the full thread (the owner's reference, 2026-10-09). */}
            {!atEnd && !adSlide && lastComment && (
              <button
                type="button"
                onClick={() => setCommentsOpen(true)}
                className="absolute bottom-4 left-3 z-[45] flex max-w-[78%] items-center gap-2 text-left"
              >
                <Avatar
                  src={lastComment.avatar_url}
                  userId={lastComment.author_id}
                  className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-white/25"
                />
                <span className="min-w-0 truncate rounded-[20px] rounded-bl-[6px] bg-black/55 px-4 py-2 text-sm font-semibold text-white backdrop-blur-md">
                  {lastComment.content}
                </span>
              </button>
            )}

            {slides.length > 1 && (
              <>
                <button
                  onClick={() => go(-1)}
                  aria-label={t('previous')}
                  className="absolute left-2 top-1/2 z-50 -translate-y-1/2 w-8 h-8 flex items-center justify-center bg-black/40 backdrop-blur-md rounded-full text-white transition-colors hover:bg-black/60"
                >
                  <ChevronLeft size={18} />
                </button>
                <button
                  onClick={() => go(1)}
                  aria-label={t('next')}
                  className="absolute right-2 top-1/2 z-50 -translate-y-1/2 w-8 h-8 flex items-center justify-center bg-black/40 backdrop-blur-md rounded-full text-white transition-colors hover:bg-black/60"
                >
                  <ChevronRight size={18} />
                </button>
              </>
            )}
            </div>

            {/* Action row on the black stage below the rounded card (once for the
                active story). Measured reference: ~15px gap, ~44px pill, ~42px under
                the pill (home indicator) → ~101px total below the card. */}
            <div
              data-testid="story-viewer-actions"
              className="pointer-events-none relative z-[46] shrink-0 px-4 pt-[17px]"
              style={{ paddingBottom: 'max(2.6875rem, env(safe-area-inset-bottom))' }}
            >
              <div className="pointer-events-auto flex h-11 items-center">
              {atEnd ? (
                // The end page's "share a story": here, where a story's comment field sits, and
                // drawn like it (the owner, 2026-10-09). Both open the device's own picker.
                <div className="flex w-full items-center gap-3">
                  <label
                    aria-label={t('selectPhotoOrVideo')}
                    className="relative flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/40 text-white"
                  >
                    <Plus size={20} strokeWidth={4.5} />
                    <input
                      type="file"
                      accept={STORY_VIDEO_FORMAT.acceptAttributeWithImages}
                      className="sr-only"
                      onChange={(e) => {
                        const picked = e.target.files?.[0];
                        e.target.value = '';
                        if (!picked) return;
                        setComposerFile(picked);
                        setComposerOpen(true);
                      }}
                    />
                  </label>
                  <label className="relative min-w-0 flex-1 cursor-pointer truncate rounded-full border border-white/40 bg-transparent px-4 py-2.5 text-left text-sm font-semibold text-white/60">
                    {t('storyEndPlaceholder')}
                    <input
                      type="file"
                      accept={STORY_VIDEO_FORMAT.acceptAttributeWithImages}
                      className="sr-only"
                      onChange={(e) => {
                        const picked = e.target.files?.[0];
                        e.target.value = '';
                        if (!picked) return;
                        setComposerFile(picked);
                        setComposerOpen(true);
                      }}
                    />
                  </label>
                </div>
              ) : adSlide || !story ? null : isOwner ? (
                <button
                  onClick={() => setViewersOpen(true)}
                  onPointerDown={onViewersPointerDown}
                  onPointerUp={onViewersPointerUp}
                  onPointerCancel={() => { viewersDragStart.current = null; }}
                  className="mx-auto flex flex-col items-center gap-0.5 py-1 text-white/80 transition-colors hover:text-white"
                >
                  <ChevronUp size={16} />
                  <span className="text-xs font-bold">{t('storyViewers')}</span>
                </button>
              ) : dmComposerOpen ? (
                // The old default: a private DM to the story's owner. Demoted behind the
                // message icon below, but otherwise unchanged — same replyText/sendReply.
                <form
                  onSubmit={(e) => { e.preventDefault(); sendReply(story); }}
                  className="flex w-full items-center gap-3"
                >
                  <button
                    type="button"
                    onClick={() => setDmComposerOpen(false)}
                    aria-label={t('cancel')}
                    className="shrink-0 text-white/70 transition-colors hover:text-white"
                  >
                    <X size={20} />
                  </button>
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    onFocus={() => setReplyFocused(true)}
                    onBlur={() => setReplyFocused(false)}
                    placeholder={`${t('storyReplyPlaceholder')} ${story.full_name || t('anonymous')}...`}
                    disabled={sendingReply}
                    autoFocus
                    className="flex-1 min-w-0 bg-transparent text-white placeholder:text-white/70 text-sm font-semibold rounded-full px-4 py-2.5 border border-white/40 focus:outline-none focus:border-white/70 disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    disabled={!replyText.trim() || sendingReply}
                    aria-label={t('sendMessage')}
                    className="shrink-0 text-white transition-transform active:scale-90 disabled:opacity-40"
                  >
                    {sendingReply ? <Loader2 size={24} className="animate-spin" /> : <Send size={24} />}
                  </button>
                </form>
              ) : (
                // Default row: a public comment (tap the field or Send opens the thread —
                // everyone can read it, same as tapping a post's comment field on the feed),
                // react, or switch to the private DM above via the message icon.
                <div className="flex w-full items-center gap-[18px]">
                  <button
                    type="button"
                    onClick={() => setCommentsOpen(true)}
                    className="min-w-0 flex-1 truncate rounded-full border border-white/30 bg-transparent px-4 py-2.5 text-left text-base font-medium text-white/90"
                  >
                    {t('addCommentPlaceholder')}
                  </button>
                  <button
                    type="button"
                    onClick={() => react(story)}
                    aria-pressed={!!reacted[story.id]}
                    aria-label={t('react') || 'React'}
                    className="shrink-0 text-white transition-transform active:scale-90"
                  >
                    <ReactionIcon kind="like" active={!!reacted[story.id]}><Heart size={23} className={reacted[story.id] ? 'text-cta fill-cta' : 'fill-transparent'} /></ReactionIcon>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDmComposerOpen(true)}
                    aria-label={t('sendPrivateMessage')}
                    className="shrink-0 text-white transition-transform active:scale-90"
                  >
                    <MessageCircle size={23} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCommentsOpen(true)}
                    aria-label={t('comment')}
                    className="shrink-0 text-white transition-transform active:scale-90"
                  >
                    <Send size={23} />
                  </button>
                </div>
              )}
              </div>
            </div>

          {/* Owner-only: who viewed this story. Slides up over the photo
              itself (not a separate centred dialog) since the chip that
              opens it already sits on the photo too — swiping it down, or
              tapping the scrim above it, closes it the same way it opened. */}
          <AnimatePresence>
            {viewersOpen && isOwner && (
              <>
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setViewersOpen(false)}
                  // The platform's sheet scrim (the comments' and the options' 70%): the sheet
                  // is liquid glass now, and a photo dimmed only 40% left its text unreadable.
                  className="absolute inset-0 z-20 bg-black/70"
                />
                {/* The platform's liquid card (surface.css `ui-liquid-dialog`), docked to the
                    viewer's bottom edge at every width, so only its top corners are round. */}
                <motion.div
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ type: 'spring', damping: 30, stiffness: 320 }}
                  onClick={(e) => e.stopPropagation()}
                  className="ui-liquid-dialog absolute inset-x-0 bottom-0 z-30 max-h-[75%] flex flex-col overflow-hidden"
                  style={{ borderRadius: 'var(--ui-radius) var(--ui-radius) 0 0' }}
                >
                  <div
                    onPointerDown={(e) => { viewersDragStart.current = e.clientY; }}
                    onPointerUp={(e) => {
                      const start = viewersDragStart.current;
                      viewersDragStart.current = null;
                      if (start !== null && e.clientY - start > 40) setViewersOpen(false);
                    }}
                    className="flex justify-center pt-2 pb-1 shrink-0 cursor-grab active:cursor-grabbing"
                  >
                    <div className="w-9 h-1 rounded-full bg-border" />
                  </div>

                  <div className="flex items-center justify-between gap-4 px-4 pb-2 shrink-0">
                    <div className="flex items-center gap-3">
                      {/* A view count is a stat beside the reaction count, not a
                          heading — same markup as its sibling. */}
                      <span className="flex items-center gap-1.5 text-sm font-normal text-muted-foreground">
                        <Eye size={13} /> {formatCount(story.views_count ?? 0, language)}
                      </span>
                      <span className="flex items-center gap-1.5 text-sm font-normal text-muted-foreground">
                        <Heart size={13} /> {formatCount((story.reactions_count ?? 0) + (bumps[story.id] ?? 0), language)}
                      </span>
                    </div>
                    <button
                      onClick={() => setViewersOpen(false)}
                      aria-label={t('close')}
                      className="p-1 -m-1 text-muted-foreground hover:text-foreground transition-colors"
                    >
                      <X size={16} />
                    </button>
                  </div>

                  <div className="flex-1 overflow-y-auto custom-scrollbar px-2 pb-2">
                    {viewersLoading ? (
                      <div className="flex items-center justify-center py-10 text-muted-foreground">
                        <Loader2 size={20} className="animate-spin" />
                      </div>
                    ) : !viewers || viewers.length === 0 ? (
                      <p className="text-sm font-semibold text-muted-foreground text-center py-10">
                        {t('noStoryViewsYet')}
                      </p>
                    ) : (
                      <div className="space-y-1">
                        {viewers.map((v) => (
                          <div
                            key={v.viewer_id}
                            className="flex items-center gap-3 p-2 rounded-sm hover:bg-surface-2 transition-colors"
                          >
                            <Avatar
                              src={v.avatar_url}
                              userId={v.viewer_id}
                              className="w-9 h-9 rounded-full overflow-hidden border border-border shrink-0"
                            />
                            <p className="min-w-0 flex-1 text-sm font-semibold text-foreground truncate">
                              {v.full_name || t('anonymous')}
                            </p>
                            <span className="text-xs font-bold text-muted-foreground shrink-0">
                              {formatRelativeTime(v.viewed_at, language)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </motion.div>
              </>
            )}
          </AnimatePresence>
          </motion.div>

          {/* Story options — just delete today, same "..." menu shape as
              PostCard's post-options sheet. */}
          <AnimatePresence>
            {showMenu && (
              <div
                className="fixed inset-0 z-[105] flex flex-col justify-end sm:items-center sm:justify-center"
                onClick={() => setShowMenu(false)}
              >
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 bg-black/70 backdrop-blur-sm"
                />
                <motion.div
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ type: 'spring', damping: 28, stiffness: 320 }}
                  role="dialog"
                  aria-modal="true"
                  aria-label={t('storyOptions')}
                  onClick={(e) => e.stopPropagation()}
                  className="ui-card ui-card--flush ui-liquid-dialog ui-liquid-dialog--sheet relative flex w-full flex-col sm:max-w-sm"
                >
                  <div className="ui-sheet-head">
                    <h3 className="ui-section-label">{t('storyOptions')}</h3>
                    <button onClick={() => setShowMenu(false)} className="ui-control" aria-label={t('close')}>
                      <X size={18} />
                    </button>
                  </div>

                  <div className="p-2">
                    <button
                      onClick={() => { setShowMenu(false); setConfirmDelete(true); }}
                      className="flex w-full items-center gap-3 rounded-sm px-3 py-3 text-left transition-colors hover:bg-surface-2"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-border bg-surface-2 text-muted-foreground">
                        <Trash2 size={17} />
                      </span>
                      <span className="text-sm font-bold text-foreground">{t('deleteStory')}</span>
                    </button>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>

          {/* Delete confirmation — same shape as PostCard's, the closest
              existing "delete my own content" pattern in the app. */}
          <AnimatePresence>
            {confirmDelete && (
              <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => !deleting && setConfirmDelete(false)}
                  className="absolute inset-0 bg-black/80 backdrop-blur-sm"
                />
                <motion.div
                  initial={{ opacity: 0, scale: 0.95, y: 20 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: 20 }}
                  className="ui-card ui-card--flush ui-card--padded ui-liquid-dialog relative w-full max-w-sm"
                >
                  <div className="text-center">
                    <div className="w-16 h-16 bg-danger/10 rounded-sm border border-danger/20 flex items-center justify-center mx-auto mb-4">
                      <Trash2 className="text-danger" size={28} />
                    </div>
                    <h3 className="ui-section-label">{t('deleteStory')}</h3>
                    <p className="text-muted-foreground text-sm leading-relaxed mb-6 font-semibold">
                      {t('confirmDeleteStory')}
                    </p>
                    <div className="flex gap-3">
                      <button
                        onClick={() => setConfirmDelete(false)}
                        disabled={deleting}
                        className="ui-pill ui-pill--keep-label flex-1 transition-colors border-border disabled:opacity-50"
                      >
                        {t('cancel')}
                      </button>
                      <button
                        onClick={deleteStory}
                        disabled={deleting}
                        className="ui-pill ui-pill--danger ui-pill--keep-label flex-1 disabled:opacity-50"
                      >
                        {deleting ? <Loader2 size={16} className="animate-spin" /> : t('delete')}
                      </button>
                    </div>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>

          {/* Creator-only poll management — same component the feed's PollCard opens,
              same fixed-overlay pattern confirmDelete above uses. */}
          {pollResultsFor && (
            <React.Suspense fallback={null}>
              <PollResultsModal
                pollId={pollResultsFor}
                viewerId={user?.id}
                onClose={() => setPollResultsFor(null)}
                onDeleted={() => setPollResultsFor(null)}
              />
            </React.Suspense>
          )}

          {/* Public comments — visible to anyone, distinct from the private DM above.
              Renders its own fixed(z-[10000])/full-screen sheet, same shape PostCard already
              opens for a feed post's comments; nothing here needs to size or position it. */}
          {commentsOpen && story && (
            <React.Suspense fallback={null}>
              <CommentSection
                postId={story.id}
                session={session}
                resourceType="story"
                onClose={() => setCommentsOpen(false)}
              />
            </React.Suspense>
          )}
        </div>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return null;
  return (
    <>
      {createPortal(body, document.body)}
      {/* Portalled AFTER the viewer, into its own stacking context above it. The composer
          brings its own `fixed z-[100]` overlay — the same layer as this viewer — and two
          equal z-indexes fall back to DOM order, so mounting it in place (inside whatever
          the caller is) would slide it UNDER the viewer it was opened from. */}
      {composerOpen && createPortal(
        <div className="relative z-[110]">
          <React.Suspense fallback={null}>
            <StoryComposer
              open
              initialFile={composerFile}
              onClose={() => { setComposerOpen(false); setComposerFile(null); }}
              // Posting is the whole point of the prompt: leave the tray behind and let the
              // feed's own story strip (invalidated by the composer) show the new one.
              onPosted={onClose}
            />
          </React.Suspense>
        </div>,
        document.body,
      )}
      {userActionsTarget && (
        <UserActionMenu
          userId={userActionsTarget.user_id}
          userName={userActionsTarget.full_name || t('anonymous')}
          open={!!userActionsTarget}
          // A block or a mute made here hides that person's stories at once (`stories` above): the
          // viewer leaves silently if it was the one being read, and keeps reading otherwise.
          onClose={() => setUserActionsTarget(null)}
        />
      )}
    </>
  );
}
