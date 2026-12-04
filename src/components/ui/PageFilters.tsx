import React, { useEffect, useId, useState } from 'react';
import { useScrollLock } from '../../lib/scrollLock';
import { createPortal } from 'react-dom';
import { Filter, Search, X, type LucideIcon } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { usePlatformReducedMotion } from './PlatformMotion';
import { cn } from '../../lib/utils';
import { DirectorySearchBar } from './DirectorySearchBar';
import { motionDurations, motionSprings } from '../../lib/motion';

type SearchFieldProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: string;
  onValueChange: (value: string) => void;
  onClear?: () => void;
  /**
   * When set, a clickable lupa appears at the end of the field once the user has typed —
   * the same action as Enter / the keyboard's search key.
   */
  onSubmit?: () => void;
  /** Accessible name for the submit lupa (defaults to "Search"). */
  submitLabel?: string;
  icon?: LucideIcon;
  wrapperClassName?: string;
  /**
   * `filled`: the filled search field — a rounded, filled pill with no outline in any state
   * (the owner, 2026-10-29). The default keeps the outlined field every filter bar uses.
   */
  variant?: 'outlined' | 'filled';
};

export function SearchField({
  value,
  onValueChange,
  onClear,
  onSubmit,
  submitLabel = 'Search',
  icon: Icon = Search,
  wrapperClassName,
  className,
  variant = 'outlined',
  ...inputProps
}: SearchFieldProps) {
  const filled = variant === 'filled';
  const canSubmit = Boolean(onSubmit && value.trim());
  return (
    <div className={cn('relative w-full shrink-0 md:w-80', wrapperClassName)}>
      <Icon
        size={filled ? 16 : 14}
        aria-hidden="true"
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
      />
      <input
        {...inputProps}
        type={inputProps.type || 'search'}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        className={cn(
          'h-11 w-full rounded-[var(--ui-radius)] border border-border bg-background pl-10 pr-9 fs-15 font-medium text-foreground outline-none transition-colors',
          'placeholder:text-muted-foreground hover:border-muted-foreground focus:border-accent focus:ring-1 focus:ring-accent/40',
          '[&::-webkit-search-cancel-button]:appearance-none',
          filled && 'ui-search-filled h-[38px] rounded-full border-0 hover:border-0 focus:border-0 focus:ring-0',
          value && canSubmit && (filled ? 'pr-16' : 'pr-[4.25rem]'),
          className,
        )}
      />
      {value && (
        <button
          type="button"
          onClick={onClear || (() => onValueChange(''))}
          aria-label="Clear search"
          className={cn(
            'absolute top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground',
            canSubmit ? 'right-8' : 'right-0.5',
            filled && cn(
              'h-5 w-5 rounded-full bg-muted-foreground/40 text-background hover:bg-muted-foreground/60 hover:text-background',
              canSubmit ? 'right-8' : 'right-1.5',
            ),
          )}
        >
          <X size={filled ? 11 : 12} strokeWidth={filled ? 3 : 2} />
        </button>
      )}
      {canSubmit && (
        <button
          type="button"
          onClick={onSubmit}
          aria-label={submitLabel}
          className={cn(
            'absolute right-0.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground',
            filled && 'right-1.5 h-7 w-7 rounded-full text-foreground hover:bg-foreground/10 hover:text-foreground',
          )}
        >
          <Search size={filled ? 15 : 14} strokeWidth={2.25} />
        </button>
      )}
    </div>
  );
}

type PageFilterBarProps = {
  label?: React.ReactNode;
  children?: React.ReactNode;
  searchValue: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  /** No longer drawn (the bar has no clear button); kept so callers need not change. */
  onSearchClear?: () => void;
  onSearchKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  searchAutoFocus?: boolean;
  searchClassName?: string;
  onSearchSubmit?: () => void;
  /** No longer drawn (the bar's control is the round blue search); kept so callers need not change. */
  searchActionLabel?: React.ReactNode;
  className?: string;
};

type FilterDialogProps = {
  title?: React.ReactNode;
  children: React.ReactNode;
  triggerLabel?: string;
  triggerClassName?: string;
};

export function FilterDialog({ title, children, triggerLabel = 'Filtros', triggerClassName }: FilterDialogProps) {
  const reduceMotion = usePlatformReducedMotion();
  const [open, setOpen] = useState(false);
  // Three states, not two: undefined means "haven't looked yet" (still the
  // initial render, before the effect below runs), so the fallback button
  // doesn't flash on screen for a frame on every page that DOES have a
  // header target. null means "looked, there truly isn't one".
  const [headerTarget, setHeaderTarget] = useState<HTMLElement | null | undefined>(undefined);
  const titleId = useId();

  useEffect(() => {
    setHeaderTarget(document.getElementById('page-header-filter-actions'));
  }, []);

  // The page behind the filter dialog is held by the platform's counted scroll lock (lib/scrollLock.ts).
  useScrollLock(open, 'FilterDialog');
  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [open]);

  // In the page's own bar the trigger is always shown: a round glass control on a phone, the
  // labelled pill from 640px (surface.css `.ui-filter-trigger`). Utilities cannot hide or
  // resize it — `.ui-pill` is unlayered and out-ranks them — so the CSS class does both.
  const triggerButtonClassName = cn('ui-pill ui-filter-trigger', triggerClassName);
  // The header this portals into can itself be desktop-only (`showOnMobile={false}`); a
  // phone then has no bar to hold the trigger, and only then does the fixed one below
  // stand in for it. Before this, both drew on a phone: two funnels, one of them over
  // the title.
  const headerVisibleOnPhone = !!headerTarget && !headerTarget.closest('.ui-bar--desktop');
  const triggerButtonProps = {
    type: 'button' as const,
    onClick: () => setOpen(true),
    'aria-label': triggerLabel,
    'aria-haspopup': 'dialog' as const,
    'aria-expanded': open,
  };

  return (
    <>
      {headerTarget && createPortal(
        <button {...triggerButtonProps} className={triggerButtonClassName}>
          <Filter size={17} aria-hidden="true" />
          <span className="ui-pill-label">{triggerLabel}</span>
        </button>,
        headerTarget,
      )}

      {/* Some PageFilterBar hosts (a tab embedded without its own PageHeader)
          have no #page-header-filter-actions to portal into — headerTarget
          settles to null rather than an element. Render the same trigger in
          place instead of silently losing the desktop entry point to filters. */}
      {headerTarget === null && (
        <button {...triggerButtonProps} className={cn(triggerButtonClassName, 'ui-filter-trigger--desktop')}>
          <Filter size={17} aria-hidden="true" />
          <span className="ui-pill-label">{triggerLabel}</span>
        </button>
      )}

      {typeof document !== 'undefined' && headerTarget !== undefined && !headerVisibleOnPhone && createPortal(
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={triggerLabel}
          aria-haspopup="dialog"
          aria-expanded={open}
          // `top-0`, not the `top-2` this used to carry: this button is portaled to
          // <body> and positioned against the viewport, so it has to match the header
          // band by hand. The header is h-8 (32px) and this button is size-8 (32px),
          // so top-0 makes the two boxes coincide exactly and puts this icon's centre
          // on the same 16px line as the back arrow's. At top-2 it sat 8px low and
          // overhung the header's bottom edge — the misalignment the owner flagged.
          className="mobile-filter-trigger fixed right-2.5 top-0 z-[60] grid size-8 place-items-center rounded text-foreground transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 md:hidden"
        >
          <Filter size={18} aria-hidden="true" />
        </button>,
        document.body,
      )}

      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {open && (
            <div className="fixed inset-0 z-[10000] flex flex-col justify-end sm:items-center sm:justify-center" onClick={() => setOpen(false)}>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: motionDurations.fast }}
                className="absolute inset-0 bg-black/70 backdrop-blur-sm"
              />
              <motion.section
                initial={{ opacity: 0, y: reduceMotion ? 0 : 24, scale: reduceMotion ? 1 : 0.99 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: reduceMotion ? 0 : 12, scale: reduceMotion ? 1 : 0.995, transition: { duration: motionDurations.fast, ease: 'easeIn' } }}
                transition={reduceMotion ? { duration: motionDurations.fast } : { ...motionSprings.panel, opacity: { duration: motionDurations.fast } }}
                onClick={(event) => event.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                className="ui-liquid-dialog ui-liquid-dialog--sheet relative flex w-full flex-col overflow-hidden sm:max-w-lg"
                style={{ maxHeight: 'min(82vh, 720px)' }}
              >
                <header className="ui-sheet-head">
                  <h2 id={titleId} className="ui-section-label">{title || triggerLabel}</h2>
                  <button type="button" onClick={() => setOpen(false)} aria-label="Fechar" className="ui-control"><X size={18} /></button>
                </header>
                <div className="scrollbar-hide flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4 [&>*]:!w-full [&>*]:!max-w-none">
                  {children}
                </div>
              </motion.section>
            </div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}

export function PageFilterBar({
  label,
  children,
  searchValue,
  onSearchChange,
  searchPlaceholder,
  onSearchKeyDown,
  searchAutoFocus,
  searchClassName,
  onSearchSubmit,
  className,
}: PageFilterBarProps) {
  const hasFilters = React.Children.count(children) > 0;

  // Every page's search is the Especialistas one (the owner, 2026-10-29: "todas as páginas … exactamente
  // assim, excepto a página de pesquisa"): the reader's avatar, the field and the round blue control —
  // DirectorySearchBar — with no card around it. The filters stay behind the funnel in the page's bar.
  // Submitting runs the page's own search when it has one; otherwise it puts the keyboard away, as
  // the list already follows the typing.
  const submit = onSearchSubmit ?? (() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  return (
    <>
      <DirectorySearchBar
        value={searchValue}
        onChange={onSearchChange}
        onSubmit={submit}
        label={searchPlaceholder}
        onKeyDown={onSearchKeyDown}
        autoFocus={searchAutoFocus}
        className={cn(searchClassName, className)}
      />
      {hasFilters && <FilterDialog title={label} triggerLabel={typeof label === 'string' ? label : 'Filtros'}>{children}</FilterDialog>}
    </>
  );
}

// A filter field is the editor's field box, and a filter toggle IS its chip — same
// radius, same 15px/500 value, same 34px pill with a check when it is on.
export const filterSelectClassName = cn(
  'h-11 min-w-0 max-w-full rounded-[var(--ui-radius)] border border-border bg-background px-3.5 fs-15 font-medium text-foreground outline-none transition-colors',
  'hover:border-muted-foreground focus:border-accent focus:ring-1 focus:ring-accent/40 cursor-pointer',
);

export const filterInputClassName = cn(
  'h-11 min-w-0 max-w-full rounded-[var(--ui-radius)] border border-border bg-background px-3.5 fs-15 font-medium text-foreground outline-none transition-colors',
  'placeholder:text-muted-foreground hover:border-muted-foreground focus:border-accent focus:ring-1 focus:ring-accent/40',
);

export const filterToggleClassName = (active: boolean) =>
  cn('ui-chip justify-center', active && 'ui-chip--on');

type SearchButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement>;

export function SearchButton({ className, children, ...props }: SearchButtonProps) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        'ui-pill ui-pill--primary shrink-0 disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
    >
      {children}
    </button>
  );
}
