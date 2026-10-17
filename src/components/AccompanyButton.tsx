import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Loader2, UserCheck, UserPlus } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import { useAccompanyRelationship } from '../hooks/useAccompanyRelationship';

/**
 * Acompanhar / Acompanhando — the person-to-person accompany button.
 *
 * Not accompanying: a single-tap "Acompanhar" pill, matching FollowBusinessButton's visual
 * weight. Already accompanying: "Acompanhando ▾" opens a small inline menu with one action,
 * "Deixar de acompanhar" — a lighter-weight affordance than UserActionMenu's bottom sheet on
 * purpose, since unaccompanying is a reversible, low-consequence action, unlike block/mute.
 *
 * All state comes from useAccompanyRelationship, which is also what SearchPage's profile
 * result view and the Companheiros/Acompanhando list rows use — one hook, one optimistic
 * update path, no card re-implementing its own follow state.
 */
export function AccompanyButton({
  userId,
  userName,
  className,
  surface,
  size = 'default',
  iconOnly = false,
  appearance = 'pill',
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
   * People list, where the full-text pill crowds a mobile-width card. Off by default so
   * every existing call site (profile pages, Feed cards) is completely unaffected; the
   * accessible name (aria-label) always carries the full "Acompanhar <name>" text
   * regardless of this flag, so screen readers see no difference.
   */
  iconOnly?: boolean;
  /**
   * `contact`: one of the profile header's round glass buttons (ContactProfileAction's circle,
   * the owner's iOS 26 reference) — the symbol alone, the words as its accessible name and
   * tooltip. Same state, same handlers, same menu; only the drawing changes.
   */
  appearance?: 'pill' | 'contact';
  /** The list around this button is still answering its status — see useAccompanyRelationship. */
  awaitingList?: boolean;
}) {
  const { session } = useAuth();
  const { t } = useLanguage();
  const { addToast } = useToast();
  const rel = useAccompanyRelationship(userId, surface, { includeCounts: false, awaitingList });
  const [menuOpen, setMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [menuOpen]);

  if (!session?.user?.id || !userId || userId === session.user.id) return null;

  const name = (userName || '').trim();
  const accompanyLabel = (t('accompany') || 'Acompanhar') + (name ? ` ${name}` : '');
  const stopLabel = (t('stopAccompanying') || 'Deixar de acompanhar') + (name ? ` ${name}` : '');

  const handlePrimary = async () => {
    if (rel.busy) return;
    if (rel.isAccompanying) {
      setMenuOpen((open) => !open);
      return;
    }
    try {
      await rel.accompany();
    } catch {
      addToast(t('recSaveFailed') || 'Não foi possível guardar', 'error');
    }
  };

  const handleStopAccompanying = async () => {
    setMenuOpen(false);
    try {
      await rel.unaccompany();
    } catch {
      addToast(t('recSaveFailed') || 'Não foi possível guardar', 'error');
    }
  };

  if (appearance === 'contact') {
    const stateLabel = rel.isAccompanying ? t('accompanying') || 'Acompanhando' : t('accompany') || 'Acompanhar';
    return (
      <div ref={containerRef} className="contact-profile-action-wrap relative">
        <button
          type="button"
          onClick={handlePrimary}
          disabled={rel.busy}
          aria-haspopup={rel.isAccompanying ? 'menu' : undefined}
          aria-expanded={rel.isAccompanying ? menuOpen : undefined}
          aria-label={rel.isAccompanying ? stopLabel : accompanyLabel}
          title={stateLabel}
          className="contact-profile-action ui-liquid"
        >
          <span className="contact-profile-action-icon" aria-hidden="true">
            {rel.busy ? <Loader2 className="animate-spin" /> : rel.isAccompanying ? <UserCheck /> : <UserPlus />}
          </span>
          <span className="contact-profile-action-label">{stateLabel}</span>
        </button>
        <AnimatePresence>
          {menuOpen && rel.isAccompanying && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.12 }}
              role="menu"
              // Opens from the circle's left edge: this circle leads the row, so a menu centred on
              // it would start off the screen on a phone.
              className="ui-liquid absolute left-0 top-full z-30 mt-2 min-w-[200px] rounded-xl p-1"
            >
              <button
                type="button"
                role="menuitem"
                onClick={handleStopAccompanying}
                className="w-full rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-foreground transition-colors hover:bg-white/10"
              >
                {t('stopAccompanying') || 'Deixar de acompanhar'}
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <div ref={containerRef} className={cn('relative inline-block', className)}>
      <button
        type="button"
        onClick={handlePrimary}
        disabled={rel.busy}
        aria-haspopup={rel.isAccompanying ? 'menu' : undefined}
        aria-expanded={rel.isAccompanying ? menuOpen : undefined}
        aria-label={rel.isAccompanying ? stopLabel : accompanyLabel}
        className={cn(
          'inline-flex items-center justify-center gap-1.5 rounded-sm border font-black tracking-[0.04em] transition-all active:scale-95 disabled:opacity-60',
          iconOnly
            ? cn(size === 'sm' ? 'p-1.5' : 'p-2', 'sm:gap-1.5', size === 'sm' ? 'sm:px-3 sm:py-1.5 sm:text-[11px]' : 'sm:px-4 sm:py-2 sm:text-xs')
            : size === 'sm' ? 'px-3 py-1.5 text-[11px]' : 'px-4 py-2 text-xs',
          rel.isAccompanying
            ? 'border-border bg-surface-2 text-foreground hover:bg-border'
            : 'border-cta bg-cta text-cta-foreground hover:opacity-90'
        )}
      >
        {rel.busy ? (
          <Loader2 size={size === 'sm' ? 12 : 14} className="shrink-0 animate-spin" />
        ) : rel.isAccompanying ? (
          <UserCheck size={size === 'sm' ? 12 : 14} className="shrink-0" />
        ) : (
          <UserPlus size={size === 'sm' ? 12 : 14} className="shrink-0" />
        )}
        <span className={cn(iconOnly && 'hidden sm:inline')}>
          {rel.isAccompanying ? t('accompanying') || 'Acompanhando' : t('accompany') || 'Acompanhar'}
        </span>
        {rel.isAccompanying && (
          <ChevronDown size={12} className={cn('shrink-0', iconOnly && 'hidden sm:block')} />
        )}
      </button>

      <AnimatePresence>
        {menuOpen && rel.isAccompanying && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.12 }}
            role="menu"
            className="absolute right-0 top-full z-20 mt-1 min-w-[190px] rounded-sm border border-border bg-surface p-1 shadow-lg"
          >
            <button
              type="button"
              role="menuitem"
              onClick={handleStopAccompanying}
              className="w-full rounded-sm px-3 py-2 text-left text-xs font-semibold text-foreground transition-colors hover:bg-surface-2"
            >
              {t('stopAccompanying') || 'Deixar de acompanhar'}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default AccompanyButton;
