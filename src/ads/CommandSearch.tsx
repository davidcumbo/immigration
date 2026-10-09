import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Target, Image as ImageIcon, Building2, CornerDownLeft } from 'lucide-react';
import { useAds } from './AdsContext';
import { rpc } from './api';
import { ADS_NAV, navVisible } from './nav';
import { roleAllows } from './permissions';
import type { CampaignListItem, CreativeRow } from './types';
import { useAdsT } from './i18n';

interface Result { key: string; label: string; detail: string; to: string; kind: 'page' | 'campaign' | 'creative' | 'advertiser' }

/**
 * Ads-only search: pages, this account's campaigns and creatives, and (staff only) advertiser
 * accounts. Campaigns/creatives are fetched once per account on first focus and filtered locally;
 * advertiser search is a debounced staff RPC. Ctrl/Cmd+K focuses it.
 */
export function CommandSearch({ autoFocus = false, shortcut = true, onNavigate }: { autoFocus?: boolean; shortcut?: boolean; onNavigate?: () => void } = {}) {
  const { account, bootstrap } = useAds();
  const { t, language } = useAdsT();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [index, setIndex] = useState<{ account: string; campaigns: CampaignListItem[]; creatives: CreativeRow[] } | null>(null);
  const [advertisers, setAdvertisers] = useState<Result[]>([]);
  const isStaff = Boolean(bootstrap?.access.is_staff);
  const role = account?.role;

  useEffect(() => {
    if (!shortcut) return undefined;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shortcut]);

  async function ensureIndex() {
    if (!account || index?.account === account.id) return;
    try {
      const [campaigns, creatives] = await Promise.all([
        rpc<{ items: CampaignListItem[] }>('ads_list_campaigns', { p_account_id: account.id, p_limit: 100 }),
        rpc<CreativeRow[]>('ads_list_creatives', { p_account_id: account.id }),
      ]);
      setIndex({ account: account.id, campaigns: campaigns.items, creatives });
    } catch {
      setIndex({ account: account.id, campaigns: [], creatives: [] });
    }
  }

  useEffect(() => {
    if (!isStaff || query.trim().length < 2) {
      setAdvertisers([]);
      return;
    }
    const timer = window.setTimeout(() => {
      rpc<Array<{ id: string; name: string; advertiser_type: string }>>('ads_admin_search_accounts', { p_query: query.trim(), p_limit: 5 })
        .then((rows) => setAdvertisers(rows.map((r) => ({ key: `adv-${r.id}`, label: r.name, detail: t('search.advertiserDetail'), to: '/admin?section=advertisers', kind: 'advertiser' as const }))))
        .catch(() => setAdvertisers([]));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query, isStaff, t]);

  const results = useMemo<Result[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    // `item.label` is the page name in the reader's language, so a Portuguese reader typing
    // "campanhas" finds the Campaigns page — searching English names would find nothing.
    const pages = ADS_NAV.filter((item) => navVisible(item, role, isStaff))
      .filter((item) => item.label.toLowerCase().includes(q))
      .map((item) => ({ key: `page-${item.to}`, label: item.label, detail: t('search.goToPage'), to: item.to, kind: 'page' as const }));
    // Campaigns and creatives only for a role that works with them (not a billing manager).
    const campaignWork = roleAllows(role, 'reports.read');
    const campaigns = (campaignWork ? index?.campaigns ?? [] : []).filter((c) => c.name.toLowerCase().includes(q)).slice(0, 6)
      .map((c) => ({ key: `c-${c.id}`, label: c.name, detail: t('search.campaign'), to: `/campaigns/${c.id}`, kind: 'campaign' as const }));
    const creatives = (campaignWork ? index?.creatives ?? [] : []).filter((c) => `${c.name} ${c.headline}`.toLowerCase().includes(q)).slice(0, 5)
      .map((c) => ({ key: `cr-${c.id}`, label: c.name, detail: t('search.creative'), to: '/creatives', kind: 'creative' as const }));
    return [...pages, ...campaigns, ...creatives, ...advertisers];
  }, [query, index, advertisers, isStaff, role, t, language]);

  function go(result: Result) {
    setOpen(false);
    setQuery('');
    onNavigate?.();
    navigate(result.to);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (event.key === 'Enter' && results[active]) { event.preventDefault(); go(results[active]); }
    else if (event.key === 'Escape') { setOpen(false); input.current?.blur(); }
  }

  const Icon = { page: CornerDownLeft, campaign: Target, creative: ImageIcon, advertiser: Building2 };

  return (
    <div className="relative w-full max-w-md" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false); }}>
      <label className="relative flex items-center">
        <span className="sr-only">{t('shell.searchAria')}</span>
        <Search className="pointer-events-none absolute left-2.5 h-4 w-4 text-ads-muted" aria-hidden="true" />
        <input
          ref={input}
          autoFocus={autoFocus}
          type="search"
          role="combobox"
          aria-expanded={open && results.length > 0}
          aria-controls="ads-command-results"
          aria-autocomplete="list"
          className="ads-input pl-8 pr-14"
          placeholder={t('search.placeholder')}
          value={query}
          maxLength={120}
          onFocus={() => { setOpen(true); void ensureIndex(); }}
          onChange={(event) => { setQuery(event.target.value); setActive(0); setOpen(true); }}
          onKeyDown={onKeyDown}
        />
        <kbd className="pointer-events-none absolute right-2 rounded border border-ads-border px-1.5 text-[10px] font-semibold text-ads-muted">Ctrl K</kbd>
      </label>
      {open && query.trim() && (
        <ul id="ads-command-results" role="listbox" className="ads-popover absolute left-0 right-0 top-11 z-40 max-h-80 overflow-y-auto p-1">
          {results.length === 0 ? (
            <li className="px-3 py-2 text-sm text-ads-muted">{t('common.noMatches')}</li>
          ) : results.map((result, i) => {
            const ResultIcon = Icon[result.kind];
            return (
              <li key={result.key} role="option" aria-selected={i === active}>
                <button type="button" className="ads-menu-item" data-active={i === active} onMouseEnter={() => setActive(i)} onClick={() => go(result)}>
                  <ResultIcon className="h-4 w-4 shrink-0 text-ads-muted" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate font-semibold text-ads-text">{result.label}</span>
                  <span className="shrink-0 text-xs text-ads-muted">{result.detail}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
