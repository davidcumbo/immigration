import { useEffect, useId, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { rpc } from '../api';
import { useBusiness } from '../BusinessContext';
import { Avatar, Field } from '../ui';
import { useBusinessT } from '../i18n';
import {
  filterMentionCandidates,
  mentionHandle,
  uniquifyMentionHandles,
  type MentionCandidate,
} from '../../lib/commentMentions';

export interface BizPersonHit {
  id: string;
  /** Display handle for @ (derived like comments — works when profile.username is an email). */
  username: string;
  full_name: string | null;
  avatar_url: string | null;
  relation?: 'mutual' | 'org' | 'you' | null;
}

type RawCandidate = {
  id: string;
  username: string | null;
  full_name: string | null;
  avatar_url: string | null;
  relation?: 'mutual' | 'org' | 'you' | null;
};

/**
 * @-style people search for Advocacia — same model as comment mentions:
 * load companions once, filter locally, show hits in a card ABOVE the field.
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
  const [candidates, setCandidates] = useState<BizPersonHit[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!organization) {
      setCandidates([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    void rpc<RawCandidate[]>('business_relocation_mention_candidates', {
      p_org_id: organization.id,
      p_limit: 80,
    })
      .then((rows) => {
        if (cancelled) return;
        const byId = new Map<string, BizPersonHit>();
        for (const row of Array.isArray(rows) ? rows : []) {
          if (!row?.id || byId.has(row.id)) continue;
          const handle = mentionHandle({
            id: row.id,
            username: row.username,
            fullName: row.full_name,
          });
          if (!handle) continue;
          byId.set(row.id, {
            id: row.id,
            username: handle,
            full_name: (row.full_name || handle).trim(),
            avatar_url: row.avatar_url,
            relation: row.relation ?? null,
          });
        }
        const uniqued = uniquifyMentionHandles(
          [...byId.values()].map((c) => ({
            id: c.id,
            username: c.username,
            fullName: c.full_name ?? c.username,
            avatarUrl: c.avatar_url ?? '',
          })),
        );
        const relationById = new Map([...byId.values()].map((c) => [c.id, c.relation]));
        setCandidates(
          uniqued.map((c) => ({
            id: c.id,
            username: c.username,
            full_name: c.fullName,
            avatar_url: c.avatarUrl || null,
            relation: relationById.get(c.id) ?? null,
          })),
        );
      })
      .catch((err) => {
        if (cancelled) return;
        setCandidates([]);
        setLoadError(err instanceof Error ? err.message : t('error.generic'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [organization, t]);

  const mentionRows: MentionCandidate[] = useMemo(
    () => candidates.map((c) => ({
      id: c.id,
      username: c.username,
      fullName: c.full_name ?? c.username,
      avatarUrl: c.avatar_url ?? '',
    })),
    [candidates],
  );

  const q = query.trim().replace(/^@/, '');
  const hits = useMemo(() => {
    const filtered = filterMentionCandidates(mentionRows, q, 8);
    const byId = new Map(candidates.map((c) => [c.id, c]));
    return filtered.map((c) => byId.get(c.id)!).filter(Boolean);
  }, [mentionRows, candidates, q]);

  useEffect(() => { setActive(0); }, [q, hits.length]);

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
  }

  const showCard = open && !loading;

  return (
    <div className="flex flex-col" data-testid="biz-person-suggest">
      {showCard && (
        hits.length === 0 ? (
          <div
            role="status"
            className="mb-2 rounded-lg border border-biz-border bg-biz-surface-2 px-3 py-2 text-xs text-biz-muted shadow-lg"
          >
            {loadError
              ? loadError
              : candidates.length === 0
                ? t('advocacia.casos.mentionNoCompanions')
                : t('advocacia.casos.mentionEmpty')}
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
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => { window.setTimeout(() => setOpen(false), 120); }}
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
          {loading && <Loader2 className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-biz-muted" aria-hidden="true" />}
        </div>
      </Field>
    </div>
  );
}
