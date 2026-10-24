import { useEffect, useRef, useState, type FormEvent } from 'react';
import Markdown from 'react-markdown';
import { Loader2, Send, Sparkles } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { AiLimitError } from '../../lib/aiClient';
import { AssistantUnavailableError, getJourneyConversation, streamAssistantTurn, type AssistantMessage, type AssistantProposal } from '../../lib/aiAssistantClient';
import type { AiUsageStatus } from '../../lib/aiUsageClient';
import { runPanfiloTool } from '../../lib/relocationClient';
import { displayAssistantText } from '../../lib/panfiloText';
import { AiUsageBanner } from '../ai/AiUsageBanner';
import { PanfiloAvatar } from '../PanfiloAvatar';
import { PanfiloLink } from '../journey/PanfiloLink';
import { CardHead } from './RelocationCards';

/**
 * Panfilo.ai on the dashboard: the v2 assistant "dashboard" (worker/ai/toolTurn.ts). The page
 * sends the new message only; the server reads the plan through the typed tools and streams
 * the answer. A change the model asks for arrives as a PROPOSAL card — it runs only when the
 * member presses Confirm, through the same executor, with the token the server minted.
 */

const components = { a: PanfiloLink };

export function DashboardAssistant({ userId, onChanged }: { userId: string; onChanged: () => void }) {
  const { t, language } = useLanguage();
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [available, setAvailable] = useState(true);
  const [usage, setUsage] = useState<AiUsageStatus | null>(null);
  const [limitError, setLimitError] = useState<AiLimitError | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [proposals, setProposals] = useState<AssistantProposal[]>([]);
  const [applying, setApplying] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const chatRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    getJourneyConversation('dashboard')
      .then((result) => {
        if (cancelled) return;
        if (!result.available) { setAvailable(false); return; }
        setMessages(result.conversation?.messages ?? []);
      })
      .catch(() => { if (!cancelled) setAvailable(false); });
    return () => { cancelled = true; };
  }, []);

  // The chat box scrolls to its newest line, never the page: bringing an element into view also
  // moves every scrollable ancestor, so opening the dashboard (on /my-journey as well as
  // /relocation) threw the member down to this panel as soon as the conversation loaded.
  useEffect(() => {
    const box = chatRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [messages, proposals]);

  async function send(text: string) {
    const message = text.trim();
    if (!message || sending) return;
    setSending(true);
    setError(null);
    setLimitError(null);
    setInput('');
    const userMessage: AssistantMessage = { id: `local-${Date.now()}`, role: 'user', content: message, createdAt: Date.now() };
    let assistantId = `pending-${Date.now()}`;
    let content = '';
    setMessages((previous) => [...previous, userMessage, { id: assistantId, role: 'assistant', content: '', createdAt: Date.now() }]);
    const paint = () => setMessages((previous) => previous.map((entry) => (entry.id === assistantId ? { ...entry, content } : entry)));
    try {
      const turn = await streamAssistantTurn({
        assistant: 'dashboard',
        message,
        language,
        onToken: (token) => { content += token; paint(); },
        onStart: (ids) => {
          const previousId = assistantId;
          assistantId = ids.assistantMessageId;
          setMessages((previous) => previous.map((entry) => (entry.id === previousId ? { ...entry, id: ids.assistantMessageId } : entry.id === userMessage.id ? { ...entry, id: ids.userMessageId } : entry)));
        },
        onUsage: setUsage,
        onProposals: (items) => setProposals((previous) => [...previous, ...items]),
      });
      content = turn.text || content;
      paint();
    } catch (err) {
      setMessages((previous) => previous.filter((entry) => entry.id !== assistantId));
      if (err instanceof AiLimitError) setLimitError(err);
      else if (err instanceof AssistantUnavailableError) setAvailable(false);
      else setError(err instanceof Error ? err.message : t('relocToolError'));
    } finally {
      setSending(false);
    }
  }

  async function apply(proposal: AssistantProposal) {
    setApplying(proposal.token);
    setNotice(null);
    try {
      const outcome = await runPanfiloTool({ tool: proposal.tool, args: proposal.args, confirmToken: proposal.token, language }, userId);
      if (outcome.status === 'ok') {
        setNotice(t('relocProposalDone'));
        setProposals((previous) => previous.filter((entry) => entry.token !== proposal.token));
        onChanged();
      } else if (outcome.status === 'refused' && outcome.code === 'confirmation_invalid') {
        setNotice(t('relocProposalExpired'));
        setProposals((previous) => previous.filter((entry) => entry.token !== proposal.token));
      } else {
        setNotice('message' in outcome ? outcome.message : t('relocToolError'));
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : t('relocToolError'));
    } finally {
      setApplying(null);
    }
  }

  if (!available) return null;

  return (
    <section className="ui-card reloc-card reloc-card--wide">
      <CardHead icon={<PanfiloAvatar className="h-6 w-6" />} title={t('relocAssistant')} action={
        <button type="button" className="reloc-btn reloc-btn--sm" disabled={sending} onClick={() => send(t('relocBriefingPrompt'))}><Sparkles size={14} aria-hidden="true" />{t('relocBriefingButton')}</button>
      } />
      <p className="reloc-muted">{t('relocAssistantHint')}</p>
      <div className="reloc-chat" aria-live="polite" ref={chatRef}>
        {messages.map((message) => (
          <div key={message.id} className={`reloc-bubble ${message.role === 'user' ? 'reloc-bubble--user' : 'reloc-bubble--assistant'}`}>
            {message.role === 'assistant'
              ? (message.content ? <Markdown components={components}>{displayAssistantText(message.content)}</Markdown> : <Loader2 size={16} className="animate-spin" aria-hidden="true" />)
              : message.content}
          </div>
        ))}
        {proposals.map((proposal) => (
          <div key={proposal.token} className="reloc-proposal" role="group" aria-label={t('relocProposalTitle')}>
            <p className="reloc-row-title">{t('relocProposalTitle')}: {proposal.summary}</p>
            <p className="reloc-muted">{t('relocProposalDesc')}</p>
            <div className="reloc-proposal-actions">
              <button type="button" className="reloc-btn-primary reloc-btn--sm" disabled={applying !== null} onClick={() => apply(proposal)}>
                {applying === proposal.token ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}{t('confirm')}
              </button>
              <button type="button" className="reloc-btn reloc-btn--sm" disabled={applying !== null} onClick={() => setProposals((previous) => previous.filter((entry) => entry.token !== proposal.token))}>{t('relocProposalDismiss')}</button>
            </div>
          </div>
        ))}
      </div>
      {notice && <p className="reloc-muted" role="status">{notice}</p>}
      {error && <p className="reloc-error" role="alert">{error}</p>}
      <AiUsageBanner usage={usage} limitError={limitError} onDismissLimitError={() => setLimitError(null)} />
      <form className="reloc-composer" onSubmit={(event: FormEvent) => { event.preventDefault(); void send(input); }}>
        <input className="ui-input" value={input} onChange={(event) => setInput(event.target.value)} placeholder={t('relocAssistantPlaceholder')} maxLength={2400} disabled={sending} enterKeyHint="send" aria-label={t('relocAssistantPlaceholder')} />
        <button type="submit" className="reloc-btn-primary" disabled={sending || !input.trim()} aria-label={t('relocSend')}>
          {sending ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Send size={16} aria-hidden="true" />}
        </button>
      </form>
    </section>
  );
}
