import React from 'react';
import { Search, X } from 'lucide-react';
import { SearchField } from './PageFilters';
import { cn } from '../../lib/utils';

/**
 * Lupa that expands into a filled field — same control language as group-topic find
 * and PageHeader.search. For tabs / surfaces that do not own the page header.
 * Open: field + Close (X) when empty; X becomes Search when text is typed (owner, 2026-12-06).
 */
export function ExpandingSearchBar({
  open,
  value,
  onValueChange,
  onOpenChange,
  onSubmit,
  placeholder,
  label,
  closeLabel = 'Close',
  submitLabel,
  className,
}: {
  open: boolean;
  value: string;
  onValueChange: (value: string) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit?: () => void;
  placeholder: string;
  label: string;
  closeLabel?: string;
  submitLabel?: string;
  className?: string;
}) {
  if (open) {
    const hasQuery = value.trim().length > 0;
    const runSearch = () => {
      if (onSubmit) {
        onSubmit();
        return;
      }
      const active = document.activeElement;
      if (active instanceof HTMLElement) active.blur();
    };
    return (
      <div className={cn('flex w-full min-w-0 items-center gap-1', className)}>
        <SearchField
          variant="filled"
          value={value}
          onValueChange={onValueChange}
          placeholder={placeholder}
          aria-label={label}
          autoFocus
          inlineActions={false}
          wrapperClassName="w-full min-w-0 flex-1"
        />
        {hasQuery ? (
          <button
            type="button"
            className="ui-control shrink-0"
            aria-label={submitLabel || label}
            title={submitLabel || label}
            onClick={runSearch}
          >
            <Search size={18} />
          </button>
        ) : (
          <button
            type="button"
            className="ui-control shrink-0"
            aria-label={closeLabel}
            title={closeLabel}
            onClick={() => {
              onOpenChange(false);
              onValueChange('');
            }}
          >
            <X size={18} />
          </button>
        )}
      </div>
    );
  }

  return (
    <div className={cn('flex items-center justify-end', className)}>
      <button
        type="button"
        className="ui-control"
        aria-label={label}
        title={label}
        aria-pressed={false}
        onClick={() => onOpenChange(true)}
      >
        <Search size={18} />
      </button>
    </div>
  );
}
