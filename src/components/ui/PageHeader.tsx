import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Search, X } from 'lucide-react';
import { hasAppHistory } from '../../hooks/useGoBack';
import { cn } from '../../lib/utils';
import { SearchField } from './PageFilters';
import './surface.css';

/** Header lupa that expands into a filled field — same pattern as the group-topic chat bar. */
export type PageHeaderSearch = {
  open: boolean;
  value: string;
  onValueChange: (value: string) => void;
  onOpenChange: (open: boolean) => void;
  placeholder: string;
  /** Accessible name for the closed lupa and the open field. */
  label: string;
  closeLabel?: string;
  /**
   * When the open field has text, the right control is Search (not Close). Optional: run this
   * on tap (e.g. focus results). Without it, Search dismisses the keyboard.
   */
  onSubmit?: () => void;
  submitLabel?: string;
};

interface PageHeaderProps {
  /** Accepted so the 32 existing call sites keep compiling; the bar does not draw it. */
  icon?: React.ReactNode;
  title: React.ReactNode;
  /**
   * The bar's title is the page's H1 by default. A page that carries its own H1 in the body (the
   * institutional pages: /about, /terms, ...) passes 'p' so the document keeps a single H1.
   */
  titleAs?: 'h1' | 'p';
  subtitle?: React.ReactNode;
  backTo?: string;
  onBack?: () => void;
  left?: React.ReactNode;
  right?: React.ReactNode;
  /** When set, a Search control sits on the right; open replaces the title with a filled field. */
  search?: PageHeaderSearch;
  className?: string;
  showOnMobile?: boolean;
  suppressMobileRightContainer?: boolean;
}

/**
 * Every page's header, in the surface language: a round back control, the title
 * between the two sides, the subtitle under it. /profile/edit is the reference
 * screen — this is the same bar it uses, so a page gets that header for free.
 *
 * `icon` is still accepted (32 pages pass one) but is no longer rendered: a third
 * mark next to the title is what made the old header read as a different screen
 * from the editor. `left` puts a page's own control beside Back (HIMMIH BUY's shop).
 */
/**
 * `showOnMobile` defaults to true: the reference screen draws its bar at every width,
 * and a page that hid it fell back to the Navbar's own back+title strip on a phone —
 * which is a different header, so the page stopped matching the editor exactly there.
 * The strip hides itself when this bar is present (see surface.css).
 */
export function PageHeader({
  title,
  titleAs = 'h1',
  subtitle,
  backTo,
  onBack,
  left,
  right,
  search,
  className,
  showOnMobile = true,
  suppressMobileRightContainer = false,
}: PageHeaderProps) {
  const control = 'ui-control';
  const navigate = useNavigate();

  // `backTo` is where Back goes only when the page is where the tab began; otherwise Back returns to
  // the page the member came from (useGoBack). The link keeps its address for a new tab or a long press.
  const stepBack = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!hasAppHistory()) return;
    event.preventDefault();
    navigate(-1);
  };

  const closeSearch = () => {
    if (!search) return;
    search.onOpenChange(false);
    search.onValueChange('');
  };

  const searchHasQuery = Boolean(search?.open && search.value.trim());
  const runOpenSearch = () => {
    if (!search) return;
    if (search.onSubmit) {
      search.onSubmit();
      return;
    }
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
  };

  return (
    <>
      <header className={cn('ui-bar', search?.open && 'ui-bar--search-open', !showOnMobile && 'ui-bar--desktop', className)}>
        <div className={cn('ui-bar-side', search?.open && 'ui-bar-side--fit')}>
          {backTo ? (
            <Link to={backTo} replace onClick={stepBack} className={control} aria-label="Back">
              <ArrowLeft size={20} />
            </Link>
          ) : (
            <button type="button" onClick={onBack} className={control} aria-label="Back">
              <ArrowLeft size={20} />
            </button>
          )}
          {/* Open lupa: only Back on the left — hide sell/home/extra chrome (owner, 2026-12-06). */}
          {!search?.open && left}
        </div>
        {search?.open ? (
          <div className="ui-bar-search relative flex min-w-0 flex-1 items-center">
            <SearchField
              variant="filled"
              value={search.value}
              onValueChange={search.onValueChange}
              placeholder={search.placeholder}
              aria-label={search.label}
              autoFocus
              inlineActions={false}
              wrapperClassName="w-full min-w-0 flex-1"
            />
          </div>
        ) : titleAs === 'p' ? (
          <p className="ui-bar-title">{title}</p>
        ) : (
          <h1>{title}</h1>
        )}
        <div className={cn('ui-bar-side', search?.open && 'ui-bar-side--fit')}>
          {search?.open ? (
            searchHasQuery ? (
              <button
                type="button"
                onClick={runOpenSearch}
                className={control}
                aria-label={search.submitLabel || search.label}
                title={search.submitLabel || search.label}
              >
                <Search size={18} />
              </button>
            ) : (
              <button
                type="button"
                onClick={closeSearch}
                className={control}
                aria-label={search.closeLabel || 'Close'}
                title={search.closeLabel || 'Close'}
              >
                <X size={18} />
              </button>
            )
          ) : (
            <>
              {right}
              {search ? (
                <button
                  type="button"
                  onClick={() => search.onOpenChange(true)}
                  className={control}
                  aria-label={search.label}
                  title={search.label}
                  data-guide="directory-search"
                >
                  <Search size={18} />
                </button>
              ) : null}
              <div id="page-header-filter-actions" className="flex items-center" />
            </>
          )}
        </div>
      </header>
      {subtitle && (
        <p className={cn(showOnMobile ? 'block' : 'hidden md:block', 'ui-subtitle')}>{subtitle}</p>
      )}
      {!showOnMobile && !suppressMobileRightContainer && (
        <div className={cn('md:hidden pt-4', right && 'mb-8')} aria-hidden={!right || undefined}>
          {right}
        </div>
      )}
    </>
  );
}
