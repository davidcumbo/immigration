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
}

export function PageHeader({ icon, title, subtitle, backTo, onBack, right, className, showOnMobile = false }: PageHeaderProps) {
  const backButtonClassName = 'w-8 h-8 shrink-0 flex items-center justify-center rounded-sm hover:bg-foreground/5 transition-colors text-slate-400 hover:text-foreground';

  return (
    <div className={cn('flex items-center justify-between mb-8 border-b border-border pb-8', className)}>
      <div className={cn(showOnMobile ? 'flex' : 'hidden md:flex', 'min-w-0 flex-col gap-2')}>
        <div className="flex items-center gap-3">
          {backTo ? (
            <Link to={backTo} className={backButtonClassName}>
              <ArrowLeft size={24} />
            </Link>
          ) : (
            <button type="button" onClick={onBack} className={backButtonClassName}>
              <ArrowLeft size={24} />
            </button>
          )}
          {icon}
          <h1 className="text-base font-semibold text-foreground translate-y-[8px]">
            {title}
          </h1>
        </div>
        {subtitle && (
          <p className="text-muted-foreground text-sm font-semibold flex flex-wrap items-center gap-x-3 gap-y-1 ml-11">
            {subtitle}
          </p>
        )}
      </div>
      {right}
    </div>
  );
}
