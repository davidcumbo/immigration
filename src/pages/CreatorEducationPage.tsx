import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../components/ui/PageHeader';
import { FilterDialog, filterSelectClassName } from '../components/ui/PageFilters';
import { GuideInline } from '../components/guideReading/GuideInline';
import { GuideZoom, textScaleChosen } from '../components/guideReading/GuideZoom';
import {
  loadCreatorEducationGuide,
  type CreatorEducationGuide,
  type CreatorEducationLang,
  type CreatorEducationSection,
} from '../content/creatorEducation';
import { plainText } from '../content/legal/inline';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { deliveryLanguage } from '../lib/i18n/officialLanguageFallback';
import { removeSeoStatic } from '../lib/bootSplash';
import { applyHeadSeo } from '../lib/pageHead';
import { buildCreatorEducationHeadSeo } from '../lib/creatorEducationSeo';
import { subscribeVisionPreferences } from '../lib/visionPreferences';
import '../components/settings/settings.css';
import '../components/guideReading/guideReading.css';
import './screenLists.css';

function sectionBlob(section: CreatorEducationSection): string {
  return plainText([
    section.heading,
    section.quote ?? '',
    ...section.paragraphs,
    ...(section.items ?? []),
    ...(section.alerts ?? []),
  ].join('\n')).toLocaleLowerCase();
}

/**
 * Specialist / creator training from the hub “Formação de criador” tool.
 * Public + statically prerendered for Google (`creator-education.html`).
 * Loads only the delivery-language pack (ln→fr, umb→pt, …) so weak networks
 * never download every language at once.
 */
export function CreatorEducationPage() {
  const { language, t } = useLanguage();
  const { session } = useAuth();
  const lang = deliveryLanguage(language) as CreatorEducationLang;
  const [guide, setGuide] = useState<CreatorEducationGuide | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search.trim().toLocaleLowerCase());
  const [themeFilter, setThemeFilter] = useState('all');
  const [scale, setScale] = useState(textScaleChosen);

  useEffect(() => subscribeVisionPreferences(() => setScale(textScaleChosen())), []);

  useEffect(() => {
    let cancelled = false;
    setGuide(null);
    void loadCreatorEducationGuide(lang).then((next) => {
      if (!cancelled) setGuide(next);
    });
    return () => {
      cancelled = true;
    };
  }, [lang]);

  useEffect(() => {
    if (!guide) return;
    applyHeadSeo(buildCreatorEducationHeadSeo(lang, guide));
    const frame = requestAnimationFrame(() => requestAnimationFrame(removeSeoStatic));
    return () => {
      cancelAnimationFrame(frame);
      applyHeadSeo(null);
    };
  }, [lang, guide]);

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
          <PageHeader
            showOnMobile
            backTo={session ? '/dashboard?section=overview' : '/'}
            title={t('hubCreatorEducation')}
            titleAs="p"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="ui-shell settings-shell screen-list pb-16">
        <PageHeader
          showOnMobile
          backTo={session ? '/dashboard?section=overview' : '/'}
          title={t('hubCreatorEducation')}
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

          <h1 className="guide-hero">
            <GuideInline source={guide.heroTitle} />
          </h1>
          <p className="guide-lede">
            <GuideInline source={guide.intro} />
          </p>

          {visible.length === 0 ? (
            <p className="guide-empty">{guide.emptySearch}</p>
          ) : (
            <div className="guide-list">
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
                    {section.alerts && section.alerts.length > 0 ? (
                      <div className="guide-alerts" role="alert">
                        {section.alerts.map((alert, alertIndex) => (
                          <p key={`${section.id}-a-${alertIndex}`} className="guide-alert">
                            <GuideInline source={alert} />
                          </p>
                        ))}
                      </div>
                    ) : null}
                    {section.items && section.items.length > 0 ? (
                      <ul className="guide-points">
                        {section.items.map((item, itemIndex) => (
                          <li key={`${section.id}-i-${itemIndex}`}>
                            <GuideInline source={item} />
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    {section.id === 'panfilo' && (
                      <div className="guide-actions">
                        <Link to="/panfilo" className="ui-pill ui-pill--primary ui-pill--keep-label">
                          {plainText(guide.ctaPanfilo)}
                        </Link>
                        <Link to="/dashboard?section=panfilo" className="ui-pill ui-pill--keep-label">
                          {t('hubNavPanfilo')}
                        </Link>
                      </div>
                    )}
                    {section.id === 'services' && (
                      <div className="guide-actions">
                        <Link to="/dashboard?section=services" className="ui-pill ui-pill--primary ui-pill--keep-label">
                          {plainText(guide.ctaServices)}
                        </Link>
                        <Link to="/dashboard?section=availability" className="ui-pill ui-pill--keep-label">
                          {plainText(guide.ctaSchedule)}
                        </Link>
                      </div>
                    )}
                    {section.id === 'business' && (
                      <div className="guide-actions">
                        <Link to="/business-sso" className="ui-pill ui-pill--primary ui-pill--keep-label">
                          {plainText(guide.ctaBusiness)}
                        </Link>
                      </div>
                    )}
                    {section.id === 'ads' && (
                      <div className="guide-actions">
                        <Link to="/ads-sso" className="ui-pill ui-pill--primary ui-pill--keep-label">
                          {plainText(guide.ctaAds)}
                        </Link>
                      </div>
                    )}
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
