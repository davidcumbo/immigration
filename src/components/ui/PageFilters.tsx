import React from 'react';
import { Filter, Search, X, type LucideIcon } from 'lucide-react';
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
  const hasFilters = Boolean(label || children);

  return (
    <section
      aria-label={typeof label === 'string' ? label : 'Search and filters'}
      className={cn(
        'mb-12 flex flex-col gap-3 rounded-sm border border-border bg-surface p-3',
        'md:flex-row md:items-center md:justify-between',
        className,
      )}
    >
      {hasFilters && (
        <div className="flex w-full flex-wrap items-center gap-2 md:w-auto">
          {label && (
            <span className="flex h-8 shrink-0 items-center gap-1.5 rounded-sm border border-border bg-surface-2 px-3 text-xs font-bold text-muted-foreground">
              <Filter size={13} className="text-accent" aria-hidden="true" />
              {label}
            </span>
          )}
          {children}
        </div>
      )}

      <div className={cn('flex w-full items-center gap-2 md:w-auto', !hasFilters && !onSearchSubmit && 'md:w-96')}>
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
