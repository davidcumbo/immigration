import { useCallback, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import type { AssistantProposal } from '../../lib/aiAssistantClient';
import { runPanfiloTool } from '../../lib/relocationClient';

/**
 * The changes Panfilo.ai proposes in the Painel de Viagem chat. A write the model asks for (a task,
 * a milestone, a budget item, the relocation plan) is never made on its say-so: the Worker mints a
 * token for those exact arguments and the page shows a card. Nothing changes until the member
 * presses Confirm, which runs the same tool through the same executor with that token
 * (POST /api/ai/tools/run); Dismiss only forgets the card.
 */

export function useAssistantProposals({ userId, onApplied }: { userId?: string; onApplied?: (proposal: AssistantProposal) => void }) {
  const { t, language } = useLanguage();
  const [proposals, setProposals] = useState<AssistantProposal[]>([]);
  const [applying, setApplying] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const add = useCallback((items: AssistantProposal[]) => {
    setProposals((previous) => [...previous, ...items.filter((item) => !previous.some((entry) => entry.token === item.token))]);
  }, []);

  const remove = useCallback((token: string) => {
    setProposals((previous) => previous.filter((entry) => entry.token !== token));
  }, []);

  const clear = useCallback(() => {
    setProposals([]);
    setNotice(null);
  }, []);

  /** The line under the cards ("Alteração aplicada.") belongs to the moment it was said: the next message of the member ends it. */
  const clearNotice = useCallback(() => setNotice(null), []);

  const apply = useCallback(async (proposal: AssistantProposal) => {
    setApplying(proposal.token);
    setNotice(null);
    try {
      const outcome = await runPanfiloTool({ tool: proposal.tool, args: proposal.args, confirmToken: proposal.token, language }, userId);
      if (outcome.status === 'ok') {
        setNotice(t('relocProposalDone'));
        remove(proposal.token);
        onApplied?.(proposal);
      } else if (outcome.status === 'refused' && outcome.code === 'confirmation_invalid') {
        setNotice(t('relocProposalExpired'));
        remove(proposal.token);
      } else {
        setNotice('message' in outcome ? outcome.message : t('relocToolError'));
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : t('relocToolError'));
    } finally {
      setApplying(null);
    }
  }, [language, userId, t, remove, onApplied]);

  return { proposals, applying, notice, add, apply, dismiss: remove, clear, clearNotice };
}

export function AssistantProposalCards({ proposals, applying, onApply, onDismiss }: {
  proposals: AssistantProposal[];
  applying: string | null;
  onApply: (proposal: AssistantProposal) => void;
  onDismiss: (token: string) => void;
}) {
  const { t } = useLanguage();
  if (proposals.length === 0) return null;
  return (
    <>
      {proposals.map((proposal) => (
        <div
          key={proposal.token}
          role="group"
          aria-label={t('relocProposalTitle')}
          className="mx-auto w-full max-w-3xl space-y-3 rounded-xl border border-accent bg-surface p-4"
        >
          <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{t('relocProposalTitle')}</p>
          <p className="text-sm font-bold leading-6 text-foreground">{proposal.summary}</p>
          <p className="text-xs font-medium leading-5 text-muted-foreground">{t('relocProposalDesc')}</p>
          <div className="flex gap-2">
            <button
              type="button"
              className="ui-pill ui-pill--primary ui-pill--keep-label flex-1"
              disabled={applying !== null}
              onClick={() => onApply(proposal)}
            >
              {applying === proposal.token ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}
              {t('confirm')}
            </button>
            <button
              type="button"
              className="ui-pill ui-pill--keep-label flex-1"
              disabled={applying !== null}
              onClick={() => onDismiss(proposal.token)}
            >
              {t('relocProposalDismiss')}
            </button>
          </div>
        </div>
      ))}
    </>
  );
}
