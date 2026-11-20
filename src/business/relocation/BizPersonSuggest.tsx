import { useEffect, useId, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { rpc } from '../api';
import { useBusiness } from '../BusinessContext';
import { Avatar, Field } from '../ui';
import { useBusinessT } from '../i18n';

export interface BizPersonHit {
  id: string;
  username: string;
  full_name: string | null;
  avatar_url: string | null;
  /** mutual / org / you — accompany graph with the firm page or the staff caller. */
  relation?: 'mutual' | 'org' | 'you' | null;
}

/**
 * @-style people search for Advocacia (Business-local).
 * Results sit in a card ABOVE the field — same layout as social MentionSuggest in comments.
 */
export function BizPersonSuggest({
  label,
  hint,
  selected,
  onSelect,
  onClear,
}: {
  label: string;
  hint?: string;
  selected: BizPersonHit | null;
  onSelect: (person: BizPersonHit) => void;
  onClear?: () => void;
}) {
  const { organization } = useBusiness();
  const { t } = useBusinessT();
  const inputId = useId();
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<BizPersonHit[]>([]);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const serial = useRef(0);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  useEffect(() => {
    if (!organization || selected) {
      setHits([]);
      setOpen(false);
      return;
    }
    const q = query.trim().replace(/^@/, '');
    if (q.length < 1) {
      setHits([]);
      setOpen(false);
      return;
    }
    if (timer.current) clearTimeout(timer.current);
    const requestId = ++serial.current;
    timer.current = setTimeout(() => {
      setBusy(true);
      void rpc<BizPersonHit[]>('business_relocation_search_people', {
        p_org_id: organization.id,
        p_query: q,
        p_limit: 8,
      })
        .then((rows) => {
          if (requestId !== serial.current) return;
          setHits(Array.isArray(rows) ? rows : []);
          setActive(0);
          setOpen(true);
        })
        .catch(() => {
          if (requestId !== serial.current) return;
          setHits([]);
          setOpen(true);
        })
        .finally(() => {
          if (requestId === serial.current) setBusy(false);
        });
    }, 220);
  }, [organization, query, selected]);

  if (selected) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-biz-border bg-biz-surface-2 px-3 py-2.5" data-testid="biz-person-selected">
        <Avatar name={selected.full_name ?? selected.username} url={selected.avatar_url} size={36} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold text-biz-text">{selected.full_name ?? selected.username}</span>
          <span className="block truncate text-xs text-biz-accent-text">@{selected.username}</span>
        </span>
        {onClear && (
          <button type="button" className="biz-btn" onClick={() => { onClear(); setQuery(''); }}>
            {t('advocacia.casos.changePerson')}
          </button>
        )}
      </div>
    );
  }

  function pick(person: BizPersonHit) {
    onSelect(person);
    setQuery('');
    setOpen(false);
    setHits([]);
  }

  return (
    <div className="flex flex-col" data-testid="biz-person-suggest">
      {/* Card above the field — same flow as CommentSection + MentionSuggest. */}
      {open && (
        hits.length === 0 ? (
          <div
            role="status"
            className="mb-2 rounded-lg border border-biz-border bg-biz-surface-2 px-3 py-2 text-xs text-biz-muted shadow-lg"
          >
            {busy ? t('advocacia.casos.mentionSearching') : t('advocacia.casos.mentionEmpty')}
          </div>
        ) : (
          <ul
            role="listbox"
            aria-label={t('advocacia.casos.mentionList')}
            className="mb-2 max-h-48 overflow-y-auto rounded-lg border border-biz-border bg-biz-surface-2 py-1 shadow-lg"
          >
            {hits.map((person, index) => (
              <li key={person.id} role="option" aria-selected={index === active}>
                <button
                  type="button"
                  className={`flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-biz-hover ${index === active ? 'bg-biz-hover' : ''}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(person);
                  }}
                >
                  <Avatar name={person.full_name ?? person.username} url={person.avatar_url} size={28} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="block truncate text-sm font-bold text-biz-text">{person.full_name ?? person.username}</span>
                      {person.relation && (
                        <span className="shrink-0 rounded border border-biz-border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-biz-muted">
                          {t(`advocacia.casos.relation.${person.relation}`)}
                        </span>
                      )}
                    </span>
                    <span className="block truncate text-xs text-biz-accent-text">@{person.username}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )
      )}

      <Field label={label} htmlFor={inputId} hint={hint}>
        <div className="relative">
          <input
            id={inputId}
            className="biz-input"
            value={query}
            autoComplete="off"
            maxLength={60}
            placeholder={t('advocacia.casos.mentionPlaceholder')}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => { if (hits.length || query.trim().replace(/^@/, '').length >= 1) setOpen(true); }}
            onBlur={() => {
              // Keep the card long enough for mousedown on a row; then close.
              window.setTimeout(() => setOpen(false), 120);
            }}
            onKeyDown={(e) => {
              if (!open || hits.length === 0) return;
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, hits.length - 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
              if (e.key === 'Enter' && hits[active]) {
                e.preventDefault();
                pick(hits[active]);
              }
              if (e.key === 'Escape') setOpen(false);
            }}
          />
          {busy && <Loader2 className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-biz-muted" aria-hidden="true" />}
        </div>
      </Field>
    </div>
  );
}
