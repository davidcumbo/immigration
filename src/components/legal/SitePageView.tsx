/**
 * The body of /about, /terms, /privacy, /cookies and /accessibility, drawn from one content model
 * (src/content/legal).
 *
 * It runs in two places and must stay that way: in the browser as the page, and in Node at build
 * time (scripts/prerender-static-pages.ts renders it with react-dom/server into dist/<page>.html,
 * so a crawler that does not run JavaScript reads the whole article). So this file touches no
 * `window` or `document` while rendering, imports no CSS (src/components/legal/legal.css is loaded
 * by the route wrapper and inlined by the prerender) and takes everything it needs as props.
 *
 * Content strings are never HTML: the two inline marks are parsed into tokens (inline.ts) and become
 * elements here.
 */

import { Fragment, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Info, Mail, Printer, Link as LinkIcon, TriangleAlert } from 'lucide-react';
import { CONTACT_ADDRESSES, SITE_ORIGIN } from '../../content/legal/entity';
import { SITE_PATHS, getSitePage, relatedSlugs } from '../../content/legal';
import { parseInline } from '../../content/legal/inline';
import { readingMinutes } from '../../content/legal/text';
import { LEGAL_UI, fill, formatPageDate } from '../../content/legal/ui';
import type { LegalUi } from '../../content/legal/ui';
import type { Block, SitePage } from '../../content/legal/types';
import { safeContactHref, safeExternalHref, safeHttpsHref } from '../../lib/safeUrl';
import { mediaSrc } from '../../lib/platform';

export function Inline({ source }: { source: string }) {
  return (
    <>
      {parseInline(source).map((token, index) => {
        switch (token.kind) {
          case 'strong':
            return <strong key={index}>{token.text}</strong>;
          case 'link':
            return <Link key={index} to={token.to}>{token.label}</Link>;
          case 'mail':
            return <a key={index} href={safeContactHref(`mailto:${token.address}`)}>{token.label}</a>;
          default:
            return <Fragment key={index}>{token.text}</Fragment>;
        }
      })}
    </>
  );
}

function BlockView({ block, ui }: { block: Block; ui: LegalUi }) {
  switch (block.type) {
    case 'p':
      return <p><Inline source={block.text} /></p>;
    case 'h3':
      return <h3 className="lp-h3"><Inline source={block.text} /></h3>;
    case 'ul':
      return (
        <ul className="lp-list">
          {block.items.map((item, index) => <li key={index}><Inline source={item} /></li>)}
        </ul>
      );
    case 'ol':
      return (
        <ol className="lp-list">
          {block.items.map((item, index) => <li key={index}><Inline source={item} /></li>)}
        </ol>
      );
    case 'note': {
      const Icon = block.tone === 'warning' ? TriangleAlert : Info;
      return (
        <aside className={`lp-note lp-note--${block.tone}`} role="note">
          <Icon className="lp-note-icon" size={20} aria-hidden="true" />
          <div>
            {block.title ? <p className="lp-note-title">{block.title}</p> : null}
            <p><Inline source={block.text} /></p>
          </div>
        </aside>
      );
    }
    case 'table':
      return (
        // The roles restate what the elements already are: on a phone the stylesheet stacks each row
        // as a card with `display: block`, which would otherwise make some browsers drop the table
        // semantics. `data-label` is the column name the stacked cell prints above its text.
        <div className="lp-table-wrap" {...(block.caption ? { role: 'region', 'aria-label': block.caption, tabIndex: 0 } : {})}>
          <table className="lp-table" role="table">
            {block.caption ? <caption>{block.caption}</caption> : null}
            <thead role="rowgroup">
              <tr role="row">{block.head.map((cell, index) => <th key={index} scope="col" role="columnheader">{cell}</th>)}</tr>
            </thead>
            <tbody role="rowgroup">
              {block.rows.map((row, rowIndex) => (
                <tr key={rowIndex} role="row">
                  {row.map((cell, cellIndex) => (cellIndex === 0
                    ? <th key={cellIndex} scope="row" role="rowheader"><Inline source={cell} /></th>
                    : <td key={cellIndex} role="cell" data-label={block.head[cellIndex]}><Inline source={cell} /></td>))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'cards':
      return (
        <ul className="lp-cards" data-count={block.items.length}>
          {block.items.map((card, index) => (
            <li key={index} className="lp-card">
              <h3 className="lp-card-title">{card.title}</h3>
              <p><Inline source={card.text} /></p>
            </li>
          ))}
        </ul>
      );
    case 'steps':
      return (
        <ol className="lp-steps">
          {block.items.map((step, index) => (
            <li key={index}>
              <span className="lp-step-n" aria-hidden="true">{index + 1}</span>
              <div>
                <h3 className="lp-step-title">{step.title}</h3>
                <p><Inline source={step.text} /></p>
              </div>
            </li>
          ))}
        </ol>
      );
    case 'faq':
      return (
        <div className="lp-faq">
          {block.items.map((item, index) => (
            <div key={index} className="lp-faq-item">
              <h3 className="lp-faq-q">{item.q}</h3>
              <p><Inline source={item.a} /></p>
            </div>
          ))}
        </div>
      );
    case 'timeline':
      return (
        <ol className="lp-timeline">
          {block.items.map((milestone, index) => (
            <li key={index}>
              <span className="lp-tl-year">{milestone.year}</span>
              <h3 className="lp-tl-title">{milestone.title}</h3>
              <p><Inline source={milestone.text} /></p>
            </li>
          ))}
        </ol>
      );
    case 'person':
      return (
        <div className="lp-person">
          <img
            className="lp-person-img"
            src={mediaSrc(block.image.src)}
            alt={block.image.alt}
            width={block.image.width}
            height={block.image.height}
            loading="lazy"
            decoding="async"
          />
          <div className="lp-person-body">
            <p className="lp-person-role">{block.role}</p>
            <h3 className="lp-person-name">{block.name}</h3>
            <p><Inline source={block.text} /></p>
            {block.quote ? <blockquote className="lp-quote"><p>{block.quote}</p></blockquote> : null}
          </div>
        </div>
      );
    case 'contact': {
      const address = CONTACT_ADDRESSES[block.topic];
      return (
        <div className="lp-contact">
          <h3 className="lp-contact-title">{ui.contactTitle}</h3>
          <p>{ui.contactLine[block.topic]}</p>
          <a className="lp-btn" href={safeContactHref(`mailto:${address}`)}>
            <Mail size={16} aria-hidden="true" />
            <span>{ui.writeTo} <strong>{address}</strong></span>
          </a>
        </div>
      );
    }
    case 'sources':
      return (
        <ol className="lp-sources">
          {block.items.map((source, index) => (
            <li key={index}>
              {/* Outside addresses, so https only and nothing passed on: a source the check refuses is still named, unlinked. */}
              {safeHttpsHref(source.url)
                ? <a href={safeExternalHref(source.url)} target="_blank" rel="noopener noreferrer nofollow">{source.label}</a>
                : <span>{source.label}</span>}
              <span className="lp-source-meta">{source.publisher} · <time dateTime={source.date}>{source.date}</time></span>
            </li>
          ))}
        </ol>
      );
    default: {
      const unreachable: never = block;
      return unreachable;
    }
  }
}

/** Highlights, in the table of contents, the section being read. Browser only: it needs layout. */
function useActiveSection(ids: string[], enabled: boolean): string | null {
  const [active, setActive] = useState<string | null>(null);
  const key = ids.join('|');
  useEffect(() => {
    if (!enabled || typeof IntersectionObserver === 'undefined') return undefined;
    const sections = key.split('|').map((id) => document.getElementById(id)).filter((el): el is HTMLElement => el !== null);
    if (!sections.length) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: '-80px 0px -65% 0px', threshold: 0 },
    );
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [key, enabled]);
  return active;
}

function PageActions({ ui, shareUrl }: { ui: LegalUi; shareUrl: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const timer = window.setTimeout(() => setCopied(false), 2200);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
    } catch {
      /* clipboard blocked: the address bar still has the link */
    }
  };

  return (
    <div className="lp-actions">
      <button type="button" className="lp-btn lp-btn--ghost" onClick={() => window.print()}>
        <Printer size={16} aria-hidden="true" />
        <span>{ui.print}</span>
      </button>
      <button type="button" className="lp-btn lp-btn--ghost" onClick={copy}>
        <LinkIcon size={16} aria-hidden="true" />
        <span>{copied ? ui.linkCopied : ui.copyLink}</span>
      </button>
      <span className="lp-sr" role="status" aria-live="polite">{copied ? ui.linkCopied : ''}</span>
    </div>
  );
}

export interface SitePageViewProps {
  page: SitePage;
  /** The year in the copyright line. Passed in so the build-time render is deterministic. */
  year: number;
  /** Print / copy-link buttons (legal documents) and the highlighted table-of-contents entry: browser only. */
  interactive?: boolean;
  /**
   * Browser reading shell (search / section filter / zoom) — same organisation as formação.
   * Hides the sidebar TOC (the filter replaces it) and uses dense section chrome.
   */
  guideReading?: boolean;
  /** When set, only these section ids are drawn (search / theme filter). */
  visibleSectionIds?: string[] | null;
  /** Create-account and sign-in buttons under the About hero: for visitors who are signed out. */
  showSignUp?: boolean;
  /**
   * Filled only in the browser, after the admin saves a seller. The prerender has none, so the
   * static page keeps the generic clause until the next build.
   */
  seller?: { operator: string | null; law: string | null } | null;
}

export function SitePageView({
  page,
  year,
  interactive = false,
  guideReading = false,
  visibleSectionIds = null,
  showSignUp = false,
  seller = null,
}: SitePageViewProps) {
  const ui = LEGAL_UI[page.lang];
  const isAbout = page.layout === 'about';
  const minutes = readingMinutes(page);
  const ids = page.sections.map((section) => section.id);
  const showToc = !isAbout && !guideReading;
  const activeId = useActiveSection(ids, interactive && showToc);
  const related = relatedSlugs(page.slug).map((slug) => getSitePage(slug, page.lang));
  const visible = visibleSectionIds
    ? page.sections.filter((section) => visibleSectionIds.includes(section.id))
    : page.sections;

  return (
    <article
      className={`lp lp--${page.layout}${guideReading ? ' lp--guide' : ''}`}
      lang={page.lang}
      data-page={page.slug}
    >
      <div className="lp-wrap">
        <nav className="lp-crumbs" aria-label={ui.breadcrumbLabel}>
          <ol>
            <li><Link to="/">{ui.home}</Link></li>
            {isAbout ? null : <li><span>{ui.legal}</span></li>}
            <li><span aria-current="page">{page.nav}</span></li>
          </ol>
        </nav>

        <header className="lp-hero">
          <p className="lp-kicker">{page.kicker}</p>
          <h1 className="lp-title">{page.title}</h1>
          <p className="lp-intro"><Inline source={page.intro} /></p>
          <p className="lp-meta">
            <span>{ui.updated}: <time dateTime={page.updated}>{formatPageDate(page.updated, page.lang)}</time></span>
            <span aria-hidden="true">·</span>
            <span>{fill(ui.readingTime, { n: minutes })}</span>
          </p>
          {isAbout && showSignUp ? (
            <div className="lp-cta">
              <Link className="lp-btn" to="/auth">{ui.createAccount}</Link>
              <Link className="lp-btn lp-btn--ghost" to="/auth">{ui.signIn}</Link>
            </div>
          ) : null}
          {interactive && !isAbout ? <PageActions ui={ui} shareUrl={`${SITE_ORIGIN}${SITE_PATHS[page.slug]}`} /> : null}
        </header>

        {page.summary ? (
          <aside className="lp-summary" aria-labelledby="lp-summary-title">
            <h2 id="lp-summary-title" className="lp-summary-title">{page.summary.title}</h2>
            <ul>
              {page.summary.points.map((point, index) => <li key={index}><Inline source={point} /></li>)}
            </ul>
          </aside>
        ) : null}

        {guideReading && visible.length === 0 ? (
          <p className="guide-empty">{ui.emptySearch}</p>
        ) : null}

        <div className="lp-layout">
          {showToc ? (
            <nav className="lp-toc" aria-label={ui.tocLabel}>
              <p className="lp-toc-title">{ui.onThisPage}</p>
              <ol>
                {page.sections.map((section) => (
                  <li key={section.id}>
                    <a href={`#${section.id}`} aria-current={activeId === section.id ? 'location' : undefined}>{section.heading}</a>
                  </li>
                ))}
              </ol>
            </nav>
          ) : null}

          <div className="lp-body">
            {visible.map((section) => {
              const index = page.sections.findIndex((entry) => entry.id === section.id) + 1;
              return (
                <section key={section.id} id={section.id} className="lp-section" aria-labelledby={`${section.id}-heading`}>
                  {guideReading ? (
                    <span className="guide-section__index">
                      {ui.sectionLabel} {String(index).padStart(2, '0')}
                    </span>
                  ) : null}
                  <h2 id={`${section.id}-heading`} className="lp-h2">{section.heading}</h2>
                  {section.blocks.map((block, blockIndex) => (
                    <Fragment key={blockIndex}>
                      {seller?.law && section.id === 'governing-law' && blockIndex === 0 && block.type === 'p'
                        ? <p>{seller.law}</p>
                        : <BlockView block={block} ui={ui} />}
                      {seller?.operator && blockIndex === 0 && (section.id === 'service' || section.id === 'controller')
                        ? <p>{seller.operator}</p>
                        : null}
                    </Fragment>
                  ))}
                </section>
              );
            })}
          </div>
        </div>

        <footer className="lp-footer">
          <nav aria-label={ui.related}>
            <h2 className="lp-footer-title">{ui.related}</h2>
            <ul className="lp-related">
              {related.map((doc) => (
                <li key={doc.slug}>
                  <Link className="lp-related-card" to={SITE_PATHS[doc.slug]}>
                    <span className="lp-related-name">{doc.nav}</span>
                    <span className="lp-related-desc">{doc.navDescription}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <p className="lp-copy">{fill(ui.copyright, { year })}</p>
        </footer>
      </div>
    </article>
  );
}
