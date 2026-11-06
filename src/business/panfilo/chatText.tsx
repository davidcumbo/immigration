import { useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Components } from 'react-markdown';
import type { PanfiloChatText } from '../../panfiloChat/PanfiloChatParts';
import { safeHref } from '../../lib/safeUrl';
import { useBusinessT } from '../i18n';
import type { PanfiloSessionUsage } from '../../panfiloChat/PanfiloChatParts';
import type { PanfiloUsage } from './types';

/** HIMMIH Business's words for the shared Panfilo.ai chat (src/panfiloChat). */
export function useBusinessChatText(): PanfiloChatText {
  const { t, language } = useBusinessT();
  return useMemo(() => ({
    language,
    labels: {
      copy: t('panfilo.copy'),
      copied: t('panfilo.copied'),
      readAloud: t('panfilo.readAloud'),
      stopReading: t('panfilo.stopReading'),
      star: t('panfilo.star'),
      unstar: t('panfilo.unstar'),
      dictate: t('panfilo.dictate'),
      stopDictation: t('panfilo.stopDictation'),
      send: t('panfilo.send'),
      usageUsed: t('panfilo.usageUsed'),
      usageResetsIn: t('panfilo.usageResetsIn'),
    },
  }), [t, language]);
}

/**
 * A link in an answer: only the organization's own pages open (inside Business, no reload). The
 * server already turned every other link into words; anything that still is not a path stays text.
 */
function AnswerLink({ href, children }: { href?: string; children?: ReactNode }) {
  const validated = safeHref(href, { allowRelative: true });
  if (!validated || !validated.startsWith('/') || validated.startsWith('//')) return <span className="font-semibold">{children}</span>;
  return <Link to={validated} className="font-semibold text-biz-accent-text no-underline hover:opacity-80">{children}</Link>;
}

/** The Markdown components of every answer: a module-level constant, so ChatMarkdown's memo holds. */
export const ANSWER_MARKDOWN: Components = {
  a: ({ href, children }) => <AnswerLink href={href}>{children}</AnswerLink>,
};

/** The organization's allowance as the chat's usage line reads it (the current session). */
export function sessionUsage(usage: PanfiloUsage | null | undefined): PanfiloSessionUsage | null {
  if (!usage) return null;
  return { plan: usage.plan ?? undefined, session: { percent: usage.session?.percent ?? 0, resets_at: usage.session?.resets_at ?? null } };
}
