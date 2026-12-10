import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ClipboardList, Coins, Printer, RotateCcw, SquarePen } from 'lucide-react';
import {
  PanfiloAnswerHeader,
  PanfiloChatHeader,
  PanfiloChatTextContext,
  PanfiloComposer,
  PanfiloMessageActions,
  type PanfiloMenuItem,
} from '../../panfiloChat/PanfiloChatParts';
import { ChatMarkdown } from '../../panfiloChat/ChatMarkdown';
import { useBusiness } from '../BusinessContext';
import { panfiloPost } from '../api';
import { ErrorNote, Notice, Spinner } from '../ui';
import { formatDate, formatDateTime } from '../format';
import { useBusinessT } from '../i18n';
import { ANSWER_MARKDOWN, sessionUsage, useBusinessChatText } from './chatText';
import { PanfiloCredits } from './PanfiloCredits';
import { CardReturnNotice, useCardReturn } from '../payments/card';
import { ProposalCard, type ProposalOutcome } from './ProposalCard';
import { PanfiloTurnError, streamPanfiloTurn } from './stream';
import type { ChatMessage, PanfiloLimit, PanfiloPageData, PanfiloProposal, PanfiloStatus, PanfiloUsage } from './types';
import './panfilo.css';

/**
 * business.immitrip.com/panfilo — Panfilo.ai for business: the same chat as every Panfilo.ai
 * conversation (src/panfiloChat — AGENTS.md, "Panfilo.ai chats"), for one organization. The member
 * keeps one conversation per organization; the money is the organization's (the platform's session
 * and weekly caps of its plan, then the credits it bought). The server owns the prompt, the history
 * and every change: the page shows what it streams and the cards it proposes.
 */

type Line = ChatMessage & { pending?: boolean; failed?: boolean; clientId?: string };

const STAR_KEY = 'himmih-business-panfilo-stars';
const SUGGESTIONS = [
  'panfilo.suggest.cases',
  'panfilo.suggest.sales',
  'panfilo.suggest.audience',
  'panfilo.suggest.marketing',
  'panfilo.suggest.job',
  'panfilo.suggest.offer',
  'panfilo.suggest.report',
] as const;

/** Clickable prompts that guide the member — opening thread and above the composer mid-chat. */
function SuggestionChips({
  label,
  onPick,
  placement,
}: {
  label: string;
  onPick: (text: string) => void;
  placement: 'thread' | 'composer';
}) {
  const { t } = useBusinessT();
  return (
    <div
      className={placement === 'composer' ? 'biz-panfilo-suggestions biz-panfilo-suggestions--composer' : 'biz-panfilo-suggestions'}
      aria-label={label}
      data-guide={placement === 'composer' ? 'biz-panfilo-suggestions-composer' : 'biz-panfilo-suggestions'}
      data-testid={placement === 'composer' ? 'biz-panfilo-suggestions-composer' : 'biz-panfilo-suggestions'}
    >
      {SUGGESTIONS.map((key) => (
        <button key={key} type="button" className="biz-panfilo-chip" onClick={() => onPick(t(key))}>
          {t(key)}
        </button>
      ))}
    </div>
  );
}

function readStars(): Set<string> {
  try {
    const raw = window.localStorage.getItem(STAR_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string').slice(-500) : []);
  } catch {
    return new Set();
  }
}

function writeStars(stars: Set<string>): void {
  try {
    window.localStorage.setItem(STAR_KEY, JSON.stringify([...stars].slice(-500)));
  } catch {
    // A viewer convenience only.
  }
}

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/** One answer printed alone (or saved as PDF from the print dialog): the rest of the page is hidden by panfilo.css. */
function printAnswer(id: string): void {
  const node = document.querySelector(`[data-answer-id="${CSS.escape(id)}"]`);
  if (!node) return;
  const root = document.documentElement;
  node.setAttribute('data-printing', 'true');
  root.classList.add('biz-print-answer');
  const done = () => {
    node.removeAttribute('data-printing');
    root.classList.remove('biz-print-answer');
  };
  window.addEventListener('afterprint', done, { once: true });
  window.print();
  // Browsers without afterprint: printing blocks, so this runs after it.
  window.setTimeout(() => { if (!window.matchMedia?.('print').matches) done(); }, 1000);
}

function limitText(t: ReturnType<typeof useBusinessT>['t'], limit: PanfiloLimit | null): string {
  if (!limit) return t('panfilo.error.limit');
  const when = limit.resetsAt ? formatDateTime(limit.resetsAt) : null;
  switch (limit.type) {
    case 'session': return when ? t('panfilo.limit.session', { date: when }) : t('panfilo.error.limit');
    case 'week': return when ? t('panfilo.limit.week', { date: when }) : t('panfilo.error.limit');
    case 'advanced': return t('panfilo.limit.advanced');
    default: return t('panfilo.limit.credits');
  }
}

function Chat({ data, reload }: { data: PanfiloPageData; reload(): void }) {
  const { organization } = useBusiness();
  const { t, language } = useBusinessT();
  const navigate = useNavigate();
  const chatText = useBusinessChatText();
  const orgId = organization!.id;
  const [lines, setLines] = useState<Line[]>(() => data.conversation?.messages.map(({ id, role, content }) => ({ id, role, content })) ?? []);
  const [conversationId, setConversationId] = useState<string | null>(data.conversation?.id ?? null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [working, setWorking] = useState(false);
  const [usage, setUsage] = useState<PanfiloUsage | null>(data.status.usage);
  // Cards keyed by the answer they sit under. Seeded from the conversation so a reload still shows
  // every open form (the model keeps mentioning them from tool notes either way).
  const [proposals, setProposals] = useState<Record<string, PanfiloProposal[]>>(() => {
    const seeded: Record<string, PanfiloProposal[]> = {};
    for (const message of data.conversation?.messages ?? []) {
      if (message.role === 'assistant' && message.proposals && message.proposals.length > 0) {
        seeded[message.id] = message.proposals;
      }
    }
    return seeded;
  });
  const [outcomes, setOutcomes] = useState<Record<string, ProposalOutcome>>({});
  const [failure, setFailure] = useState<{ text: string; limit: boolean; retry: Line | null } | null>(null);
  const [stars, setStars] = useState<Set<string>>(readStars);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);
  const sendRef = useRef<(text: string, retryOf?: Line | null) => Promise<void>>(async () => {});
  const pendingContinue = useRef<string | null>(null);

  useEffect(() => () => abort.current?.abort(), []);
  // A reload (credits bought, a transfer asked for) brings the organization's allowance as it is now.
  useEffect(() => { setUsage(data.status.usage); }, [data.status.usage]);
  // Pin once when the chat first has lines; after that follow only near the end
  // so a stream append does not yank a reader who scrolled up (open/scroll thrash).
  const pinNewestOnOpenRef = useRef(true);
  useEffect(() => {
    const node = end.current?.parentElement;
    if (!node) return;
    if (pinNewestOnOpenRef.current) {
      pinNewestOnOpenRef.current = false;
      node.scrollTop = node.scrollHeight;
      return;
    }
    const slack = 48;
    if (node.scrollHeight - node.scrollTop - node.clientHeight > slack) return;
    node.scrollTop = node.scrollHeight;
  }, [lines.length, sending]);

  const send = useCallback(async (text: string, retryOf: Line | null = null) => {
    const message = text.trim();
    if (!message || sending) {
      if (message && sending && !retryOf) pendingContinue.current = message;
      return;
    }
    const clientId = retryOf?.clientId ?? newId();
    const question: Line = retryOf ? { ...retryOf, failed: false } : { id: `local-${clientId}`, role: 'user', content: message, clientId };
    const answerId = `pending-${clientId}`;
    setFailure(null);
    setDraft('');
    setSending(true);
    setWorking(false);
    // A retry replaces its failed question (found by the question's own id, whatever the server renamed it to).
    setLines((current) => [...current.filter((line) => line.clientId !== clientId), question, { id: answerId, role: 'assistant', content: '', pending: true }]);
    const controller = new AbortController();
    abort.current = controller;
    let assistantId = answerId;
    // Same pattern as Social (useAssistantTurn): collect under the answer id as it becomes known,
    // then attach once — never lose cards if start remaps the bubble after a late proposals event.
    const cardsByAnswer = new Map<string, PanfiloProposal[]>();
    const mergeCards = (forId: string, items: PanfiloProposal[]) => {
      const previous = cardsByAnswer.get(forId) ?? [];
      cardsByAnswer.set(forId, [
        ...previous.filter((old) => !items.some((item) => (item.target && item.target === old.target) || item.token === old.token)),
        ...items,
      ]);
    };
    try {
      const result = await streamPanfiloTurn({
        orgId,
        message,
        clientMessageId: clientId,
        language,
        signal: controller.signal,
        onStart: (ids) => {
          const previousId = assistantId;
          assistantId = ids.assistantMessageId;
          if (previousId !== assistantId && cardsByAnswer.has(previousId)) {
            mergeCards(assistantId, cardsByAnswer.get(previousId) ?? []);
            cardsByAnswer.delete(previousId);
          }
          setConversationId(ids.conversationId);
          setLines((current) => current.map((line) => (line.id === question.id ? { ...line, id: ids.userMessageId } : line.id === answerId || line.id === previousId ? { ...line, id: ids.assistantMessageId } : line)));
          setProposals((current) => {
            if (previousId === assistantId || !current[previousId]) return current;
            const { [previousId]: moved, ...rest } = current;
            return { ...rest, [assistantId]: [...(rest[assistantId] ?? []).filter((old) => !moved.some((item) => item.token === old.token)), ...moved] };
          });
        },
        onToken: (token) => {
          setWorking(false);
          setLines((current) => current.map((line) => (line.id === assistantId ? { ...line, content: line.content + token } : line)));
        },
        onWorking: setWorking,
        onProposals: (items) => {
          mergeCards(assistantId, items);
          setProposals((current) => ({
            ...current,
            [assistantId]: [...(current[assistantId] ?? []).filter((old) => !items.some((item) => (item.target && item.target === old.target) || item.token === old.token)), ...items],
          }));
        },
      });
      const cards = cardsByAnswer.get(assistantId) ?? cardsByAnswer.get(answerId) ?? [];
      if (cards.length > 0) {
        setProposals((current) => ({ ...current, [assistantId]: cards }));
      }
      setLines((current) => current.map((line) => (line.id === assistantId ? { ...line, content: result.text, pending: false } : line)));
      if (result.usage) setUsage(result.usage);
    } catch (error) {
      if (controller.signal.aborted && !(error instanceof PanfiloTurnError)) return;
      const kind = error instanceof PanfiloTurnError ? error.kind : 'unavailable';
      const detail = error instanceof PanfiloTurnError ? error.detail : null;
      setLines((current) => current.filter((line) => line.id !== assistantId).map((line) => (line.clientId === clientId ? { ...line, failed: true } : line)));
      const failed = { ...question, failed: true };
      if (kind === 'limit') {
        setFailure({ text: limitText(t, error instanceof PanfiloTurnError ? error.limit : null), limit: true, retry: failed });
      } else if (kind === 'refused' && detail) {
        setFailure({ text: detail, limit: false, retry: null });
      } else {
        setFailure({ text: t(`panfilo.error.${kind}`), limit: false, retry: kind === 'session' || kind === 'invalid' ? null : failed });
      }
    } finally {
      setSending(false);
      setWorking(false);
      abort.current = null;
      const queued = pendingContinue.current;
      pendingContinue.current = null;
      if (queued) queueMicrotask(() => { void sendRef.current(queued); });
    }
  }, [orgId, language, sending, t]);
  sendRef.current = send;

  /** After confirm/dismiss, ask Panfilo to continue the workflow (next card) or acknowledge a dismiss. */
  const continueAfterCard = useCallback((proposal: PanfiloProposal, outcome: 'saved' | 'dismissed') => {
    const key = outcome === 'saved' ? 'panfilo.card.continueConfirmed' : 'panfilo.card.continueDismissed';
    const message = t(key, { summary: proposal.summary });
    queueMicrotask(() => { void sendRef.current(message); });
  }, [t]);

  async function startOver() {
    if (!conversationId || sending) return;
    setResetting(true);
    try {
      await panfiloPost('reset', { conversation_id: conversationId });
      setLines([]);
      setProposals({});
      setOutcomes({});
      setConversationId(null);
      setFailure(null);
    } catch (err) {
      setFailure({ text: err instanceof Error ? err.message : t('error.generic'), limit: false, retry: null });
    } finally {
      setResetting(false);
    }
  }

  const toggleStar = (id: string) => setStars((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    writeStars(next);
    return next;
  });

  const menuItems: PanfiloMenuItem[] = [
    { key: 'new', label: t('panfilo.menu.new'), icon: <SquarePen size={18} />, onSelect: () => void startOver(), disabled: !conversationId || sending || resetting },
    { key: 'cases', label: t('panfilo.menu.cases'), icon: <ClipboardList size={18} />, onSelect: () => navigate('/advocacia/sala') },
    { key: 'credits', label: t('panfilo.menu.credits'), icon: <Coins size={18} />, onSelect: () => setCreditsOpen(true) },
  ];
  const visible = lines.length > 0 ? lines : [{ id: 'opening', role: 'assistant' as const, content: t('panfilo.opening') }];
  const onlyOpening = lines.filter((line) => line.role === 'user').length === 0;
  const status = sending ? (working ? t('panfilo.status.reading') : t('panfilo.status.writing')) : null;

  return (
    <PanfiloChatTextContext.Provider value={chatText}>
      <div className="biz-panfilo" data-testid="business-panfilo-chat">
        <PanfiloChatHeader
          title="Panfilo.ai"
          subtitle={t('panfilo.subtitle', { name: organization!.name })}
          busy={sending}
          backLabel={t('common.close')}
          menuItems={menuItems}
          menuLabel={t('panfilo.menu.label')}
          floating={false}
        />
        <div className="biz-panfilo-scroll" aria-live="polite">
          <div className="biz-panfilo-column">
            {visible.map((line) => line.role === 'user' ? (
              <div key={line.id} className="biz-panfilo-question-row">
                <div className={`pf-question biz-panfilo-question ${line.failed ? 'biz-panfilo-question--failed' : ''}`}>{line.content}</div>
              </div>
            ) : (
              <article key={line.id} className="biz-panfilo-answer" data-answer-id={line.id}>
                <div className="biz-print-only biz-print-head">
                  <strong>{organization!.name}</strong> · Panfilo.ai · {formatDate(new Date().toISOString())}
                </div>
                <PanfiloAnswerHeader name="Panfilo.ai" />
                {line.pending && !line.content ? <span className="biz-panfilo-dots" aria-label={t('panfilo.status.writing')}><span /><span /><span /></span> : (
                  <div className="pf-answer biz-panfilo-markdown">
                    <ChatMarkdown components={ANSWER_MARKDOWN}>{line.content}</ChatMarkdown>
                  </div>
                )}
                {(proposals[line.id] ?? []).map((proposal) => (
                  <ProposalCard key={proposal.token} proposal={proposal} orgId={orgId} language={language}
                    outcome={outcomes[proposal.token]}
                    onOutcome={(outcome) => {
                      setOutcomes((current) => ({ ...current, [proposal.token]: outcome }));
                      if (outcome.state === 'saved' || outcome.state === 'dismissed') {
                        continueAfterCard(proposal, outcome.state);
                      }
                    }} />
                ))}
                <div className="biz-print-only biz-print-foot">{t('panfilo.print.footer')}</div>
                {!line.pending && line.id !== 'opening' && (
                  <PanfiloMessageActions id={line.id} text={line.content} starred={stars.has(line.id)} onToggleStar={() => toggleStar(line.id)}
                    extra={(
                      <button type="button" className="pf-action" onClick={() => printAnswer(line.id)} aria-label={t('panfilo.print')} title={t('panfilo.print')}>
                        <Printer size={20} aria-hidden="true" />
                      </button>
                    )} />
                )}
              </article>
            ))}
            {onlyOpening && !sending && (
              <SuggestionChips
                label={t('panfilo.suggest.label')}
                placement="thread"
                onPick={(text) => void send(text)}
              />
            )}
            {failure && (
              <div className="biz-panfilo-failure" role="alert">
                <p className="font-semibold text-biz-danger">{failure.text}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {failure.limit && <button type="button" className="biz-btn-primary" onClick={() => setCreditsOpen(true)}><Coins className="h-4 w-4" aria-hidden="true" />{t('panfilo.menu.credits')}</button>}
                  {failure.retry && !failure.limit && (
                    <button type="button" className="biz-btn" onClick={() => void send(failure.retry!.content, failure.retry)}><RotateCcw className="h-4 w-4" aria-hidden="true" />{t('panfilo.retry')}</button>
                  )}
                </div>
              </div>
            )}
            <div ref={end} />
          </div>
        </div>
        <div className="pf-dock">
          {!onlyOpening && !sending && (
            <SuggestionChips
              label={t('panfilo.suggest.label')}
              placement="composer"
              onPick={(text) => void send(text)}
            />
          )}
          <PanfiloComposer
            value={draft}
            onChange={setDraft}
            onSend={() => void send(draft)}
            sending={sending}
            sendDisabled={sending || !draft.trim()}
            placeholder={t('panfilo.placeholder')}
            status={status}
            usage={sessionUsage(usage)}
            safeAreaBottom
            onUsageClick={() => setCreditsOpen(true)}
          />
          <p className="biz-panfilo-disclaimer">{t('panfilo.disclaimer')}</p>
        </div>
      </div>
      <PanfiloCredits open={creditsOpen} onClose={() => setCreditsOpen(false)} status={{ ...data.status, usage: usage ?? data.status.usage }}
        orgId={orgId} verified={organization!.verification_status === 'VERIFIED'} onChanged={reload} />
    </PanfiloChatTextContext.Provider>
  );
}

/** What stands between this member and the chat, in the words of the page. */
function Closed({ status }: { status: PanfiloStatus }) {
  const { t } = useBusinessT();
  if (!status.enabled) return <Notice>{t('panfilo.closed.off')}</Notice>;
  if (!status.planned) {
    return (
      <div className="flex flex-col items-start gap-3">
        <Notice tone="info">{t('panfilo.closed.plan')}</Notice>
        <Link to="/plan" className="biz-btn-primary">{t('nav.plan')}</Link>
      </div>
    );
  }
  if (!status.can_use) return <Notice>{t('panfilo.closed.role')}</Notice>;
  return <Notice>{t('panfilo.error.unavailable')}</Notice>;
}

export function PanfiloPage() {
  const { organization } = useBusiness();
  const { t } = useBusinessT();
  const [data, setData] = useState<PanfiloPageData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const orgId = organization?.id ?? null;
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  // Back from the hosted card page (credits are bought here): what happened, and the allowance as it is now.
  const cardReturn = useCardReturn('business_credits', reload);

  useEffect(() => {
    if (!orgId) return undefined;
    let active = true;
    setError(null);
    panfiloPost<PanfiloPageData>('conversation', { org_id: orgId })
      .then((value) => { if (active) setData(value); })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : t('error.loadFailed')); });
    return () => { active = false; };
  }, [orgId, nonce, t]);

  const open = useMemo(() => Boolean(data && data.available && data.status.enabled && data.status.planned && data.status.can_use), [data]);
  if (!organization) return null;
  return (
    <div className="flex flex-col gap-4" data-testid="business-panfilo">
      {cardReturn && <CardReturnNotice outcome={cardReturn} purpose="business_credits" />}
      <ErrorNote message={error} onRetry={reload} />
      {!data && !error ? <Spinner /> : data && (open
        ? <Chat key={organization.id} data={data} reload={reload} />
        : <Closed status={data.status} />)}
    </div>
  );
}
