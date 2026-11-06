/**
 * Contextual actions — the bridge from watching to doing (§13).
 *
 * Every button deep-links into a module that already exists, carrying the Path's
 * destination where the target page can genuinely filter on it. Paths owns no listing of
 * its own and never renders a duplicate job/housing/specialist card.
 */

import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { pathActions, type PathAction, type PathActionContext } from '../../lib/paths/deepLinks';
import { recordPathSignal } from '../../lib/paths/signals';
import type { PathType } from '../../lib/paths/types';
import '../ui/listRows.css';

interface PathActionsProps {
  pathId: string;
  type: PathType;
  context: PathActionContext;
  /** Falls back to the module's own label when a Path-specific heading is not wanted. */
  heading?: string;
  /**
   * `grid` (the default) is the row of buttons a video's page draws under it. `list` is the Path's own
   * page: a section label and one card of list rows, as every page of the platform lists its choices.
   */
  layout?: 'grid' | 'list';
}

export function PathActions({ pathId, type, context, heading, layout = 'grid' }: PathActionsProps) {
  const { t } = useLanguage();
  const actions = pathActions(type, context);
  if (actions.length === 0) return null;

  // Two events: the product-level click for Path CTR, and the module-level
  // signal that feeds intent scoring. Both land in the same log.
  const recordAction = (action: PathAction) => {
    recordPathSignal({ type: 'path_action_click', pathId }, 'path_view');
    recordPathSignal(
      { type: action.signalType, pathId, intentType: type },
      'path_view'
    );
  };
  const title = heading ?? (t('pathsTakeAction') || 'Passar à ação');

  if (layout === 'list') {
    return (
      <section aria-labelledby="path-actions-title">
        <h2 id="path-actions-title" className="ui-list-heading">{title}</h2>
        <nav className="ui-card" aria-labelledby="path-actions-title">
          {actions.map((action) => (
            <Link key={action.key} to={action.href} onClick={() => recordAction(action)} className="ui-list-row">
              <span className="ui-list-main"><span className="ui-list-title">{t(action.labelKey) || action.key}</span></span>
              <ChevronRight className="ui-list-chevron" aria-hidden="true" />
            </Link>
          ))}
        </nav>
      </section>
    );
  }

  return (
    <section className="mt-8">
      <h2 className="text-sm font-semibold text-foreground mb-3">
        {title}
      </h2>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {actions.map((action) => (
          <Link
            key={action.key}
            to={action.href}
            onClick={() => recordAction(action)}
            className="flex items-center justify-center gap-2 px-4 py-3 bg-cta text-cta-foreground border border-cta font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90"
          >
            <span aria-hidden="true">{action.icon}</span>
            <span className="truncate">{t(action.labelKey) || action.key}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
