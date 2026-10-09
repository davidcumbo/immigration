import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { cn } from '../../lib/utils';
import './surface.css';

interface PageHeaderProps {
  /** Accepted so the 32 existing call sites keep compiling; the bar does not draw it. */
  icon?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  backTo?: string;
  onBack?: () => void;
  left?: React.ReactNode;
  right?: React.ReactNode;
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
export function PageHeader({ title, subtitle, backTo, onBack, left, right, className, showOnMobile = true, suppressMobileRightContainer = false }: PageHeaderProps) {
  const control = 'ui-control';

  return (
    <>
      <header className={cn('ui-bar', !showOnMobile && 'ui-bar--desktop', className)}>
        <div className="ui-bar-side">
          {backTo ? (
            <Link to={backTo} className={control} aria-label="Back">
              <ArrowLeft size={20} />
            </Link>
          ) : (
            <button type="button" onClick={onBack} className={control} aria-label="Back">
              <ArrowLeft size={20} />
            </button>
          )}
          {left}
        </div>
        <h1>{title}</h1>
        <div className="ui-bar-side">
          {right}
          <div id="page-header-filter-actions" className="flex items-center" />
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
