/**
 * "Explore this topic" — thematic Path discovery.
 *
 * This card is a statement about the VIDEO, not about the viewer. It appears for a brand
 * new account with zero history, because the only thing it needs to know is what the
 * content is about.
 *
 * THE COPY RULE (the reason this component exists separately from PathIndicator):
 * every string here is navigational — "Explore this topic", "Explore Path". Nothing says
 * "your", "you are planning", or "based on your activity", because none of that is known.
 * PathIndicator owns that language, and only earns it at HIGH confidence.
 *
 * There is deliberately no dismiss control. Dismissal is meaningful for a personalized
 * guess that got it wrong; for a topic label on a video, it would be a preference nobody
 * asked to express, and it would pollute the intent log with a negative signal that says
 * nothing about the person.
 */

import { Link } from 'react-router-dom';
import { useEffect, useRef } from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import { recordPathSignal } from '../../lib/paths/signals';
import type { ContextualPath } from '../../lib/paths/types';

interface ContextualPathCardProps {
  contextual: ContextualPath;
}

export function ContextualPathCard({ contextual }: ContextualPathCardProps) {
  const { t, language } = useLanguage();
  const impressionRef = useRef(false);
  const path = contextual.path;

  // One impression per mount, so the CTR denominator counts "shown to someone" rather
  // than "re-rendered". Recorded under its OWN event type: a contextual impression is
  // not evidence of intent and must never be averaged into the personalized CTR.
  useEffect(() => {
    if (!path || impressionRef.current) return;
    impressionRef.current = true;
    recordPathSignal(
      { type: 'path_contextual_impression', pathId: path.id },
      'video_page'
    );
  }, [path?.id]);

  // No match means no honest topic to offer. Render nothing and leave the page as it was.
  if (!contextual.found || !path) return null;

  const title = language === 'en' ? path.title_en : path.title_pt;
  const stageLabels = (contextual.stages ?? [])
    .map((stage) => (language === 'en' ? stage.title_en : stage.title_pt))
    .filter(Boolean);

  return (
    <section className="mt-8" aria-labelledby="contextual-path-heading">
      <h2
        id="contextual-path-heading"
        className="text-sm font-semibold text-foreground mb-3"
      >
        {t('pathsExploreTopic') || 'Explorar este tema'}
      </h2>

      {/*
        The whole card is one link. Static shell, no skeleton: everything rendered here
        arrived in the same payload that decided whether to render at all, so there is
        nothing to wait for and nothing to shift (§7, §35).
      */}
      <Link
        to={`/paths/${path.slug}`}
        onClick={() =>
          recordPathSignal({ type: 'path_contextual_open', pathId: path.id }, 'video_page')
        }
        className="block bg-surface border border-border rounded-sm p-4 hover:border-accent/30 transition-colors group"
      >
        <div className="flex items-start gap-3">
          <span aria-hidden="true" className="text-base leading-none mt-0.5 shrink-0">
            {path.icon || '🧭'}
          </span>

          <div className="min-w-0 flex-1">
            <p className="text-base font-semibold text-foreground group-hover:text-accent transition-colors">
              {title}
            </p>

            {stageLabels.length > 0 && (
              // Middle dots rather than a wrapping list: on a narrow phone this stays one
              // or two lines and truncates cleanly instead of pushing the page around.
              <p className="text-xs font-bold text-muted-foreground mt-1 line-clamp-2">
                {stageLabels.join(' · ')}
              </p>
            )}
          </div>

          <span className="shrink-0 self-center px-3 py-1.5 bg-accent text-accent-foreground border border-accent font-semibold text-xs rounded-sm transition-all group-active:scale-95">
            {t('pathsExplorePath') || 'Explorar'}
          </span>
        </div>
      </Link>
    </section>
  );
}
