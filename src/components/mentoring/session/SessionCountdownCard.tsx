import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronUp, MessageCircle, Video } from 'lucide-react';
import { useLanguage } from '../../../lib/LanguageContext';
import { callPath } from '../../../lib/activeCall';
import { formatRemaining, sessionChatPath, type NextSession, type SessionPhase } from '../../../lib/nextSession';
import { prefetchCall } from '../call/loadCallRuntime';
import { CountdownDial } from './CountdownDial';
import { useSecondTick } from './useSessionPhase';

/** Sessions whose card was folded away this tab: it stays a small pill until tapped. */
const folded = new Set<string>();

/**
 * Five minutes before a session, on both people's screens wherever they are (the owner,
 * 2026-10-22): the platform's dark glass — the floating kind, legible over any page in either
 * theme, with the darker veil that keeps its red legible over a white one (ui-liquid--float
 * ui-liquid--alert, surface.css) — the film-leader countdown with the red number, the
 * service and the other person, and "Entrar" — into the call for a video session, into the
 * existing chat for the others. Once the session has started it says so, with the same button.
 * It can be folded into a small pill that still counts; a tap opens it again.
 */
export function SessionCountdownCard({ session, phase }: { session: NextSession; phase: SessionPhase }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [isFolded, setFolded] = useState(() => folded.has(session.bookingId));
  const counting = phase === 'countdown';
  const now = useSecondTick(counting);
  const remaining = Date.parse(session.startsAt) - now;
  const video = session.mode === 'video';

  // The tap on "Entrar" must open at once: the call's chunk and the provider's connection are warmed now.
  useEffect(() => {
    if (video) prefetchCall();
  }, [video]);

  const enter = () => navigate(video ? callPath(session.bookingId) : sessionChatPath(session));
  const fold = (value: boolean) => {
    if (value) folded.add(session.bookingId);
    else folded.delete(session.bookingId);
    setFolded(value);
  };

  const heading = counting ? t('sessionCountdownTitle') : t('sessionStarted');
  const time = formatRemaining(remaining);
  const timerLabel = counting ? `${heading} ${time}` : heading;
  const ModeIcon = video ? Video : MessageCircle;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-[9050] flex justify-center px-3"
      style={{ top: 'calc(max(env(safe-area-inset-top), 0px) + 2.75rem)' }}
      data-liquid="dark"
    >
      {isFolded ? (
        <button
          type="button"
          onClick={() => fold(false)}
          aria-label={timerLabel}
          className="ui-liquid ui-liquid--dark ui-liquid--float ui-liquid--alert pointer-events-auto flex h-11 items-center gap-2 rounded-full pl-1.5 pr-4 text-white"
        >
          {counting ? (
            <CountdownDial remainingMs={remaining} size={32} label={timerLabel} showNumber={false} />
          ) : (
            <span className="grid h-8 w-8 place-items-center rounded-full bg-white/10"><ModeIcon size={16} aria-hidden="true" /></span>
          )}
          <span className={counting ? 'text-sm font-black tabular-nums text-error' : 'text-sm font-bold'}>{counting ? time : t('sessionEnter')}</span>
        </button>
      ) : (
        <section
          role="region"
          aria-label={heading}
          className="ui-liquid ui-liquid--dark ui-liquid--float ui-liquid--alert pointer-events-auto flex w-full max-w-[400px] items-center gap-3 rounded-[22px] p-3 text-white"
        >
          {counting ? (
            <CountdownDial remainingMs={remaining} size={64} label={timerLabel} />
          ) : (
            <span className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-white/10"><ModeIcon size={26} aria-hidden="true" /></span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-white/70">{heading}</p>
            <p className="truncate text-sm font-bold text-white">{session.serviceTitle || t('sessionFallbackTitle')}</p>
            {session.counterpartName && (
              <p className="truncate text-xs font-semibold text-white/70">{t('sessionWith').replace('{name}', session.counterpartName)}</p>
            )}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2">
            <button type="button" onClick={() => fold(true)} aria-label={t('sessionFold')} title={t('sessionFold')} className="p-1 text-white transition-opacity hover:opacity-70">
              <ChevronUp size={18} />
            </button>
            <button type="button" onClick={enter} className="ui-pill ui-pill--primary ui-pill--keep-label">
              {t('sessionEnter')}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
