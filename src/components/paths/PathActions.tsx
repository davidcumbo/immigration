/**
 * Contextual actions — the bridge from watching to doing (§13).
 *
 * Every button deep-links into a module that already exists, carrying the Path's
 * destination where the target page can genuinely filter on it. Paths owns no listing of
 * its own and never renders a duplicate job/housing/specialist card.
 */

import { Link } from 'react-router-dom';
import { useLanguage } from '../../lib/LanguageContext';
import { pathActions, type PathActionContext } from '../../lib/paths/deepLinks';
import { recordPathSignal } from '../../lib/paths/signals';
import type { PathType } from '../../lib/paths/types';

interface PathActionsProps {
  pathId: string;
  type: PathType;
  context: PathActionContext;
  /** Falls back to the module's own label when a Path-specific heading is not wanted. */
  heading?: string;
}

export function PathActions({ pathId, type, context, heading }: PathActionsProps) {
  const { t } = useLanguage();
  const actions = pathActions(type, context);
  if (actions.length === 0) return null;

  return (
    <section className="mt-8">
      <h2 className="text-sm font-semibold text-foreground mb-3">
        {heading ?? (t('pathsTakeAction') || 'Passar à ação')}
      </h2>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {actions.map((action) => (
          <Link
            key={action.key}
            to={action.href}
            onClick={() => {
              // Two events: the product-level click for Path CTR, and the module-level
              // signal that feeds intent scoring. Both land in the same log.
              recordPathSignal({ type: 'path_action_click', pathId }, 'path_view');
              recordPathSignal(
                { type: action.signalType, pathId, intentType: type },
                'path_view'
              );
            }}
            className="flex items-center justify-center gap-2 px-4 py-3 bg-accent text-accent-foreground border border-accent font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90"
          >
            <span aria-hidden="true">{action.icon}</span>
            <span className="truncate">{t(action.labelKey) || action.key}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
