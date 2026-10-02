import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import { useAdsT } from './i18n';

export interface Option { value: string; label: string }

/**
 * Searchable multi-select (combobox + listbox). Only values from `options` can be chosen, so the
 * control can never produce a code the backend's targeting allowlist would refuse.
 */
export function MultiSelect({ label, options, value, onChange, placeholder, max = 50, id }: {
  label: string; options: Option[]; value: string[]; onChange(next: string[]): void; placeholder?: string; max?: number; id?: string;
}) {
  const { t } = useAdsT();
  const autoId = useId();
  const inputId = id ?? `ms-${autoId}`;
  const listId = `${inputId}-list`;
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const byValue = useMemo(() => new Map(options.map((o) => [o.value, o.label])), [options]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return options.filter((o) => !q || o.label.toLowerCase().includes(q) || o.value.toLowerCase() === q).slice(0, 60);
  }, [options, query]);

  function toggle(v: string) {
    if (value.includes(v)) onChange(value.filter((x) => x !== v));
    else if (value.length < max) onChange([...value, v]);
    setQuery('');
    input.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, filtered.length - 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (event.key === 'Enter' && open && filtered[active]) { event.preventDefault(); toggle(filtered[active].value); }
    else if (event.key === 'Backspace' && !query && value.length) onChange(value.slice(0, -1));
    else if (event.key === 'Escape') setOpen(false);
  }

  return (
    <div className="relative" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false); }}>
      <label htmlFor={inputId} className="ads-label">{label}</label>
      <div className="flex min-h-9 flex-wrap items-center gap-1 rounded-lg border border-ads-border bg-ads-surface-2 px-1.5 py-1 focus-within:border-ads-accent"
        onClick={() => input.current?.focus()}>
        {value.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-md bg-ads-hover px-2 py-0.5 text-xs font-semibold text-ads-text">
            {byValue.get(v) ?? v}
            <button type="button" className="text-ads-muted hover:text-ads-text" onClick={(e) => { e.stopPropagation(); toggle(v); }} aria-label={t('common.remove', { name: byValue.get(v) ?? v })}>
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </span>
        ))}
        <input ref={input} id={inputId} role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list"
          className="h-7 min-w-[6rem] flex-1 bg-transparent px-1 text-[13px] text-ads-text outline-none placeholder:text-ads-muted"
          placeholder={value.length ? '' : placeholder ?? t('common.any')} value={query} maxLength={60}
          onFocus={() => setOpen(true)} onChange={(e) => { setQuery(e.target.value); setActive(0); setOpen(true); }} onKeyDown={onKeyDown} />
        <ChevronDown className="mr-1 h-4 w-4 shrink-0 text-ads-muted" aria-hidden="true" />
      </div>
      {open && (
        <ul id={listId} role="listbox" aria-multiselectable="true" aria-label={label} className="ads-popover absolute left-0 right-0 z-30 mt-1 max-h-60 overflow-y-auto p-1">
          {filtered.length === 0 ? <li className="px-3 py-2 text-sm text-ads-muted">{t('common.noMatches')}</li> : filtered.map((o, i) => {
            const selected = value.includes(o.value);
            return (
              <li key={o.value} role="option" aria-selected={selected}>
                <button type="button" tabIndex={-1} className="ads-menu-item" data-active={i === active} onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()} onClick={() => toggle(o.value)}>
                  <span className="flex h-4 w-4 items-center justify-center rounded border border-ads-border-strong">{selected && <Check className="h-3 w-3 text-ads-accent-text" aria-hidden="true" />}</span>
                  <span className="flex-1 truncate">{o.label}</span>
                  <span className="text-xs text-ads-muted">{o.value}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
