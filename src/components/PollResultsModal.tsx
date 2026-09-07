import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, Loader2, Trash2, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { queryKeys, type ViewerId } from '../lib/queryKeys';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { Avatar } from './Avatar';
import { formatRelativeTime } from '../lib/utils';
import type { PollResults } from '../lib/pollDraft';

interface PollResultsModalProps {
  pollId: string;
  viewerId: ViewerId;
  onClose: () => void;
  /** Fires after a successful manual delete, so the caller can drop the poll locally. */
  onDeleted?: () => void;
}

/**
 * Creator/admin-only poll management view — per-option bars, the voter list
 * behind each option, and a manual early-delete action. Shared verbatim by the
 * feed (PollCard) and the story viewer (StoryPoll): the management surface is
 * identical no matter where the poll itself lives.
 */
export function PollResultsModal({ pollId, viewerId, onClose, onDeleted }: PollResultsModalProps) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [confirmingDelete, setConfirmingDelete] = React.useState(false);
  const [expandedOptionId, setExpandedOptionId] = React.useState<string | null>(null);

  const { data: results, isLoading, error } = useQuery({
    queryKey: queryKeys.polls.results(viewerId, pollId),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_poll_results', { p_poll_id: pollId });
      if (error) throw error;
      return data as unknown as PollResults;
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('delete_poll', { p_poll_id: pollId });
      if (error) throw error;
    },
    onSuccess: () => {
      addToast(t('pollDeleted') || 'Sondagem eliminada.', 'success');
      queryClient.invalidateQueries({ queryKey: ['feed'] });
      onDeleted?.();
      onClose();
    },
    onError: (err) => {
      console.error('Error deleting poll:', err);
      addToast(t('errorGeneric') || 'Ocorreu um erro. Tente novamente.', 'error');
    },
  });

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[10000] flex items-end justify-center p-0 sm:items-center sm:p-4">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0 bg-black/80 backdrop-blur-sm"
        />
        <motion.div
          initial={{ opacity: 0, scale: 0.97, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, y: 20 }}
          className="relative flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-t-sm border border-b-0 border-border bg-surface sm:max-h-[80vh] sm:rounded-sm sm:border-b"
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-3">
            <h3 className="flex min-w-0 items-center gap-2 truncate text-sm font-bold text-foreground">
              <BarChart3 size={16} className="shrink-0 text-accent" />
              {t('pollResultsTitle') || 'Resultados da sondagem'}
            </h3>
            <button
              onClick={onClose}
              aria-label={t('close') || 'Fechar'}
              className="shrink-0 rounded-sm p-1.5 text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
            >
              <X size={16} />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto scrollbar-hide p-4 space-y-4">
            {isLoading ? (
              <div className="flex items-center justify-center py-10">
                <Loader2 size={20} className="animate-spin text-muted-foreground" />
              </div>
            ) : error || !results ? (
              <p className="py-6 text-center text-sm font-semibold text-muted-foreground">
                {t('errorGeneric') || 'Ocorreu um erro. Tente novamente.'}
              </p>
            ) : (
              <>
                <div>
                  <p className="text-base font-bold text-foreground leading-snug">{results.question}</p>
                  <p className="mt-1 text-xs font-semibold text-muted-foreground">
                    {results.closed
                      ? (t('pollClosed') || 'Sondagem encerrada')
                      : `${t('pollExpiresOnLabel') || 'A sondagem encerra em'} ${new Date(results.expiresAt).toLocaleString()}`}
                  </p>
                  <p className="text-xs text-muted-foreground/80">
                    {(t('pollDeletedOn') || 'Será eliminada automaticamente em {date}.').replace(
                      '{date}',
                      new Date(results.deleteAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
                    )}
                  </p>
                  <p className="mt-2 text-xs font-bold text-foreground">
                    {(t('pollTotalVotes') || '{n} votos no total').replace('{n}', String(results.totalVotes))}
                  </p>
                </div>

                <div className="space-y-2">
                  {results.options.map((option) => {
                    const expanded = expandedOptionId === option.id;
                    return (
                      <div key={option.id} className="rounded-sm border border-border overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setExpandedOptionId(expanded ? null : option.id)}
                          className="relative w-full px-3 py-2.5 text-left"
                        >
                          <div
                            className="absolute inset-y-0 left-0 bg-accent/15 transition-all"
                            style={{ width: `${option.percentage}%` }}
                          />
                          <div className="relative flex items-center justify-between gap-3 text-sm font-semibold text-foreground">
                            <span className="truncate">{option.label}</span>
                            <span className="shrink-0 tabular-nums text-muted-foreground">
                              {option.votesCount} &middot; {option.percentage}%
                            </span>
                          </div>
                        </button>
                        {expanded && (
                          <div className="border-t border-border bg-surface-2 p-2 space-y-1">
                            {option.voters.length === 0 ? (
                              <p className="px-2 py-1 text-xs font-semibold text-muted-foreground">
                                {t('pollNoVotesYet') || 'Ainda sem votos.'}
                              </p>
                            ) : (
                              option.voters.map((voter) => (
                                <div key={voter.id} className="flex items-center gap-2 px-2 py-1">
                                  <div className="h-6 w-6 shrink-0 overflow-hidden rounded-full border border-border bg-surface">
                                    <Avatar src={voter.avatarUrl} className="h-full w-full" />
                                  </div>
                                  <span className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">
                                    {voter.fullName || t('unknownUser') || 'Utilizador'}
                                  </span>
                                  <span className="shrink-0 text-[10px] text-muted-foreground">
                                    {formatRelativeTime(voter.votedAt)}
                                  </span>
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {!confirmingDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmingDelete(true)}
                    className="flex items-center gap-1.5 text-xs font-bold text-danger hover:underline"
                  >
                    <Trash2 size={12} />
                    {t('deletePollNow') || 'Eliminar sondagem'}
                  </button>
                ) : (
                  <div className="rounded-sm border border-danger/30 bg-danger/10 p-3 space-y-2">
                    <p className="text-xs font-semibold text-foreground">
                      {t('pollDeletePollConfirm') || 'Eliminar esta sondagem agora? Esta ação não pode ser desfeita.'}
                    </p>
                    <div className="flex gap-2">
                      <button
                        onClick={() => setConfirmingDelete(false)}
                        disabled={deleteMutation.isPending}
                        className="flex-1 rounded-sm border border-border bg-surface-2 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-border disabled:opacity-50"
                      >
                        {t('cancel') || 'Cancelar'}
                      </button>
                      <button
                        onClick={() => deleteMutation.mutate()}
                        disabled={deleteMutation.isPending}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-sm border border-foreground bg-foreground py-2 text-xs font-bold text-background transition-opacity hover:opacity-85 disabled:opacity-50"
                      >
                        {deleteMutation.isPending ? <Loader2 size={13} className="animate-spin" /> : (t('delete') || 'Eliminar')}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
