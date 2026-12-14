import React from 'react';
import { Plus, X } from 'lucide-react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import {
  PollDraft,
  MIN_POLL_OPTIONS,
  MAX_POLL_OPTIONS,
  POLL_QUESTION_MAX_LENGTH,
  POLL_OPTION_MAX_LENGTH,
  POLL_MIN_EXPIRY_LEAD_MINUTES,
  computePollDeleteAt,
} from '../lib/pollDraft';

interface PollComposerProps {
  draft: PollDraft;
  onDraftChange: (next: PollDraft) => void;
  disabled?: boolean;
  /** When true, the inline “+ Add option” row is hidden (header owns that action). */
  hideInlineAddOption?: boolean;
}

function toDatetimeLocalMin(): string {
  const d = new Date(Date.now() + POLL_MIN_EXPIRY_LEAD_MINUTES * 60_000);
  d.setSeconds(0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Standalone poll question/options/settings sub-form, shared verbatim by the post
// composer (CreatePostModal) and the story composer (StoryComposer) — deliberately
// its own component, not a mode of PostSlidesEditor: a poll isn't a slide deck.
export function PollComposer({ draft, onDraftChange, disabled, hideInlineAddOption = false }: PollComposerProps) {
  const { t } = useLanguage();
  const deleteAt = computePollDeleteAt(draft.expiresAt);

  const updateOption = (index: number, value: string) => {
    const options = [...draft.options];
    options[index] = value;
    onDraftChange({ ...draft, options });
  };

  const addOption = () => {
    if (draft.options.length >= MAX_POLL_OPTIONS) return;
    onDraftChange({ ...draft, options: [...draft.options, ''] });
  };

  const removeOption = (index: number) => {
    if (draft.options.length <= MIN_POLL_OPTIONS) return;
    onDraftChange({ ...draft, options: draft.options.filter((_, i) => i !== index) });
  };

  return (
    <div className="ui-card ui-card--flush ui-card--padded bg-surface-2 space-y-3 sm:space-y-4">
      <div>
        <div className="flex items-center justify-between mb-1.5 sm:mb-2">
          <p className="text-sm font-semibold text-muted-foreground">{t('pollQuestionLabel') || 'Pergunta'}</p>
          <span className="text-xs text-muted-foreground">{draft.question.length}/{POLL_QUESTION_MAX_LENGTH}</span>
        </div>
        <textarea
          value={draft.question}
          onChange={(e) => onDraftChange({ ...draft, question: e.target.value.slice(0, POLL_QUESTION_MAX_LENGTH) })}
          placeholder={t('pollQuestionPlaceholder') || 'Faça uma pergunta…'}
          disabled={disabled}
          rows={2}
          className="w-full bg-surface rounded-[14px] px-3 sm:px-4 py-2.5 fs-14 text-foreground focus:border-accent outline-none transition-all resize-none disabled:opacity-50"
        />
      </div>

      <div>
        <p className="text-sm font-semibold text-muted-foreground mb-1.5 sm:mb-2">{t('pollOptionsLabel') || 'Opções'}</p>
        <div className="space-y-1.5 sm:space-y-2">
          {draft.options.map((option, index) => (
            <div key={index} className="flex items-center gap-2">
              <input
                type="text"
                value={option}
                onChange={(e) => updateOption(index, e.target.value.slice(0, POLL_OPTION_MAX_LENGTH))}
                placeholder={`${t('pollOptionPlaceholder') || 'Opção'} ${index + 1}`}
                disabled={disabled}
                className="flex-1 min-w-0 bg-surface rounded-[14px] px-3 sm:px-4 py-2.5 fs-14 text-foreground focus:border-accent outline-none transition-all disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => removeOption(index)}
                disabled={disabled || draft.options.length <= MIN_POLL_OPTIONS}
                aria-label={t('pollRemoveOption') || 'Remover opção'}
                className="w-7 h-7 sm:w-8 sm:h-8 shrink-0 flex items-center justify-center rounded-sm border border-border text-muted-foreground hover:text-foreground hover:bg-surface disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
        {!hideInlineAddOption && (
          <button
            type="button"
            onClick={addOption}
            disabled={disabled || draft.options.length >= MAX_POLL_OPTIONS}
            className="mt-1.5 sm:mt-2 flex items-center gap-1.5 px-2 sm:px-3 py-1 sm:py-1.5 text-sm font-semibold text-accent hover:text-foreground disabled:opacity-40 transition-colors"
          >
            <Plus size={14} />
            {t('pollAddOption') || 'Adicionar opção'}
          </button>
        )}
      </div>

      <label className="flex items-start gap-3 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={draft.allowMultiple}
          onChange={(e) => onDraftChange({ ...draft, allowMultiple: e.target.checked })}
          disabled={disabled}
          className="mt-1 w-4 h-4 shrink-0 accent-cta"
        />
        <span>
          <span className="block text-sm font-semibold text-foreground">{t('pollAllowMultiple') || 'Permitir escolha múltipla'}</span>
          <span className="block text-xs text-muted-foreground">{t('pollAllowMultipleHint') || 'Os votantes podem escolher mais de uma opção.'}</span>
        </span>
      </label>

      <div>
        <p className="text-sm font-semibold text-muted-foreground mb-1.5 sm:mb-2">{t('pollExpiresOnLabel') || 'A sondagem encerra em'}</p>
        {/* Same row shape as an option (input + shrink-0 slot the same width as
            its remove button), so the field itself renders at exactly the same
            width as "Opção 1"/"Opção 2" above it instead of stretching past
            them. The slot here is just spacing — no button, one field. */}
        <div className="flex items-center gap-2">
          <input
            type="datetime-local"
            value={draft.expiresAt || ''}
            min={toDatetimeLocalMin()}
            onChange={(e) => onDraftChange({ ...draft, expiresAt: e.target.value || null })}
            disabled={disabled}
            className={cn(
              'flex-1 min-w-0 bg-surface border border-border rounded-sm px-3 sm:px-4 py-1.5 sm:py-2 text-sm text-foreground',
              'outline-none focus:border-accent transition-all disabled:opacity-50'
            )}
          />
          <div className="w-7 sm:w-8 shrink-0" aria-hidden="true" />
        </div>
        {deleteAt && (
          <p className="mt-1.5 sm:mt-2 text-xs text-muted-foreground">
            {(t('pollDeletedOn') || 'Será eliminada automaticamente em {date}.').replace(
              '{date}',
              deleteAt.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
            )}
          </p>
        )}
      </div>
    </div>
  );
}
