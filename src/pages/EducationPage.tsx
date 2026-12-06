import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Award, Baby, Book, BookOpen, ChevronRight, ExternalLink, GraduationCap, Heart, Languages, Mail, Phone, Users, Wrench, X } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { FilterDialog, filterSelectClassName } from '../components/ui/PageFilters';
import { Skeleton } from '../components/ui/Skeleton';
import { UiEmptyState, UiSectionLabel } from '../components/ui/Surface';
import { useLanguage } from '../lib/LanguageContext';
import { safeContactHref, safeExternalHref } from '../lib/safeUrl';
import { loadInstitutions, type CostTier, type EducationEntry } from '../lib/educationDirectory';
import '../components/ui/listRows.css';
import './contentPages.css';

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
  const [showSearch, setShowSearch] = useState(false);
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
      <div className="ui-shell">
        <PageHeader
          backTo="/"
          title={t('eduInstitutions')}
          search={{
            open: showSearch,
            value: search,
            onValueChange: setSearch,
            onOpenChange: (open) => {
              setShowSearch(open);
              if (!open) resultsHeading.current?.focus({ preventScroll: true });
            },
            placeholder: t('searchInstitutions') || 'Pesquisar instituição, cidade ou país...',
            label: t('searchInstitutions') || 'Pesquisar',
            closeLabel: t('close') || 'Close',
          }}
        />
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

        <div className="ui-list-heading-row">
          <h2 ref={resultsHeading} tabIndex={-1} aria-live="polite" className="ui-section-label content-count">
            {entries ? (results.length === 1 ? t('eduCountOne') : t('eduCountMany')).replace('{n}', results.length.toLocaleString()) : t('eduInstitutions')}
          </h2>
          {active && (
            <button type="button" onClick={reset} className="ui-chip"><X size={14} aria-hidden="true" />{t('eduClearFilters')}</button>
          )}
        </div>

        {failed ? (
          <UiEmptyState
            icon={<GraduationCap size={26} />}
            title={<span role="alert" className="text-error">{t('eduLoadError')}</span>}
            action={<button type="button" onClick={load} className="ui-pill">{t('retry') || 'Tentar novamente'}</button>}
          />
        ) : !entries ? (
          <div className="ui-card" aria-busy="true">
            {Array.from({ length: 8 }, (_, index) => (
              <div key={index} className="ui-list-row content-skeleton-row" aria-hidden="true">
                <Skeleton className="size-6 shrink-0" />
                <div className="ui-list-main">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3 w-1/2" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
              </div>
            ))}
          </div>
        ) : results.length === 0 ? (
          <UiEmptyState
            icon={<GraduationCap size={26} />}
            title={t('noInstitutionFound')}
            desc={t('tryChangingFilters')}
            action={active && <button type="button" onClick={reset} className="ui-pill">{t('eduClearFilters')}</button>}
          />
        ) : (
          <>
            <div className="ui-card">
              {results.slice(0, shown).map((entry) => (
                <InstitutionRow key={entry.id} entry={entry} category={categoryLabel(entry.category)} website={t('officialWebsite')} onOpen={() => setSelected(entry)} />
              ))}
            </div>
            {shown < results.length && (
              <button type="button" onClick={() => setShown((count) => count + PAGE_SIZE)} className="ui-pill ui-pill--keep-label w-full">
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

/** One institution as a list row: its kind, its name and place, its cost; the row opens the details. */
function InstitutionRow({ entry, category, website, onOpen }: { entry: EducationEntry; category: string; website: string; onOpen: () => void }) {
  const Icon = icons[entry.category] ?? GraduationCap;
  return (
    <article className="ui-list-row">
      <button type="button" onClick={onOpen} className="content-row-main">
        <Icon className="ui-list-icon ui-list-icon--accent" aria-hidden="true" />
        <span className="ui-list-main">
          <span className="ui-list-title content-clamp-2">{entry.name}</span>
          <span className="ui-list-desc">{[entry.city, entry.country].filter(Boolean).join(', ')}</span>
          <span className="ui-list-desc">{category}{entry.priceLevel && <> · <span className="content-strong">{entry.priceLevel}</span></>}</span>
        </span>
        <ChevronRight className="ui-list-chevron" aria-hidden="true" />
      </button>
      {entry.link && (
        <a href={safeExternalHref(entry.link.href)} target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer" className="ui-control" aria-label={`${website}: ${entry.name} (${entry.link.host})`} title={entry.link.host}>
          <ExternalLink size={16} aria-hidden="true" />
        </a>
      )}
    </article>
  );
}

/** Everything about one institution, in a sheet. The address it opens is written out before the button. */
function DetailSheet({ entry, category, onClose }: { entry: EducationEntry; category: string; onClose: () => void }) {
  const { t } = useLanguage();
  const facts: Array<[string, string]> = [
    [t('eduCost'), entry.priceLevel],
    [t('foundedIn'), entry.founded],
    [t('rankingLabel'), entry.ranking],
    [t('curriculumLabel'), entry.curriculum],
  ].filter((fact): fact is [string, string] => Boolean(fact[1]));

  return (
    <Modal
      title={t('institution')}
      onClose={onClose}
      footer={entry.link && (
        <a href={safeExternalHref(entry.link.href)} target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer" className="ui-pill ui-pill--primary ui-pill--keep-label">
          {t('visitWebsite')}<ExternalLink size={14} aria-hidden="true" />
        </a>
      )}
    >
      <div className="ui-card">
        <div className="ui-row">
          <div className="min-w-0">
            <p className="ui-row-title">{entry.name}</p>
            <p className="ui-row-desc">{[entry.city, entry.country].filter(Boolean).join(', ')} · {category}</p>
          </div>
        </div>
        {facts.map(([label, value]) => (
          <div key={label} className="ui-row">
            <p className="ui-row-title">{label}</p>
            <p className="ui-list-value--quiet">{value}</p>
          </div>
        ))}
        {entry.link && (
          <div className="ui-row">
            <p className="ui-row-title">{t('officialWebsite')}</p>
            <p className="ui-list-value--quiet">{entry.link.host}</p>
          </div>
        )}
      </div>
      {entry.description && <div className="ui-card ui-card--padded"><p className="content-text">{entry.description}</p></div>}
      {entry.requirements.length > 0 && (
        <>
          <UiSectionLabel>{t('admissionRequirements')}</UiSectionLabel>
          <div className="ui-card">{entry.requirements.map((item) => <div key={item} className="ui-row"><p className="ui-row-title">{item}</p></div>)}</div>
        </>
      )}
      {entry.languages.length > 0 && (
        <>
          <UiSectionLabel>{t('instructionLanguages')}</UiSectionLabel>
          <div className="ui-card ui-card--padded"><p className="content-text">{entry.languages.join(' · ')}</p></div>
        </>
      )}
      {entry.amenities.length > 0 && (
        <>
          <UiSectionLabel>{t('campusResources')}</UiSectionLabel>
          <div className="ui-card ui-card--padded"><p className="content-text">{entry.amenities.join(' · ')}</p></div>
        </>
      )}
      {entry.applicationDates && (
        <>
          <UiSectionLabel>{t('nextDates')}</UiSectionLabel>
          <div className="ui-card ui-card--padded"><p className="content-text">{entry.applicationDates}</p></div>
        </>
      )}
      {(entry.email || entry.phone) && (
        <>
          <UiSectionLabel>{t('contactInfo')}</UiSectionLabel>
          <div className="ui-card">
            {entry.email && (
              <a href={safeContactHref(`mailto:${entry.email}`)} className="ui-list-row">
                <Mail className="ui-list-icon" aria-hidden="true" />
                <span className="ui-list-main"><span className="ui-list-title">{entry.email}</span></span>
              </a>
            )}
            {entry.phone && (
              <a href={safeContactHref(`tel:${entry.phone.replace(/[^+0-9]/g, '')}`)} className="ui-list-row">
                <Phone className="ui-list-icon" aria-hidden="true" />
                <span className="ui-list-main"><span className="ui-list-title">{entry.phone}</span></span>
              </a>
            )}
          </div>
        </>
      )}
    </Modal>
  );
}
