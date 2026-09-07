import React from 'react';
import { Check, Lock, Users } from 'lucide-react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { getSlidePalette, DEFAULT_SLIDE_COLOR } from '../lib/slideThemes';
import type { Poll } from '../lib/pollDraft';

interface PollCardProps {
  poll: Poll;
  /** Option id(s) the viewer already voted for. Empty while unknown/not voted. */
  myOptionIds: string[];
  isCreator: boolean;
  onVote: (optionIds: string[]) => void;
  onOpenResults?: () => void;
  voting?: boolean;
  /** Feed cards clamp to the fixed media box, same convention as PostSlideView. */
  clamp?: boolean;
  className?: string;
}

/**
 * A poll's read/vote UI — the feed equivalent of a slide panel. Renders inside
 * the same fixed-height media box slides and the cover use, so it reuses their
 * default palette (a poll has no author-picked colour) and their overlay
 * clearance padding (pt for the header, pb for the social action bar).
 */
export function PollCard({ poll, myOptionIds, isCreator, onVote, onOpenResults, voting, clamp = true, className }: PollCardProps) {
  const { t } = useLanguage();
  const palette = getSlidePalette(DEFAULT_SLIDE_COLOR);
  const [selected, setSelected] = React.useState<string[]>(myOptionIds);

  React.useEffect(() => {
    setSelected(myOptionIds);
  }, [myOptionIds.join(',')]);

  const hasVoted = myOptionIds.length > 0;
  const showResults = hasVoted || poll.closed;

  const toggleOption = (optionId: string) => {
    if (poll.allowMultiple) {
      setSelected((prev) => (prev.includes(optionId) ? prev.filter((id) => id !== optionId) : [...prev, optionId]));
    } else {
      setSelected([optionId]);
    }
  };

  return (
    <div
      className={cn(
        'w-full h-full flex flex-col px-5 py-6 md:px-7 md:py-7 min-h-[300px] md:min-h-[360px]',
        clamp && 'overflow-hidden pt-[92px] pb-[108px]',
        className,
      )}
      style={{ backgroundColor: palette.background, color: palette.text }}
    >
      <div className="flex-1 min-h-0 flex flex-col justify-center gap-4 overflow-y-auto scrollbar-hide">
        <p className="font-bold tracking-tight text-lg leading-snug" style={{ fontFamily: 'Newsreader, Georgia, serif' }}>
          {poll.question}
        </p>

        <div className="space-y-2">
          {poll.options.map((option) => {
            const isMine = selected.includes(option.id);
            if (showResults) {
              return (
                <div
                  key={option.id}
                  className="relative overflow-hidden rounded-sm border px-3 py-2.5"
                  style={{ borderColor: palette.border }}
                >
                  <div
                    className="absolute inset-y-0 left-0 transition-all"
                    style={{ width: `${option.percentage}%`, backgroundColor: palette.fill }}
                  />
                  <div className="relative flex items-center justify-between gap-3 text-sm font-semibold">
                    <span className="flex items-center gap-1.5 min-w-0">
                      {myOptionIds.includes(option.id) && <Check size={14} className="shrink-0" />}
                      <span className="truncate">{option.label}</span>
                    </span>
                    <span className="shrink-0 tabular-nums" style={{ color: palette.muted }}>
                      {option.percentage}%
                    </span>
                  </div>
                </div>
              );
            }
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => toggleOption(option.id)}
                className="w-full flex items-center gap-2.5 rounded-sm border px-3 py-2.5 text-left text-sm font-semibold transition-colors"
                style={{
                  borderColor: isMine ? palette.text : palette.border,
                  backgroundColor: isMine ? palette.fill : 'transparent',
                }}
              >
                <span
                  className={cn('shrink-0 w-4 h-4 border flex items-center justify-center', poll.allowMultiple ? 'rounded-[3px]' : 'rounded-full')}
                  style={{ borderColor: palette.text }}
                >
                  {isMine && <Check size={11} />}
                </span>
                <span className="truncate">{option.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-3 text-xs font-semibold" style={{ color: palette.muted }}>
          <span className="flex items-center gap-2">
            {poll.closed && (
              <span className="inline-flex items-center gap-1">
                <Lock size={11} />
                {t('pollClosed') || 'Sondagem encerrada'}
              </span>
            )}
            <span>{(t('pollVotesCount') || '{n} votos').replace('{n}', String(poll.totalVotes))}</span>
          </span>
          {isCreator && onOpenResults && (
            <button type="button" onClick={onOpenResults} className="flex items-center gap-1 underline-offset-2 hover:underline">
              <Users size={11} />
              {t('pollSeeVotes') || 'Ver quem votou'}
            </button>
          )}
        </div>

        {!showResults && (
          <button
            type="button"
            disabled={selected.length === 0 || voting}
            onClick={() => onVote(selected)}
            className="self-start px-4 py-2 rounded-sm text-sm font-bold transition-opacity disabled:opacity-40"
            style={{ backgroundColor: palette.text, color: palette.background }}
          >
            {voting ? t('posting') : (t('pollVote') || 'Votar')}
          </button>
        )}
      </div>
    </div>
  );
}
