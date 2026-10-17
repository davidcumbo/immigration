import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Award, Baby, Book, BookOpen, Building2, Calendar, Check, ChevronRight, ExternalLink, GraduationCap, Heart, Languages, Mail, MapPin, Phone, Users, Wrench, X } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useScrollLock } from '../lib/scrollLock';
import { PageHeader } from '../components/ui/PageHeader';
import { FilterDialog, filterSelectClassName } from '../components/ui/PageFilters';
import { DirectorySearchBar } from '../components/ui/DirectorySearchBar';
import { Skeleton } from '../components/ui/Skeleton';
import { useLanguage } from '../lib/LanguageContext';
import { safeContactHref, safeExternalHref } from '../lib/safeUrl';
import { loadInstitutions, type CostTier, type EducationEntry } from '../lib/educationDirectory';
import '../components/education/education.css';

export type { Institution } from '../lib/educationDirectory';

const icons: Record<string, React.ElementType> = { infantil: Baby, primaria: Book, secundaria: BookOpen, tecnico: Wrench, superior: GraduationCap, linguas: Languages, especializada: Award, especial: Heart, adultos: Users };
const CATEGORY_KEYS: Record<string, string> = { infantil: 'eduInfantil', primaria: 'eduPrimaria', secundaria: 'eduSecundaria', tecnico: 'eduTecnico', superior: 'eduSuperior', linguas: 'eduLinguas', especializada: 'eduEspecializada', especial: 'eduEspecial', adultos: 'eduAdultos' };
/** How many rows are drawn at first, and added by each "Ver mais": a thousand at once froze phones. */
const PAGE_SIZE = 30;

/**
 * /education — the teaching institutions (owner, 2026-10-17: the page "está a colar e travar ou fazer
 * navegação intermediária"; "organize tudo de forma profissional", "protegido contra ataques para ninguém
 * mudar links ou editar nomes das instituições", "não pode pesar").
 *
 * What froze it: all 1,007 institutions were drawn at once, each a 340px card with its own entrance
 * animation, and the 450 KB list was inside the page's own code. Now the list arrives in its own chunk
 * (lib/educationDirectory.ts, cleaned and frozen there), the rows are short, plain and without
 * animation, and 30 are drawn at a time behind "Ver mais". The intermediate navigation: every filter
 * pushed a history entry, so "Back" walked through each filter before leaving; the category in the
 * address is now replaced, never pushed.
 */
export function EducationPage() {
  const { t } = useLanguage();
  const [params, setParams] = useSearchParams();
  const [entries, setEntries] = useState<readonly EducationEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search.trim().toLocaleLowerCase());
  const [country, setCountry] = useState('all');
  const [cost, setCost] = useState<'all' | CostTier>('all');
  const [shown, setShown] = useState(PAGE_SIZE);
  const [selected, setSelected] = useState<EducationEntry | null>(null);
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const requestedCategory = params.get('category') ?? 'all';
  const category = requestedCategory in CATEGORY_KEYS ? requestedCategory : 'all';

  const load = () => {
    setFailed(false);
    loadInstitutions().then(setEntries, () => setFailed(true));
  };
  useEffect(load, []);

  const categories = useMemo(() => Object.keys(CATEGORY_KEYS).filter((id) => entries?.some((entry) => entry.category === id)), [entries]);
  const countries = useMemo(() => [...new Set((entries ?? []).map((entry) => entry.country))].filter(Boolean).sort((a, b) => a.localeCompare(b)), [entries]);
  const results = useMemo(() => (entries ?? []).filter((entry) =>
    (!query || entry.name.toLocaleLowerCase().includes(query) || entry.city.toLocaleLowerCase().includes(query) || entry.country.toLocaleLowerCase().includes(query))
    && (category === 'all' || entry.category === category)
    && (country === 'all' || entry.country === country)
    && (cost === 'all' || (cost === 3 ? entry.costTier >= 3 : entry.costTier === cost))), [entries, query, category, country, cost]);
  // Other filters start the list from its top again.
  useEffect(() => setShown(PAGE_SIZE), [query, category, country, cost]);

  const setCategory = (value: string) => setParams(value === 'all' ? {} : { category: value }, { replace: true });
  const active = Boolean(query) || category !== 'all' || country !== 'all' || cost !== 'all';
  const reset = () => { setSearch(''); setCountry('all'); setCost('all'); setParams({}, { replace: true }); };
  const categoryLabel = (id: string) => (CATEGORY_KEYS[id] ? t(CATEGORY_KEYS[id]) : id);
  const costLabel: Record<CostTier, string> = { 0: t('eduCostFree'), 1: t('eduCostEconomic'), 2: t('eduCostMedium'), 3: t('eduCostHigh'), 4: t('eduCostHigh') };

  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="mx-auto w-full max-w-7xl px-4 pb-10">
        <PageHeader backTo="/" title={t('eduInstitutions')} />
        <FilterDialog title={t('filters')} triggerLabel={t('filters')}>
          <select aria-label={t('category')} value={category} onChange={(e) => setCategory(e.target.value)} className={filterSelectClassName}>
            <option value="all">{t('allCategories') || 'Todas as Categorias'}</option>
            {categories.map((id) => <option key={id} value={id}>{categoryLabel(id)}</option>)}
          </select>
          <select aria-label={t('allCountries')} value={country} onChange={(e) => setCountry(e.target.value)} className={filterSelectClassName}>
            <option value="all">{t('allCountries') || 'Todos os países'}</option>
            {countries.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
          <select aria-label={t('anyCost')} value={cost} onChange={(e) => setCost(e.target.value === 'all' ? 'all' : (Number(e.target.value) as CostTier))} className={filterSelectClassName}>
            <option value="all">{t('anyCost') || 'Qualquer custo'}</option>
            {([0, 1, 2, 3] as CostTier[]).map((tier) => <option key={tier} value={tier}>{costLabel[tier]}</option>)}
          </select>
        </FilterDialog>

        <DirectorySearchBar
          value={search}
          onChange={setSearch}
          onSubmit={() => resultsHeading.current?.focus({ preventScroll: true })}
          label={t('searchInstitutions') || 'Pesquisar instituição, cidade ou país...'}
        />

        <div className="edu-summary">
          <h2 ref={resultsHeading} tabIndex={-1} aria-live="polite">
            {entries ? (results.length === 1 ? t('eduCountOne') : t('eduCountMany')).replace('{n}', results.length.toLocaleString()) : t('eduInstitutions')}
          </h2>
          {active && (
            <button type="button" onClick={reset} className="edu-clear"><X size={14} aria-hidden="true" />{t('eduClearFilters')}</button>
          )}
        </div>

        {failed ? (
          <div className="edu-empty" role="alert">
            <p>{t('eduLoadError')}</p>
            <button type="button" onClick={load} className="edu-clear">{t('retry') || 'Tentar novamente'}</button>
          </div>
        ) : !entries ? (
          <div className="edu-list" aria-busy="true">
            {Array.from({ length: 8 }, (_, index) => (
              <div key={index} className="edu-row" aria-hidden="true">
                <div className="edu-row-icon" />
                <div className="min-w-0 flex-1 space-y-2"><Skeleton className="h-3.5 w-2/3" /><Skeleton className="h-3 w-1/2" /></div>
              </div>
            ))}
          </div>
        ) : results.length === 0 ? (
          <div className="edu-empty">
            <GraduationCap size={28} aria-hidden="true" />
            <p className="edu-empty-title">{t('noInstitutionFound')}</p>
            <p>{t('tryChangingFilters')}</p>
            {active && <button type="button" onClick={reset} className="edu-clear">{t('eduClearFilters')}</button>}
          </div>
        ) : (
          <>
            <div className="edu-list">
              {results.slice(0, shown).map((entry) => (
                <InstitutionRow key={entry.id} entry={entry} category={categoryLabel(entry.category)} website={t('officialWebsite')} onOpen={() => setSelected(entry)} />
              ))}
            </div>
            {shown < results.length && (
              <button type="button" onClick={() => setShown((count) => count + PAGE_SIZE)} className="edu-more">
                {t('seeMore')} · {(results.length - shown).toLocaleString()}
              </button>
            )}
          </>
        )}
      </div>
      {selected && <DetailSheet entry={selected} category={categoryLabel(selected.category)} onClose={() => setSelected(null)} />}
    </div>
  );
}

/** One institution as a short row: its kind, its name and place, its cost; the row opens the details. */
function InstitutionRow({ entry, category, website, onOpen }: { entry: EducationEntry; category: string; website: string; onOpen: () => void }) {
  const Icon = icons[entry.category] ?? GraduationCap;
  return (
    <article className="edu-row">
      <button type="button" onClick={onOpen} className="edu-row-main">
        <span className="edu-row-icon" aria-hidden="true"><Icon size={20} /></span>
        <span className="min-w-0 flex-1">
          <span className="edu-row-name">{entry.name}</span>
          <span className="edu-row-meta">
            <MapPin size={12} aria-hidden="true" />
            <span className="truncate">{[entry.city, entry.country].filter(Boolean).join(', ')}</span>
          </span>
          <span className="edu-row-meta"><span className="truncate">{category}</span>{entry.priceLevel && <span className="edu-row-cost">{entry.priceLevel}</span>}</span>
        </span>
        <ChevronRight size={18} className="edu-row-chevron" aria-hidden="true" />
      </button>
      {entry.link && (
        <a href={safeExternalHref(entry.link.href)} target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer" className="edu-row-link" aria-label={`${website}: ${entry.name} (${entry.link.host})`} title={entry.link.host}>
          <ExternalLink size={16} aria-hidden="true" />
        </a>
      )}
    </article>
  );
}

/** Everything about one institution, in a sheet. The address it opens is written out before the button. */
function DetailSheet({ entry, category, onClose }: { entry: EducationEntry; category: string; onClose: () => void }) {
  const { t } = useLanguage();
  const Icon = icons[entry.category] ?? GraduationCap;
  useScrollLock(true, 'EducationDetailModal');
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') onCloseRef.current(); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-5">
      <button type="button" aria-label={t('close') || 'Fechar'} onClick={onClose} className="absolute inset-0 h-full w-full cursor-default bg-black/70" />
      <section role="dialog" aria-modal="true" aria-labelledby="institution-title" className="ui-liquid-dialog ui-liquid-dialog--sheet edu-sheet relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden">
        <header className="edu-sheet-head">
          <span className="edu-row-icon" aria-hidden="true"><Icon size={20} /></span>
          <div className="min-w-0 flex-1">
            <h2 id="institution-title" className="edu-sheet-title">{entry.name}</h2>
            <p className="edu-row-meta"><MapPin size={12} aria-hidden="true" /><span>{[entry.city, entry.country].filter(Boolean).join(', ')} · {category}</span></p>
          </div>
          <button type="button" onClick={onClose} aria-label={t('close') || 'Fechar'} className="ui-control"><X size={18} /></button>
        </header>
        <div className="edu-sheet-body">
          {entry.description && <p className="edu-sheet-text">{entry.description}</p>}
          {(entry.founded || entry.ranking || entry.curriculum || entry.priceLevel) && (
            <dl className="edu-facts">
              {entry.priceLevel && <Fact label={t('eduCost')} value={entry.priceLevel} />}
              {entry.founded && <Fact label={t('foundedIn')} value={entry.founded} />}
              {entry.ranking && <Fact label={t('rankingLabel')} value={entry.ranking} />}
              {entry.curriculum && <Fact label={t('curriculumLabel')} value={entry.curriculum} />}
            </dl>
          )}
          {entry.requirements.length > 0 && (
            <Section icon={Check} title={t('admissionRequirements')}>
              <ul className="edu-list-plain">{entry.requirements.map((item) => <li key={item}><Check size={14} aria-hidden="true" />{item}</li>)}</ul>
            </Section>
          )}
          {entry.languages.length > 0 && (
            <Section icon={Languages} title={t('instructionLanguages')}><p className="edu-sheet-text">{entry.languages.join(' · ')}</p></Section>
          )}
          {entry.amenities.length > 0 && (
            <Section icon={Building2} title={t('campusResources')}><p className="edu-sheet-text">{entry.amenities.join(' · ')}</p></Section>
          )}
          {entry.applicationDates && (
            <Section icon={Calendar} title={t('nextDates')}><p className="edu-sheet-text">{entry.applicationDates}</p></Section>
          )}
          {(entry.email || entry.phone) && (
            <Section icon={Mail} title={t('contactInfo')}>
              <div className="edu-contacts">
                {entry.email && <a href={safeContactHref(`mailto:${entry.email}`)} className="edu-contact"><Mail size={15} aria-hidden="true" />{entry.email}</a>}
                {entry.phone && <a href={safeContactHref(`tel:${entry.phone.replace(/[^+0-9]/g, '')}`)} className="edu-contact"><Phone size={15} aria-hidden="true" />{entry.phone}</a>}
              </div>
            </Section>
          )}
        </div>
        {entry.link && (
          <footer className="edu-sheet-foot">
            <span className="edu-sheet-host">{entry.link.host}</span>
            <a href={safeExternalHref(entry.link.href)} target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer" className="edu-visit">
              {t('visitWebsite')}<ExternalLink size={15} aria-hidden="true" />
            </a>
          </footer>
        )}
      </section>
    </div>
  );
}

function Section({ icon: Icon, title, children }: { icon: React.ElementType; title: string; children: React.ReactNode }) {
  return <section className="edu-section"><h3><Icon size={15} aria-hidden="true" />{title}</h3>{children}</section>;
}
function Fact({ label, value }: { label: string; value: string }) {
  return <div className="edu-fact"><dt>{label}</dt><dd>{value}</dd></div>;
}
