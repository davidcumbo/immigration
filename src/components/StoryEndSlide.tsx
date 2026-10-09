import React, { useEffect, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { Heart, Plus, ThumbsUp, X } from 'lucide-react';
import { Avatar } from './Avatar';
import { cn } from '../lib/utils';
import './storyEnd.css';

export interface StoryEndPerson {
  id: string;
  name: string | null;
  avatarUrl: string | null;
}

interface StoryEndSlideProps {
  /** The member reading — the story they are invited to post is theirs. */
  me: { name: string; avatarUrl: string | null };
  /** A few of the people who accompany them: the ones waiting for that story. */
  companions: StoryEndPerson[];
  /** True while this slide is the one on screen: the reactions float and the messages turn only then. */
  active: boolean;
  /** The file types the story composer takes. */
  accept: string;
  onPick: (file: File) => void;
  onClose: () => void;
  t: (key: string) => string;
}

/** What the companions "say", one at a time in the bubble over the member's photo. */
const NUDGES = [
  'storyEndNudge1',
  'storyEndNudge2',
  'storyEndNudge3',
  'storyEndNudge4',
  'storyEndNudge5',
  'storyEndNudge6',
] as const;
const NUDGE_MS = 3600;

/** The reactions rising over the photo, as on a story the companions are cheering: where, when, how big. */
const FLOATERS = [
  { icon: 'heart', x: '-46px', delay: '0s', size: '38px' },
  { icon: 'like', x: '6px', delay: '0.7s', size: '42px' },
  { icon: 'like', x: '58px', delay: '1.5s', size: '36px' },
  { icon: 'heart', x: '-12px', delay: '2.2s', size: '34px' },
  { icon: 'like', x: '34px', delay: '2.9s', size: '40px' },
  { icon: 'heart', x: '-64px', delay: '3.6s', size: '32px' },
] as const;

/**
 * The last page of the stories viewer, after the last story: the member's own photo, large, in
 * the middle, a bubble over it where their companions ask for news ("Estamos com saudades",
 * "Onde visitaste hoje?", …), a few of those companions' avatars "waiting for your story", and
 * the way to post one — laid out like the owner's reference (a Facebook profile-photo story,
 * 2026-10-09), in the platform's colours: the accent blue with black lettering, never red.
 *
 * Both the round + and the bar open the device's own picker (a web page can never list the
 * photo library); the chosen file goes straight into the story composer.
 */
export function StoryEndSlide({ me, companions, active, accept, onPick, onClose, t }: StoryEndSlideProps) {
  const reduceMotion = !!useReducedMotion();
  const [nudge, setNudge] = useState(0);

  useEffect(() => {
    if (!active || reduceMotion) return;
    const id = window.setInterval(() => setNudge((n) => (n + 1) % NUDGES.length), NUDGE_MS);
    return () => window.clearInterval(id);
  }, [active, reduceMotion]);

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) onPick(file);
  };

  return (
    <div className={cn('story-end', active && 'is-active')}>
      {/* The member's photo again, blurred into the whole page — the reference's backdrop. */}
      <div className="story-end-backdrop" aria-hidden="true">
        {me.avatarUrl && <img src={me.avatarUrl} alt="" referrerPolicy="no-referrer" draggable={false} />}
      </div>

      <div className="story-end-head">
        <span className="story-end-head-avatar"><Avatar src={me.avatarUrl} alt="" className="rounded-full" /></span>
        <span className="story-end-head-text">
          <strong>{me.name}</strong>
          <span>{t('storyEndYourStory')}</span>
        </span>
        <button type="button" className="story-end-close" onClick={onClose} aria-label={t('close')}>
          <X aria-hidden="true" />
        </button>
      </div>

      {!reduceMotion && (
        <div className="story-end-float" aria-hidden="true">
          {FLOATERS.map((f, i) => (
            <span
              key={i}
              className="story-end-floater"
              style={{ '--x': f.x, '--delay': f.delay, '--size': f.size } as React.CSSProperties}
            >
              {f.icon === 'heart' ? <Heart /> : <ThumbsUp />}
            </span>
          ))}
        </div>
      )}

      <div className="story-end-center">
        <div className="story-end-bubble">
          <span className="story-end-bubble-label">{t('storyEndBubbleLabel')}</span>
          <p key={nudge} className="story-end-bubble-text" aria-live="polite">{t(NUDGES[nudge])}</p>
          <span className="story-end-bubble-dot story-end-bubble-dot--big" aria-hidden="true" />
          <span className="story-end-bubble-dot story-end-bubble-dot--small" aria-hidden="true" />
        </div>

        <div className="story-end-photo">
          <Avatar src={me.avatarUrl} alt={me.name} className="rounded-full" iconClassName="w-2/5 h-2/5" />

          {companions.length > 0 && (
            <div className="story-end-waiting">
              <span className="story-end-waiting-label">{t('storyEndWaiting')}</span>
              <span className="story-end-faces">
                {companions.map((c) => (
                  <span key={c.id} className="story-end-face" title={c.name ?? undefined}>
                    <Avatar src={c.avatarUrl} alt={c.name ?? ''} className="rounded-full" />
                  </span>
                ))}
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="story-end-bar">
        <label className="story-end-plus" aria-label={t('selectPhotoOrVideo')}>
          <Plus aria-hidden="true" />
          <input type="file" accept={accept} className="story-end-file" onChange={pick} />
        </label>
        <label className="story-end-pill">
          <span>{t('storyEndPlaceholder')}</span>
          <input type="file" accept={accept} className="story-end-file" onChange={pick} />
        </label>
      </div>
    </div>
  );
}
