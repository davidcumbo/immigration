import React, { useEffect, useState, type ReactNode } from 'react';
import { Avatar } from '../../Avatar';
import type { StoryBox } from '../../story/useStoryBox';
import { serverNow } from '../../../lib/mentoring';
import { useScrollLock } from '../../../lib/scrollLock';
import { cn } from '../../../lib/utils';
import { sessionProgress } from './callLayout';
import './call.css';

/**
 * The video call drawn as the story viewer (the owner, 2026-10-17: "deve ter interface da
 * plataforma, deve parecer exactamente como aparece a visualização de story"): the same panel
 * (useStoryBox — the whole screen on a phone, the centred phone-shaped card over a dimmed page on
 * a desktop), the black band under the status bar, the rounded card with its top scrim, the thin
 * progress line at its top edge — here the session's own clock — the header row on the image
 * (avatar, bold name, the time beside it; the story's "…" and its close on the right), and the
 * black bar under the card. The glass controls sit ON the card (the owner: "os botões devem ser
 * glass e sobre a tela").
 *
 * Shared by the session page's lobby and the live call (CallStage), so the screen never changes
 * shape between "connecting" and "connected". `data-liquid="dark"` makes the error token read as
 * the red made for dark backgrounds inside (surface.css).
 */

const PROGRESS_TICK_MS = 5_000;

/** The story's progress line, as the session's elapsed share. Ticks every few seconds on its own, so nothing else re-renders. */
function SessionProgressLine({ startsAt, endsAt }: { startsAt: string; endsAt: string }) {
  const [now, setNow] = useState(() => serverNow());
  useEffect(() => {
    const timer = setInterval(() => setNow(serverNow()), PROGRESS_TICK_MS);
    return () => clearInterval(timer);
  }, []);
  const progress = sessionProgress(startsAt, endsAt, now);
  if (progress === null) return null;
  return (
    <div className="pointer-events-none absolute inset-x-2 top-2 z-10 flex gap-1" aria-hidden="true">
      <div className="h-0.5 flex-1 overflow-hidden rounded-full bg-white/30">
        <div className="h-full bg-white" style={{ width: `${progress * 100}%` }} />
      </div>
    </div>
  );
}

export interface CallFrameProps {
  box: StoryBox;
  /** The dialog's accessible name. */
  label: string;
  startsAt?: string | null;
  endsAt?: string | null;
  name: string;
  avatarUrl?: string | null;
  /** Beside the name, where the story shows its age: the call clock, a muted microphone. */
  meta?: ReactNode;
  /** Right of the header: the story's "…" and its close — here More and Minimise. */
  actions: ReactNode;
  /** What fills the card under the scrim: the video, or the lobby's line. */
  media: ReactNode;
  /** On the card, over the scrim: the self view, notices, the glass controls. */
  overlay?: ReactNode;
  /** The black bar under the card. */
  footer: ReactNode;
  /** Above the lobby's frame: the live call is drawn over the page that opened it. */
  raised?: boolean;
}

export function CallFrame({ box, label, startsAt, endsAt, name, avatarUrl, meta, actions, media, overlay, footer, raised = false }: CallFrameProps) {
  // The document never scrolls behind the call; the counted lock is released on unmount.
  useScrollLock(true, 'mentoring-call');
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      data-liquid="dark"
      className={cn('fixed inset-0 overscroll-none text-white', raised ? 'z-[91]' : 'z-[90]')}
    >
      {/* Opaque on a phone, the dimmed and blurred page on a desktop — the story's backdrop. */}
      <div className={box.isDesktop ? 'absolute inset-0 bg-black/70 backdrop-blur-md' : 'absolute inset-0 bg-black'} />
      <div
        style={{
          position: 'fixed',
          left: box.left,
          top: box.top,
          width: box.width,
          height: box.height,
          // The story's black band under the phone's status bar (see StoryLightbox).
          paddingTop: box.isDesktop ? undefined : 'max(env(safe-area-inset-top), 1.75rem)',
        }}
        className="flex flex-col bg-black"
      >
        <div className="relative min-h-0 flex-1 overflow-hidden rounded-xl border border-black/90 bg-[#0A0A0B]">
          {media}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/50 via-transparent to-black/10" />
          {startsAt && endsAt && <SessionProgressLine startsAt={startsAt} endsAt={endsAt} />}
          <div className="absolute inset-x-3 top-6 z-10 flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Avatar src={avatarUrl} alt="" className="h-8 w-8 shrink-0 overflow-hidden rounded-full border border-white/25" />
              <span className="truncate text-sm font-bold text-white">{name}</span>
              {meta}
            </div>
            <div className="flex shrink-0 items-center gap-2.5">{actions}</div>
          </div>
          {overlay}
        </div>
        <div className="shrink-0 border-t border-black/90 bg-black/25 px-3 backdrop-blur-xl" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
          <div className="flex h-16 items-center gap-3">{footer}</div>
        </div>
      </div>
    </div>
  );
}

/** A header button drawn as the story's own: a bare white icon. */
export function FrameAction({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className="p-1 text-white transition-opacity hover:opacity-70">
      {children}
    </button>
  );
}

/** The bar under the card: the booked service and its hours — or, near the end, the warning in red. */
export function CallFooter({ title, detail, warning }: { title: string; detail: string; warning?: string | null }) {
  return (
    <div className="min-w-0 flex-1">
      <p className="truncate text-sm font-bold text-white">{title}</p>
      {warning ? (
        <p role="status" className="truncate text-xs font-semibold text-error">{warning}</p>
      ) : (
        <p className="truncate text-xs font-semibold text-white/60">{detail}</p>
      )}
    </div>
  );
}

/**
 * A glass control on the video: the platform's liquid material in its dark form (ui-liquid
 * ui-liquid--dark, surface.css), a round disc with a white icon; `pressed` turns it into the
 * brand's blue with a black icon (AGENTS.md: black on #1d9bf0) — a microphone or camera that
 * is off.
 */
export function CallDisc({ label, onClick, pressed, disabled, small = false, children }: {
  label: string;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  small?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      className={cn('call-disc ui-liquid ui-liquid--dark', small && 'call-disc--small')}
    >
      {children}
    </button>
  );
}
