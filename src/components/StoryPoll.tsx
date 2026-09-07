import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Lock, Loader2, Users } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { getSlidePalette, DEFAULT_SLIDE_COLOR } from '../lib/slideThemes';
import { mapPollRow, type Poll, type PollRow } from '../lib/pollDraft';

/** Direct `polls` select — the story viewer reads the poll on its own (not
 *  through a `posts` embed), so this is POLL_SELECT's shape without the alias. */
const STORY_POLL_SELECT =
  'id, question, allow_multiple, expires_at, delete_at, creator_id, ' +
  'options:poll_options(id, position, label, votes_count)';
import { useMyPollVote, useVotePoll } from '../lib/pollMutations';

interface StoryPollProps {
  pollId: string;
  /** Only the active slide fetches/subscribes — a page full of decoders is what
   *  kills a mid-range Android device, same reasoning StoryVideo's `active` uses. */
  active: boolean;
  isOwner: boolean;
  viewerId: string | undefined;
  onOpenResults: () => void;
}

/**
 * A poll story, drawn natively for the full-screen viewer — the story
 * equivalent of PollCard. The composer's stored `media_url` is only ever a
 * static preview image (the question rendered onto a background, same trick
 * text stories use) for thumbnail surfaces; this component is what the real,
 * interactive, live-vote-count viewer draws from.
 */
export function StoryPoll({ pollId, active, isOwner, viewerId, onOpenResults }: StoryPollProps) {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const palette = getSlidePalette(DEFAULT_SLIDE_COLOR);

  const pollQueryKey = ['poll-detail', pollId] as const;
  const { data: poll, isLoading } = useQuery({
    queryKey: pollQueryKey,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('polls')
        .select(STORY_POLL_SELECT)
        .eq('id', pollId)
        .single();
      if (error) throw error;
      return mapPollRow(data as unknown as PollRow);
    },
    enabled: active,
    staleTime: 1000 * 15,
  });

  const { data: myOptionIds } = useMyPollVote(active ? pollId : undefined, viewerId);
  const votePoll = useVotePoll();
  const [selected, setSelected] = React.useState<string[]>([]);

  React.useEffect(() => {
    setSelected(myOptionIds || []);
  }, [(myOptionIds || []).join(',')]);

  if (isLoading || !poll) {
    return (
      <div className="absolute inset-0 flex h-full w-full items-center justify-center" style={{ backgroundColor: palette.background }}>
        <Loader2 size={22} className="animate-spin" style={{ color: palette.muted }} />
      </div>
    );
  }

  const hasVoted = (myOptionIds || []).length > 0;
  const showResults = hasVoted || poll.closed;

  const toggleOption = (optionId: string) => {
    if (poll.allowMultiple) {
      setSelected((prev) => (prev.includes(optionId) ? prev.filter((id) => id !== optionId) : [...prev, optionId]));
    } else {
      setSelected([optionId]);
    }
  };

  const submitVote = () => {
    if (selected.length === 0) return;
    votePoll.mutate(
      { pollId, optionIds: selected },
      {
        onSuccess: (data) => {
          if (!data?.options) return;
          const countById = new Map(data.options.map((o) => [o.id, o.votesCount]));
          queryClient.setQueryData<Poll | undefined>(pollQueryKey, (current) => {
            if (!current) return current;
            return {
              ...current,
              options: current.options.map((o) => (countById.has(o.id) ? { ...o, votesCount: countById.get(o.id)! } : o)),
            };
          });
        },
      },
    );
  };

  return (
    <div
      className="absolute inset-0 flex h-full w-full flex-col justify-center gap-4 overflow-y-auto px-[8%] py-[16%]"
      style={{ backgroundColor: palette.background, color: palette.text }}
    >
      <p className="text-center text-lg font-bold leading-snug" style={{ fontFamily: 'Newsreader, Georgia, serif' }}>
        {poll.question}
      </p>

      <div className="space-y-2">
        {poll.options.map((option) => {
          const isMine = selected.includes(option.id);
          if (showResults) {
            return (
              <div key={option.id} className="relative overflow-hidden rounded-sm border px-3 py-2.5" style={{ borderColor: palette.border }}>
                <div className="absolute inset-y-0 left-0 transition-all" style={{ width: `${option.percentage}%`, backgroundColor: palette.fill }} />
                <div className="relative flex items-center justify-between gap-3 text-sm font-semibold">
                  <span className="flex min-w-0 items-center gap-1.5">
                    {(myOptionIds || []).includes(option.id) && <Check size={14} className="shrink-0" />}
                    <span className="truncate">{option.label}</span>
                  </span>
                  <span className="shrink-0 tabular-nums" style={{ color: palette.muted }}>{option.percentage}%</span>
                </div>
              </div>
            );
          }
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => toggleOption(option.id)}
              className="flex w-full items-center gap-2.5 rounded-sm border px-3 py-2.5 text-left text-sm font-semibold transition-colors"
              style={{ borderColor: isMine ? palette.text : palette.border, backgroundColor: isMine ? palette.fill : 'transparent' }}
            >
              <span
                className={cn('flex h-4 w-4 shrink-0 items-center justify-center border', poll.allowMultiple ? 'rounded-[3px]' : 'rounded-full')}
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
        {isOwner && (
          <button type="button" onClick={onOpenResults} className="flex items-center gap-1 underline-offset-2 hover:underline">
            <Users size={11} />
            {t('pollSeeVotes') || 'Ver quem votou'}
          </button>
        )}
      </div>

      {!showResults && (
        <button
          type="button"
          disabled={selected.length === 0 || votePoll.isPending}
          onClick={submitVote}
          className="mx-auto px-5 py-2 rounded-sm text-sm font-bold transition-opacity disabled:opacity-40"
          style={{ backgroundColor: palette.text, color: palette.background }}
        >
          {votePoll.isPending ? t('posting') : (t('pollVote') || 'Votar')}
        </button>
      )}
    </div>
  );
}
