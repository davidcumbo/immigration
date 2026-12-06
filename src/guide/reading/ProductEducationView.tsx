import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { GuideInline } from './GuideInline';
import { GuideZoom, textScaleChosen, type TextScale } from './GuideZoom';
import { guidePlainText } from './inline';
import type { ProductEducationGuide, ProductEducationSection } from './types';
import { subscribeVisionPreferences } from '../../lib/visionPreferences';
import './guideReading.css';

function sectionBlob(section: ProductEducationSection): string {
  return guidePlainText([
    section.heading,
    section.quote ?? '',
    ...section.paragraphs,
    ...(section.examples ?? []),
    ...(section.tables ?? []).flatMap((table) => [
      table.caption,
      ...table.head,
      ...table.rows.flat(),
    ]),
    ...(section.items ?? []),
    ...(section.alerts ?? []),
  ].join('\n')).toLocaleLowerCase();
}

type Props = {
  guide: ProductEducationGuide;
  /** Optional filter control className from the host product. */
  selectClassName?: string;
  /** Optional back link under the hero. */
  backTo?: string;
  backLabel?: string;
  /** Extra actions rendered under a section by id. */
  sectionActions?: Record<string, React.ReactNode>;
};

/**
 * Dense reading shell shared by HIMMIH Business and HIMMIH Ads formação —
 * search, section filter, Visão zoom, numbered themes, examples.
 */
export function ProductEducationView({
  guide,
  selectClassName = 'guide-edu-select',
  backTo,
  backLabel,
  sectionActions,
}: Props) {
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search.trim().toLocaleLowerCase());
  const [themeFilter, setThemeFilter] = useState('all');
  const [scale, setScale] = useState<TextScale>(textScaleChosen);

  useEffect(() => subscribeVisionPreferences(() => setScale(textScaleChosen())), []);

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
    <div className="guide-edu">
      <div className="guide-edu-toolbar">
        <label className="guide-edu-search">
          <span className="guide-edu-search__label">{guide.searchPlaceholder}</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={guide.searchPlaceholder}
            aria-label={guide.searchPlaceholder}
            className="guide-edu-search__input"
          />
        </label>
        <label className="guide-edu-filter">
          <span className="guide-edu-search__label">{guide.filterThemes}</span>
          <select
            aria-label={guide.filterThemes}
            value={themeFilter}
            className={selectClassName}
            onChange={(event) => {
              const next = event.target.value;
              setThemeFilter(next);
              if (next !== 'all') jumpTo(next);
            }}
          >
            <option value="all">{guide.filterAll}</option>
            {guide.sections.map((section, index) => (
              <option key={section.id} value={section.id}>
                {String(index + 1).padStart(2, '0')} · {guidePlainText(section.heading)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <GuideZoom scale={scale} onScaleChange={setScale} label={guide.a11yTextSize} />

      <h1 className="guide-hero">
        <GuideInline source={guide.heroTitle} />
      </h1>
      <p className="guide-lede">
        <GuideInline source={guide.intro} />
      </p>
      {backTo && backLabel ? (
        <div className="guide-actions">
          <Link to={backTo} className="guide-edu-link">{backLabel}</Link>
        </div>
      ) : null}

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
                {section.examples && section.examples.length > 0 ? (
                  <div className="guide-examples">
                    <p className="guide-examples__label">{guide.examplesLabel}</p>
                    {section.examples.map((example, exampleIndex) => (
                      <p key={`${section.id}-e-${exampleIndex}`} className="guide-example">
                        <GuideInline source={example} />
                      </p>
                    ))}
                  </div>
                ) : null}
                {section.tables && section.tables.length > 0
                  ? section.tables.map((table, tableIndex) => (
                      <div
                        key={`${section.id}-t-${tableIndex}`}
                        className="guide-table-wrap"
                        role="region"
                        aria-label={guidePlainText(table.caption)}
                        tabIndex={0}
                      >
                        <table className="guide-table" role="table">
                          <caption>
                            <GuideInline source={table.caption} />
                          </caption>
                          <thead role="rowgroup">
                            <tr role="row">
                              {table.head.map((cell, cellIndex) => (
                                <th key={cellIndex} scope="col" role="columnheader">
                                  <GuideInline source={cell} />
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody role="rowgroup">
                            {table.rows.map((row, rowIndex) => (
                              <tr key={rowIndex} role="row">
                                {row.map((cell, cellIndex) =>
                                  cellIndex === 0 ? (
                                    <th key={cellIndex} scope="row" role="rowheader">
                                      <GuideInline source={cell} />
                                    </th>
                                  ) : (
                                    <td
                                      key={cellIndex}
                                      role="cell"
                                      data-label={guidePlainText(table.head[cellIndex] ?? '')}
                                    >
                                      <GuideInline source={cell} />
                                    </td>
                                  ),
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ))
                  : null}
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
                {sectionActions?.[section.id] ?? null}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
