/**
 * The compact Path indicator shown under a video title.
 *
 * Design constraints, all deliberate (§3):
 *   * compact and inline — it never covers the player or its controls
 *   * never a modal, never a gate, never interrupts playback
 *   * trivially ignorable: it is one line of text and a dismiss control
 *   * only rendered at HIGH confidence, and phrased as exploration, never as fact
 *
 * If there is nothing confident to say, this renders NOTHING. An absent indicator is the
 * correct, common outcome — not an error and not an empty state.
 */

import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { recordPathSignal } from '../../lib/paths/signals';
import { pathTitle, type PathSummary } from '../../lib/paths/types';
import { useSetPathState } from '../../hooks/usePaths';
import { useEffect, useRef } from 'react';

interface PathIndicatorProps {
  path: PathSummary;
  /** Where this indicator is rendered, for CTR analysis. */
  surface?: 'video_page' | 'path_view';
}

export function PathIndicator({ path, surface = 'video_page' }: PathIndicatorProps) {
  const { t, language } = useLanguage();
  const setState = useSetPathState();
  const impressionRef = useRef(false);

  // One impression per mount, so the CTR denominator counts "shown to someone" rather
  // than "re-rendered". Same guard ShortPlayer uses for its own impressions.
  useEffect(() => {
    if (impressionRef.current) return;
    impressionRef.current = true;
    recordPathSignal({ type: 'path_impression', pathId: path.id }, surface);
  }, [path.id, surface]);

  const title = pathTitle(path, language);

  return (
    <div className="flex items-center gap-2 mt-3 py-2 px-3 bg-accent/10 border border-accent/20 rounded-sm">
      <span aria-hidden="true" className="text-sm leading-none">
        {path.icon || '🧭'}
      </span>

      <div className="min-w-0 flex-1">
        {/*
          The wording is load-bearing. Inference is presented as exploration, never as a
          statement about the person's life — "You are exploring", never "You are moving
          to Portugal" (§11).
        */}
        <p className="text-xs font-bold text-muted-foreground leading-tight">
          {t('pathsExploring') || 'Estás a explorar'}
        </p>
        <Link
          to={`/paths/${path.slug}`}
          onClick={() => recordPathSignal({ type: 'path_open', pathId: path.id }, surface)}
          className="text-sm font-semibold text-foreground hover:text-accent transition-colors truncate block"
        >
          {title}
        </Link>
      </div>

      <button
        type="button"
        onClick={() => {
          recordPathSignal({ type: 'path_dismiss', pathId: path.id }, surface);
          setState.mutate({ pathId: path.id, status: 'dismissed' });
        }}
        disabled={setState.isPending}
        aria-label={t('pathsNotRelevant') || 'Não é relevante'}
        title={t('pathsNotRelevant') || 'Não é relevante'}
        className="w-8 h-8 shrink-0 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-foreground/5 transition-colors disabled:opacity-50"
      >
        <X size={16} />
      </button>
    </div>
  );
}
