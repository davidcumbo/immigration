import React, { useEffect, useState } from 'react';
import { useLanguage } from '../../../lib/LanguageContext';
import { localeTag } from '../../../lib/i18n/language';
import { serverNow } from '../../../lib/mentoring';
import { sameNextSession, type NextSession, type SessionPhase } from '../../../lib/nextSession';
import { useNextSession } from '../../../lib/sessionPulse';
import { cn } from '../../../lib/utils';
import { formatClock } from '../call/callLayout';
import { CountdownDial } from './CountdownDial';
import { SessionTimeLine } from './SessionTimeLine';
import { useSecondTick } from './useSessionPhase';

/**
 * A session that is not video runs in the existing chat (the owner, 2026-10-22: "deve abrir
 * directamente no chat (já existente) sem faltar a contagem do tempo"): the countdown's "Entrar"
 * opens /messages?…&session=<booking>, and the conversation with the other person shows the
 * session's clock under its header — and, in place of the message box, the countdown until the
 * start ("mesmo entrando, a sessão ou o chat só começa logo que bater o tempo") and the end once
 * it has passed. The same conversation opened from the inbox is the plain chat, as always.
 */

/**
 * The session a chat was opened for: the pulse's next session when it is that booking with this
 * conversation's person. Once seen it is held, so the end still reads as the end after the pulse
 * has moved on to the next booking; one the pulse drops BEFORE its end was cancelled or moved, and
 * the chat is then simply the chat.
 */
export function useChatSession(bookingId: string | null, counterpartId: string | null): NextSession | null {
  const next = useNextSession();
  const [held, setHeld] = useState<NextSession | null>(null);
  const belongs = (session: NextSession | null) => Boolean(
    session && bookingId && counterpartId && session.bookingId === bookingId && session.counterpartId === counterpartId,
  );
  const live = belongs(next) ? next : null;
  useEffect(() => {
    if (live && !sameNextSession(live, held)) setHeld(live);
  }, [live, held]);
  if (live) return live;
  return held && belongs(held) && serverNow() >= Date.parse(held.endsAt) ? held : null;
}

/** Messages from the person are welcome only while the session runs. */
export function chatSessionOpen(phase: SessionPhase | null): boolean {
  return phase === 'live' || phase === 'ending';
}

/**
 * Under the chat's header: the service and the session's clock — the story line with the time at
 * its end (until the start, then left), red as the end nears. The platform's dark glass; with the
 * red on it, the darker veil that keeps the red legible over a white page (ui-liquid--alert).
 */
export function SessionChatStrip({ session, phase }: { session: NextSession; phase: SessionPhase }) {
  const { t, language } = useLanguage();
  const locale = localeTag(language);
  const label = phase === 'idle' || phase === 'countdown'
    ? t('sessionStartsAt').replace('{time}', formatClock(session.startsAt, locale))
    : t('sessionEndsAt').replace('{time}', formatClock(session.endsAt, locale));
  return (
    <div
      role="timer"
      aria-label={label}
      data-liquid="dark"
      className={cn(
        'ui-liquid ui-liquid--dark ui-liquid--float mt-2 flex h-7 w-[min(78vw,280px)] items-center gap-2.5 rounded-full px-3 text-white',
        (phase === 'ending' || phase === 'over') && 'ui-liquid--alert',
      )}
    >
      <span className="max-w-[45%] shrink-0 truncate text-[11px] font-bold">{session.serviceTitle || t('sessionFallbackTitle')}</span>
      <SessionTimeLine startsAt={session.startsAt} endsAt={session.endsAt} className="min-w-0 flex-1" />
    </div>
  );
}

/**
 * In place of the message box while the session's chat is closed: before the start, the leader's
 * countdown (red number, dark glass) and the hour it opens; after the end, that it has ended.
 */
export function SessionChatGate({ session, phase }: { session: NextSession; phase: SessionPhase }) {
  const { t, language } = useLanguage();
  const counting = phase === 'countdown';
  const now = useSecondTick(counting);
  const text = phase === 'over'
    ? t('mentoringEndedMessage')
    : t('sessionChatOpensAt').replace('{time}', formatClock(session.startsAt, localeTag(language)));
  return (
    <div
      role="status"
      data-liquid="dark"
      className="ui-liquid ui-liquid--dark ui-liquid--float flex min-h-[52px] items-center gap-3 rounded-[26px] py-1.5 pl-1.5 pr-4 text-white"
    >
      {counting && <CountdownDial remainingMs={Date.parse(session.startsAt) - now} size={40} label={text} />}
      <p className={counting ? 'min-w-0 flex-1 text-[13px] font-semibold' : 'min-w-0 flex-1 pl-2.5 text-[13px] font-semibold'}>{text}</p>
    </div>
  );
}
