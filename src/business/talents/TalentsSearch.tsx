import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Plane, Search, UserSearch } from 'lucide-react';
import { useBusiness } from '../BusinessContext';
import { rpc } from '../api';
import { Avatar, Card, EmptyState, ErrorNote, Field, PageHeader, Spinner } from '../ui';
import { countryName, countryOptions } from '../format';
import { useBusinessT } from '../i18n';
import { PlanGate, usePlanGate } from '../plans/PlanGate';

export interface TalentCard {
  id: string;
  full_name: string | null;
  headline: string | null;
  photo: string | null;
  city: string | null;
  country_code: string | null;
  target_country_codes: string[];
  open_to_relocation: boolean | null;
  needs_visa_sponsorship: boolean | null;
  skills: string[];
  languages: Array<{ language: string; level: string | null }>;
  experience: { job_title: string | null; company: string | null; is_current: boolean } | null;
  updated_at: string;
}

const PAGE = 20;

/**
 * Talents: HIMMIH members who chose to appear to companies (their Professional Profile setting).
 * Verified organizations only; cards carry no contact details, and every profile opened is
 * recorded by the database. Search runs after a pause in typing, one request at a time.
 */
export function TalentsSearch() {
  const { organization } = useBusiness();
  const { t, language } = useBusinessT();
  const countries = useMemo(() => countryOptions(), [language]);
  const [query, setQuery] = useState('');
  const [country, setCountry] = useState('');
  const [target, setTarget] = useState('');
  const [spoken, setSpoken] = useState('');
  const [relocation, setRelocation] = useState(false);
  const [items, setItems] = useState<TalentCard[] | null>(null);
  const [more, setMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ticket = useRef(0);
  const verified = organization?.verification_status === 'VERIFIED';
  // Talents need a plan (or the free month) once plans are on: no search is sent without one.
  const planStops = usePlanGate('talents');

  async function load(before: TalentCard | null) {
    const mine = ++ticket.current;
    try {
      const page = await rpc<TalentCard[]>('business_talent_search', {
        p_org_id: organization!.id,
        p_query: query.trim() || null,
        p_country: country || null,
        p_target: target || null,
        p_language: spoken.trim() || null,
        p_relocation: relocation ? true : null,
        p_before_updated: before?.updated_at ?? null,
        p_before_id: before?.id ?? null,
        p_limit: PAGE,
      });
      if (mine !== ticket.current) return;
      setError(null);
      setItems((current) => (before ? [...(current ?? []), ...page] : page));
      setMore(page.length === PAGE);
    } catch (err) {
      if (mine !== ticket.current) return;
      setError(err instanceof Error ? err.message : t('error.generic'));
      setItems((current) => current ?? []);
    }
  }

  useEffect(() => {
    if (!organization || !verified || planStops) return;
    const timer = window.setTimeout(() => { void load(null); }, query || spoken ? 350 : 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organization?.id, verified, planStops, query, country, target, spoken, relocation]);

  if (!organization) return <Spinner />;
  return (
    <div className="flex flex-col gap-5" data-testid="business-talents">
      <PageHeader title={t('nav.talents')} description={t('talents.description')} />
      {!verified ? (
        <Card>
          <EmptyState icon={<UserSearch className="h-6 w-6" aria-hidden="true" />} title={t('talents.verifyFirst')} body={t('talents.verifyFirstBody')}
            action={<Link to="/verification" className="biz-btn-primary">{t('partners.goVerify')}</Link>} />
        </Card>
      ) : planStops ? (
        <PlanGate feature="talents" />
      ) : (
        <>
          <Card>
            <form role="search" className="grid gap-3 md:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]" onSubmit={(e) => e.preventDefault()}>
              <Field label={t('talents.search')} htmlFor="tl-q">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-biz-muted" aria-hidden="true" />
                  <input id="tl-q" className="biz-input pl-9" data-guide="biz-talents-search" value={query} maxLength={80} placeholder={t('talents.searchPlaceholder')} onChange={(e) => setQuery(e.target.value)} />
                </div>
              </Field>
              <Field label={t('talents.livesIn')} htmlFor="tl-country">
                <select id="tl-country" className="biz-select" value={country} onChange={(e) => setCountry(e.target.value)}>
                  <option value="">{t('talents.anyCountry')}</option>
                  {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                </select>
              </Field>
              <Field label={t('talents.wantsToWorkIn')} htmlFor="tl-target">
                <select id="tl-target" className="biz-select" value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="">{t('talents.anyCountry')}</option>
                  {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                </select>
              </Field>
              <Field label={t('talents.speaks')} htmlFor="tl-lang">
                <input id="tl-lang" className="biz-input" value={spoken} maxLength={40} placeholder={t('talents.speaksPlaceholder')} onChange={(e) => setSpoken(e.target.value)} />
              </Field>
              <label className="flex items-center gap-2 text-sm font-semibold text-biz-text md:col-span-4">
                <input type="checkbox" className="h-4 w-4 accent-biz-accent" checked={relocation} onChange={(e) => setRelocation(e.target.checked)} />
                {t('talents.openToRelocation')}
              </label>
            </form>
          </Card>
          <ErrorNote message={error} onRetry={() => void load(null)} />
          {items === null ? <Spinner /> : items.length === 0 ? (
            <Card><EmptyState icon={<UserSearch className="h-6 w-6" aria-hidden="true" />} title={t('talents.none')} body={t('talents.noneBody')} /></Card>
          ) : (
            <>
              <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {items.map((card) => <li key={card.id}><TalentCardView card={card} /></li>)}
              </ul>
              {more && (
                <div className="flex justify-center">
                  <button type="button" className="biz-btn" disabled={loadingMore}
                    onClick={async () => { setLoadingMore(true); await load(items[items.length - 1] ?? null); setLoadingMore(false); }}>
                    {loadingMore ? t('common.loading') : t('talents.more')}
                  </button>
                </div>
              )}
            </>
          )}
          <p className="text-xs text-biz-muted">{t('talents.privacy')}</p>
        </>
      )}
    </div>
  );
}

function TalentCardView({ card }: { card: TalentCard }) {
  const { t } = useBusinessT();
  const where = [card.city, countryName(card.country_code)].filter(Boolean).join(', ');
  const job = card.experience && [card.experience.job_title, card.experience.company].filter(Boolean).join(' · ');
  return (
    <Link to={`/talents/${card.id}`} className="biz-card flex h-full flex-col gap-3 p-4 hover:border-biz-border-strong">
      <div className="flex items-start gap-3">
        <Avatar name={card.full_name} url={card.photo} size={48} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold text-biz-text">{card.full_name || t('members.unnamed')}</p>
          {card.headline && <p className="truncate text-sm text-biz-text-2">{card.headline}</p>}
          {where && <p className="flex items-center gap-1 text-xs text-biz-muted"><MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />{where}</p>}
        </div>
      </div>
      {job && <p className="truncate text-xs text-biz-text-2">{card.experience?.is_current ? t('talents.now', { job }) : job}</p>}
      {card.skills.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={t('cv.skills')}>
          {card.skills.map((skill) => <li key={skill} className="rounded-full border border-biz-border px-2 py-0.5 text-xs font-semibold text-biz-text-2">{skill}</li>)}
        </ul>
      )}
      <div className="mt-auto flex flex-col gap-1 text-xs text-biz-muted">
        {card.languages.length > 0 && <p className="truncate">{card.languages.map((l) => l.level ? `${l.language} (${l.level === 'NATIVE' ? t('cv.native') : l.level})` : l.language).join(' · ')}</p>}
        {(card.target_country_codes.length > 0 || card.open_to_relocation) && (
          <p className="flex items-center gap-1 truncate">
            <Plane className="h-3 w-3 shrink-0" aria-hidden="true" />
            {card.target_country_codes.length > 0 ? card.target_country_codes.map(countryName).join(', ') : t('cv.openToRelocation')}
          </p>
        )}
      </div>
    </Link>
  );
}
