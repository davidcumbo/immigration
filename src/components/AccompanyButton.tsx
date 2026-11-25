import { Loader2, UserCheck, UserPlus } from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import { useAccompanyRelationship } from '../hooks/useAccompanyRelationship';

/**
 * Acompanhar / Acompanhando — the person-to-person accompany button, for a member and a
 * specialist alike (one profile per person).
 *
 * One tap accompanies, the next stops (the owner, 2026-10-24: "quando deixa de acompanhar,
 * clicando novamente no botão"): a toggle, with no menu in between — accompanying is reversible
 * and low-consequence, unlike block/mute. While you accompany the person, the person in the button
 * is blue; it returns to its colour when you stop.
 *
 * All state comes from useAccompanyRelationship, which is also what the profile's avatar (its
 * own Acompanhar, ContactProfileHeader) and the Companheiros/Acompanhando list rows use — one
 * hook, one optimistic update path, no card re-implementing its own follow state.
 */
export function AccompanyButton({
  userId,
  userName,
  className,
  surface,
  size = 'default',
  iconOnly = false,
  awaitingList = false,
}: {
  userId: string;
  userName?: string | null;
  className?: string;
  /** Where this button rendered, for the recommendation-conversion event. */
  surface?: string;
  size?: 'default' | 'sm';
  /**
   * Collapses the "Acompanhar"/"Acompanhando" label to a symbol-only button BELOW the `sm`
   * breakpoint (the label returns at `sm:` and up) — for a dense row like SearchPage's
   * People list, where the full-text pill crowds a mobile-width card. The accessible name
   * (aria-label) always carries the full "Acompanhar <name>" text regardless of this flag.
   */
  iconOnly?: boolean;
  /** The list around this button is still answering its status — see useAccompanyRelationship. */
  awaitingList?: boolean;
}) {
  const { session } = useAuth();
  const { t } = useLanguage();
  const { addToast } = useToast();
  const rel = useAccompanyRelationship(userId, surface, { includeCounts: false, awaitingList, displayName: userName });

  if (!session?.user?.id || !userId || userId === session.user.id) return null;

  const name = (userName || '').trim();
  const accompanyLabel = (t('accompany') || 'Acompanhar') + (name ? ` ${name}` : '');
  const stopLabel = (t('stopAccompanying') || 'Deixar de acompanhar') + (name ? ` ${name}` : '');
  const stateLabel = rel.isAccompanying ? t('accompanying') || 'Acompanhando' : t('accompany') || 'Acompanhar';

  const toggle = async () => {
    if (rel.busy) return;
    try {
      await (rel.isAccompanying ? rel.unaccompany() : rel.accompany());
    } catch {
      addToast(t('recSaveFailed') || 'Não foi possível guardar', 'error');
    }
  };

  const iconSize = size === 'sm' ? 12 : 14;
  return (
    <div className={cn('relative inline-block', className)}>
      <button
        type="button"
        onClick={toggle}
        disabled={rel.busy}
        aria-pressed={rel.isAccompanying}
        aria-label={rel.isAccompanying ? stopLabel : accompanyLabel}
        className={cn(
          'inline-flex items-center justify-center gap-1.5 rounded-sm border font-black tracking-[0.04em] transition-all active:scale-95 disabled:opacity-60',
          iconOnly
            ? cn(size === 'sm' ? 'p-1.5' : 'p-2', 'sm:gap-1.5', size === 'sm' ? 'sm:px-3 sm:py-1.5 sm:fs-11' : 'sm:px-4 sm:py-2 sm:text-xs')
            : size === 'sm' ? 'px-3 py-1.5 fs-11' : 'px-4 py-2 text-xs',
          rel.isAccompanying
            ? 'border-border bg-surface-2 text-foreground hover:bg-border'
            : 'border-cta bg-cta text-cta-foreground hover:opacity-90'
        )}
      >
        {rel.busy ? (
          <Loader2 size={iconSize} className="shrink-0 animate-spin" />
        ) : rel.isAccompanying ? (
          <UserCheck size={iconSize} className="shrink-0 text-accent" />
        ) : (
          <UserPlus size={iconSize} className="shrink-0" />
        )}
        <span className={cn(iconOnly && 'hidden sm:inline')}>{stateLabel}</span>
      </button>
    </div>
  );
}

export default AccompanyButton;
