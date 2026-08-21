import React, { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { Filter, Search, X, type LucideIcon } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { cn } from '../../lib/utils';

type SearchFieldProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: string;
  onValueChange: (value: string) => void;
  onClear?: () => void;
  icon?: LucideIcon;
  wrapperClassName?: string;
};

export function SearchField({
  value,
  onValueChange,
  onClear,
  icon: Icon = Search,
  wrapperClassName,
  className,
  ...inputProps
}: SearchFieldProps) {
  return (
    <div className={cn('relative w-full md:w-72 shrink-0', wrapperClassName)}>
      <Icon
        size={14}
        aria-hidden="true"
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
      />
      <input
        {...inputProps}
        type={inputProps.type || 'search'}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        className={cn(
          'h-8 w-full rounded-sm border border-border bg-background pl-9 pr-8 text-xs font-semibold text-foreground outline-none transition-colors',
          'placeholder:text-muted-foreground hover:border-muted-foreground focus:border-accent focus:ring-1 focus:ring-accent/40',
          '[&::-webkit-search-cancel-button]:appearance-none',
          className,
        )}
      />
      {value && (
        <button
          type="button"
          onClick={onClear || (() => onValueChange(''))}
          aria-label="Clear search"
          className="absolute right-0.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
        >
          <X size={12} />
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
  onSearchClear?: () => void;
  onSearchKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  searchAutoFocus?: boolean;
  searchClassName?: string;
  onSearchSubmit?: () => void;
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
  const [open, setOpen] = useState(false);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={triggerLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cn(
          'ml-auto hidden size-10 shrink-0 place-items-center rounded text-foreground transition-colors md:grid',
          'hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50',
          triggerClassName,
        )}
      >
        <Filter size={18} aria-hidden="true" />
      </button>

      {typeof document !== 'undefined' && createPortal(
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={triggerLabel}
          aria-haspopup="dialog"
          aria-expanded={open}
          className="mobile-filter-trigger fixed right-2.5 top-2 z-[60] grid size-8 place-items-center rounded text-foreground transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 md:hidden"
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
                className="absolute inset-0 bg-black/70 backdrop-blur-sm"
              />
              <motion.section
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', damping: 28, stiffness: 320 }}
                onClick={(event) => event.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                className="relative flex w-full flex-col overflow-hidden rounded-t-sm border-t border-border bg-surface sm:max-w-lg sm:rounded-sm sm:border"
                style={{ maxHeight: 'min(82vh, 720px)' }}
              >
                <header className="relative shrink-0 border-b border-border pb-3 pt-2">
                  <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-border sm:hidden" />
                  <h2 id={titleId} className="m-0 text-center text-sm font-semibold text-foreground">{title || triggerLabel}</h2>
                  <button type="button" onClick={() => setOpen(false)} aria-label="Fechar" className="absolute right-3 top-2 rounded-sm p-1.5 text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"><X size={18} /></button>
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
  onSearchClear,
  onSearchKeyDown,
  searchAutoFocus,
  searchClassName,
  onSearchSubmit,
  searchActionLabel,
  className,
}: PageFilterBarProps) {
  const hasFilters = React.Children.count(children) > 0;

  return (
    <section
      aria-label={typeof label === 'string' ? label : 'Search and filters'}
      className={cn(
        'mb-12 flex flex-col gap-3 rounded-sm border border-border bg-surface p-3',
        'md:flex-row md:items-center md:justify-between',
        className,
      )}
    >
      <div className={cn('flex w-full items-center gap-2', !hasFilters && !onSearchSubmit && 'md:w-96', hasFilters && 'md:flex-1')}>
        <SearchField
          value={searchValue}
          onValueChange={onSearchChange}
          onClear={onSearchClear}
          placeholder={searchPlaceholder}
          onKeyDown={onSearchKeyDown}
          autoFocus={searchAutoFocus}
          wrapperClassName={cn('flex-1', !hasFilters && !onSearchSubmit && 'md:w-96', searchClassName)}
        />
        {onSearchSubmit && (
          <SearchButton onClick={onSearchSubmit}>
            {searchActionLabel || 'Search'}
          </SearchButton>
        )}
      </div>
      {hasFilters && (
        <FilterDialog title={label} triggerLabel={typeof label === 'string' ? label : 'Filtros'}>
          {children}
        </FilterDialog>
      )}
    </section>
  );
}

export const filterSelectClassName = cn(
  'h-8 min-w-0 max-w-full rounded-sm border border-border bg-background px-2.5 text-xs font-semibold text-foreground outline-none transition-colors',
  'hover:border-muted-foreground focus:border-accent focus:ring-1 focus:ring-accent/40 cursor-pointer',
);

export const filterInputClassName = cn(
  'h-8 min-w-0 max-w-full rounded-sm border border-border bg-background px-2.5 text-xs font-semibold text-foreground outline-none transition-colors',
  'placeholder:text-muted-foreground hover:border-muted-foreground focus:border-accent focus:ring-1 focus:ring-accent/40',
);

export const filterToggleClassName = (active: boolean) => cn(
  'flex h-8 items-center justify-center rounded-sm border px-3 text-xs font-semibold transition-colors',
  active
    ? 'border-accent bg-accent text-black font-bold'
    : 'border-border bg-background text-muted-foreground hover:border-muted-foreground hover:text-foreground',
);

type SearchButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement>;

export function SearchButton({ className, children, ...props }: SearchButtonProps) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        'h-8 shrink-0 rounded-sm border border-accent bg-accent px-4 text-xs font-bold text-black transition-colors hover:bg-[#1a8cd8] disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
    >
      {children}
    </button>
  );
}
