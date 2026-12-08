import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../components/ui/PageHeader';
import { FilterDialog, filterSelectClassName } from '../components/ui/PageFilters';
import { GuideInline } from '../components/guideReading/GuideInline';
import { GuideZoom, textScaleChosen } from '../components/guideReading/GuideZoom';
import {
  loadPanfiloGuide,
  type GuideLang,
  type GuideSection,
  type PanfiloGuide,
} from '../content/panfiloGuide';
import { plainText } from '../content/legal/inline';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { deliveryLanguage } from '../lib/i18n/officialLanguageFallback';
import { subscribeVisionPreferences } from '../lib/visionPreferences';
import '../components/settings/settings.css';
import '../components/guideReading/guideReading.css';
import './screenLists.css';

function sectionBlob(section: GuideSection): string {
  return plainText([
    section.heading,
    section.quote ?? '',
    ...section.paragraphs,
    ...(section.items ?? []),
  ].join('\n')).toLocaleLowerCase();
}

/**
 * PANFILO.ai: what it is, the problems it takes on, and how usage is counted.
 * Loads only the delivery-language pack so weak networks never download all five.
 */
export function PanfiloGuidePage() {
  const { language, t } = useLanguage();
  const { session } = useAuth();
  const lang = deliveryLanguage(language) as GuideLang;
  const [guide, setGuide] = useState<PanfiloGuide | null>(null);
  const start = session ? '/my-journey' : '/auth';
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search.trim().toLocaleLowerCase());
  const [themeFilter, setThemeFilter] = useState('all');
  const [scale, setScale] = useState(textScaleChosen);

  useEffect(() => subscribeVisionPreferences(() => setScale(textScaleChosen())), []);

  useEffect(() => {
    let cancelled = false;
    setGuide(null);
    void loadPanfiloGuide(lang).then((next) => {
      if (!cancelled) setGuide(next);
    });
    return () => {
      cancelled = true;
    };
  }, [lang]);

  const visible = useMemo(() => {
    if (!guide) return [];
    return guide.sections.filter((section) => {
      if (themeFilter !== 'all' && section.id !== themeFilter) return false;
      if (!query) return true;
      return sectionBlob(section).includes(query);
    });
  }, [guide, query, themeFilter]);

  const jumpTo = (id: string) => {
    if (id === 'all') return;
    setThemeFilter(id);
    requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  if (!guide) {
    return (
      <div className="ui-page min-h-screen bg-background text-foreground">
        <div className="ui-shell settings-shell screen-list pb-16">
          <PageHeader showOnMobile backTo="/" title="PANFILO.ai" titleAs="p" />
        </div>
      </div>
    );
  }

  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="ui-shell settings-shell screen-list pb-16">
        <PageHeader
          showOnMobile
          backTo="/"
          title={guide.title}
          titleAs="p"
          search={{
            open: searchOpen,
            value: search,
            onValueChange: setSearch,
            onOpenChange: (open) => {
              setSearchOpen(open);
              if (!open) setSearch('');
            },
            placeholder: guide.searchPlaceholder,
            label: guide.searchPlaceholder,
            closeLabel: t('close') || 'Close',
          }}
        />
        <FilterDialog title={t('filters')} triggerLabel={t('filters')}>
          <label className="grid gap-1.5">
            <span className="text-xs font-bold text-muted-foreground">{guide.filterThemes}</span>
            <select
              aria-label={guide.filterThemes}
              value={themeFilter}
              className={filterSelectClassName}
              onChange={(event) => {
                const next = event.target.value;
                setThemeFilter(next);
                if (next !== 'all') jumpTo(next);
              }}
            >
              <option value="all">{guide.filterAll}</option>
              {guide.sections.map((section, index) => (
                <option key={section.id} value={section.id}>
                  {String(index + 1).padStart(2, '0')} · {plainText(section.heading)}
                </option>
              ))}
            </select>
          </label>
        </FilterDialog>

        <div className="ui-list-page">
          <GuideZoom scale={scale} onScaleChange={setScale} label={t('a11yTextSize')} />

          <p className="guide-section__index">{guide.kicker}</p>
          <h1 className="guide-hero">
            <GuideInline source={guide.heroTitle} />
          </h1>
          <p className="guide-lede">
            <GuideInline source={guide.intro} />
          </p>
          <div className="guide-actions">
            <Link to={start} className="ui-pill ui-pill--primary ui-pill--keep-label">{guide.start}</Link>
            <Link to="/credits" className="ui-pill ui-pill--keep-label">{guide.credits}</Link>
          </div>

          {visible.length === 0 ? (
            <p className="guide-empty">{guide.emptySearch}</p>
          ) : (
            <div className="guide-list" style={{ marginTop: 12 }}>
              {visible.map((section) => {
                const index = guide.sections.findIndex((entry) => entry.id === section.id) + 1;
                return (
                  <section key={section.id} id={section.id} className="guide-section">
                    <span className="guide-section__index">
                      {guide.themeLabel} {String(index).padStart(2, '0')}
                    </span>
                    <h2 className="guide-section__title">
                      <GuideInline source={section.heading} />
                    </h2>
                    {section.quote ? (
                      <blockquote className="guide-quote">
                        <GuideInline source={section.quote} />
                      </blockquote>
                    ) : null}
                    <div className="guide-body">
                      {section.paragraphs.map((paragraph, paragraphIndex) => (
                        <p key={`${section.id}-p-${paragraphIndex}`}>
                          <GuideInline source={paragraph} />
                        </p>
                      ))}
                    </div>
                    {section.items && section.items.length > 0 ? (
                      <ul className="guide-points">
                        {section.items.map((item, itemIndex) => (
                          <li key={`${section.id}-i-${itemIndex}`}>
                            <GuideInline source={item} />
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
