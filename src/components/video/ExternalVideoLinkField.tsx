import { useId, useState } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';
import { parseExternalVideoLink } from '../../lib/externalVideo';
import { ExternalVideoPlayer } from './ExternalVideoPlayer';

interface ExternalVideoLinkFieldProps {
  value: string;
  onChange: (value: string) => void;
  /** Say what is wrong now — after a publish attempt — even if the field was never left. */
  showError: boolean;
  disabled?: boolean;
  /** The host form's own input look, so the field sits in it like its other inputs. */
  inputClassName: string;
  /** What the preview's play button announces. */
  previewTitle?: string;
}

/**
 * The link of an external video post, recognised as it is pasted.
 *
 * A link in any of the video host's forms (watch, short link, Shorts, live, the mobile site) is
 * reduced to the video's id (lib/externalVideo) and the video's own still appears under the field,
 * so the author sees which video they are about to publish — and can tap it to play it —
 * before anything is sent. The still is the whole preview's weight: the player is only
 * created on a tap. Anything else is said in red under the field once the author has
 * finished with it (left it, pasted, or pressed publish), never while they are still typing.
 */
export function ExternalVideoLinkField({
  value, onChange, showError, disabled, inputClassName, previewTitle,
}: ExternalVideoLinkFieldProps) {
  const { t } = useLanguage();
  const id = useId();
  const helpId = `${id}-help`;
  const [settled, setSettled] = useState(false);

  const videoId = parseExternalVideoLink(value);
  const filled = value.trim().length > 0;
  const error = videoId || !(showError || (settled && filled))
    ? null
    : filled
      ? t('videoLinkInvalid') || 'Este link não é de um vídeo do YouTube.'
      : t('videoLinkRequired') || 'Cole o link do vídeo do YouTube.';

  return (
    <div>
      <label htmlFor={id} className="ui-field-label mb-1.5 flex items-center gap-1">
        {t('videoLinkLabel') || 'Link do vídeo do YouTube'}
        <span className="text-danger" aria-hidden="true">*</span>
      </label>
      <div className="relative">
        <input
          id={id}
          type="url"
          inputMode="url"
          value={value}
          onChange={(event) => {
            onChange(event.target.value.slice(0, 2048));
            if (!event.target.value.trim()) setSettled(false);
          }}
          onBlur={() => setSettled(true)}
          onPaste={() => setSettled(true)}
          disabled={disabled}
          required
          aria-required="true"
          aria-invalid={Boolean(error)}
          aria-describedby={helpId}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="next"
          placeholder={t('videoLinkFieldPlaceholder') || 'https://youtu.be/…'}
          className={cn(inputClassName, filled && !disabled && 'pr-10', error && 'border border-error')}
        />
        {filled && !disabled && (
          <button
            type="button"
            onClick={() => { onChange(''); setSettled(false); }}
            aria-label={t('videoLinkClear') || 'Apagar o link'}
            className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center !rounded-full !p-0 text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
          >
            <X size={15} />
          </button>
        )}
      </div>
      <p
        id={helpId}
        className={cn(
          'mt-1.5 flex items-start gap-1.5 text-xs font-semibold',
          error ? 'text-error' : videoId ? 'text-accent' : 'text-muted-foreground',
        )}
      >
        {error
          ? <AlertCircle size={13} className="mt-px shrink-0" aria-hidden="true" />
          : videoId && <CheckCircle2 size={13} className="mt-px shrink-0" aria-hidden="true" />}
        <span>
          {error
            || (videoId
              ? t('videoLinkRecognised') || 'Vídeo reconhecido. Toque na imagem para confirmar que é o vídeo certo.'
              : t('videoLinkHint') || 'Cole o link de um vídeo do YouTube (youtube.com ou youtu.be).')}
        </span>
      </p>
      {videoId && (
        <div className="mt-3 max-w-md" data-testid="external-video-link-preview">
          <ExternalVideoPlayer key={videoId} videoId={videoId} title={previewTitle?.trim() || t('video') || 'Vídeo'} />
        </div>
      )}
    </div>
  );
}

export default ExternalVideoLinkField;
