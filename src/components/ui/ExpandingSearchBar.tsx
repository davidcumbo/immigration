import React from 'react';
import { Search, X } from 'lucide-react';
import { SearchField } from './PageFilters';
import { cn } from '../../lib/utils';

/**
 * Lupa that expands into a filled field — same control language as group-topic find
 * and PageHeader.search. For tabs / surfaces that do not own the page header.
 */
export function ExpandingSearchBar({
  open,
  value,
  onValueChange,
  onOpenChange,
  placeholder,
  label,
  closeLabel = 'Close',
  className,
}: {
  open: boolean;
  value: string;
  onValueChange: (value: string) => void;
  onOpenChange: (open: boolean) => void;
  placeholder: string;
  label: string;
  closeLabel?: string;
  className?: string;
}) {
  if (open) {
    return (
      <div className={cn('flex w-full min-w-0 items-center gap-2', className)}>
        <SearchField
          variant="filled"
          value={value}
          onValueChange={onValueChange}
          placeholder={placeholder}
          aria-label={label}
          autoFocus
          wrapperClassName="w-full min-w-0 flex-1"
        />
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
