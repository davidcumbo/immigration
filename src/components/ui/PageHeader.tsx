import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { cn } from '../../lib/utils';

interface PageHeaderProps {
  icon: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  backTo?: string;
  onBack?: () => void;
  right?: React.ReactNode;
  className?: string;
  showOnMobile?: boolean;
  suppressMobileRightContainer?: boolean;
}

export function PageHeader({ icon, title, subtitle, backTo, onBack, right, className, showOnMobile = false, suppressMobileRightContainer = false }: PageHeaderProps) {
  const backButtonClassName = 'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50';

  return (
    <>
      {/* `dark:border-transparent`: in dark mode the page background is pure black
          (see index.css), so this divider no longer separates two different
          surfaces — it just reads as a stray light line across solid black. Light
          mode keeps the line; it still separates the title from the paper canvas. */}
      <header className={cn(showOnMobile ? 'flex' : 'hidden md:flex', 'mb-8 flex-col items-start justify-between gap-5 border-b border-border dark:border-transparent pb-7 pt-10 md:flex-row md:items-center', className)}>
        <div className="flex min-w-0 flex-col gap-2.5">
          <div className="flex items-center gap-3.5">
            {backTo ? (
              <Link to={backTo} className={backButtonClassName}>
                <ArrowLeft size={20} />
              </Link>
            ) : (
              <button type="button" onClick={onBack} className={backButtonClassName}>
                <ArrowLeft size={20} />
              </button>
            )}
            {icon}
            <h1 className="m-0 text-2xl font-bold leading-tight tracking-tight text-foreground">
              {title}
            </h1>
          </div>
          {subtitle && (
            <p className="m-0 ml-[3.375rem] flex max-w-3xl flex-wrap items-center gap-x-3 gap-y-1 text-sm font-normal leading-6 text-muted-foreground">
              {subtitle}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {right}
          <div id="page-header-filter-actions" className="flex items-center" />
        </div>
      </header>
      {!showOnMobile && !suppressMobileRightContainer && (
        <div className={cn('md:hidden pt-4', right && 'mb-8')} aria-hidden={!right || undefined}>
          {right}
        </div>
      )}
    </>
  );
}
