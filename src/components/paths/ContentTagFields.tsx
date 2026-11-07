import { useId } from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';
import {
  CONTENT_TAGS_MAX, CONTENT_TAGS_MESSAGES, ROUTE_PHRASE_MAX,
  hashtagsError, parseHashtags, routePhraseError, type ContentTagsError,
} from '../../lib/paths/contentTags';

interface ContentTagFieldsProps {
  hashtags: string;
  onHashtagsChange: (value: string) => void;
  route: string;
  onRouteChange: (value: string) => void;
  disabled?: boolean;
  /** Show the errors (after a publish attempt); before that the fields stay quiet. */
  showErrors: boolean;
  /** The host form's own input look, so the fields sit in it like its other inputs. */
  inputClassName: string;
}

/**
 * The two required Paths fields of a Short / external video post. The examples are
 * PLACEHOLDERS (owner: "é um exemplo para orientar o usuário") — the author writes whatever
 * words they want. Rules mirror the database (src/lib/paths/contentTags.ts).
 */
export function ContentTagFields({
  hashtags, onHashtagsChange, route, onRouteChange, disabled, showErrors, inputClassName,
}: ContentTagFieldsProps) {
  const { t } = useLanguage();
  const ids = useId();
  const tagsId = `${ids}-tags`;
  const routeId = `${ids}-route`;

  const { tags } = parseHashtags(hashtags);
  const tagsErr = showErrors ? hashtagsError(hashtags) : null;
  const routeErr = showErrors ? routePhraseError(route) : null;
  const message = (code: ContentTagsError | null) => {
    if (!code) return null;
    const [key, fallback] = CONTENT_TAGS_MESSAGES[code];
    return t(key) || fallback;
  };

  return (
    <div className="space-y-3">
      <div>
        <label htmlFor={tagsId} className="ui-field-label mb-1.5 flex items-center gap-1">
          {t('contentTagsHashtagsLabel') || 'Hashtags'}
          <span className="text-danger" aria-hidden="true">*</span>
        </label>
        <input
          id={tagsId}
          type="text"
          value={hashtags}
          onChange={(event) => onHashtagsChange(event.target.value.slice(0, 400))}
          disabled={disabled}
          required
          aria-required="true"
          aria-invalid={Boolean(tagsErr)}
          aria-describedby={`${tagsId}-help`}
          autoCapitalize="off"
          spellCheck={false}
          placeholder={t('contentTagsHashtagsPlaceholder') || '#Portugal #emigrar #trabalho #emprego #viagem #turismo'}
          className={cn(inputClassName, tagsErr && 'border border-error')}
        />
        {tags.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5" aria-hidden="true">
            {tags.slice(0, CONTENT_TAGS_MAX).map((tag) => (
              <span key={tag} className="ui-chip ui-chip--sm ui-chip--accent">#{tag}</span>
            ))}
          </div>
        )}
        <p id={`${tagsId}-help`} className={cn('mt-1.5 text-xs font-semibold', tagsErr ? 'text-error' : 'text-muted-foreground')}>
          {message(tagsErr) || t('contentTagsHashtagsHelp') || 'Palavras que descrevem o vídeo, à tua escolha (até 10). Ajudam os Paths a mostrá-lo a quem procura este tema.'}
        </p>
      </div>

      <div>
        <label htmlFor={routeId} className="ui-field-label mb-1.5 flex items-center gap-1">
          {t('contentTagsRouteLabel') || 'Frase de direção'}
          <span className="text-danger" aria-hidden="true">*</span>
        </label>
        <input
          id={routeId}
          type="text"
          value={route}
          onChange={(event) => onRouteChange(event.target.value.slice(0, ROUTE_PHRASE_MAX + 20))}
          disabled={disabled}
          required
          aria-required="true"
          aria-invalid={Boolean(routeErr)}
          aria-describedby={`${routeId}-help`}
          placeholder={t('contentTagsRoutePlaceholder') || 'Ex.: de Angola para Portugal'}
          className={cn(inputClassName, routeErr && 'border border-error')}
        />
        <p id={`${routeId}-help`} className={cn('mt-1.5 text-xs font-semibold', routeErr ? 'text-error' : 'text-muted-foreground')}>
          {message(routeErr) || t('contentTagsRouteHelp') || 'De onde para onde é o vídeo. Ex.: de África do Sul para Inglaterra · da França para a República Democrática do Congo.'}
        </p>
      </div>
    </div>
  );
}
