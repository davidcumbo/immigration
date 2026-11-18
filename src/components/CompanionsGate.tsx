/**
 * When a member lacks enough companheiros for specialist registration or for creating
 * services: explain the threshold and offer copying / sharing the profile link.
 */
import { useState } from 'react';
import { Copy, Check, Share2 } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { siteOrigin } from '../lib/platform';
import { companionsStillNeeded, profileSharePath } from '../lib/specialistCompanions';

export function CompanionsGate({
  kind,
  companions,
  min,
  userId,
  className,
}: {
  kind: 'specialist' | 'services';
  companions: number | null | undefined;
  min: number;
  userId: string;
  className?: string;
}) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [copied, setCopied] = useState(false);
  const have = Number.isFinite(companions) ? Math.max(0, Math.floor(companions as number)) : 0;
  const need = companionsStillNeeded(have, min);
  const href = `${siteOrigin()}${profileSharePath(userId)}`;

  const title = kind === 'specialist'
    ? (t('specialistCompanionsGateTitle') || 'Precisas de mais companheiros')
    : (t('serviceCompanionsGateTitle') || 'Ainda não podes criar serviços');
  const body = (kind === 'specialist'
    ? (t('specialistCompanionsGateBody') || 'Para te tornares especialista precisas de pelo menos {min} companheiros. Tens {have}; faltam {need}. Partilha o teu perfil para chegares lá.')
    : (t('serviceCompanionsGateBody') || 'Para criares serviços na plataforma precisas de pelo menos {min} companheiros. Tens {have}; faltam {need}. Partilha o teu perfil para chegares lá.')
  ).replace('{min}', String(min)).replace('{have}', String(have)).replace('{need}', String(need));

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(href);
      setCopied(true);
      addToast(t('specialistCompanionsLinkCopied') || 'Link do perfil copiado.', 'success');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      addToast(t('specialistCompanionsCopyFailed') || 'Não foi possível copiar o link.', 'error');
    }
  };

  const share = async () => {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: t('shareProfile') || 'O meu perfil HIMMIH',
          url: href,
        });
        return;
      } catch {
        // Fall through to copy when the member cancels or share is unavailable mid-flight.
      }
    }
    await copy();
  };

  return (
    <div className={className ?? 'space-y-3'} data-testid="companions-gate" data-kind={kind}>
      <p className="text-sm font-bold text-foreground">{title}</p>
      <p className="text-xs font-semibold text-muted-foreground">{body}</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          onClick={() => void copy()}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-sm border border-accent bg-accent px-4 py-3 text-sm font-bold text-black hover:bg-accent-hover"
        >
          {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
          {t('specialistCompanionsCopyLink') || 'Copiar link do perfil'}
        </button>
        <button
          type="button"
          onClick={() => void share()}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-sm border border-border bg-surface px-4 py-3 text-sm font-bold text-foreground hover:bg-surface-2"
        >
          <Share2 size={16} aria-hidden />
          {t('specialistCompanionsShare') || 'Partilhar perfil'}
        </button>
      </div>
    </div>
  );
}
