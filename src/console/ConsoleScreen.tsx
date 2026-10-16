import React from 'react';
import { LogOut } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { endConsoleSession } from './consoleSession';

/**
 * The frame of every staff-console screen before the dashboard: the same centred card as the
 * platform's two-step verification gate (components/auth/MfaChallengeGate.tsx), with a way out.
 */
export function ConsoleScreen({
  icon: Icon,
  title,
  description,
  children,
  card = true,
}: {
  icon: React.ElementType;
  title: string;
  description?: string;
  children?: React.ReactNode;
  /** false when the content brings its own card (TwoFactorSettings is one). */
  card?: boolean;
}) {
  const { t } = useLanguage();
  const header = (
    <>
      <div className="w-12 h-12 rounded-md bg-accent/10 border border-accent/20 flex items-center justify-center mx-auto">
        <Icon size={24} className="text-accent" />
      </div>
      <h1 className="text-base font-semibold text-foreground text-center mt-4">{title}</h1>
      {description && <p className="text-sm text-muted-foreground text-center mt-1 leading-relaxed">{description}</p>}
    </>
  );
  return (
    <main className="min-h-screen bg-background text-foreground flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        {card ? (
          <div className="bg-surface border border-border rounded-lg p-8">
            {header}
            {children}
          </div>
        ) : (
          <>
            <div className="mb-6">{header}</div>
            {children}
          </>
        )}
        <button
          type="button"
          onClick={() => void endConsoleSession()}
          className="mt-6 w-full flex items-center justify-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-all"
        >
          <LogOut size={14} />
          {t('consoleSignOut') || 'Terminar sessão'}
        </button>
      </div>
    </main>
  );
}
