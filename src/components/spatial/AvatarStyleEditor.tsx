import React, { useState } from 'react';
import { Loader2, Palette, X } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { updateOwnAvatarStyle } from '../../lib/pinMapAvatarsClient';
import {
  PIN_AVATAR_COLORS,
  PIN_AVATAR_ICONS,
  type PinAvatarIcon,
} from '../../types/pinMapAvatar';
import { cn } from '../../lib/utils';

interface Props {
  color: string;
  icon: PinAvatarIcon;
  onClose: () => void;
  onSaved: (next: { color: string; icon: PinAvatarIcon }) => void;
}

export function AvatarStyleEditor({ color, icon, onClose, onSaved }: Props) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [nextColor, setNextColor] = useState(color);
  const [nextIcon, setNextIcon] = useState<PinAvatarIcon>(icon);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await updateOwnAvatarStyle({ color: nextColor, icon: nextIcon });
      onSaved({ color: nextColor, icon: nextIcon });
      onClose();
    } catch (err: unknown) {
      addToast(err instanceof Error ? err.message : t('somethingWentWrong'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/55 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label={t('pinsAvatarStyle')}>
      <div className="w-full max-w-sm rounded-sm border border-border bg-surface p-4 text-foreground shadow-lg">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Palette size={18} className="text-accent" />
            <h2 className="text-sm font-bold">{t('pinsAvatarStyle')}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label={t('close')} className="rounded-sm p-1 text-muted-foreground hover:text-foreground">
            <X size={18} />
          </button>
        </div>
        <p className="mb-3 text-xs font-semibold text-muted-foreground">{t('pinsAvatarStyleDesc')}</p>

        <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{t('pinsAvatarColor')}</p>
        <div className="mb-4 flex flex-wrap gap-2">
          {PIN_AVATAR_COLORS.map((swatch) => (
            <button
              key={swatch}
              type="button"
              aria-label={swatch}
              aria-pressed={nextColor === swatch}
              onClick={() => setNextColor(swatch)}
              className={cn(
                'h-8 w-8 rounded-full border-2',
                nextColor === swatch ? 'border-accent' : 'border-border',
              )}
              style={{ backgroundColor: swatch }}
            />
          ))}
        </div>

        <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{t('pinsAvatarIcon')}</p>
        <div className="mb-4 flex flex-wrap gap-2">
          {PIN_AVATAR_ICONS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={nextIcon === value}
              onClick={() => setNextIcon(value)}
              className={cn(
                'rounded-sm border px-3 py-1.5 text-xs font-bold',
                nextIcon === value ? 'border-accent bg-accent text-black' : 'border-border bg-background text-foreground',
              )}
            >
              {value}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void save()}
          disabled={busy}
          className="flex w-full items-center justify-center gap-2 rounded-sm bg-accent px-3 py-2.5 text-sm font-black text-black disabled:opacity-60"
        >
          {busy ? <Loader2 size={16} className="animate-spin" /> : null}
          {t('save')}
        </button>
      </div>
    </div>
  );
}
