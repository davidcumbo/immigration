import React, { useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Download, MoreHorizontal, Plus, Share, ShieldCheck, WifiOff, X, Zap } from 'lucide-react';
import { useInstallPrompt } from '../lib/InstallPromptContext';
import { useLanguage } from '../lib/LanguageContext';
import himmihIcon from '../assets/images/himmih-icon.png';

/**
 * The install recommendation bottom sheet. Mounted once, unconditionally, at
 * the top level (App.tsx) — reads its own visibility from
 * InstallPromptContext rather than being conditionally rendered by its
 * caller, so it can own its own enter/exit animation regardless of where
 * it's mounted from.
 *
 * Behavior (a direct product decision, see InstallPromptContext.tsx's own
 * header comment): shows on every fresh mobile browser session that isn't
 * already standalone, stops permanently once installed.
 */
export function InstallPromptSheet() {
  const { visible, isIOS, canPromptNatively, promptInstall, dismiss } = useInstallPrompt();
  const { t } = useLanguage();
  const stepsRef = useRef<HTMLDivElement>(null);

  const handlePrimaryAction = () => {
    if (!isIOS && canPromptNatively) {
      void promptInstall();
      return;
    }
    // iOS has no programmatic install trigger at all, and Android without a
    // captured beforeinstallprompt has nothing to call either — either way,
    // the only thing this button can usefully do is bring the manual
    // instructions into view.
    stepsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <AnimatePresence>
      {visible && (
        <div
          className="fixed inset-0 z-[200] flex items-end justify-center sm:items-center sm:p-4"
          onClick={(event) => event.stopPropagation()}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={dismiss}
            className="absolute inset-0 bg-black/80 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, y: 32 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 32 }}
            role="dialog"
            aria-modal="true"
            aria-label={t('installSheetTitle')}
            className="relative flex max-h-[88dvh] w-full flex-col overflow-y-auto rounded-t-sm border border-b-0 border-border bg-surface pb-[max(1rem,env(safe-area-inset-bottom))] sm:max-w-sm sm:rounded-sm sm:border-b"
          >
            <button
              type="button"
              onClick={dismiss}
              aria-label={t('installSheetClose')}
              className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-sm border border-border bg-surface text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <X size={16} />
            </button>

            <div className="flex flex-col items-center px-5 pb-5 pt-8 text-center">
              <img src={himmihIcon} alt="" className="mb-4 h-12 w-auto object-contain" />
              <h2 className="text-base font-semibold text-foreground">{t('installSheetTitle')}</h2>
              <p className="mt-2 max-w-xs text-sm font-semibold leading-relaxed text-muted-foreground">
                {t('installSheetDescription')}
              </p>

              <div className="mt-5 grid w-full grid-cols-3 gap-2">
                <FeatureBadge icon={<Zap size={16} />} label={t('installSheetFeatureFast')} />
                <FeatureBadge icon={<WifiOff size={16} />} label={t('installSheetFeatureOffline')} />
                <FeatureBadge icon={<ShieldCheck size={16} />} label={t('installSheetFeatureSecure')} />
              </div>

              <button
                type="button"
                onClick={handlePrimaryAction}
                className="mt-5 flex w-full items-center justify-center gap-2 rounded-sm border border-accent bg-accent px-4 py-3 text-xs font-semibold text-accent-foreground transition-all hover:opacity-90 active:scale-95"
              >
                <Download size={16} />
                {t('installSheetInstallButton')}
              </button>

              {isIOS && (
                <div ref={stepsRef} className="mt-6 w-full scroll-mt-6 text-left">
                  <p className="mb-3 text-center text-xs font-bold uppercase tracking-wide text-muted-foreground">
                    {t('installSheetIOSHeading')}
                  </p>
                  <ol className="space-y-2">
                    <IOSStep index={1} icon={<MoreHorizontal size={16} />} text={t('installSheetIOSStep1')} />
                    <IOSStep index={2} icon={<Share size={16} />} text={t('installSheetIOSStep2')} />
                    <IOSStep index={3} icon={<MoreHorizontal size={16} />} text={t('installSheetIOSStep3')} />
                    <IOSStep index={4} icon={<Plus size={16} />} text={t('installSheetIOSStep4')} />
                  </ol>
                </div>
              )}

              {!isIOS && !canPromptNatively && (
                <p className="mt-4 text-xs font-semibold text-muted-foreground">
                  {t('installSheetAndroidFallback')}
                </p>
              )}

              <button
                type="button"
                onClick={dismiss}
                className="mb-1 mt-5 text-sm font-semibold text-muted-foreground hover:text-foreground"
              >
                {t('installSheetDismiss')}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

function FeatureBadge({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="flex flex-col items-center gap-1.5 rounded-sm border border-border bg-surface-2 px-2 py-3 text-accent">
      {icon}
      <span className="text-center text-xs font-semibold text-foreground">{label}</span>
    </div>
  );
}

function IOSStep({ index, icon, text }: { index: number; icon: React.ReactNode; text: string }) {
  return (
    <li className="flex items-center gap-3 rounded-sm border border-border bg-surface-2 p-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/10 text-xs font-bold text-accent">
        {index}
      </span>
      <span className="shrink-0 text-accent">{icon}</span>
      <span className="text-sm font-semibold text-foreground">{text}</span>
    </li>
  );
}
