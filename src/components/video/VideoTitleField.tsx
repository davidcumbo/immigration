import { useId } from 'react';
import { AlertCircle } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';
import { VIDEO_POST_TITLE_MAX } from '../../lib/externalVideo';

interface VideoTitleFieldProps {
  value: string;
  onChange: (value: string) => void;
  /** Say it is missing — after a publish attempt. */
  showError: boolean;
  disabled?: boolean;
  /** The host form's own input look. */
  inputClassName: string;
}

/**
 * The title of an external video post — required: unlike a photo post there is no cover text
 * to read in its place, and it is what the video lists and the video's page lead with.
 */
export function VideoTitleField({ value, onChange, showError, disabled, inputClassName }: VideoTitleFieldProps) {
  const { t } = useLanguage();
  const id = useId();
  const error = showError && !value.trim();

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label htmlFor={id} className="ui-field-label flex items-center gap-1">
          {t('videoTitleLabel') || 'Título do vídeo'}
          <span className="text-danger" aria-hidden="true">*</span>
        </label>
        <span className="text-xs font-semibold tabular-nums text-muted-foreground" aria-hidden="true">
          {value.length}/{VIDEO_POST_TITLE_MAX}
        </span>
      </div>
      <input
        id={id}
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value.slice(0, VIDEO_POST_TITLE_MAX))}
        maxLength={VIDEO_POST_TITLE_MAX}
        disabled={disabled}
        required
        aria-required="true"
        aria-invalid={error}
        aria-describedby={error ? `${id}-error` : undefined}
        enterKeyHint="next"
        placeholder={t('videoTitlePlaceholder') || 'Um título claro sobre o que o vídeo mostra'}
        className={cn(inputClassName, error && 'border border-error')}
      />
      {error && (
        <p id={`${id}-error`} className="mt-1.5 flex items-start gap-1.5 text-xs font-semibold text-error">
          <AlertCircle size={13} className="mt-px shrink-0" aria-hidden="true" />
          <span>{t('videoTitleRequired') || 'Escreva um título para o vídeo.'}</span>
        </p>
      )}
    </div>
  );
}

export default VideoTitleField;
