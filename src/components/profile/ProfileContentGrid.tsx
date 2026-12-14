import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BarChart3, Clapperboard, Copy, Mic, Play, Video } from 'lucide-react';
import { useCanvasEntry } from '../../hooks/useCanvasCatalog';
import { resolveCanvasUrl } from '../../lib/canvas/catalog';
import { shortMediaUrl, type ShortPlaybackToken } from '../../lib/shortsClient';
import type { ShortTileItem } from '../shorts/ShortTile';
import { cn } from '../../lib/utils';
import '../saved/saved.css';
import { mediaSrc } from '../../lib/platform';
import { useDataSaver } from '../media/HeldPhoto';
import { postMediaTransitionName, withViewTransition } from '../../lib/viewTransition';

/**
 * A profile's posts and Shorts, drawn exactly as the Guardados grid draws them (the owner,
 * 2026-10-29: "os conteúdos devem aparecer organizados assim no perfil"): three square columns
 * with a hairline between them and rounded outer corners; a photo fills its square; a text post
 * written on a Canvas photo shows that photo with its words over it in white; a text post with
 * no photo shows its words; a video, a poll, a carousel and a Short carry a round badge in the
 * corner; an audio post shows a microphone mark in the centre of the preview. The styles are
 * saved.css's — one look for both grids.
 *
 * In the same frame as the Guardados page (the owner, 2026-10-30: "o mesmo contorno e cantos"): the
 * grid is its own `.ui-card`, which draws the hairline and the rounded corners.
 *
 * Always three columns, also on a computer: the profile is a narrow column (unlike the Guardados
 * page, which goes to four).
 */
export function ProfileContentGrid({ children }: { children: React.ReactNode }) {
  return <div className="ui-card ui-card--flush saved-grid saved-grid--profile">{children}</div>;
}

/** What a post tile reads of a grid post (ProfilePage's toGridPost). */
export interface ProfileGridPost {
  id: string;
  title?: string | null;
  content?: string | null;
  image?: string | null;
  cover_image?: string | null;
  backgroundId?: string | null;
  youtube_url?: string | null;
  /** Voice note under /media/audios/… — centre mic mark on the tile. */
  audio_url?: string | null;
  poll?: { question?: string | null } | null;
  slides?: unknown[] | null;
}

/** The words of a post, without markup, on one line. */
export function postPlainText(post: ProfileGridPost, fallback: string): string {
  const text = String(post.poll?.question || post.title || post.content || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text || fallback;
}

export function ProfilePostTile({ post, fallbackLabel }: { post: ProfileGridPost; fallbackLabel: string }) {
  const saver = useDataSaver();
  const navigate = useNavigate();
  const photo = post.image || post.cover_image || null;
  // A text post written on a Canvas background: that photo, resolved from the static catalog
  // (no database read). Until it resolves — or if it never does — the words are shown alone.
  const { data: canvasEntry } = useCanvasEntry(!photo ? post.backgroundId ?? null : null);
  const canvasPhoto = !photo && canvasEntry ? resolveCanvasUrl(canvasEntry, 'thumb') : null;
  const src = photo || canvasPhoto;
  const words = postPlainText(post, fallbackLabel);
  const isAudio = Boolean(post.audio_url) && !post.youtube_url;
  const badge = post.youtube_url ? <Video size={12} /> : post.poll ? <BarChart3 size={12} /> : (post.slides?.length ?? 0) > 1 ? <Copy size={12} /> : null;
  const mediaName = src && !saver ? postMediaTransitionName(post.id) : undefined;

  return (
    <Link
      to={`/post/${post.id}`}
      aria-label={words}
      className={cn('saved-tile', canvasPhoto && 'saved-tile--over-photo')}
      onClick={(event) => {
        // Shared-element morph into the permalink when View Transitions are available.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        withViewTransition(() => navigate(`/post/${post.id}`));
      }}
    >
      {src && !saver && (
        <img
          src={mediaSrc(src)}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          style={mediaName ? ({ viewTransitionName: mediaName } as React.CSSProperties) : undefined}
        />
      )}
      {(!src || canvasPhoto || saver) && (
        <span className="saved-tile-text">
          <span className="saved-tile-title">{words}</span>
        </span>
      )}
      {isAudio && (
        <span className="saved-tile-mark" aria-hidden="true">
          <Mic size={18} strokeWidth={2.25} />
        </span>
      )}
      {badge && <span className="saved-tile-badge" aria-hidden="true">{badge}</span>}
    </Link>
  );
}

/** A Short in the grid: its poster, and the play badge. A tap opens it in the viewer. */
export function ProfileShortGridTile({ item, token, onOpen, label }: {
  item: ShortTileItem;
  token: ShortPlaybackToken | undefined;
  onOpen: () => void;
  label: string;
}) {
  const poster = shortMediaUrl(item.id, item.poster_path, token);
  return (
    <button type="button" className="saved-tile" onClick={onOpen} aria-label={item.caption ? `${label}: ${item.caption}` : label}>
      {poster ? (
        <img src={mediaSrc(poster)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
      ) : (
        <span className="saved-tile-text">
          {item.caption ? <span className="saved-tile-title">{item.caption}</span> : <Clapperboard size={20} aria-hidden="true" />}
        </span>
      )}
      <span className="saved-tile-badge" aria-hidden="true"><Play size={12} /></span>
    </button>
  );
}
