import { Fragment, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../components/ui/PageHeader';
import { FilterDialog, filterSelectClassName } from '../components/ui/PageFilters';
import {
  CREATOR_EDUCATION,
  type CreatorEducationLang,
  type CreatorEducationSection,
} from '../content/creatorEducation';
import { parseInline, plainText } from '../content/legal/inline';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { removeSeoStatic } from '../lib/bootSplash';
import { applyHeadSeo } from '../lib/pageHead';
import { buildCreatorEducationHeadSeo } from '../lib/creatorEducationSeo';
import {
  TEXT_SCALES,
  setTextScale,
  subscribeVisionPreferences,
  textScaleChosen,
} from '../lib/visionPreferences';
import '../components/settings/settings.css';
import './screenLists.css';
import './creatorEducation.css';

const LANGS = new Set<string>(['pt', 'en', 'fr', 'es', 'sw']);
const percent = (scale: number) => `${Math.round(scale * 100)}%`;

/** Safe **bold** (and refused links) via the platform inline parser — never HTML. */
function EduInline({ source }: { source: string }) {
  return (
    <>
      {parseInline(source).map((token, index) => {
        if (token.kind === 'strong') {
          return <strong key={index} className="creator-edu-strong">{token.text}</strong>;
        }
        if (token.kind === 'link') {
          return <Link key={index} to={token.to}>{token.label}</Link>;
        }
        if (token.kind === 'mail') {
          return <Fragment key={index}>{token.label}</Fragment>;
        }
        return <Fragment key={index}>{token.text}</Fragment>;
      })}
    </>
  );
}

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
 */
export function CreatorEducationPage() {
  const { language, t } = useLanguage();
  const { session } = useAuth();
  const lang = LANGS.has(language) ? (language as CreatorEducationLang) : 'pt';
  const guide = CREATOR_EDUCATION[lang];
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search.trim().toLocaleLowerCase());
  const [themeFilter, setThemeFilter] = useState('all');
  const [scale, setScale] = useState(textScaleChosen);

  useEffect(() => subscribeVisionPreferences(() => setScale(textScaleChosen())), []);

  useEffect(() => {
    applyHeadSeo(buildCreatorEducationHeadSeo(lang));
    const frame = requestAnimationFrame(() => requestAnimationFrame(removeSeoStatic));
    return () => {
      cancelAnimationFrame(frame);
      applyHeadSeo(null);
    };
  }, [lang]);

  const step = Math.max(0, TEXT_SCALES.indexOf(scale));
  const fill = `${(step / (TEXT_SCALES.length - 1)) * 100}%`;

  const visible = useMemo(() => {
    return guide.sections.filter((section) => {
      if (themeFilter !== 'all' && section.id !== themeFilter) return false;
      if (!query) return true;
      return sectionBlob(section).includes(query);
    });
  }, [guide.sections, query, themeFilter]);

  const jumpTo = (id: string) => {
    if (id === 'all') return;
    setThemeFilter(id);
    requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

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
          <div className="creator-edu-zoom" role="group" aria-label={t('a11yTextSize')}>
            <span className="vision-size-a vision-size-a--small" aria-hidden="true">A</span>
            <div className="vision-size-track">
              <div className="vision-size-slider">
                <input
                  type="range"
                  className="vision-size-range"
                  min={0}
                  max={TEXT_SCALES.length - 1}
                  step={1}
                  value={step}
                  aria-label={t('a11yTextSize')}
                  aria-valuetext={percent(scale)}
                  style={{ ['--vision-fill' as string]: fill }}
                  onChange={(event) => {
                    const next = TEXT_SCALES[Number(event.target.value)] ?? 1;
                    setTextScale(next);
                    setScale(next);
                  }}
                />
              </div>
            </div>
            <span className="vision-size-a vision-size-a--large" aria-hidden="true">A</span>
            <span className="vision-size-value" aria-hidden="true">{percent(scale)}</span>
          </div>

          <h1 className="creator-edu-hero">
            <EduInline source={guide.heroTitle} />
          </h1>
          <p className="creator-edu-lede">
            <EduInline source={guide.intro} />
          </p>

          {visible.length === 0 ? (
            <p className="creator-edu-empty">{guide.emptySearch}</p>
          ) : (
            <div className="creator-edu-list">
              {visible.map((section) => {
                const index = guide.sections.findIndex((entry) => entry.id === section.id) + 1;
                return (
                  <section key={section.id} id={section.id} className="creator-edu-section">
                    <span className="creator-edu-section__index">
                      {guide.themeLabel} {String(index).padStart(2, '0')}
                    </span>
                    <h2 className="creator-edu-section__title">
                      <EduInline source={section.heading} />
                    </h2>
                    {section.quote ? (
                      <blockquote className="creator-edu-quote">
                        <EduInline source={section.quote} />
                      </blockquote>
                    ) : null}
                    <div className="creator-edu-body">
                      {section.paragraphs.map((paragraph, paragraphIndex) => (
                        <p key={`${section.id}-p-${paragraphIndex}`}>
                          <EduInline source={paragraph} />
                        </p>
                      ))}
                    </div>
                    {section.alerts && section.alerts.length > 0 ? (
                      <div className="creator-edu-alerts" role="alert">
                        {section.alerts.map((alert, alertIndex) => (
                          <p key={`${section.id}-a-${alertIndex}`} className="creator-edu-alert">
                            <EduInline source={alert} />
                          </p>
                        ))}
                      </div>
                    ) : null}
                    {section.items && section.items.length > 0 ? (
                      <ul className="creator-edu-points">
                        {section.items.map((item, itemIndex) => (
                          <li key={`${section.id}-i-${itemIndex}`}>
                            <EduInline source={item} />
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    {section.id === 'panfilo' && (
                      <div className="creator-edu-actions">
                        <Link to="/panfilo" className="ui-pill ui-pill--primary ui-pill--keep-label">
                          {guide.ctaPanfilo}
                        </Link>
                        <Link to="/dashboard?section=panfilo" className="ui-pill ui-pill--keep-label">
                          {t('hubNavPanfilo')}
                        </Link>
                      </div>
                    )}
                    {section.id === 'services' && (
                      <div className="creator-edu-actions">
                        <Link to="/dashboard?section=services" className="ui-pill ui-pill--primary ui-pill--keep-label">
                          {guide.ctaServices}
                        </Link>
                        <Link to="/dashboard?section=availability" className="ui-pill ui-pill--keep-label">
                          {guide.ctaSchedule}
                        </Link>
                      </div>
                    )}
                    {section.id === 'business' && (
                      <div className="creator-edu-actions">
                        <Link to="/business-sso" className="ui-pill ui-pill--primary ui-pill--keep-label">
                          {guide.ctaBusiness}
                        </Link>
                      </div>
                    )}
                    {section.id === 'ads' && (
                      <div className="creator-edu-actions">
                        <Link to="/ads-sso" className="ui-pill ui-pill--primary ui-pill--keep-label">
                          {guide.ctaAds}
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
