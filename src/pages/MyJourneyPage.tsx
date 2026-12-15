import React, { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { useScrollLock } from '../lib/scrollLock';
import { safeExternalHref } from '../lib/safeUrl';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { readPanfiloJobId, readPanfiloOpen, readPanfiloStart } from '../lib/panfiloLaunch';
import {
  clearPanfiloLaunchMessage,
  endPanfiloJourneyChat,
  expandPanfiloJourneyChat,
  minimizePanfiloJourneyChat,
  openPanfiloJourneyChat,
  panfiloJourneyShowsStage,
} from '../lib/activePanfiloChat';
import { persistJourneyDiscoveryMessage, registerDiscoveryFastSystemPrompt, registerJourneyPanfiloAfterAnswer } from '../lib/journeyPanfiloBridge';
import { useJourneyPanfiloMessages } from '../lib/journeyPanfiloMessages';
import { useJourneyPanfiloTurn } from '../lib/journeyPanfiloTurnFacade';
import { PanfiloLink } from '../components/journey/PanfiloLink';
import { storedOptionLabel } from '../components/journey/journeyOptions';
import { useAuth } from '../lib/AuthContext';
import {
  Plane,
  MapPin,
  Award,
  FileText,
  DollarSign,
  Heart,
  MessageSquare,
  CheckCircle2,
  AlertCircle,
  Plus,
  Trash2,
  Upload,
  FilePlus,
  RefreshCw,
  ChevronRight,
  ChevronDown,
  GraduationCap,
  User,
  ArrowLeft,
  Check,
  Sparkles,
  Mic,
  Shield,
  Copy,
  Download,
  X,
  Briefcase,
  Globe,
  Loader2,
  Wallet,
  Compass,
  CircleHelp,
  RotateCcw,
  History,
  SquarePen,
  Paperclip,
  MoreHorizontal,
  LayoutGrid,
  Star
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { JourneySkeleton } from '../components/ui/Skeleton';
import { RelocationDashboardSkeleton } from '../components/relocation/RelocationDashboardSkeleton';
import { AssistantProposalCards, ProposalNoticeLine, useAssistantProposals, type ProposalCard } from '../components/ai/AssistantProposals';
import { fillCopy } from '../lib/bookingTime';
import { ChatMarkdown } from '../components/journey/ChatMarkdown';
import { PanfiloAnswerHeader, PanfiloChatHeader, PanfiloComposer, PanfiloMessageActions, RoundMenu, type PanfiloMenuItem } from '../components/ai/PanfiloChat';
import { PanfiloOpeningShell } from '../components/ai/PanfiloOpeningShell';
import { useChatFollow } from '../hooks/useChatFollow';
import { useElementHeight } from '../hooks/useElementHeight';
import { getPanelOpening } from '../lib/panfiloDashboard';
import { DEFAULT_JOURNEY_TAB, parseJourneyTab, type JourneyTab } from '../lib/journeyTabs';
import { formatJourneyMoney } from '../lib/journeyMoney';
import { PageHeader } from '../components/ui/PageHeader';
import '../components/ui/listRows.css';
import { UiField, UiRow, UiSegmented } from '../components/ui/Surface';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { generateAI, getAiLanguageName } from '../lib/aiClient';
import {
  buildDiscoveryFastSystemPrompt,
  getDiscoveryOpening as discoveryOpeningFor,
  isDiscoveryUnderstandingConfirmed,
} from '../lib/panfiloDiscovery';
import { formatBrainInstructions, selectBrainInstructions, type BrainFeature, type BrainInstruction } from '../lib/panfiloBrain';
import { displayAssistantText, formatPromptToday } from '../lib/panfiloText';
import { EMPTY_PANFILO_CONVERSATION, isPanfiloClosedFor, readPanfiloConversation, usePanfiloAds } from '../lib/panfiloAds';
import { usePanfiloRequests } from '../lib/panfiloRequests';
import { PANFILO_UPDATE_MARKER, isPanfiloUpdateMessage, panfiloUpdateFacts, panfiloUpdateId } from '../lib/panfiloUpdates';
import { PanfiloRequestTracker } from '../components/panfilo/PanfiloRequestTracker';
import { CompactAdCard } from '../components/ads/CompactAdCard';
import { buildDocumentReviewPrompt } from '../lib/panfiloDocumentReview';
import {
  AssistantError,
  activateAiConversation,
  isAssistantOff,
  listAiConversations,
  reviewJourneyDocument,
  startAiConversation,
  type AiConversationSummary,
} from '../lib/aiAssistantClient';
import { CONVERSATION_LOAD_FAILURE, assistantErrorText } from '../lib/assistantTurnRetry';
import type { ChatBubble } from '../hooks/useAssistantTurn';
import { getMyUsageStatus, mergeUsageStatus, type AiUsageStatus } from '../lib/aiUsageClient';
import { AiUsageBanner, AiLimitInlineNotice } from '../components/ai/AiUsageBanner';
import { AssistantTurnNotice } from '../components/ai/AssistantTurnNotice';
import { uploadToR2, getSignedUrl, deleteFromR2 } from '../lib/storage';
import { AI_INLINE_FILE_ERROR_KEYS, prepareAiInlineFile } from '../lib/aiInlineFile';
import { useImageCropper } from '../components/useImageCropper';
import { cacheGet, cacheSet, cacheRemove } from '../lib/userCache';
import { differenceInDays, parseISO } from 'date-fns';
import { JourneyPrepTab } from '../components/journey/JourneyPrepTab';
import { JourneyFinancialTab } from '../components/journey/JourneyFinancialTab';
import { VISA_PROCESS_STAGES } from '../lib/visaProcessStages';
import { JourneyLogisticsTab } from '../components/journey/JourneyLogisticsTab';
import { JourneyExtraTab } from '../components/journey/JourneyExtraTab';
import { JourneyProgramsTab } from '../components/journey/JourneyProgramsTab';
import { JourneyMuseShell } from '../components/journey/JourneyMuseShell';
import { journeyTabForSurface, type JourneyMuseSurface } from '../lib/journeyExplore';
import { PanfiloAvatar } from '../components/PanfiloAvatar';
import { Avatar } from '../components/Avatar';
import { JourneyMeter } from '../components/journey/JourneyMeter';
import { Switch } from '../components/ui/Switch';
import { AddRow, TopicRow, ValueRow } from '../components/journey/JourneyRows';
import { JourneyCaseRows } from '../components/journey/JourneyCaseRows';
import { DocumentDetail, DocumentListRow } from '../components/journey/JourneyDocumentParts';
import { journeyScreen, journeyScreenTitle } from '../lib/journeyScreens';
import { journeyBlanksFromAccount, profileReadinessPercent } from '../lib/journeyAccountPrefill';

import { mediaSrc, platformUrl } from '../lib/platform';
import { useGoBack, useScreenBack } from '../hooks/useGoBack';
// The Relocação tab is the Intelligent Immigration Dashboard (the same view /relocation draws).
// Its cards, forms and Panfilo.ai panel load only when the member opens the tab.
const RelocationDashboardView = lazy(() => import('../components/relocation/RelocationDashboardView').then((m) => ({ default: m.RelocationDashboardView })));

const getAiInstance = () => {
  return {
    models: {
      generateContent: (params: { model: string; contents: any; config?: any }) =>
        generateAI(params)
    }
  };
};

interface JourneyProfile {
  id: string;
  origin_country: string;
  destination_country: string;
  visa_type: string;
  current_status: string;
  financial_capacity: number;
  initial_budget: number;
  budget_currency: string;
  travel_date: string | null;
  purpose: string;
  
  // A. Dados Pessoais
  full_name?: string;
  date_of_birth?: string;
  nationality?: string;
  marital_status?: string;
  number_of_dependents?: number;

  // B. Localização Atual
  current_country?: string;
  current_city?: string;
  legal_status?: string;
  has_been_in_destination_country?: boolean;

  // C. Educação
  education_level?: string;
  field_of_study?: string;
  institution_name?: string;
  graduation_year?: string;

  // D. Experiência Profissional
  current_job_title?: string;
  years_of_experience?: number;
  professional_field?: string;
  has_job_offer_in_destination?: boolean;

  // E. Situação Financeira
  monthly_income_range?: string;
  savings_range?: string;
  has_sponsor?: boolean;

  // F. Histórico de Imigração
  previous_visa_refusal?: boolean;
  previous_deportation?: boolean;
  previous_illegal_entry?: boolean;
  has_valid_visa?: boolean;

  // G. Propósito (Structured)
  goal_type?: string;
  timeline?: string;

  // Which Home-tab entry path the user picked ('has_plans' | 'exploring'); free-text in the DB.
  planning_stage?: string | null;

  // AI Fields — free-text column in the DB; consumers compare against known values.
  risk_level?: string;

  // Which of the 11 canonical /process guide stages the user is on. Kept in sync
  // automatically from real progress below — see the auto-stage effect.
  current_stage?: string | null;
}

interface JourneyDocument {
  id: string;
  title: string;
  description: string;
  level: number;
  is_completed: boolean;
  image_url: string | null;
  storage_path?: string;
  /** Private R2 key of the file in the DB (image_url only ever holds a display URL). */
  storage_key?: string | null;
  /** Set only by the server's signed verdict — the one approval that cannot be forged. */
  ai_verified?: boolean;
  analysis_result: string | null;
  // Free-text column in the DB; consumers compare against known values.
  status: string;
  ai_feedback: string | null;
  is_pinned?: boolean;
  ai_suggestions: string[] | null;
}

/**
 * `journey_documents.ai_feedback` / `.ai_suggestions` are jsonb columns, so Supabase types
 * them as the opaque `Json`. Narrow a fetched row into the shape the UI renders: feedback as
 * a string, suggestions as a string array.
 */
// Links inside Panfilo.ai's replies: platform pages open in the app, the rest in a new tab.
const discoveryMarkdownComponents = { a: PanfiloLink };

// Translation keys the discovery chat's loading indicator cycles through while waiting
// for the first token — the label rotates through a few verbs rather than sitting still.
const DISCOVERY_LOADING_VERB_KEYS = [
  'panfiloThinking',
  'panfiloAnalyzing',
  'panfiloOrganizing',
  'panfiloResearching',
  'panfiloSimplifying',
  'panfiloPreparing',
];

function toJourneyDocument(row: any): JourneyDocument {
  return {
    ...row,
    status: row.status ?? 'pending',
    is_completed: row.is_completed ?? false,
    description: row.description ?? '',
    ai_feedback: typeof row.ai_feedback === 'string' ? row.ai_feedback : null,
    ai_suggestions: Array.isArray(row.ai_suggestions) ? row.ai_suggestions.map(String) : null,
  };
}

interface JourneyExpense {
  id: string;
  description: string;
  category: string;
  amount: number;
  currency: string;
  date: string;
}

interface JourneyTask {
  id: string;
  title: string;
  due_date: string | null;
  is_completed: boolean;
}

interface JourneyCourse {
  id: string;
  name: string;
  institution: string;
  start_date: string | null;
  end_date: string | null;
  status: string;
}

interface JourneyEmergencyContact {
  id: string;
  name: string;
  phone: string;
  type: string;
}

interface JourneyPackingItem {
  id: string;
  item: string;
  category: string;
  is_packed: boolean;
}

interface JourneyArrivalStep {
  id: string;
  step: string;
  is_completed: boolean;
}

/** The level a new document belongs to, as the add-document dialog offers it: 1 = Origem, 2 = Destino. */
const DOCUMENT_LEVEL_CHOICES = ['1', '2'] as const;
type DocumentLevelChoice = (typeof DOCUMENT_LEVEL_CHOICES)[number];
const MARITAL_STATUS_OPTIONS = ['Solteiro(a)', 'Casado(a)', 'Divorciado(a)', 'Viúvo(a)', 'União Estável'];
const LEGAL_STATUS_OPTIONS = ['Legal', 'Turista', 'Irregular', 'Residente', 'Outro'];
const EDUCATION_LEVEL_OPTIONS = ['Ensino Médio', 'Bacharelado', 'Mestrado', 'Doutorado', 'Curso Técnico', 'Outro'];
const GOAL_TYPE_OPTIONS = ['Estudo', 'Trabalho', 'Turismo', 'Reagrupamento Familiar', 'Investimento'];
const TIMELINE_OPTIONS = ['Urgente', '3 meses', '6 meses', '1 ano+'];
const CURRENT_STATUS_OPTIONS = ['Planejamento', 'Documentação', 'Visto Aplicado', 'Aprovado', 'Em Viagem'];
const parseMoneyValue = (val?: string) => {
  if (!val) return { currency: '', amount: '' };
  const match = val.trim().match(/^(\S+)\s*(.*)$/);
  if (!match) return { currency: '', amount: val.trim() };
  return { currency: match[1], amount: match[2] };
};
const formatMoneyValue = (currency: string, amount: string) => {
  const c = currency.trim();
  const a = amount.trim();
  return [c, a].filter(Boolean).join(' ');
};

const JOURNEY_CACHE = {
  data: null as any | null,
  timestamp: 0,
  userId: null as string | null
};
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes (in-memory hot layer)
// Persistent layer: survives closing the window. 30 min keeps the cached signed
// document URLs (valid 1h) safely inside their lifetime. Per-user namespaced and
// purged on sign-out by AuthContext — see src/lib/userCache.ts for the rules.
const JOURNEY_PERSIST_KEY = 'journey';
const JOURNEY_PERSIST_TTL = 30 * 60 * 1000;

const invalidateJourneyCache = (userId?: string | null) => {
  JOURNEY_CACHE.timestamp = 0;
  cacheRemove(userId ?? JOURNEY_CACHE.userId, JOURNEY_PERSIST_KEY);
};

/** Waits before the session line's usage is read again after a failed read (one entry per extra attempt). */
const USAGE_RETRY_DELAYS_MS = [2500, 8000];

export function MyJourneyPage() {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const { session, profile: account, signOut } = useAuth();
  const warmJourney =
    session?.user?.id &&
    JOURNEY_CACHE.userId === session.user.id &&
    JOURNEY_CACHE.data &&
    Date.now() - JOURNEY_CACHE.timestamp < CACHE_TTL
      ? JOURNEY_CACHE.data
      : null;
  const [loading, setLoading] = useState(() => !warmJourney);
  const [user, setUser] = useState<any>(() => session?.user || null);
  const [profile, setProfile] = useState<JourneyProfile | null>(() => warmJourney?.profile || null);
  const [documents, setDocuments] = useState<JourneyDocument[]>(() => warmJourney?.documents || []);
  const [expenses, setExpenses] = useState<JourneyExpense[]>(() => warmJourney?.expenses || []);
  const [tasks, setTasks] = useState<JourneyTask[]>(() => warmJourney?.tasks || []);
  const [notes, setNotes] = useState<string>(() => warmJourney?.notes || '');
  const [courses, setCourses] = useState<JourneyCourse[]>(() => warmJourney?.courses || []);
  const [emergencyContacts, setEmergencyContacts] = useState<JourneyEmergencyContact[]>(() => warmJourney?.emergencyContacts || []);
  const [packingList, setPackingList] = useState<JourneyPackingItem[]>(() => warmJourney?.packingList || []);
  const [arrivalChecklist, setArrivalChecklist] = useState<JourneyArrivalStep[]>(() => warmJourney?.arrivalChecklist || []);
  const [aiInstructions, setAiInstructions] = useState<any[]>([]);
  // Guards the DB-sync effects below from firing with locally-seeded (localStorage) state
  // before fetchData has loaded the real values from journey_ai_outputs.
  const aiOutputsLoadedRef = useRef(false);
  
  // The address is the one source of the open tab: a link to /my-journey?tab=documents opens it from
  // anywhere — another page, a card of the Relocação tab, Panfilo.ai's chat — and switching tabs
  // rewrites `?tab=` in place (no history entry per tab, as before; the scroll stays where it is).
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = parseJourneyTab(searchParams.get('tab'));
  const pageMountedRef = useRef(true);
  useEffect(() => {
    pageMountedRef.current = true;
    return () => { pageMountedRef.current = false; };
  }, []);
  const setActiveTab = useCallback((tab: JourneyTab) => {
    // A handler that finishes after the member left the page (an analysis, a reset) must not bring them back.
    if (!pageMountedRef.current) return;
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      // A tool opens on its own list: the screen of the one before does not follow.
      next.delete('screen');
      next.delete('doc');
      if (tab === DEFAULT_JOURNEY_TAB) next.delete('tab');
      else next.set('tab', tab);
      return next;
    }, { replace: true });
  }, [setSearchParams]);
  // A tool's inner screen, as Settings has `?section=`: a row of the tool's list opens it (Back returns to the list, and
  // another page can link straight to one). `doc` names the document of the Documents tool's own screen.
  const openScreen = useCallback((next: string | null, docId?: string) => {
    setSearchParams((previous) => {
      const params = new URLSearchParams(previous);
      if (next) params.set('screen', next); else params.delete('screen');
      if (next && docId) params.set('doc', docId); else params.delete('doc');
      return params;
    });
  }, [setSearchParams]);
  const openToolScreen = useCallback((tab: JourneyTab, screenName: string) => {
    if (!pageMountedRef.current) return;
    setSearchParams((previous) => {
      const params = new URLSearchParams(previous);
      params.set('tab', tab);
      params.set('screen', screenName);
      params.delete('doc');
      return params;
    });
  }, [setSearchParams]);
  // A tool or one of its screens opens at the top (the owner, 2026-10-06: pages always do); only the browser's own
  // Back and Forward restore a place.
  const viewKey = `${activeTab}|${searchParams.get('screen') ?? ''}|${searchParams.get('doc') ?? ''}`;
  const shownView = useRef(viewKey);
  useEffect(() => {
    if (shownView.current === viewKey) return;
    shownView.current = viewKey;
    window.scrollTo({ top: 0 });
  }, [viewKey]);
  // A card that sends the member to another tab (the Relocação tab's documents and expenses) also
  // brings the tab strip into view: the new tab starts where its content starts, not mid-page.
  const tabStripRef = useRef<HTMLElement | null>(null);
  const journeyTools: ReadonlyArray<{ id: Exclude<JourneyTab, 'overview'>; label: string; icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }> }> = [
    { id: 'relocation', label: t('relocTab'), icon: Plane },
    { id: 'planning', label: t('stagePlanning'), icon: Compass },
    { id: 'documents', label: t('documents'), icon: FileText },
    { id: 'financial', label: t('financialControl'), icon: DollarSign },
    { id: 'prep', label: t('interviewPrep'), icon: Mic },
    { id: 'logistics', label: t('logistics'), icon: Briefcase },
    { id: 'programs', label: t('programs'), icon: Award },
    { id: 'extra', label: t('more'), icon: Plus },
  ];
  const journeyToolLabel = journeyTools.find((tool) => tool.id === activeTab)?.label ?? t('myJourney');
  const openTabFromCard = useCallback((tab: JourneyTab) => {
    setActiveTab(tab);
    window.requestAnimationFrame(() => tabStripRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }, [setActiveTab]);
  const [editProfileData, setEditProfileData] = useState<Partial<JourneyProfile>>({});
  const [isProfileWizardOpen, setIsProfileWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState(0);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  // Panfilo.ai "discovery" chat — inline card for users who chose "I don't have an idea yet"
  // on the Home tab. Guides them one question at a time instead of a form.
  const [discoveryMessages, setDiscoveryMessages] = useJourneyPanfiloMessages();
  const [discoveryInput, setDiscoveryInput] = useState('');
  // AI usage snapshot (plan session/week allowance + credit balance) shown in the chat header —
  // refreshed whenever the chat opens and after every exchange, since each message the
  // assistant sends spends usage.
  const [discoveryAiUsage, setDiscoveryAiUsage] = useState<AiUsageStatus | null>(null);
  // Cycles the loading label ("A pensar...", "A analisar...", etc.) while waiting for the
  // first token, so a long wait reads as work in progress rather than a frozen label.
  const [discoveryLoadingVerbIndex, setDiscoveryLoadingVerbIndex] = useState(0);
  // Handed over by the Home's Panfilo.ai box (lib/panfiloLaunch.ts: the member's words, or just a tap on its avatar
  // and name): the chat is open and full screen from the very first frame, never the page first and the chat after.
  const location = useLocation();
  const launchMessage = readPanfiloStart(location.state);
  const launchJobId = readPanfiloJobId(location.state);
  const launchRequested = launchMessage !== null || readPanfiloOpen(location.state);
  const [isDiscoveryChatOpen, setIsDiscoveryChatOpen] = useState(launchRequested);
  const isDiscoveryExpanded = panfiloJourneyShowsStage(location.pathname);
  // Muse shell: chat is the primary surface; other journey tabs open from bottom nav / library.
  const [museSurface, setMuseSurface] = useState<JourneyMuseSurface>(() =>
    activeTab === 'documents' ? 'documents'
      : activeTab === 'planning' ? 'ideas'
        : activeTab === 'relocation' ? 'goals'
          : activeTab === 'overview' ? 'chat'
            : 'library',
  );
  const [museConversations, setMuseConversations] = useState<AiConversationSummary[]>([]);
  const [museSearch, setMuseSearch] = useState('');
  const [activeMuseConversationId, setActiveMuseConversationId] = useState<string | null>(null);
  // Must stay above every early return (loading / launch shell): declaring it after
  // JourneySkeleton made React throw on the loading→ready transition (#719 chat-first).
  const openMuseMenuRef = useRef<() => void>(() => {});
  // A hand-over that never completes (the page's data or the history cannot be read) is not waited for forever.
  const [launchGaveUp, setLaunchGaveUp] = useState(false);
  useEffect(() => {
    if (!launchRequested) return undefined;
    const timer = window.setTimeout(() => setLaunchGaveUp(true), 12_000);
    return () => window.clearTimeout(timer);
  }, [launchRequested]);
  // Starred assistant messages — real DB rows (journey_chat_starred_messages,
  // shared with the interview-prep chat's own starring), not local-only state.
  const [discoveryStarredIds, setDiscoveryStarredIds] = useState<Set<string>>(new Set());
  const [showDiscoveryStarredOnly, setShowDiscoveryStarredOnly] = useState(false);
  // After confirm/dismiss, ask Panfilo to continue (wired once handleSendDiscoveryMessage exists).
  const continueAfterSocialCardRef = useRef<(proposal: ProposalCard, kind: 'confirmed' | 'dismissed') => void>(() => {});
  // The changes Panfilo.ai proposes in this chat (a task, a milestone, a budget item, the relocation
  // plan): cards the member confirms — nothing is written on the model's say-so. The tools write
  // the same tables the tabs read, so an applied change refreshes the page's data in place.
  const assistantProposals = useAssistantProposals({
    userId: user?.id,
    onApplied: (proposal) => {
      if (user?.id) {
        invalidateJourneyCache(user.id);
        void fetchData(user.id, { silent: true });
      }
      continueAfterSocialCardRef.current(proposal as ProposalCard, 'confirmed');
    },
  });
  const proposalCards = (cards: ProposalCard[]) => (
    <AssistantProposalCards
      proposals={cards}
      applying={assistantProposals.applying}
      onApply={(proposal) => void assistantProposals.apply(proposal)}
      onDismiss={(token) => {
        const card = assistantProposals.proposals.find((item) => item.token === token);
        assistantProposals.dismiss(token);
        if (card) continueAfterSocialCardRef.current(card, 'dismissed');
      }}
      onReprepare={(proposal, args) => void assistantProposals.reprepare(proposal, args)}
    />
  );
  // Modo PANFILO.ai: the requests Panfilo.ai sent for the member (src/lib/panfiloRequests.ts). While one
  // is open the tracker sits above the chat's messages and the sponsored card stays closed.
  const panfiloRequests = usePanfiloRequests();
  // A request's card unfolded above the chat: it takes the messages' room down to the input (PanfiloRequestTracker).
  const [discoveryTrackerExpanded, setDiscoveryTrackerExpanded] = useState(false);
  // A prompt to send as soon as the chat is open (the Relocação tab's "Resumo do dia"), and the
  // card the chat opened from another tab has to scroll to.
  const [pendingAssistantPrompt, setPendingAssistantPrompt] = useState<string | null>(null);
  // The member's words from the Home's "Organizar o meu processo de viagem" (lib/panfiloLaunch.ts):
  // taken once the page and the chat's history are read, then cleared from the navigation.
  const navigate = useNavigate();
  const leavePage = useGoBack('/');
  const screenBack = useScreenBack();
  const [discoveryHistoryReady, setDiscoveryHistoryReady] = useState(false);
  const launchStageAsked = useRef(false);
  const launchHandled = useRef(false);
  // Leaving the panel: the Home's "Continuar a organizar o processo" is checked again next time.
  const panfiloQueryClient = useQueryClient();
  useEffect(() => () => {
    void panfiloQueryClient.invalidateQueries({ queryKey: queryKeys.panfilo.all });
  }, [panfiloQueryClient]);
  const [scrollToChat, setScrollToChat] = useState(false);
  const discoveryChatCardRef = useRef<HTMLDivElement>(null);
  // The Panfilo.ai chat, opened in place and not expanded, is as tall as the card of tools under it (owner, 2026-11-01).
  const [measureToolsCard, toolsCardHeight] = useElementHeight<HTMLElement>();

  // What the session line under the chat's input draws. A read that fails is tried again, twice, a little later each
  // time: the line is always on the input, and a dropped request must not leave it empty until the member leaves the page.
  const refreshDiscoveryUsage = async (attempt = 0) => {
    try {
      const status = await getMyUsageStatus();
      setDiscoveryAiUsage((previous) => mergeUsageStatus(previous, status));
    } catch (err) {
      console.error('Error loading AI usage status:', err);
      const wait = USAGE_RETRY_DELAYS_MS[attempt];
      if (wait !== undefined) window.setTimeout(() => void refreshDiscoveryUsage(attempt + 1), wait);
    }
  };

  // Declared after isDiscoveryChatOpen on purpose: reading a `const` from above its own
  // declaration would hit the temporal dead zone and crash the whole page at render.
  useEffect(() => {
    if (!isDiscoveryChatOpen || !user?.id) return;
    void refreshDiscoveryUsage();
  }, [isDiscoveryChatOpen, user?.id]);
  // Values being typed into the inline profile field(s) Panfilo.ai last asked for —
  // keyed by field name, since a single message can request more than one.
  const [fieldRequestDrafts, setFieldRequestDrafts] = useState<Record<string, string>>({});
  // For fields with a yes/no gate (e.g. "do you have dependents?"): whether "Sim" was
  // clicked for that field, revealing the real input below. Keyed by field name.
  const [fieldGatesPassed, setFieldGatesPassed] = useState<Record<string, boolean>>({});
  // The chat's turns: the question on screen at once, the answer as it streams, the automatic
  // retries, and the red row with what stopped it (src/hooks/useAssistantTurn.ts). It outlives
  // the page: leaving and coming back finds the question, its answer, or its row.
  const discoveryTurn = useJourneyPanfiloTurn();
  const isDiscoverySending = discoveryTurn.sending;
  const discoveryAwaitingFirstToken = discoveryTurn.awaitingFirstToken;
  // Which backend this account's discovery chat uses — decided by the server (flag
  // AI_ASSISTANT_V2): 'v2' keeps the prompt, the history (EU Durable Object) and the token
  // metering on the server; 'legacy' is the /api/chat path with history in Postgres.
  // 'unknown' until the server answers either way.
  const discoveryEngineRef = discoveryTurn.engineRef;
  // The conversation as stored before v2 (journey_discovery_messages): on screen only on the legacy path.
  const storedDiscoveryRowsRef = useRef<ChatBubble[]>([]);
  const showStoredDiscoveryRows = (rows: Array<{ role: string; content: string }> | null) => {
    storedDiscoveryRowsRef.current = (rows ?? [])
      .filter((row): row is { role: 'user' | 'assistant'; content: string } => row.role === 'user' || row.role === 'assistant')
      .map((row) => ({ id: crypto.randomUUID(), role: row.role, content: row.content }));
    if (discoveryEngineRef.current === 'legacy' && storedDiscoveryRowsRef.current.length > 0) {
      setDiscoveryMessages(discoveryTurn.keepPending(storedDiscoveryRowsRef.current));
    }
  };
  // Read apart from the page's data, so a slow assistant never holds the page. When it cannot be
  // read the chat says so, with a button to read it again, and sends nothing meanwhile. The flag says
  // the read came back (with a conversation or not): what opens the chat from a link waits for it.
  const loadDiscoveryConversation = async () => {
    const loaded = await discoveryTurn.load();
    setDiscoveryHistoryReady(true);
    if (!loaded) return;
    if ('messages' in loaded) {
      // An account with no conversation yet keeps what is on screen (an opening it just started).
      if (loaded.messages.length > 0) setDiscoveryMessages(loaded.messages);
    } else if (storedDiscoveryRowsRef.current.length > 0) {
      setDiscoveryMessages(discoveryTurn.keepPending(storedDiscoveryRowsRef.current));
    }
  };


  // Which of this user's messages are starred, across BOTH Panfilo.ai chats
  // (this discovery chat and the interview-prep one) — same table, message
  // ids are globally-unique client UUIDs so there's no collision.
  useEffect(() => {
    if (!user?.id) {
      setDiscoveryStarredIds(new Set());
      return;
    }
    let cancelled = false;
    supabase
      .from('journey_chat_starred_messages')
      .select('message_id')
      .eq('user_id', user.id)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) { console.error('Error loading starred messages:', error); return; }
        setDiscoveryStarredIds(new Set((data || []).map((r: any) => r.message_id)));
      });
    return () => { cancelled = true; };
  }, [user?.id]);

  const handleToggleDiscoveryStar = async (messageId: string) => {
    if (!user?.id) return;
    const wasStarred = discoveryStarredIds.has(messageId);
    setDiscoveryStarredIds((prev) => {
      const next = new Set(prev);
      if (wasStarred) next.delete(messageId); else next.add(messageId);
      return next;
    });
    try {
      if (wasStarred) {
        const { error } = await supabase
          .from('journey_chat_starred_messages')
          .delete()
          .eq('user_id', user.id)
          .eq('message_id', messageId);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('journey_chat_starred_messages')
          .insert({ user_id: user.id, message_id: messageId });
        if (error) {
          if (error.code === '23505') return; // already starred — optimistic state already correct
          throw error;
        }
      }
    } catch (err) {
      console.error('Error toggling starred message:', err);
      setDiscoveryStarredIds((prev) => {
        const next = new Set(prev);
        if (wasStarred) next.add(messageId); else next.delete(messageId);
        return next;
      });
    }
  };

  // Fired alongside every action that wipes this chat's own messages — there's
  // no FK cascade from journey_chat_starred_messages down to the individual
  // journey_discovery_messages rows (message_id is a client-generated uuid,
  // not that table's own bigint id), so this is the app-level equivalent.
  // Scoped to THIS chat's own message ids (passed in from the current
  // discoveryMessages before it's cleared) — journey_chat_starred_messages is
  // shared with the interview-prep chat, so a blanket delete-all-for-user
  // would wipe that chat's stars too.
  const clearStarredMessages = async (messageIds: string[]) => {
    if (messageIds.length > 0) {
      setDiscoveryStarredIds((prev) => {
        const next = new Set(prev);
        messageIds.forEach((id) => next.delete(id));
        return next;
      });
    }
    setShowDiscoveryStarredOnly(false);
    if (!user?.id || messageIds.length === 0) return;
    const { error } = await supabase
      .from('journey_chat_starred_messages')
      .delete()
      .eq('user_id', user.id)
      .in('message_id', messageIds);
    if (error) console.error('Error clearing starred messages:', error);
  };

  // Rotate the loading verb every ~1.6s for as long as we're waiting on the first token.
  useEffect(() => {
    if (!discoveryAwaitingFirstToken) {
      setDiscoveryLoadingVerbIndex(0);
      return;
    }
    const interval = setInterval(() => {
      setDiscoveryLoadingVerbIndex(i => (i + 1) % DISCOVERY_LOADING_VERB_KEYS.length);
    }, 1600);
    return () => clearInterval(interval);
  }, [discoveryAwaitingFirstToken]);

  // Lock document scroll only while the Panfilo chat page fills the Painel. On Library /
  // Planning / tools the Muse body is the scroller — locking the document froze every tab.
  useScrollLock(
    isDiscoveryExpanded && museSurface === 'chat' && isDiscoveryChatOpen,
    'MyJourneyDiscovery',
  );

  const accountPrefill = React.useMemo(
    () => journeyBlanksFromAccount(profile, account),
    [profile, account],
  );
  const completionPercentage = React.useMemo(
    () => profileReadinessPercent(profile, account),
    [profile, account],
  );

  useEffect(() => {
    if (loading || !profile || Object.keys(accountPrefill).length === 0) return;
    void handleUpdateProfile(accountPrefill);
    // The saved row clears the blanks, so this runs once per empty field.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, profile, accountPrefill]);

  // Auto-advances the /process guide's current stage from real progress made in the
  // journey — no manual marking needed. The "current" stage is always the first one
  // in the sequence that isn't done yet. Where the data can't distinguish between a
  // few neighbouring stages (e.g. the visa application/interview/consular-review/
  // receive block, which only has one boolean signal — has_valid_visa), they share
  // that signal and advance together.
  useEffect(() => {
    if (loading || !user?.id || !profile) return;
    const level1Docs = documents.filter((d) => d.level === 1);
    const level1Done = level1Docs.length > 0 && level1Docs.every((d) => d.is_completed);
    const packingDone = packingList.length > 0 && packingList.every((p) => p.is_packed);
    const arrivalStarted = arrivalChecklist.length > 0 && arrivalChecklist.some((s) => s.is_completed);
    const arrivalDone = arrivalChecklist.length > 0 && arrivalChecklist.every((s) => s.is_completed);
    const stageDone: Record<string, boolean> = {
      planning: !!(profile.destination_country && profile.visa_type) && completionPercentage >= 80,
      passport: level1Done,
      gather_documents: level1Done,
      apply_visa: !!profile.has_valid_visa,
      interview_biometrics: !!profile.has_valid_visa,
      consular_review: !!profile.has_valid_visa,
      receive_visa: !!profile.has_valid_visa,
      prepare_trip: packingDone,
      checkin_boarding: arrivalStarted,
      immigration_destination: arrivalDone,
      country_entry: arrivalDone,
    };
    const firstIncomplete = VISA_PROCESS_STAGES.findIndex((s) => !stageDone[s.id]);
    const autoStage = VISA_PROCESS_STAGES[firstIncomplete === -1 ? VISA_PROCESS_STAGES.length - 1 : firstIncomplete].id;
    if (autoStage !== profile.current_stage) {
      supabase.from('journey_profiles').update({ current_stage: autoStage }).eq('id', user.id)
        .then(({ error }) => {
          if (!error) setProfile((prev) => (prev ? { ...prev, current_stage: autoStage } : prev));
        });
    }
  }, [
    loading, user?.id, profile, documents, packingList, arrivalChecklist, completionPercentage,
  ]);

  const docMetrics = React.useMemo(() => {
    const l1 = documents.filter(d => d.level === 1);
    const l2 = documents.filter(d => d.level === 2);
    return {
      l1,
      l2,
      // A validated document is an approved one the member confirmed: it counts as approved everywhere.
      l1Approved: l1.filter(d => d.status === 'approved' || d.status === 'validated'),
      l1Pending: l1.filter(d => !d.is_completed),
      l1NotUploaded: l1.filter(d => !d.image_url),
      l1Rejected: l1.filter(d => d.status === 'rejected'),
      l1PendingApproval: l1.filter(d => d.status !== 'approved' && d.status !== 'validated'),
      l2PendingApproval: l2.filter(d => d.status !== 'approved' && d.status !== 'validated')
    };
  }, [documents]);

  const PROFILE_WIZARD_STEPS = [
    { id: 'personal', label: t('personalData'), icon: User },
    { id: 'goal', label: t('myPurpose'), icon: Heart },
    { id: 'basic', label: t('basicInformation'), icon: Globe },
    { id: 'location', label: t('currentLocation'), icon: MapPin },
    { id: 'education', label: t('educationField'), icon: GraduationCap },
    { id: 'professional', label: t('professionalExperience'), icon: Briefcase },
    { id: 'financial', label: t('financialSituation'), icon: DollarSign },
    { id: 'history', label: t('immigrationHistory'), icon: Shield },
  ];

  const handleOpenProfileWizard = () => {
    if (profile) {
      setEditProfileData({ ...profile, ...journeyBlanksFromAccount(profile, account) });
    }
    setWizardStep(0);
    setIsProfileWizardOpen(true);
  };

  // Localized opening question for the Panfilo.ai discovery chat (shared with the Worker,
  // which stores the same text as a v2 conversation's first message).
  // The server opens a new conversation with the same text (worker/ai/panelTurn.ts picks it from the
  // same planning_stage), so what is shown here is what a reload shows.
  const getDiscoveryOpening = () => (profile?.planning_stage === 'exploring' ? discoveryOpeningFor(language) : getPanelOpening(language));

  // How each profile field is rendered when Panfilo.ai asks for it inside the chat.
  type DiscoveryFieldKind = 'text' | 'textarea' | 'number' | 'date' | 'select' | 'boolean';
  const DISCOVERY_FIELD_SPECS: Record<string, { labelKey: string; kind: DiscoveryFieldKind; options?: string[]; yesNoGate?: boolean; placeholderKey?: string }> = {
    full_name: { labelKey: 'fullNameField', kind: 'text' },
    date_of_birth: { labelKey: 'dateOfBirth', kind: 'date' },
    nationality: { labelKey: 'nationality', kind: 'text' },
    marital_status: { labelKey: 'maritalStatus', kind: 'select', options: MARITAL_STATUS_OPTIONS },
    // Asked as "do you have dependents?" first — only reveals the number input on "Sim".
    number_of_dependents: { labelKey: 'dependents', kind: 'number', yesNoGate: true },
    goal_type: { labelKey: 'goalsObjective', kind: 'select', options: GOAL_TYPE_OPTIONS },
    timeline: { labelKey: 'timeExpectation', kind: 'select', options: TIMELINE_OPTIONS },
    purpose: { labelKey: 'detailedReport', kind: 'textarea', placeholderKey: 'detailedReportExample' },
    origin_country: { labelKey: 'originCountry', kind: 'text' },
    destination_country: { labelKey: 'destinationCountry', kind: 'text' },
    visa_type: { labelKey: 'visaType', kind: 'text' },
    current_status: { labelKey: 'currentSituation', kind: 'select', options: CURRENT_STATUS_OPTIONS },
    current_country: { labelKey: 'currentCountry', kind: 'text' },
    current_city: { labelKey: 'currentCity', kind: 'text' },
    legal_status: { labelKey: 'currentLegalStatus', kind: 'select', options: LEGAL_STATUS_OPTIONS },
    has_been_in_destination_country: { labelKey: 'beenToDestination', kind: 'boolean' },
    education_level: { labelKey: 'educationLevelLabel2', kind: 'select', options: EDUCATION_LEVEL_OPTIONS },
    field_of_study: { labelKey: 'fieldOfStudy', kind: 'text' },
    institution_name: { labelKey: 'institutionName', kind: 'text' },
    current_job_title: { labelKey: 'currentRole', kind: 'text' },
    years_of_experience: { labelKey: 'yearsExpShort', kind: 'number' },
    professional_field: { labelKey: 'professionalField', kind: 'text' },
    has_job_offer_in_destination: { labelKey: 'hasJobOfferDestination', kind: 'boolean' },
    monthly_income_range: { labelKey: 'monthlyIncome', kind: 'text' },
    savings_range: { labelKey: 'availableSavings', kind: 'text' },
    has_sponsor: { labelKey: 'hasSponsorQ', kind: 'boolean' },
    previous_visa_refusal: { labelKey: 'visaRefusedBefore', kind: 'boolean' },
    previous_deportation: { labelKey: 'alreadyDeported', kind: 'boolean' },
    previous_illegal_entry: { labelKey: 'previousIllegalEntry', kind: 'boolean' },
    has_valid_visa: { labelKey: 'hasValidVisa', kind: 'boolean' },
  };

  // Pulls every [FIELD_REQUEST]{"field":"..."}[/FIELD_REQUEST] marker out of an assistant
  // message (there can be more than one, when several profile fields relate to the same
  // question). The markers are never shown — each becomes a real input rendered under
  // the message for the user to fill in.
  const extractFieldRequests = (content: string): { cleanContent: string; fields: string[] } => {
    const regex = /\[FIELD_REQUEST\]([\s\S]*?)\[\/FIELD_REQUEST\]/gi;
    const fields: string[] = [];
    const cleanContent = content.replace(regex, (_, body) => {
      try {
        const parsed = JSON.parse(body.trim());
        const field = typeof parsed?.field === 'string' ? parsed.field : null;
        // Only ever honour a field from the wizard whitelist, and never the same field twice.
        if (field && DISCOVERY_FIELD_SPECS[field] && !fields.includes(field)) fields.push(field);
      } catch {
        // Malformed marker — ignore it, still strip it from the displayed text.
      }
      return '';
    }).trim();
    return { cleanContent, fields };
  };

  // Pulls every [FIELD_SET]{"field":"...","value":"..."}[/FIELD_SET] marker out of an
  // assistant message. Unlike [FIELD_REQUEST] (which renders an input for the *user* to
  // fill), this is for values the model already extracted and confirmed from the user's
  // own free-text reply ("David Cumbo, 15 de Dezembro de 1998, sou solteiro..." typed
  // straight into the chat instead of the inline widget) — those values would otherwise
  // never reach journey_profiles at all, since handleUpdateProfile only ever ran from
  // handleSubmitDiscoveryField(s), which requires the user to interact with a rendered
  // field. This persists immediately, no user interaction required.
  const extractFieldSets = (content: string): { cleanContent: string; sets: { field: string; value: string }[] } => {
    const regex = /\[FIELD_SET\]([\s\S]*?)\[\/FIELD_SET\]/gi;
    const sets: { field: string; value: string }[] = [];
    const seenFields = new Set<string>();
    const cleanContent = content.replace(regex, (_, body) => {
      try {
        const parsed = JSON.parse(String(body).trim());
        const field = typeof parsed?.field === 'string' ? parsed.field : null;
        const value = typeof parsed?.value === 'string' ? parsed.value.trim() : '';
        if (field && DISCOVERY_FIELD_SPECS[field] && value && !seenFields.has(field)) {
          seenFields.add(field);
          sets.push({ field, value });
        }
      } catch {
        // Malformed marker — ignore it, still strip it from the displayed text.
      }
      return '';
    }).trim();
    return { cleanContent, sets };
  };

  // Pulls a [DOCUMENT_REQUEST][...][/DOCUMENT_REQUEST] JSON array out of an assistant
  // message — one or more documents Panfilo.ai decided the user needs. The marker is
  // never shown; the documents it lists are created straight into the Documents tab.
  const extractDocumentRequest = (content: string): { cleanContent: string; docs: { title: string; description: string; level: number }[] | null } => {
    const regex = /\[DOCUMENT_REQUEST\]([\s\S]*?)\[\/DOCUMENT_REQUEST\]/gi;
    const docs: { title: string; description: string; level: number }[] = [];
    const seenTitles = new Set<string>();
    const cleanContent = content.replace(regex, (_, body) => {
      try {
        const parsed = JSON.parse(String(body).trim());
        const list = Array.isArray(parsed) ? parsed : [parsed];
        list.forEach((document: any) => {
          const title = typeof document?.title === 'string' ? document.title.trim() : '';
          const normalizedTitle = title.toLowerCase();
          if (!title || seenTitles.has(normalizedTitle)) return;
          seenTitles.add(normalizedTitle);
          docs.push({
            title,
            description: typeof document.description === 'string' ? document.description.trim() : '',
            level: document.level === 2 ? 2 : 1,
          });
        });
      } catch {
        // Strip malformed internal metadata from the visible conversation.
      }
      return '';
    }).trim();
    return { cleanContent, docs: docs.length > 0 ? docs : null };
  };

  // Pulls a [YESNO_CHECK][/YESNO_CHECK] marker out of an assistant message — a plain
  // conversational yes/no check that is NOT tied to any profile field (e.g. "do you
  // understand how emigration works?"). Answering just continues the conversation.
  const extractYesNoCheck = (content: string): { cleanContent: string; hasCheck: boolean } => {
    // Tolerant on purpose: matches the marker even if the model adds stray content
    // between the tags or drops the closing tag, so a slightly-off model output never
    // leaves dead marker text on screen instead of real buttons.
    const regex = /\[YESNO_CHECK\](?:[\s\S]*?\[\/YESNO_CHECK\])?/i;
    const hasCheck = regex.test(content);
    return { cleanContent: content.replace(regex, '').trim(), hasCheck };
  };

  // Pulls the content wrapped in [FINAL_PLAN][/FINAL_PLAN] out of an assistant message —
  // the real, agreed-upon plan Panfilo.ai writes once it has enough information (see the
  // "RESUMO FINAL" instructions in discoverySystemPrompt). Unlike the other markers, the
  // wrapped text stays visible in the chat — only the tags themselves are invisible; the
  // extracted copy is what gets saved and shown on the Planejamento tab.
  const extractFinalPlan = (content: string): { cleanContent: string; plan: string | null } => {
    const regex = /\[FINAL_PLAN\]([\s\S]*?)\[\/FINAL_PLAN\]/i;
    const match = content.match(regex);
    if (!match) return { cleanContent: content, plan: null };
    const plan = match[1].trim();
    return { cleanContent: content.replace(regex, plan), plan: plan || null };
  };

  // The yes/no buttons exist for exactly ONE thing: the opening "do you understand how
  // emigration works?" check. The model keeps re-emitting the marker for ordinary open
  // questions ("which of these two appeals to you more?"), where two buttons make no
  // sense — so this is enforced here in code rather than trusted to the prompt.
  // Derived from the conversation itself (not component state) so it survives reloads
  // and cache restores: once the user has answered "yes" to a marker-bearing message,
  // the check is permanently done and every later marker is ignored.
  // The chat as the member reads it: a specialist's answer the platform put in it (src/lib/panfiloUpdates.ts)
  // is stored as a question, but it is neither shown nor read as one of theirs.
  const shownDiscoveryMessages = React.useMemo(
    () => discoveryMessages.filter((message) => message.role !== 'user' || !isPanfiloUpdateMessage(message.content)),
    [discoveryMessages],
  );
  const discoveryUnderstandingConfirmed = React.useMemo(
    () => isDiscoveryUnderstandingConfirmed(shownDiscoveryMessages),
    [shownDiscoveryMessages],
  );

  // Sponsored partner (HIMMIH Ads, PANFILO_SPONSORED — lib/ads/panfiloPlan.ts): only after an
  // answer that is a moment for it (documents added, the routes or the final plan, a question about
  // something a partner does), never while Panfilo asks for data, never after personal data or in a
  // sensitive conversation, never while Panfilo is writing. Read from what is on screen; nothing
  // reaches the AI's prompt or context.
  const discoveryAdConversation = React.useMemo(
    () => (isDiscoverySending ? EMPTY_PANFILO_CONVERSATION : readPanfiloConversation(shownDiscoveryMessages, {
      chat: 'discovery',
      shown: (content) => displayAssistantText(content),
    })),
    [shownDiscoveryMessages, isDiscoverySending],
  );
  const discoveryAds = usePanfiloAds({
    enabled: isDiscoveryChatOpen && !showDiscoveryStarredOnly,
    surfaceKey: 'PANFILO:discovery',
    conversation: discoveryAdConversation,
    closed: isPanfiloClosedFor(profile) || panfiloRequests.hasOpen,
    destination: profile?.destination_country ?? null,
  });
  const discoveryAd = !isDiscoverySending && !discoveryAwaitingFirstToken && !discoveryTurn.failure
    ? discoveryAds.card
    : undefined;

  // The message list follows the newest line (src/hooks/useChatFollow.ts) — the answer, "a pensar",
  // the cards under it, the sponsored card — and starts at its end whenever it mounts (the panel
  // opened, the tab shown).
  const discoveryFollow = useChatFollow([discoveryMessages, discoveryAwaitingFirstToken, assistantProposals.proposals, assistantProposals.notice, isDiscoverySending, isDiscoveryExpanded, discoveryTrackerExpanded, discoveryAd?.slotKey]);

  // The prompt itself lives in src/lib/panfiloDiscovery.ts, shared with the Worker's v2 path.
  // This fallback cannot look the platform up (only the server does), so it knows the sections.
  const discoveryFastSystemPrompt = (conversation: ChatBubble[]) =>
    buildDiscoveryFastSystemPrompt({
      language,
      conversation,
      profile,
      documents,
      brain: brainFor('discovery_chat'),
    });

  // Appends one message row to journey_discovery_messages — a durable, queryable record
  // of the conversation, one row per finished message (never per streamed token). Only on
  // the legacy path: under v2 the server stores the exchange itself, and until the server
  // has said which path applies nothing is written (see discoveryTurn's onLegacy).
  const persistDiscoveryMessage = async (role: 'user' | 'assistant', content: string) => {
    if (!user?.id || discoveryEngineRef.current !== 'legacy') return;
    await persistJourneyDiscoveryMessage(user.id, role, content);
  };

  const handleStartDiscoveryChat = () => {
    const opening = getDiscoveryOpening();
    setDiscoveryMessages([{ id: crypto.randomUUID(), role: 'assistant', content: opening }]);
    setIsDiscoveryChatOpen(true);
    if (user?.id) openPanfiloJourneyChat(user.id);
    setFieldRequestDrafts({});
    setFieldGatesPassed({});
    persistDiscoveryMessage('assistant', opening);
  };

  // What a final answer asks of the page (it runs once, after the answer is on screen): the
  // answer itself stored on the legacy path, the profile fields Panfilo confirmed from the
  // member's own words, the documents it decided they need, and the final plan.
  const applyDiscoveryAnswer = async (answer: string) => {
    await persistDiscoveryMessage('assistant', answer);

    // Values Panfilo confirmed from the user's own free-text reply — persist straight
    // to the profile, exactly like handleSubmitDiscoveryField(s) does for the inline
    // widget, but without requiring the user to interact with anything.
    const { sets } = extractFieldSets(answer);
    if (sets.length > 0) {
      const update = Object.fromEntries(
        sets
          .map(({ field, value }) => [field, parseDiscoveryFieldValue(field, value)])
          .filter(([, value]) => value !== undefined)
      ) as Partial<JourneyProfile>;
      if (Object.keys(update).length > 0) await handleUpdateProfile(update);
    }

    const { docs } = extractDocumentRequest(answer);
    if (docs && user) {
      const existingTitles = new Set(documents.map((document) => document.title.trim().toLowerCase()));
      const newDocs = docs
        .filter((document) => !existingTitles.has(document.title.toLowerCase()))
        .map((document) => ({
          user_id: user.id,
          title: document.title,
          description: document.description,
          level: document.level,
          is_completed: false,
          status: 'pending',
        }));
      if (newDocs.length > 0) {
        const { data, error } = await supabase.from('journey_documents').insert(newDocs).select();
        if (error) {
          console.error('Error creating requested documents:', error);
        } else if (data) {
          setDocuments((previous) => [...previous, ...data.map(toJourneyDocument)]);
          invalidateJourneyCache(user.id);
          addToast(`${t('documentsAddedToTab')} (${data.length})`, 'success');
        }
      }
    }

    const { plan } = extractFinalPlan(answer);
    if (plan) {
      setDiscoveryPlan(plan);
      if (user?.id) {
        const { error } = await supabase
          .from('journey_ai_outputs')
          .upsert({
            user_id: user.id,
            discovery_plan: plan,
            updated_at: new Date().toISOString(),
          });
        if (error) console.error('Error saving discovery plan:', error);
      }
    }
  };

  useEffect(() => {
    registerJourneyPanfiloAfterAnswer((answer) => applyDiscoveryAnswer(answer));
    registerDiscoveryFastSystemPrompt((conversation) => discoveryFastSystemPrompt(conversation));
    return () => {
      registerJourneyPanfiloAfterAnswer(null);
      registerDiscoveryFastSystemPrompt(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language, profile, documents]);

  // `overrideText` is used when the user submits an inline profile field rather than
  // typing into the message box, so the conversation continues from that answer.
  const handleSendDiscoveryMessage = (overrideText?: string): boolean => {
    const text = (overrideText ?? discoveryInput).trim();
    if (!text) return false;
    const question: ChatBubble = { id: crypto.randomUUID(), role: 'user', content: text };
    // Refused while an answer is on its way or the conversation is not read: the text stays typed.
    // Callers that queue a launch prompt must keep it when this is false (IDLE facade / loadFailed).
    if (!discoveryTurn.send({ question, conversation: [...discoveryMessages, question] })) return false;

    discoveryFollow.follow();
    assistantProposals.clearNotice();
    if (overrideText === undefined) setDiscoveryInput('');
    void persistDiscoveryMessage('user', text);
    return true;
  };
  continueAfterSocialCardRef.current = (proposal, kind) => {
    const summary = proposal.summary || proposal.tool;
    const template = t(kind === 'confirmed' ? 'panfiloCardContinueConfirmed' : 'panfiloCardContinueDismissed');
    const text = fillCopy(template, { summary });
    queueMicrotask(() => handleSendDiscoveryMessage(text));
  };
  const handleResetDiscoveryChat = async () => {
    // Under v2 the next turn starts a new conversation (with this same opening) on the server,
    // once the old one is deleted.
    void discoveryTurn.resetConversation();
    assistantProposals.clear();
    setFieldRequestDrafts({});
    setFieldGatesPassed({});
    const clearedMessageIds = discoveryMessages.map((m) => m.id);
    const opening = getDiscoveryOpening();
    setDiscoveryMessages([{ id: crypto.randomUUID(), role: 'assistant', content: opening }]);
    if (user?.id) {
      const { error } = await supabase.from('journey_discovery_messages').delete().eq('user_id', user.id);
      if (error) console.error('Error clearing discovery chat:', error);
      await clearStarredMessages(clearedMessageIds);
    }
    persistDiscoveryMessage('assistant', opening);
    void refreshMuseConversations();
  };

  const refreshMuseConversations = useCallback(async () => {
    try {
      const listed = await listAiConversations({ kind: 'discovery', limit: 40 });
      if (!listed.available) {
        setMuseConversations([]);
        return;
      }
      setMuseConversations(listed.conversations);
      const active = listed.conversations.find((c) => !c.archived) ?? listed.conversations[0] ?? null;
      setActiveMuseConversationId((prev) => prev && listed.conversations.some((c) => c.id === prev) ? prev : active?.id ?? null);
    } catch (error) {
      console.warn('Panfilo.ai: conversation history could not be listed:', error);
    }
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    void refreshMuseConversations();
  }, [user?.id, refreshMuseConversations, discoveryMessages.length]);

  // Sync bottom-nav highlight from deep tool tabs. Never force overview → chat:
  // Library also uses overview, and Chat vs Library is chosen by the shell handlers.
  useEffect(() => {
    if (activeTab === 'documents') setMuseSurface('documents');
    else if (activeTab === 'planning') setMuseSurface('ideas');
    else if (activeTab === 'relocation') setMuseSurface('goals');
    else if (activeTab !== 'overview') setMuseSurface('library');
  }, [activeTab]);

  // Chat-first: opening the Painel de Viagem lands on the Panfilo.ai chat page (screenshot).
  useEffect(() => {
    if (!profile?.planning_stage || loading) return;
    if (activeTab !== 'overview') return;
    if (museSurface !== 'chat') return;
    setIsDiscoveryChatOpen(true);
    if (user?.id) openPanfiloJourneyChat(user.id);
    expandPanfiloJourneyChat();
  }, [profile?.planning_stage, loading, activeTab, museSurface, user?.id]);

  // After the page has loaded its conversation, seed the opening if the chat is still empty.
  const discoveryChatBootstrappedRef = useRef(false);
  useEffect(() => {
    if (loading || !profile?.planning_stage) return;
    if (activeTab !== 'overview' || museSurface !== 'chat' || !isDiscoveryChatOpen) return;
    if (discoveryMessages.length > 0 || discoveryChatBootstrappedRef.current) return;
    discoveryChatBootstrappedRef.current = true;
    handleStartDiscoveryChat();
  }, [loading, profile?.planning_stage, activeTab, museSurface, isDiscoveryChatOpen, discoveryMessages.length]);

  // Converts a field's raw draft text into its typed profile value. Returns undefined
  // when the draft isn't a valid/complete answer yet (blocks submission).
  const parseDiscoveryFieldValue = (field: string, raw: string): string | number | boolean | undefined => {
    const spec = DISCOVERY_FIELD_SPECS[field];
    if (!spec) return undefined;
    if (spec.kind === 'boolean') {
      return raw === 'true' ? true : raw === 'false' ? false : undefined;
    }
    if (spec.kind === 'number') {
      const n = parseInt(raw, 10);
      return Number.isNaN(n) ? undefined : n;
    }
    return raw.trim() ? raw.trim() : undefined;
  };

  // User filled a single inline field Panfilo.ai asked for and pressed OK (or a Sim/Não
  // button): save it to the profile, then feed the answer back into the conversation so
  // the AI carries on. `overrideValue` lets a button submit immediately with a known
  // value instead of reading fieldRequestDrafts — reading state right after setting it
  // would still see the stale value, since React state updates aren't synchronous.
  const handleSubmitDiscoveryField = async (field: string, overrideValue?: string) => {
    const spec = DISCOVERY_FIELD_SPECS[field];
    if (!spec || isDiscoverySending) return;
    const value = parseDiscoveryFieldValue(field, overrideValue ?? fieldRequestDrafts[field] ?? '');
    if (value === undefined) return;

    await handleUpdateProfile({ [field]: value } as Partial<JourneyProfile>);
    setFieldRequestDrafts(prev => { const next = { ...prev }; delete next[field]; return next; });
    setFieldGatesPassed(prev => { const next = { ...prev }; delete next[field]; return next; });

    const label = t(spec.labelKey);
    const shown = spec.kind === 'boolean' ? (value ? t('yes') : t('no')) : String(value);
    await handleSendDiscoveryMessage(`${label}: ${shown}`);
  };

  // User filled several inline fields from the same message and pressed the single
  // shared OK button: save all of them together and continue the conversation with one
  // combined answer, instead of one AI round-trip per field.
  // Partial submission is allowed on purpose: when the assistant presents the whole
  // profile at once, many fields won't apply to the user yet — requiring every single
  // one would trap them with no way to continue. Blank fields are simply skipped and
  // can be filled later, whenever the conversation touches that subject.
  const handleSubmitDiscoveryFields = async (fields: string[]) => {
    if (isDiscoverySending) return;
    const entries = fields
      .map(field => {
        const spec = DISCOVERY_FIELD_SPECS[field];
        const value = spec ? parseDiscoveryFieldValue(field, fieldRequestDrafts[field] ?? '') : undefined;
        return { field, spec, value };
      })
      .filter(e => e.spec && e.value !== undefined);
    if (entries.length === 0) return;

    const update = Object.fromEntries(entries.map(e => [e.field, e.value])) as Partial<JourneyProfile>;
    await handleUpdateProfile(update);
    setFieldRequestDrafts(prev => {
      const next = { ...prev };
      fields.forEach(f => delete next[f]);
      return next;
    });
    setFieldGatesPassed(prev => {
      const next = { ...prev };
      fields.forEach(f => delete next[f]);
      return next;
    });

    const summary = entries
      .map(e => `${t(e.spec!.labelKey)}: ${e.spec!.kind === 'boolean' ? (e.value ? t('yes') : t('no')) : String(e.value)}`)
      .join('\n');
    await handleSendDiscoveryMessage(summary);
  };

  // Answers a plain conversational [YESNO_CHECK] (not a profile field) — just continues
  // the conversation with "Sim"/"Não" so the AI can react (explain further, or move on).
  const handleAnswerYesNoCheck = (answer: 'yes' | 'no') => {
    if (isDiscoverySending) return;
    handleSendDiscoveryMessage(answer === 'yes' ? t('yes') : t('no'));
  };

  // "Já tenho planos": record the path and drop the user straight into the guided wizard.
  // planning_stage is seeded into editProfileData too, so finishing the wizard (which saves
  // the whole edited profile) doesn't write the old null value back over the choice.
  const handleChooseHasPlans = () => {
    setEditProfileData({ ...(profile || {}), planning_stage: 'has_plans' });
    setWizardStep(0);
    setIsProfileWizardOpen(true);
    handleUpdateProfile({ planning_stage: 'has_plans' });
  };

  /**
   * Opens Panfilo.ai — the panel's one general chat, on the Início tab — from wherever the member is
   * (the Relocação tab's card), starting the conversation if there is none yet, and optionally
   * sending a first message (the "Resumo do dia"). The message waits for the chat to be open and
   * its history to be on screen (the effect below), so it joins the conversation instead of
   * replacing it.
   */
  const openAssistant = (prompt?: string, jobId?: string | null) => {
    setActiveTab('overview');
    if (discoveryMessages.length === 0) handleStartDiscoveryChat();
    setIsDiscoveryChatOpen(true);
    // Queue the hand-over on the durable chat store — KeepAlive drains it with the live send.
    // React pendingAssistantPrompt is a backup; the store is what must never drop the message.
    if (user?.id) {
      openPanfiloJourneyChat(
        user.id,
        prompt
          ? { launchMessage: prompt, ...(jobId ? { launchJobId: jobId } : {}) }
          : undefined,
      );
    }
    setScrollToChat(true);
    if (prompt) setPendingAssistantPrompt(prompt);
  };

  const handleMuseSurfaceChange = useCallback((surface: JourneyMuseSurface) => {
    setMuseSurface(surface);
    const tab = journeyTabForSurface(surface);
    if (surface === 'chat') {
      setActiveTab('overview');
      setIsDiscoveryChatOpen(true);
      if (user?.id) openPanfiloJourneyChat(user.id);
      expandPanfiloJourneyChat();
      return;
    }
    if (surface === 'library') {
      setActiveTab('overview');
      return;
    }
    if (tab) setActiveTab(tab as JourneyTab);
  }, [setActiveTab, user?.id]);

  const handleMuseNewChat = useCallback(async () => {
    const opening = getDiscoveryOpening();
    assistantProposals.clear();
    setFieldRequestDrafts({});
    setFieldGatesPassed({});
    setMuseSurface('chat');
    setActiveTab('overview');
    setIsDiscoveryChatOpen(true);
    if (user?.id) openPanfiloJourneyChat(user.id);
    expandPanfiloJourneyChat();
    try {
      const created = await startAiConversation('discovery', opening);
      setActiveMuseConversationId(created.id);
      setDiscoveryMessages([{ id: crypto.randomUUID(), role: 'assistant', content: opening }]);
      await discoveryTurn.load();
      void refreshMuseConversations();
    } catch (error) {
      console.warn('Panfilo.ai: could not archive+start a new chat; falling back to reset:', error);
      await handleResetDiscoveryChat();
    }
  }, [assistantProposals, discoveryTurn, refreshMuseConversations, setActiveTab, user?.id]);

  const handleMuseOpenConversation = useCallback(async (id: string) => {
    setMuseSurface('chat');
    setActiveTab('overview');
    setIsDiscoveryChatOpen(true);
    if (user?.id) openPanfiloJourneyChat(user.id);
    expandPanfiloJourneyChat();
    try {
      await activateAiConversation(id);
      setActiveMuseConversationId(id);
      const loaded = await discoveryTurn.load();
      if (loaded && 'messages' in loaded) setDiscoveryMessages(loaded.messages);
      void refreshMuseConversations();
    } catch (error) {
      console.warn('Panfilo.ai: could not open conversation from history:', error);
      addToast(t('error') || 'Error', 'error');
    }
  }, [addToast, discoveryTurn, refreshMuseConversations, setActiveTab, t, user?.id]);

  const handleMuseQuickStart = useCallback((prompt: string) => {
    if (!profile?.planning_stage) {
      void handleUpdateProfile({ planning_stage: 'exploring' });
    }
    setMuseSurface('chat');
    openAssistant(prompt);
  }, [profile?.planning_stage]);

  useEffect(() => {
    if (isDiscoveryChatOpen && user?.id) openPanfiloJourneyChat(user.id);
    else endPanfiloJourneyChat();
  }, [isDiscoveryChatOpen, user?.id]);

  useEffect(() => {
    if (launchRequested && user?.id) openPanfiloJourneyChat(user.id);
  }, [launchRequested, user?.id]);

  // From the Home: someone with no plan yet (or still exploring) lands in the conversation for
  // "ainda não tenho uma ideia" — the profile is put on that path first — and someone who has one in
  // the panel's chat. Either way the chat opens full screen and starts with their words — or, when they
  // tapped Panfilo.ai's avatar and name instead of writing, with nothing sent (readPanfiloOpen).
  useEffect(() => {
    if (!launchRequested) {
      launchHandled.current = false;
      return;
    }
    // Once per hand-over: the profile changes under this effect (the page's own stage update) before the router has
    // cleared the state, and a second run would open the chat and send the member's words again.
    if (launchHandled.current || loading || !profile || !user?.id || !discoveryHistoryReady) return;
    if (!profile.planning_stage) {
      if (!launchStageAsked.current) {
        launchStageAsked.current = true;
        void handleUpdateProfile({ planning_stage: 'exploring' });
      }
      return;
    }
    launchHandled.current = true;
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    // Always queue the handed-over words (CV / Destinos / Home) into the durable store + UI.
    // Job UUID stays on the store for the Worker — never in the visible bubble.
    openAssistant(launchMessage ?? undefined, launchJobId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state, loading, profile, user?.id, discoveryHistoryReady]);

  useEffect(() => {
    if (!pendingAssistantPrompt || !isDiscoveryChatOpen || discoveryMessages.length === 0 || isDiscoverySending) return;
    // KeepAlive is the authoritative sender (durable pendingLaunchMessage). If it already
    // landed the same words, clear both queues — never send twice.
    if (discoveryMessages.some((m) => m.role === 'user' && m.content === pendingAssistantPrompt)) {
      clearPanfiloLaunchMessage();
      setPendingAssistantPrompt(null);
      return;
    }
    // Backup path: keep until send succeeds; deps include discoveryTurn.send so IDLE → live retries.
    // On success also clear the durable queue so KeepAlive cannot send the same words again.
    if (!handleSendDiscoveryMessage(pendingAssistantPrompt)) return;
    clearPanfiloLaunchMessage();
    setPendingAssistantPrompt(null);
  }, [pendingAssistantPrompt, isDiscoveryChatOpen, discoveryMessages, isDiscoverySending, discoveryTurn.send, discoveryTurn.sending, discoveryTurn.loadFailed]);

  // Modo PANFILO.ai: a specialist answered — the session pulse re-read the requests — and Panfilo says so
  // in the chat at once: who, what, and what the member can do next (src/lib/panfiloUpdates.ts). Each answer
  // once, under the id derived from it: a stored one is among the messages, and the server answers a repeat
  // from what it stored. One at a time, never over an answer being written, a failed question or a draft.
  const [panfiloUpdates, setPanfiloUpdates] = useState<Array<{ id: string; recipientId: string }>>([]);
  const panfiloUpdatesAsked = useRef(new Set<string>());
  useEffect(() => {
    const requests = panfiloRequests.data?.requests;
    const userId = user?.id;
    if (!requests || !userId) return;
    let cancelled = false;
    void Promise.all(panfiloUpdateFacts(requests).map(async (fact) => ({ id: await panfiloUpdateId(userId, fact), recipientId: fact.recipientId })))
      .then((updates) => {
        if (!cancelled) setPanfiloUpdates(updates);
      });
    return () => {
      cancelled = true;
    };
  }, [panfiloRequests.data, user?.id]);
  useEffect(() => {
    if (!discoveryHistoryReady || discoveryEngineRef.current !== 'v2' || isDiscoverySending || discoveryInput.trim()) return;
    if (discoveryTurn.pending || discoveryTurn.loadFailed || discoveryTurn.limitError) return;
    const update = panfiloUpdates.find(({ id }) => !panfiloUpdatesAsked.current.has(id) && !discoveryMessages.some((message) => message.id === id));
    if (!update) return;
    const question: ChatBubble = { id: update.id, role: 'user', content: PANFILO_UPDATE_MARKER };
    if (!discoveryTurn.send({ question, conversation: [...discoveryMessages, question], panfiloEvent: { recipientId: update.recipientId } })) return;
    panfiloUpdatesAsked.current.add(update.id);
    discoveryFollow.follow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panfiloUpdates, discoveryMessages, discoveryHistoryReady, isDiscoverySending, discoveryInput, discoveryTurn.pending, discoveryTurn.loadFailed, discoveryTurn.limitError]);

  // Bring the chat into view when it was opened from another tab: the one place the page scrolls on
  // purpose (the chat's own message list never moves the page, see the effect that keeps it at its end).
  useEffect(() => {
    if (!scrollToChat || !isDiscoveryChatOpen || activeTab !== 'overview') return;
    const frame = window.requestAnimationFrame(() => {
      discoveryChatCardRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      setScrollToChat(false);
    });
    return () => window.cancelAnimationFrame(frame);
    // Seat once on the flag — not on every discoveryMessages.length growth.
  }, [scrollToChat, isDiscoveryChatOpen, activeTab]);

  // Modo PANFILO.ai: a notification's link (?pedido=<id>) or a directory's empty state (?panfilo=1) opens
  // Panfilo.ai once the stored conversation has been read, and the flags leave the address. They are
  // flags only: no text from a URL is ever sent to the chat.
  useEffect(() => {
    if (!discoveryHistoryReady || (!searchParams.has('pedido') && !searchParams.has('panfilo'))) return;
    openAssistant();
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      next.delete('pedido');
      next.delete('panfilo');
      return next;
    }, { replace: true });
  }, [discoveryHistoryReady, searchParams, setSearchParams]);

  // Full process reset — wipes every piece of journey data this user filled in and returns
  // them to the opening "how is your situation right now?" question. Destructive and
  // irreversible, so it is only ever reached through the confirmation modal.
  const handleResetJourney = async () => {
    if (!user) return;
    setIsResetting(true);
    try {
      // Blank every profile field the user can fill, keeping the row itself (other tables
      // reference it) and clearing planning_stage so the entry question comes back.
      const blankProfile: Record<string, null | string | number | boolean> = {
        origin_country: '', destination_country: '', visa_type: '', current_status: '',
        purpose: '', full_name: '', nationality: '', marital_status: '',
        current_country: '', current_city: '', legal_status: '', education_level: '',
        field_of_study: '', institution_name: '', graduation_year: '', current_job_title: '',
        professional_field: '', monthly_income_range: '', savings_range: '',
        goal_type: '', timeline: '', budget_currency: '',
        date_of_birth: null, travel_date: null, risk_level: null, planning_stage: null, current_stage: null,
        financial_capacity: 0, initial_budget: 0, number_of_dependents: 0, years_of_experience: 0,
        has_been_in_destination_country: false, has_job_offer_in_destination: false,
        has_sponsor: false, previous_visa_refusal: false, previous_deportation: false,
        previous_illegal_entry: false, has_valid_visa: false,
      };

      const results = await Promise.all([
        supabase.from('journey_profiles').update(blankProfile).eq('id', user.id),
        supabase.from('journey_documents').delete().eq('user_id', user.id),
        supabase.from('journey_expenses').delete().eq('user_id', user.id),
        supabase.from('journey_tasks').delete().eq('user_id', user.id),
        supabase.from('journey_notes').delete().eq('user_id', user.id),
        supabase.from('journey_courses').delete().eq('user_id', user.id),
        supabase.from('journey_emergency_contacts').delete().eq('user_id', user.id),
        supabase.from('journey_packing_list').delete().eq('user_id', user.id),
        supabase.from('journey_arrival_checklist').delete().eq('user_id', user.id),
        supabase.from('journey_ai_outputs').delete().eq('user_id', user.id),
        supabase.from('journey_discovery_messages').delete().eq('user_id', user.id),
        // Both Panfilo.ai chats (interview_chat_messages above, and this
        // discovery chat) are being wiped in the same breath, so — unlike the
        // scoped clearStarredMessages() used when only one chat resets — a
        // full delete-all-for-user is correct here, not a bug.
        supabase.from('journey_chat_starred_messages').delete().eq('user_id', user.id),
      ]);
      const failed = results.find(r => r.error);
      if (failed?.error) throw failed.error;
      await discoveryTurn.resetConversation();

      // Mirror the wipe locally so the UI doesn't show stale data until the next fetch.
      setProfile(prev => (prev ? { ...prev, ...blankProfile } as JourneyProfile : prev));
      setDocuments([]);
      setExpenses([]);
      setTasks([]);
      setNotes('');
      setCourses([]);
      setEmergencyContacts([]);
      setPackingList([]);
      setArrivalChecklist([]);
      setSituationAnalysis(null);
      setInterviewContent(null);
      setDiscoveryPlan(null);
      setDiscoveryMessages([]);
      assistantProposals.clear();
      setDiscoveryStarredIds(new Set());
      setShowDiscoveryStarredOnly(false);
      invalidateJourneyCache(user.id);
      try {
        localStorage.removeItem('panfilo_chat_messages');
        localStorage.removeItem('immigration_chat_widget_messages');
      } catch {
        // localStorage may be unavailable; the DB is already clean either way.
      }

      setIsResetConfirmOpen(false);
      setActiveTab('overview');
      addToast(t('journeyResetDone'), 'success');
    } catch (err) {
      console.error('Error resetting journey:', err);
      addToast(t('journeyResetError'), 'error');
    } finally {
      setIsResetting(false);
    }
  };

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isAnalyzingSituation, setIsAnalyzingSituation] = useState(false);
  const [situationAnalysis, setSituationAnalysis] = useState<string | null>(null);

  useEffect(() => {
    // AI output is private: keep it in memory and in the RLS-protected database,
    // never in origin-wide localStorage.
    if (user?.id && aiOutputsLoadedRef.current) {
      supabase
        .from('journey_ai_outputs')
        .upsert({ user_id: user.id, situation_analysis: situationAnalysis || null, updated_at: new Date().toISOString() })
        .then(({ error }) => { if (error) console.error('Error saving situation analysis:', error); });
    }
  }, [situationAnalysis, user?.id]);
  // The real plan — the one Panfilo.ai writes inside the discovery chat itself once it
  // has enough agreement with the user (see the [FINAL_PLAN] marker below), as opposed
  // to the generic situationAnalysis produced by the standalone "Analisar Minha Situação"
  // button. This is what the Planejamento tab shows.
  const [discoveryPlan, setDiscoveryPlan] = useState<string | null>(null);

  useEffect(() => {
    if (user?.id && aiOutputsLoadedRef.current) {
      supabase
        .from('journey_ai_outputs')
        .upsert({ user_id: user.id, discovery_plan: discoveryPlan || null, updated_at: new Date().toISOString() })
        .then(({ error }) => { if (error) console.error('Error saving discovery plan:', error); });
    }
  }, [discoveryPlan, user?.id]);
  const [isAutoListing, setIsAutoListing] = useState(false);
  const [income, setIncome] = useState<any[]>(() => warmJourney?.income || []);
  const [isFinancialModalOpen, setIsFinancialModalOpen] = useState(false);
  const [financialModalType, setFinancialModalType] = useState<'income' | 'expense'>('income');
  const [financialDescription, setFinancialDescription] = useState('');
  const [financialAmount, setFinancialAmount] = useState('');
  const [financialCategory, setFinancialCategory] = useState('general');
  const [activeGuide, setActiveGuide] = useState<string | null>(null);
  const [isAddingDocument, setIsAddingDocument] = useState<{ level: number } | null>(null);
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocDesc, setNewDocDesc] = useState('');
  const [newDocFile, setNewDocFile] = useState<File | null>(null);
  const { requestCrop, cropper } = useImageCropper();
  const [copied, setCopied] = useState(false);

  const handleCopyAnalysis = () => {
    const content = discoveryPlan || situationAnalysis;
    if (!content) return;
    navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPreparingInterview, setIsPreparingInterview] = useState(false);
  const [interviewContent, setInterviewContent] = useState<string | null>(null);

  useEffect(() => {
    if (user?.id && aiOutputsLoadedRef.current) {
      supabase
        .from('journey_ai_outputs')
        .upsert({ user_id: user.id, interview_prep_content: interviewContent || null, updated_at: new Date().toISOString() })
        .then(({ error }) => { if (error) console.error('Error saving interview prep content:', error); });
    }
  }, [interviewContent, user?.id]);
  const [generatedDoc, setGeneratedDoc] = useState<string | null>(null);
  const [genDocName, setGenDocName] = useState('');
  const [genDocCountry, setGenDocCountry] = useState('');
  const [genDocArea, setGenDocArea] = useState('');
  const [genDocAdditionalInfo, setGenDocAdditionalInfo] = useState('');
  const [viewingDocument, setViewingDocument] = useState<JourneyDocument | null>(null);

  useEffect(() => {
    let isMounted = true;
    /** The account whose journey this page holds: a SIGNED_IN for the same account loads nothing. */
    let loadedUserId: string | null = null;

    const initialize = async () => {
      try {
        setLoading(true);
        const { data: { session } } = await supabase.auth.getSession();

        if (isMounted) {
          if (session?.user) {
            setUser(session.user);
            loadedUserId = session.user.id;
            await fetchData(session.user.id);
          } else {
            // Wait a bit more for onAuthStateChange if session was null initially
            // sometimes it takes a tick for the storage to be read
          }
        }
      } catch (err) {
        console.error('Initial load error:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    initialize();

    // Synchronous, never async: supabase-js holds its auth lock until every listener has returned,
    // and every Supabase call — fetchData's included — waits for that lock. Awaiting one here froze
    // the whole app (every request queued behind the lock, forever) whenever the member came back to
    // it, since that fires SIGNED_IN (2026-10-24). The load is dispatched once the lock is free.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (isMounted) {
        if (session?.user) {
          setUser(session.user);
          // Coming back to the app fires SIGNED_IN for the same account: nothing to load again.
          const accountChanged = event === 'SIGNED_IN' && session.user.id !== loadedUserId;
          if (accountChanged || event === 'USER_UPDATED') {
            const userId = session.user.id;
            loadedUserId = userId;
            setTimeout(() => {
              if (isMounted) void fetchData(userId);
            }, 0);
          }
        } else if (event === 'SIGNED_OUT') {
          loadedUserId = null;
          setUser(null);
          setDocuments([]);
          setProfile(null);
          JOURNEY_CACHE.data = null;
          setSituationAnalysis(null);
          setInterviewContent(null);
          setDiscoveryPlan(null);
        }
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // Write-through snapshot: whenever loaded journey state changes (any of the ~20
  // mutation handlers), mirror it into the persistent cache so a closed-and-reopened
  // window shows exactly what the user last saw — never a stale pre-mutation copy.
  // Debounced so bursts of edits produce one localStorage write.
  useEffect(() => {
    if (!user?.id || loading || !profile) return;
    const handle = window.setTimeout(() => {
      const memorySnapshot = {
        profile, documents, expenses, tasks, notes, courses,
        emergencyContacts, packingList, arrivalChecklist, income,
        situationAnalysis, interviewContent, discoveryMessages, discoveryPlan,
      };
      const persistentSnapshot = {
        profile, documents, expenses, tasks, notes, courses,
        emergencyContacts, packingList, arrivalChecklist, income,
      };
      JOURNEY_CACHE.data = memorySnapshot;
      JOURNEY_CACHE.userId = user.id;
      JOURNEY_CACHE.timestamp = Date.now();
      cacheSet(user.id, JOURNEY_PERSIST_KEY, persistentSnapshot, JOURNEY_PERSIST_TTL);
    }, 800);
    return () => window.clearTimeout(handle);
  }, [user?.id, loading, profile, documents, expenses, tasks, notes, courses,
      emergencyContacts, packingList, arrivalChecklist, income, situationAnalysis, interviewContent,
      discoveryMessages, discoveryPlan]);

  /**
   * `silent`: refresh the page's data in place — straight from the database, without the cache and
   * without the loading skeleton (an applied proposal must not blank the open chat).
   */
  const fetchData = async (userIdToFetch?: string, options: { silent?: boolean } = {}) => {
    // Determine the ID to fetch for
    let targetUid = userIdToFetch;
    
    if (!targetUid) {
      const { data: { user: authUser } } = await supabase.auth.getUser();
      targetUid = authUser?.id || user?.id;
    }

    if (!targetUid) {
      console.warn('fetchData: No user ID available');
      return;
    }

    // The conversation is read apart, never inside the page's Promise.all: a slow assistant must not
    // hold the whole page. A silent refresh (an applied proposal) leaves the conversation on screen
    // alone — the member can confirm a card while the answer that proposed it is still being written.
    if (!options.silent) void loadDiscoveryConversation();

    try {
      // Check cache — in-memory hot layer first, then the persistent layer that
      // survives closing the window (the reason revisits no longer refetch).
      const now = Date.now();
      const memoryHit = !options.silent && JOURNEY_CACHE.data && JOURNEY_CACHE.userId === targetUid && now - JOURNEY_CACHE.timestamp < CACHE_TTL;
      const cached = options.silent ? null : memoryHit ? JOURNEY_CACHE.data : cacheGet<any>(targetUid, JOURNEY_PERSIST_KEY);
      if (cached) {
        setProfile(cached.profile);
        setDocuments(cached.documents);
        setExpenses(cached.expenses);
        setTasks(cached.tasks);
        setNotes(cached.notes);
        setCourses(cached.courses);
        setEmergencyContacts(cached.emergencyContacts);
        setPackingList(cached.packingList);
        setArrivalChecklist(cached.arrivalChecklist);
        setIncome(cached.income);
        // Private AI content is never trusted from persistent browser storage.
        // Refresh only these small sources while the rest of the cached page paints.
        const [cachedAiOutputs, cachedDiscoveryMessages] = await Promise.all([
          supabase
            .from('journey_ai_outputs')
            .select('situation_analysis, interview_prep_content, discovery_plan')
            .eq('user_id', targetUid)
            .maybeSingle(),
          supabase
            .from('journey_discovery_messages')
            .select('role, content')
            .eq('user_id', targetUid)
            .order('created_at', { ascending: true }),
        ]);
        if (cachedAiOutputs.error) console.error('Error refreshing cached AI outputs:', cachedAiOutputs.error);
        if (cachedDiscoveryMessages.error) console.error('Error refreshing cached AI chat:', cachedDiscoveryMessages.error);
        setSituationAnalysis(cachedAiOutputs.data?.situation_analysis || null);
        setInterviewContent(cachedAiOutputs.data?.interview_prep_content || null);
        setDiscoveryPlan(cachedAiOutputs.data?.discovery_plan || null);
        showStoredDiscoveryRows(cachedDiscoveryMessages.data);
        aiOutputsLoadedRef.current = true;
        if (!memoryHit) {
          // Re-warm the hot layer so subsequent tab switches skip even the JSON parse.
          JOURNEY_CACHE.data = cached;
          JOURNEY_CACHE.userId = targetUid;
          JOURNEY_CACHE.timestamp = now;
        }
        setLoading(false);
        return;
      }

      if (!options.silent) setLoading(true);
      console.info('Loading journey data for:', targetUid);

      // Fetch all data in parallel
      const [
        profileRes,
        docsRes,
        expensesRes,
        tasksRes,
        notesRes,
        coursesRes,
        contactsRes,
        packingRes,
        arrivalRes,
        aiOutputsRes,
        aiInstructionsRes,
        discoveryMessagesRes
      ] = await Promise.all([
        supabase.from('journey_profiles').select('*').eq('id', targetUid).single(),
        supabase.from('journey_documents').select('*').eq('user_id', targetUid).order('created_at', { ascending: true }),
        supabase.from('journey_expenses').select('*').eq('user_id', targetUid),
        supabase.from('journey_tasks').select('*').eq('user_id', targetUid),
        supabase.from('journey_notes').select('*').eq('user_id', targetUid).single(),
        supabase.from('journey_courses').select('*').eq('user_id', targetUid),
        supabase.from('journey_emergency_contacts').select('*').eq('user_id', targetUid),
        supabase.from('journey_packing_list').select('*').eq('user_id', targetUid),
        supabase.from('journey_arrival_checklist').select('*').eq('user_id', targetUid),
        supabase.from('journey_ai_outputs').select('situation_analysis, interview_prep_content, discovery_plan').eq('user_id', targetUid).maybeSingle(),
        supabase.from('journey_ai_instructions').select('*').eq('is_active', true),
        supabase.from('journey_discovery_messages').select('role, content').eq('user_id', targetUid).order('created_at', { ascending: true })
      ]);

      setAiInstructions(aiInstructionsRes.data || []);

      // Hydrate long-form AI outputs from the DB (only overwrite local/localStorage state
      // when the DB actually has a value, so we don't wipe not-yet-migrated local content).
      if (aiOutputsRes.data?.situation_analysis) setSituationAnalysis(aiOutputsRes.data.situation_analysis);
      if (aiOutputsRes.data?.interview_prep_content) setInterviewContent(aiOutputsRes.data.interview_prep_content);
      if (aiOutputsRes.data?.discovery_plan) setDiscoveryPlan(aiOutputsRes.data.discovery_plan);
      // A silent refresh leaves the conversation on screen alone (see the top of fetchData).
      if (!options.silent) showStoredDiscoveryRows(discoveryMessagesRes.data);

      // Handle Profile — typed as the app's own JourneyProfile (all-optional fields) so the
      // freshly-seeded record below doesn't have to spell out every DB column.
      let currentProfile: JourneyProfile | null = profileRes.data;
      if (!currentProfile && !profileRes.error) {
          // If no data and no error, profileRes.data is null (rare for single with no error if it existed)
      } else if (profileRes.error && profileRes.error.code === 'PGRST116') {
        // Profile doesn't exist, create it
        const initialProfile = {
          id: targetUid,
          origin_country: '',
          destination_country: '',
          visa_type: '',
          current_status: 'planning',
          financial_capacity: 0,
          initial_budget: 0,
          budget_currency: 'USD',
          travel_date: null,
          purpose: ''
        };
        const { data: newProfile, error: insertError } = await supabase.from('journey_profiles').upsert(initialProfile).select().single();
        if (insertError) console.error('Error creating profile:', insertError);
        currentProfile = newProfile || initialProfile;
      } else if (profileRes.error) {
        console.error('Critical profile error:', profileRes.error);
      }
      setProfile(currentProfile);

      // Handle Documents and resolve signed URLs
      const docsData = docsRes.data || [];
      console.log(`Found ${docsData.length} documents for ${targetUid}`);
      
      const resolvedDocs = await Promise.all(docsData.map(async (doc) => {
        // The private R2 key lives in storage_key (older rows: in image_url); mint a fresh
        // signed URL for display.
        const privateKey = doc.storage_key
          || (doc.image_url && !doc.image_url.startsWith('http') && !doc.image_url.startsWith('data:') && !doc.image_url.startsWith('blob:') ? doc.image_url : null);
        if (privateKey) {
          try {
            const signedUrl = await getSignedUrl(privateKey);
            return { ...doc, image_url: signedUrl, storage_path: privateKey };
          } catch (e) {
            console.warn('Storage error for doc:', doc.id);
          }
        }
        return doc;
      }));
      setDocuments(resolvedDocs.map(toJourneyDocument));

       const allExpenses = expensesRes.data || [];
       const actualExpenses = allExpenses.filter((e: any) => e.category !== 'income');
       const actualIncome = allExpenses.filter((e: any) => e.category === 'income');

       // Set other states
       setExpenses(actualExpenses);
       setTasks(tasksRes.data || []);
       setNotes(notesRes.data?.content || '');
       setCourses(coursesRes.data || []);
       setEmergencyContacts(contactsRes.data || []);
       setPackingList(packingRes.data || []);
       setArrivalChecklist(arrivalRes.data || []);
       setIncome(actualIncome);
 
       // Update cache
       JOURNEY_CACHE.data = {
         profile: currentProfile,
         documents: resolvedDocs,
         expenses: actualExpenses,
         tasks: tasksRes.data || [],
         notes: notesRes.data?.content || '',
         courses: coursesRes.data || [],
         emergencyContacts: contactsRes.data || [],
         packingList: packingRes.data || [],
         arrivalChecklist: arrivalRes.data || [],
         income: actualIncome,
         situationAnalysis: aiOutputsRes.data?.situation_analysis || situationAnalysis,
         interviewContent: aiOutputsRes.data?.interview_prep_content || interviewContent,
         discoveryPlan: aiOutputsRes.data?.discovery_plan || discoveryPlan
       };
      JOURNEY_CACHE.userId = targetUid;
      JOURNEY_CACHE.timestamp = now;
      const persistentJourneySnapshot = {
        profile: currentProfile,
        documents: resolvedDocs,
        expenses: actualExpenses,
        tasks: tasksRes.data || [],
        notes: notesRes.data?.content || '',
        courses: coursesRes.data || [],
        emergencyContacts: contactsRes.data || [],
        packingList: packingRes.data || [],
        arrivalChecklist: arrivalRes.data || [],
        income: actualIncome,
      };
      cacheSet(targetUid, JOURNEY_PERSIST_KEY, persistentJourneySnapshot, JOURNEY_PERSIST_TTL);
      aiOutputsLoadedRef.current = true;

    } catch (err) {
      console.error('fetchData fatal error:', err);
      addToast(t('toastErrLoadData'), 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateProfile = async (updates: Partial<JourneyProfile>) => {
    if (!user) return;
    try {
      const { error } = await supabase.from('journey_profiles').update(updates).eq('id', user.id);
      if (error) throw error;
      setProfile(prev => prev ? { ...prev, ...updates } : null);
      // Invalidate cache (both layers)
      invalidateJourneyCache(user.id);
    } catch (err) {
      console.error('Error updating profile:', err);
    }
  };

  const handleAddDocument = async () => {
    if (!user || !isAddingDocument) return;
    if (!newDocTitle) return;

    try {
      const { data, error } = await supabase.from('journey_documents').insert({
        user_id: user.id,
        title: newDocTitle,
        description: newDocDesc,
        level: isAddingDocument.level,
        is_completed: false
      }).select().single();

      if (error) throw error;
      
      if (newDocFile) {
        await handleUploadDocument(data.id, newDocFile);
      } else {
        setDocuments([...documents, toJourneyDocument(data)]);
      }
      
      setIsAddingDocument(null);
      setNewDocTitle('');
      setNewDocDesc('');
      setNewDocFile(null);
      // Invalidate cache (both layers)
      invalidateJourneyCache(user.id);
    } catch (err) {
      console.error('Error adding document:', err);
    }
  };

  const handleToggleDocument = async (doc: JourneyDocument) => {
    try {
      const { error } = await supabase.from('journey_documents').update({ is_completed: !doc.is_completed }).eq('id', doc.id);
      if (error) throw error;
      setDocuments(documents.map(d => d.id === doc.id ? { ...d, is_completed: !d.is_completed } : d));
    } catch (err) {
      console.error('Error toggling document:', err);
    }
  };

  const handleTogglePinDocument = async (doc: JourneyDocument) => {
    try {
      const newPinnedStatus = !doc.is_pinned;
      const { error } = await supabase.from('journey_documents').update({ is_pinned: newPinnedStatus }).eq('id', doc.id);
      if (error) throw error;
      setDocuments(documents.map(d => d.id === doc.id ? { ...d, is_pinned: newPinnedStatus } : d));
      addToast(newPinnedStatus ? t('jnyDocPinned') : t('jnyDocUnpinned'), 'success');
    } catch (err) {
      console.error('Error toggling pin status:', err);
      addToast(t('toastErrUpdatePinStatus'), 'error');
    }
  };

  const handleUploadDocument = async (docId: string, file: File) => {
    if (!user) return;
    try {
      // Delete the previous private object (if any) before replacing.
      const existingDoc = documents.find(d => d.id === docId);
      const oldKey = existingDoc?.storage_path
        || (existingDoc?.image_url && !existingDoc.image_url.startsWith('http') ? existingDoc.image_url : '');
      if (oldKey) {
        try { await deleteFromR2(oldKey); } catch (deleteErr) {
          console.warn('Could not delete old document file:', deleteErr);
        }
      }

      // Upload the document privately to R2; store the key, display via a signed URL.
      const { key, url: signedUrl } = await uploadToR2('journey', file, { private: true });

      // The key goes in storage_key: image_url is validated as a URL by the database and
      // refused every private key, so uploads never saved.
      const { error: updateError } = await supabase.from('journey_documents').update({
        storage_key: key,
        image_url: null,
        status: 'uploaded',
        is_completed: false,
        ai_feedback: null,
        ai_suggestions: null
      }).eq('id', docId);
      if (updateError) throw updateError;

      setDocuments(documents.map(d => d.id === docId ? {
        ...d,
        image_url: signedUrl,
        storage_path: key,
        storage_key: key,
        ai_verified: false,
        status: 'uploaded',
        is_completed: false,
        ai_feedback: null,
        ai_suggestions: null
      } : d));

      // Automatic analysis trigger
      analyzeDocument(docId, signedUrl);
    } catch (err: any) {
      console.error('Error uploading document:', err);
      addToast(err?.message || t('jnyUploadError'), 'error');
    }
  };

  // The brain instructions a prompt carries: whole, in the admin's order, within the budget
  // (src/lib/panfiloBrain.ts — the same selection the Worker and the admin screen make).
  // `feature` names the AI call site for the admin usage charts; only what the prompt really
  // carries is recorded, fire-and-forget, so logging can never slow down the AI call.
  const brainFor = (feature: BrainFeature): BrainInstruction[] => {
    if (!aiInstructions || aiInstructions.length === 0) return [];
    const included = selectBrainInstructions(aiInstructions as BrainInstruction[]).included;
    const ids = included.map((inst) => inst.id).filter((id): id is string => !!id);
    if (ids.length > 0) {
      supabase.rpc('log_ai_instruction_usage', { p_instruction_ids: ids, p_feature: feature }).then(({ error }) => {
        if (error) console.error('Error logging instruction usage:', error);
      });
    }
    return included;
  };
  const getBrainInstructions = (feature: BrainFeature) => formatBrainInstructions(brainFor(feature));

  // A document's file is framed on its own shape first ('document' mode keeps the page's shape and resolution — a
  // passport cropped to a fixed ratio is no longer a passport, and analyzeDocument reads it).
  const uploadDocumentFile = async (docId: string, picked: File) => {
    const framed = await requestCrop(picked, 'document');
    if (framed) handleUploadDocument(docId, framed);
  };

  const analyzeDocument = async (docId: string, imageUrl: string) => {
    if (!profile) return;
    const targetDoc = documents.find(d => d.id === docId);
    if (!targetDoc) return;

    try {
      setDocuments(prev => prev.map(d => d.id === docId ? { ...d, status: 'analyzing' } : d));

      // v2: the server reads the stored file itself, analyses it and records a signed verdict —
      // the page only shows the result. The browser path below runs only where v2 is off (404).
      try {
        const review = await reviewJourneyDocument(docId, language);
        setDocuments(prev => prev.map(d => d.id === docId ? {
          ...d,
          status: review.status,
          ai_feedback: review.feedback,
          ai_suggestions: review.suggestions,
          analysis_result: review.feedback.slice(0, 2000),
          is_completed: review.status === 'approved',
          ai_verified: review.aiVerified,
        } : d));
        invalidateJourneyCache(user?.id);
        return;
      } catch (reviewError) {
        if (!isAssistantOff(reviewError)) throw reviewError;
      }

      // No real file means nothing to analyse. This used to fall back to a blank 1×1 pixel
      // and ask the model for a "simulated" analysis of a valid document — which could mark
      // a document nobody had seen as approved. Now it stops here, before any AI call.
      let blob: Blob;
      try {
        // Re-sign from the stored private key so the link is always fresh.
        let fetchUrl = imageUrl;
        if (targetDoc.storage_path && !targetDoc.storage_path.startsWith('http')) {
          try { fetchUrl = await getSignedUrl(targetDoc.storage_path); } catch {}
        }
        const response = await fetch(platformUrl(fetchUrl));
        if (!response.ok) throw new Error(`HTTP error ${response.status}`);
        blob = await response.blob();
      } catch (fetchErr) {
        console.warn('Document file could not be fetched; skipping AI analysis:', fetchErr);
        addToast(t('aiDocFetchFailed'), 'error');
        setDocuments(prev => prev.map(d => d.id === docId ? { ...d, status: 'pending' } : d));
        return;
      }

      // Shrinks images until they fit what the server accepts; refuses what the model cannot
      // read instead of relabelling it as an image.
      const inlineFile = await prepareAiInlineFile(blob);
      if ('reason' in inlineFile) {
        addToast(t(AI_INLINE_FILE_ERROR_KEYS[inlineFile.reason]), 'error');
        setDocuments(prev => prev.map(d => d.id === docId ? { ...d, status: 'pending' } : d));
        return;
      }

      const ai = getAiInstance();
      const model = ai.models.generateContent({
        model: "gemini-3.5-flash",
        config: {
          responseMimeType: "application/json"
        },
        contents: [
          {
            parts: [
              { text: buildDocumentReviewPrompt({
                language,
                brainInstructions: getBrainInstructions('document_analysis'),
                userName: user?.user_metadata.full_name || t('userSingular'),
                originCountry: profile.origin_country,
                destinationCountry: profile.destination_country,
                visaType: profile.visa_type,
                documentTitle: targetDoc.title,
                today: formatPromptToday(language),
              }) },
              {
                inlineData: {
                  mimeType: inlineFile.mimeType,
                  data: inlineFile.data
                }
              }
            ]
          }
        ]
      });

      const resultResponse = await model;
      const resultText = resultResponse.text;
      
      try {
        const analysis = JSON.parse(resultText);
        
        await supabase.from('journey_documents').update({ 
          analysis_result: resultText, 
          status: analysis.status,
          ai_feedback: analysis.feedback,
          ai_suggestions: analysis.suggestions,
          is_completed: analysis.status === 'approved'
        }).eq('id', docId);

        setDocuments(prev => prev.map(d => d.id === docId ? { 
          ...d, 
          analysis_result: resultText, 
          status: analysis.status,
          ai_feedback: analysis.feedback,
          ai_suggestions: analysis.suggestions,
          is_completed: analysis.status === 'approved'
        } : d));
      } catch (parseErr) {
        console.error('Error parsing AI response:', parseErr);
        // Fallback to text if JSON parsing fails
        await supabase.from('journey_documents').update({ analysis_result: resultText }).eq('id', docId);
        setDocuments(prev => prev.map(d => d.id === docId ? { ...d, analysis_result: resultText } : d));
      }
    } catch (err: any) {
      console.error('Error analyzing document:', err);
      addToast(err instanceof AssistantError ? assistantErrorText(err, t) : (err?.message || t('jnyAnalyzeDocError')), 'error');
      setDocuments(prev => prev.map(d => d.id === docId ? { ...d, status: 'pending' } : d));
    }
  };

  const fileToBase64 = async (url: string): Promise<string> => {
    const response = await fetch(platformUrl(url));
    const blob = await response.blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64String = (reader.result as string).split(',')[1];
        resolve(base64String);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  };

  const handleGenerateDocument = async () => {
    if (!profile || !user) return;
    setIsGenerating(true);
    try {
      const langName = getAiLanguageName(language);
      const response = await generateAI({
        model: 'gemini-3.5-flash',
        contents: `Você é o Panfilo.ai, Assistente de Viagem humano e altamente especializado. Gere um documento formal e bem estruturado.

        ${getBrainInstructions('document_generation')}

        Tipo de Documento: ${genDocName}
        País: ${genDocCountry}
        Área/Contexto: ${genDocArea}
        Informações Adicionais: ${genDocAdditionalInfo}

        Dados do Usuário:
        Nome: ${user.user_metadata.full_name || t('userSingular')}
        Origem: ${profile.origin_country}
        Destino: ${profile.destination_country}
        Visto: ${profile.visa_type}

        Instruções:
        1. O documento deve ser bem legível, organizado e com excelente literatura.
        2. Não use asteriscos (*) ou formatação Markdown excessiva que dificulte a leitura em um documento oficial.
        3. Siga as normas de literatura e gramática de Portugal ou do país de destino conforme apropriado.
        4. O tom deve ser profissional, sério e clássico.
        5. Baseie-se em um exemplo oficial para este tipo de documento.
        6. Não mencione que você é uma IA.
        7. O documento gerado deve ser escrito inteiramente na língua: ${langName}.
        8. Retorne APENAS o texto do documento, pronto para ser copiado ou impresso.`,
      });
      setGeneratedDoc(response.text);
    } catch (err: any) {
      console.error('Error generating document:', err);
      addToast(err?.message || t('jnyGenerateDocError'), 'error');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownloadPDF = async () => {
    if (!generatedDoc) return;
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF();
    const splitText = doc.splitTextToSize(generatedDoc, 180);
    doc.text(splitText, 15, 20);
    doc.save(`${genDocName || 'documento'}.pdf`);
  };

  const handleCopyToClipboard = () => {
    if (!generatedDoc) return;
    navigator.clipboard.writeText(generatedDoc);
    addToast(t('toastDocCopied'), 'success');
  };

  const prepareInterview = async () => {
    if (!profile) return;
    setIsPreparingInterview(true);
    try {
      const langName = getAiLanguageName(language);

      const profileData = `
        DADOS DO PERFIL DE IMIGRAÇÃO:
        - Nome Completo: ${profile.full_name || user?.user_metadata?.full_name || 'Não informado'}
        - País de Origem: ${profile.origin_country || 'Não informado'}
        - País de Destino: ${profile.destination_country || 'Não informado'}
        - Tipo de Visto: ${profile.visa_type || 'Não informado'}
        - Data de Nascimento: ${profile.date_of_birth || 'Não informado'}
        - Nacionalidade: ${profile.nationality || 'Não informado'}
        - Estado Civil: ${profile.marital_status || 'Não informado'}
        - Número de Dependentes: ${profile.number_of_dependents || 0}
        - Localização Atual: ${profile.current_city || 'Não informado'}, ${profile.current_country || 'Não informado'}
        - Status Legal na Localização Atual: ${profile.legal_status || 'Não informado'}
        - Já esteve no país de destino? ${profile.has_been_in_destination_country ? 'Sim' : 'Não'}
        - Nível de Educação: ${profile.education_level || 'Não informado'}
        - Área de Estudo: ${profile.field_of_study || 'Não informado'}
        - Nome da Instituição: ${profile.institution_name || 'Não informado'}
        - Ano de Graduação: ${profile.graduation_year || 'Não informado'}
        - Cargo Atual: ${profile.current_job_title || 'Não informado'}
        - Anos de Experiência: ${profile.years_of_experience || 0}
        - Área Profissional: ${profile.professional_field || 'Não informado'}
        - Possui oferta de emprego no destino? ${profile.has_job_offer_in_destination ? 'Sim' : 'Não'}
        - Renda Mensal: ${profile.monthly_income_range || 'Não informado'}
        - Poupança/Reservas: ${profile.savings_range || 'Não informado'}
        - Possui patrocinador (Sponsor)? ${profile.has_sponsor ? 'Sim' : 'Não'}
        - Recusa de visto anterior? ${profile.previous_visa_refusal ? 'Sim' : 'Não'}
        - Deportação anterior? ${profile.previous_deportation ? 'Sim' : 'Não'}
        - Entrada ilegal anterior? ${profile.previous_illegal_entry ? 'Sim' : 'Não'}
        - Possui visto válido atualmente? ${profile.has_valid_visa ? 'Sim' : 'Não'}
        - Objetivo Principal: ${profile.goal_type || 'Não informado'}
        - Cronograma: ${profile.timeline || 'Não informado'}
        - Propósito Detalhado: ${profile.purpose || 'Não informado'}
      `;

      const docsList = documents.length > 0 
        ? `DOCUMENTOS SUBIDOS E ANALISADOS:\n${documents.map(d => `- ${d.title} (${d.status}): ${d.ai_feedback || 'Sem feedback específico'}`).join('\n')}`
        : 'Nenhum documento subido ainda.';

      const prompt = `
        Você é o Panfilo.ai, Assistente de Viagem humano e altamente especializado em imigração. 
        Sua tarefa é preparar o usuário para sua entrevista de visto de forma EXAUSTIVA e DETALHADA.

        ${getBrainInstructions('interview_prep')}

        ${profileData}
        
        ${docsList}
        
        INSTRUÇÕES PARA A RESPOSTA (MUITO IMPORTANTE):
        1. Analise profundamente o perfil acima e os documentos subidos.
        2. Forneça uma preparação de entrevista EXTREMAMENTE COMPLETA e EXTENSA. Não economize nas palavras.
        3. Inclua MUITAS perguntas reais (pelo menos 10-15) que o cônsul ou oficial de imigração faria com base NESTE perfil específico.
        4. Para cada pergunta, sugira respostas estratégicas, destacando os pontos fortes do perfil dele.
        5. Dê MUITOS conselhos práticos sobre comportamento, vestimenta, tom de voz e postura.
        6. Abra a visão do usuário sobre como o processo funciona nos bastidores do consulado/imigração.
        7. Mentione dados específicos do perfil dele em vários pontos da resposta para mostrar que você conhece o caso dele a fundo.
        8. FORMATAÇÃO CRUCIAL: Use ESPAÇAMENTO DUPLO (duas quebras de linha/Enter) entre cada parágrafo, entre cada pergunta e entre cada seção. O texto deve ser muito fácil de ler e visualmente bem separado.
        9. Use uma linguagem profissional, encorajadora e humana.
        10. Não mencione que você é uma IA.
        11. Toda a resposta (incluindo as perguntas, respostas sugeridas e explicações) deve ser escrita inteiramente na língua: ${langName}.
      `;

      const response = await generateAI({
        model: 'gemini-3.5-flash',
        contents: prompt,
      });
      setInterviewContent(response.text);
    } catch (err: any) {
      console.error('Error preparing interview:', err);
      addToast(err?.message || t('jnyInterviewError'), 'error');
    } finally {
      setIsPreparingInterview(false);
    }
  };

  const handleAddExpense = () => {
    setFinancialModalType('expense');
    setFinancialDescription('');
    setFinancialAmount('');
    setFinancialCategory('general');
    setIsFinancialModalOpen(true);
  };

  const handleAddIncome = () => {
    setFinancialModalType('income');
    setFinancialDescription('');
    setFinancialAmount('');
    setFinancialCategory('general');
    setIsFinancialModalOpen(true);
  };

  const handleSaveFinancialTransaction = async () => {
    if (!user) return;
    const amount = parseFloat(financialAmount);
    if (!financialDescription.trim()) {
      addToast(t('toastEnterValidDescription'), 'error');
      return;
    }
    if (isNaN(amount) || amount <= 0) {
      addToast(t('toastEnterValidNumber'), 'error');
      return;
    }

    try {
      if (financialModalType === 'expense') {
        const { data, error } = await supabase.from('journey_expenses').insert({
          user_id: user.id,
          description: financialDescription.trim(),
          amount,
          category: financialCategory,
          date: new Date().toISOString().split('T')[0]
        }).select().single();

        if (error) throw error;
        setExpenses([...expenses, data]);
        addToast(t('toastExpenseAdded'), 'success');
      } else {
        const { data, error } = await supabase.from('journey_expenses').insert({
          user_id: user.id,
          description: financialDescription.trim(),
          amount,
          category: 'income',
          date: new Date().toISOString().split('T')[0]
        }).select().single();

        if (error) throw error;
        setIncome([...income, data]);
        addToast(t('toastEntryAdded'), 'success');
      }
      setIsFinancialModalOpen(false);
    } catch (err) {
      console.error('Error adding transaction:', err);
      addToast(t('toastErrSaveTransaction'), 'error');
    }
  };

  const handleAnalyzeSituation = async (profileOverride?: JourneyProfile) => {
    const analysisProfile = profileOverride || profile;
    if (!analysisProfile || !user) return;

    setIsAnalyzingSituation(true);
    try {
      const langName = getAiLanguageName(language);
      const dataSummary = {
        profile: analysisProfile,
        documents: documents.map(d => ({ title: d.title, completed: d.is_completed })),
        expenses: expenses.map(e => ({ desc: e.description, amount: e.amount })),
        income: income.map(i => ({ desc: i.description, amount: i.amount })),
        tasks: tasks.map(t => ({ title: t.title, completed: t.is_completed })),
        courses: courses.map(c => ({ name: c.name, status: c.status })),
        notes
      };

      const prompt = `
        Você é o Panfilo.ai, Assistente de Viagem humano e altamente especializado da nossa plataforma, fundada pelo CEO D.C.

        ${getBrainInstructions('situation_analysis')}

        Analise a situação atual de ${user.user_metadata.full_name || t('userSingular')} para o seu processo de emigração.
        
        DADOS DO PERFIL (MUITO IMPORTANTE - USE ESTES DADOS NA SUA RESPOSTA):
        - Nome Completo: ${analysisProfile.full_name || 'Não informado'}
        - Origem: ${analysisProfile.origin_country}
        - Destino: ${analysisProfile.destination_country}
        - Tipo de Visto: ${analysisProfile.visa_type}
        - Situação Atual: ${analysisProfile.current_status}
        - Objetivo Principal: ${analysisProfile.goal_type || 'Não informado'}
        - Expectativa de Tempo: ${analysisProfile.timeline || 'Não informado'}
        
        DADOS PESSOAIS:
        - Data de Nascimento: ${analysisProfile.date_of_birth || 'Não informado'}
        - Nacionalidade: ${analysisProfile.nationality || 'Não informado'}
        - Estado Civil: ${analysisProfile.marital_status || 'Não informado'}
        - Dependentes: ${analysisProfile.number_of_dependents || 0}
        
        LOCALIZAÇÃO ATUAL:
        - País: ${analysisProfile.current_country || 'Não informado'}
        - Cidade: ${analysisProfile.current_city || 'Não informado'}
        - Status Legal: ${analysisProfile.legal_status || 'Não informado'}
        - Já esteve no destino: ${analysisProfile.has_been_in_destination_country ? 'Sim' : 'Não'}
        
        EDUCAÇÃO:
        - Nível: ${analysisProfile.education_level || 'Não informado'}
        - Área: ${analysisProfile.field_of_study || 'Não informado'}
        - Instituição: ${analysisProfile.institution_name || 'Não informado'}
        
        EXPERIÊNCIA PROFISSIONAL:
        - Cargo: ${analysisProfile.current_job_title || 'Não informado'}
        - Anos Exp: ${analysisProfile.years_of_experience || 0}
        - Área: ${analysisProfile.professional_field || 'Não informado'}
        - Oferta de Emprego no Destino: ${analysisProfile.has_job_offer_in_destination ? 'Sim' : 'Não'}
        
        SITUAÇÃO FINANCEIRA:
        - Renda Mensal: ${analysisProfile.monthly_income_range || 'Não informado'}
        - Poupança: ${analysisProfile.savings_range || 'Não informado'}
        - Tem Patrocinador: ${analysisProfile.has_sponsor ? 'Sim' : 'Não'}
        - Orçamento Inicial: ${analysisProfile.initial_budget} ${analysisProfile.budget_currency}
        - Saldo Atual: ${currentBalance} ${analysisProfile.budget_currency}
        
        HISTÓRICO DE IMIGRAÇÃO:
        - Visto Recusado: ${analysisProfile.previous_visa_refusal ? 'Sim' : 'Não'}
        - Deportação: ${analysisProfile.previous_deportation ? 'Sim' : 'Não'}
        - Entrada Ilegal: ${analysisProfile.previous_illegal_entry ? 'Sim' : 'Não'}
        - Visto Válido: ${analysisProfile.has_valid_visa ? 'Sim' : 'Não'}
        
        DADOS COMPLEMENTARES: ${JSON.stringify({
          documents: documents.map(d => ({ title: d.title, status: d.status, completed: d.is_completed })),
          expenses: expenses.map(e => ({ desc: e.description, amount: e.amount })),
          income: income.map(i => ({ desc: i.description, amount: i.amount })),
          tasks: tasks.map(t => ({ title: t.title, completed: t.is_completed })),
          courses: courses.map(c => ({ name: c.name, status: c.status })),
          notes
        })}
        
        INSTRUÇÕES PARA A RESPOSTA:
        1. Seja natural, humano e acolhedor. Use o nome do usuário.
        2. Mencione dados específicos do perfil dele para mostrar que você conhece a situação.
        3. FOCO DA RESPOSTA (DISTRIBUIÇÃO DE CONTEÚDO):
           - Se o objetivo principal for ESTUDO: 70% sobre estudos, 20% sobre trabalho, 10% extras.
           - Se o objetivo principal for TRABALHO: 70% sobre trabalho, 20% sobre estudos, 10% extras.
           - Se o objetivo principal for TURISMO: 70% sobre turismo, 20% sobre trabalho, 10% extras.
           - Para outros objetivos, foque 70% no objetivo principal declarado.
        4. FORMATAÇÃO: Títulos e palavras de destaque devem ser escritos em MAIÚSCULO E NEGRITO (ex: **ANÁLISE DA SITUAÇÃO FINANCEIRA**). Não use tags HTML como <b>.
        5. PLANO DE AÇÃO: Explique detalhadamente o plano de ação passo a passo.
        6. EXTENSÃO: Pode escrever muito, seja extremamente detalhado, volumoso e amplo na sua análise.
        7. Sugira cursos específicos para ele se preparar (idiomas, técnicos, etc).
        8. Identifique as áreas que mais empregam no país de destino (${analysisProfile.destination_country}) relacionadas ao perfil dele.
        9. Sugira cursos profissionais extras que seriam benéficos no país de destino.
        10. Analise se os valores financeiros são compatíveis com o destino e visto.
        
        Sua resposta deve ser em Markdown, bem estruturada e fácil de ler.
        
        Chame o usuário pelo nome. Seja sério, profissional e motivador, seguindo a mentalidade de D.C.
        
        REGRAS CRÍTICAS:
        1. Use **TEXTO EM MAIÚSCULO E NEGRITO** para títulos e destaques importantes.
        2. Use o termo "D.C." para se referir ao CEO. Evite usar o nome completo David Cumbo.
        3. NÃO faça perguntas ao usuário. Ele não pode responder. Apenas dê ordens e orientações claras.
        4. Organize a lista de documentos necessários de forma muito clara, explicando a importância de cada um.
        5. Responda sempre na língua do usuário: ${langName}.
        6. Baseie-se em fontes oficiais (Consulados, ICE, etc.) e na realidade local.
        7. Não mencione que você é uma IA.
      `;

      const response = await generateAI({
        model: 'gemini-3.5-flash',
        contents: prompt,
      });
      setSituationAnalysis(response.text);
      
      // Automatically trigger document listing after analysis
      void handleAutoListDocuments({ profileOverride: analysisProfile, skipConfirmation: true });

      // Analyze all unanalyzed documents that have an image
      const unanalyzedDocs = documents.filter(d => d.image_url && !d.analysis_result);
      for (const doc of unanalyzedDocs) {
        await analyzeDocument(doc.id, doc.image_url!);
      }
    } catch (err: any) {
      console.error('Error analyzing situation:', err);
      addToast(err?.message || t('jnySituationError'), 'error');
    } finally {
      setIsAnalyzingSituation(false);
    }
  };

  const handleFinishProfileAndAnalyze = async () => {
    if (!profile) return;
    const completedProfile = { ...profile, ...editProfileData } as JourneyProfile;
    await handleUpdateProfile(editProfileData);
    await handleAnalyzeSituation(completedProfile);
    setIsProfileWizardOpen(false);
    setActiveTab('planning');
  };

  const handleDeleteAllDocuments = async () => {
    if (!user || !window.confirm(t('confirmDeleteUnpinnedDocs'))) return;
    
    try {
      // 1. Get non-pinned documents to find their storage paths
      const docsToDelete = documents.filter(d => !d.is_pinned);
      
      if (docsToDelete && docsToDelete.length > 0) {
        // 2. Delete files from storage
        const keysToDelete = docsToDelete
          .map(doc => {
            if (doc.storage_path) return doc.storage_path;
            if (doc.image_url && !doc.image_url.startsWith('http')) return doc.image_url;
            if (doc.image_url && doc.image_url.includes('/private/')) {
              return decodeURIComponent(doc.image_url.split('/private/')[1].split('?')[0]);
            }
            return null;
          })
          .filter((k): k is string => k !== null);

        if (keysToDelete.length > 0) {
          await Promise.all(keysToDelete.map(k => deleteFromR2(k).catch(() => {})));
        }

        // 3. Delete records from database
        const idsToDelete = docsToDelete.map(d => d.id);
        const { error: deleteError } = await supabase
          .from('journey_documents')
          .delete()
          .in('id', idsToDelete);
        
        if (deleteError) throw deleteError;

        setDocuments(documents.filter(d => d.is_pinned));
        addToast(t('toastUnpinnedDocsRemoved'), 'success');
      } else {
        addToast(t('toastNoDocsToDelete'), 'info');
      }
    } catch (err) {
      console.error('Error deleting documents:', err);
    }
  };

  const handleAutoListDocuments = async (options?: { profileOverride?: JourneyProfile; skipConfirmation?: boolean }) => {
    const activeProfile = options?.profileOverride || profile;
    if (!activeProfile || !user) return;
    const replaceableDocuments = documents.filter(document => !document.is_pinned && !document.image_url);
    if (!options?.skipConfirmation && replaceableDocuments.length > 0 && !window.confirm(t('jnyListReplaceConfirm'))) return;
    setIsAutoListing(true);
    try {
      const langName = getAiLanguageName(language);
      const prompt = `
        Você é o Panfilo.ai, Assistente de Viagem especializado da nossa plataforma, fundada pelo CEO D.C.

        ${getBrainInstructions('auto_list_documents')}

        Analise o perfil completo do usuário para listar os documentos necessários:
        - Nome: ${user.user_metadata.full_name || t('userSingular')}
        - Origem: ${activeProfile.origin_country}
        - Destino: ${activeProfile.destination_country}
        - Tipo de Visto: ${activeProfile.visa_type}
        - Capacidade Financeira: ${activeProfile.financial_capacity} ${activeProfile.budget_currency}
        - Orçamento Inicial: ${activeProfile.initial_budget} ${activeProfile.budget_currency}
        - Data da Viagem: ${activeProfile.travel_date || 'Não definida'}
        - Objetivo: ${activeProfile.purpose || 'Não definido'}
        
        Com base nestes dados específicos (especialmente origem, destino, nacionalidade, objetivo, tipo de visto e recursos financeiros), cria uma checklist documental COMPLETA, prática e sem duplicados. Ordena os itens pela dependência e urgência: primeiro os que normalmente demoram mais ou exigem marcação, tradução, reconhecimento, autenticação, legalização ou apostila.
        
        Nível 1: documentos a obter/preparar no país de origem (${activeProfile.origin_country}) antes da candidatura e da viagem.
        Nível 2: documentos, registos e comprovativos a tratar no país de destino (${activeProfile.destination_country}) após a chegada.
        
        Analisa, quando aplicável ao caso: identidade e registo civil; candidatura, formulários, taxas, agendamento e biometria; prova do objetivo da viagem; alojamento, itinerário e seguros; meios financeiros ou patrocinador; antecedentes e saúde; diplomas, reconhecimento profissional e idiomas; cônjuge, filhos e dependentes; traduções certificadas, autenticação, legalização e apostila; e, após a chegada, residência, morada, identificação fiscal, segurança social, saúde, banco e escola.

        Não apresentes como universal um requisito que dependa da nacionalidade, consulado, programa ou situação pessoal. Nesses casos, começa a descrição com "Se aplicável" e indica que deve ser confirmado no portal oficial, embaixada, consulado ou autoridade competente. Não inventes formulários, taxas, prazos ou autoridades. Cada descrição deve dizer brevemente para que serve, onde normalmente se obtém e qual validação especial pode ser necessária.
        
        Retorne os títulos e descrições dos documentos ("title" e "description" no JSON) inteiramente traduzidos na língua: ${langName}.
        
        Retorne APENAS um objeto JSON no seguinte formato:
        {
          "level1": [{"title": "Nome do Doc", "description": "Explicação curta"}],
          "level2": [{"title": "Nome do Doc", "description": "Explicação curta"}]
        }
        Seja preciso, conservador e baseado na realidade oficial. Evita documentos vagos e não repitas o mesmo documento com nomes diferentes.
      `;

      const response = await generateAI({
        model: 'gemini-3.5-flash',
        contents: prompt,
        config: { responseMimeType: 'application/json' },
      });
      const cleanedText = response.text.includes('```')
        ? response.text.replace(/```json/gi, '').replace(/```/g, '').trim()
        : response.text.trim();
      const result = JSON.parse(cleanedText);
      const levelOne = Array.isArray(result?.level1) ? result.level1 : [];
      const levelTwo = Array.isArray(result?.level2) ? result.level2 : [];
      if (levelOne.length === 0 && levelTwo.length === 0) {
        throw new Error(t('jnyListInvalid'));
      }

      // Uploaded and pinned documents are user work: updating the checklist must preserve them.
      const preservedDocuments = documents.filter(document => document.is_pinned || !!document.image_url);
      const preservedTitles = new Set(preservedDocuments.map(document => document.title.trim().toLowerCase()));
      const generatedTitles = new Set<string>();
      const normalizeGeneratedDocument = (document: any, level: 1 | 2) => {
        const title = typeof document?.title === 'string' ? document.title.trim() : '';
        const normalizedTitle = title.toLowerCase();
        if (!title || preservedTitles.has(normalizedTitle) || generatedTitles.has(normalizedTitle)) return null;
        generatedTitles.add(normalizedTitle);
        return {
          user_id: user.id,
          title,
          description: typeof document?.description === 'string' ? document.description.trim() : '',
          level,
          is_completed: false,
          status: 'pending',
        };
      };
      const newDocs = [
        ...levelOne.map((document: any) => normalizeGeneratedDocument(document, 1)),
        ...levelTwo.map((document: any) => normalizeGeneratedDocument(document, 2)),
      ].filter((document): document is NonNullable<typeof document> => document !== null);

      // Replace only pending placeholders; never delete a file the user has uploaded.
      const docsToDelete = documents.filter(document => !document.is_pinned && !document.image_url);
      if (docsToDelete.length > 0) {
        const idsToDelete = docsToDelete.map(d => d.id);
        const { error: deleteError } = await supabase
          .from('journey_documents')
          .delete()
          .in('id', idsToDelete);
        
        if (deleteError) throw deleteError;
      }

      let insertedDocuments: JourneyDocument[] = [];
      if (newDocs.length > 0) {
        const { data, error } = await supabase.from('journey_documents').insert(newDocs).select();
        if (error) throw error;
        insertedDocuments = (data || []).map(toJourneyDocument);
      }
      
      setDocuments([...preservedDocuments, ...insertedDocuments]);
      invalidateJourneyCache(user.id);
      addToast(t('jnyListUpdated').replace('{n}', String(insertedDocuments.length)), 'success');
    } catch (err: any) {
      console.error('Error auto-listing documents:', err);
      addToast(err?.message || t('jnyListError'), 'error');
    } finally {
      setIsAutoListing(false);
    }
  };

  const handleUpdateNotes = async (content: string) => {
    if (!user) return;
    setNotes(content);
    try {
      const { error } = await supabase.from('journey_notes').upsert({
        user_id: user.id,
        content,
        updated_at: new Date().toISOString()
      });
      if (error) throw error;
    } catch (err) {
      console.error('Error saving notes:', err);
    }
  };

  const calculateProgress = (level: number) => {
    const levelDocs = documents.filter(d => d.level === level);
    if (levelDocs.length === 0) return 0;
    const completed = levelDocs.filter(d => d.is_completed).length;
    return Math.round((completed / levelDocs.length) * 100);
  };

  const totalSpent = React.useMemo(() => expenses.reduce((acc, exp) => acc + Number(exp.amount), 0), [expenses]);
  const totalIncome = React.useMemo(() => income.reduce((acc, inc) => acc + Number(inc.amount), 0), [income]);
  const currentBalance = React.useMemo(() => (profile?.initial_budget || 0) + totalIncome - totalSpent, [profile?.initial_budget, totalIncome, totalSpent]);
  
  const getDaysFromTimeline = (timeline?: string) => {
    switch (timeline) {
      case 'Urgente': return 30;
      case '3 meses': return 90;
      case '6 meses': return 180;
      case '1 ano+': return 365;
      default: return null;
    }
  };

  const daysToTravel = profile?.travel_date 
    ? differenceInDays(parseISO(profile.travel_date), new Date()) 
    : getDaysFromTimeline(profile?.timeline);

  const handleAddEmergencyContact = async () => {
    if (!user) return;
    const name = prompt(t('name'));
    const phone = prompt(t('phone'));
    const type = prompt(t('type'));
    if (!name || !phone) return;

    try {
      const { data, error } = await supabase.from('journey_emergency_contacts').insert({
        user_id: user.id,
        name,
        phone,
        type: type || 'Geral'
      }).select().single();
      if (error) throw error;
      setEmergencyContacts([...emergencyContacts, data]);
    } catch (err) {
      console.error('Error adding contact:', err);
    }
  };

  const handleAddPackingItem = async () => {
    if (!user) return;
    const item = prompt(t('item'));
    const category = prompt(t('category'));
    if (!item) return;

    try {
      const { data, error } = await supabase.from('journey_packing_list').insert({
        user_id: user.id,
        item,
        category: category || 'Geral',
        is_packed: false
      }).select().single();
      if (error) throw error;
      setPackingList([...packingList, data]);
    } catch (err) {
      console.error('Error adding packing item:', err);
    }
  };

  const handleTogglePackingItem = async (item: JourneyPackingItem) => {
    try {
      const { error } = await supabase.from('journey_packing_list').update({ is_packed: !item.is_packed }).eq('id', item.id);
      if (error) throw error;
      setPackingList(packingList.map(p => p.id === item.id ? { ...p, is_packed: !p.is_packed } : p));
    } catch (err) {
      console.error('Error toggling packing item:', err);
    }
  };

  const handleAddArrivalStep = async () => {
    if (!user) return;
    const step = prompt(t('step'));
    if (!step) return;

    try {
      const { data, error } = await supabase.from('journey_arrival_checklist').insert({
        user_id: user.id,
        step,
        is_completed: false
      }).select().single();
      if (error) throw error;
      setArrivalChecklist([...arrivalChecklist, data]);
    } catch (err) {
      console.error('Error adding arrival step:', err);
    }
  };

  const handleToggleArrivalStep = async (step: JourneyArrivalStep) => {
    try {
      const { error } = await supabase.from('journey_arrival_checklist').update({ is_completed: !step.is_completed }).eq('id', step.id);
      if (error) throw error;
      setArrivalChecklist(arrivalChecklist.map(s => s.id === step.id ? { ...s, is_completed: !s.is_completed } : s));
    } catch (err) {
      console.error('Error toggling arrival step:', err);
    }
  };

  const handleAddCourse = async () => {
    if (!user) return;
    const name = prompt(t('name'));
    const institution = prompt(t('institution'));
    if (!name || !institution) return;
    try {
      const { data, error } = await supabase.from('journey_courses').insert({
        user_id: user.id,
        name,
        institution,
        status: 'Em andamento'
      }).select().single();
      if (error) throw error;
      setCourses([...courses, data]);
    } catch (err) {
      console.error('Error adding course:', err);
    }
  };

  const handleDeleteExpense = async (id: string) => {
    try {
      const { error } = await supabase.from('journey_expenses').delete().eq('id', id);
      if (error) throw error;
      setExpenses(expenses.filter(e => e.id !== id));
    } catch (err) {
      console.error('Error deleting expense:', err);
    }
  };

  const handleDeleteDocument = async (id: string) => {
    try {
      const { error } = await supabase.from('journey_documents').delete().eq('id', id);
      if (error) throw error;
      setDocuments(documents.filter(d => d.id !== id));
    } catch (err) {
      console.error('Error deleting document:', err);
    }
  };

  // One guided route through the whole product. Every percentage below is derived from
  // real user data, so the dashboard always answers the two questions that matter most:
  // "where am I?" and "what should I do next?".
  const documentApprovalProgress = documents.length > 0
    ? Math.round((documents.filter(d => d.status === 'approved' || d.is_completed).length / documents.length) * 100)
    : 0;
  const financialProgress = profile?.initial_budget || profile?.savings_range ? 100 : expenses.length > 0 ? 60 : 0;
  const logisticsItems = packingList.length + arrivalChecklist.length;
  const logisticsDone = packingList.filter(item => item.is_packed).length + arrivalChecklist.filter(item => item.is_completed).length;
  const logisticsProgress = logisticsItems > 0 ? Math.round((logisticsDone / logisticsItems) * 100) : 0;
  const planSignals = [profile?.origin_country, profile?.destination_country, profile?.goal_type || profile?.purpose, profile?.visa_type];
  const planProgress = Math.round((planSignals.filter(Boolean).length / planSignals.length) * 100);
  const applicationProgress = profile?.has_valid_visa
    ? 100
    : profile?.current_status === 'Visto Aplicado'
      ? 65
      : interviewContent
        ? 35
        : 0;

  const journeyPhases = [
    { id: 'plan', label: t('jnyPhasePlan'), progress: planProgress, tab: 'overview', icon: Compass },
    { id: 'profile', label: t('jnyPhaseProfile'), progress: completionPercentage, tab: 'overview', icon: User },
    { id: 'documents', label: t('jnyPhaseDocs'), progress: documentApprovalProgress, tab: 'documents', icon: FileText },
    { id: 'financial', label: t('jnyPhaseBudget'), progress: financialProgress, tab: 'financial', icon: Wallet },
    { id: 'application', label: t('jnyPhaseApplication'), progress: applicationProgress, tab: 'prep', icon: Shield },
    { id: 'travel', label: t('jnyPhaseTravel'), progress: logisticsProgress, tab: 'logistics', icon: Plane },
  ] as const;
  const journeyOverallProgress = Math.round(
    journeyPhases.reduce((total, phase) => total + phase.progress, 0) / journeyPhases.length
  );
  const firstIncompleteJourneyPhase = journeyPhases.findIndex(phase => phase.progress < 100);
  const currentJourneyPhaseIndex = firstIncompleteJourneyPhase === -1
    ? journeyPhases.length - 1
    : firstIncompleteJourneyPhase;
  const currentJourneyPhase = journeyPhases[currentJourneyPhaseIndex];
  const nextRequiredDocument =
    documents.find(document => document.status === 'rejected' || document.status === 'needs_correction')
    || documents.find(document => !document.image_url)
    || documents.find(document => document.status !== 'approved' && !document.is_completed)
    || null;

  const journeyNextAction = !profile?.planning_stage
    ? { title: t('jnyNextStartTitle'), description: t('jnyNextStartDesc'), kind: 'start' as const }
    : profile.planning_stage === 'exploring' && (!profile.destination_country || !profile.visa_type)
      ? { title: t('jnyNextDiscoverTitle'), description: t('jnyNextDiscoverDesc'), kind: 'discover' as const }
      : planProgress < 100 || completionPercentage < 80
        ? { title: t('jnyNextProfileTitle'), description: t('jnyNextProfileDesc'), kind: 'profile' as const }
        : documents.length === 0
          ? { title: t('jnyNextGenTitle'), description: t('jnyNextGenDesc'), kind: 'generate-docs' as const }
          : nextRequiredDocument
            ? { title: t('jnyNextDocTitle').replace('{title}', nextRequiredDocument.title), description: nextRequiredDocument.image_url ? t('jnyNextDocReviewDesc') : t('jnyNextDocUploadDesc'), kind: 'documents' as const }
            : financialProgress < 100
              ? { title: t('jnyNextBudgetTitle'), description: t('jnyNextBudgetDesc'), kind: 'financial' as const }
              : applicationProgress < 100
                ? { title: t('jnyNextPrepTitle'), description: t('jnyNextPrepDesc'), kind: 'prep' as const }
                : { title: t('jnyNextTravelTitle'), description: t('jnyNextTravelDesc'), kind: 'logistics' as const };

  const handlePrimaryJourneyAction = () => {
    switch (journeyNextAction.kind) {
      case 'start':
        setActiveTab('overview');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        break;
      case 'discover':
        setActiveTab('overview');
        if (discoveryMessages.length === 0) handleStartDiscoveryChat();
        setIsDiscoveryChatOpen(true);
        if (user?.id) openPanfiloJourneyChat(user.id);
        break;
      case 'profile':
        handleOpenProfileWizard();
        break;
      case 'generate-docs':
        setActiveTab('documents');
        void handleAutoListDocuments();
        break;
      case 'documents':
        openToolScreen('documents', nextRequiredDocument?.level === 2 ? 'destination' : 'origin');
        break;
      case 'financial':
        setActiveTab('financial');
        break;
      case 'prep':
        setActiveTab('prep');
        break;
      case 'logistics':
        setActiveTab('logistics');
        break;
    }
  };

  // The open tool's screen: a document that is gone (deleted, a stale link) leaves its list, and the interview tool
  // without a simulation has no chat or guide to show — it stays on its start screen.
  const screenParam = journeyScreen(activeTab, searchParams.get('screen'));
  const openDocument = screenParam === 'document' ? documents.find((doc) => doc.id === searchParams.get('doc')) ?? null : null;
  const screen = screenParam === 'document' && !openDocument ? null : activeTab === 'prep' && !interviewContent ? null : screenParam;
  const screenTitle = screen === 'document' && openDocument ? openDocument.title : screen ? journeyScreenTitle(activeTab, screen, t) : journeyToolLabel;
  const documentListScreen = openDocument?.level === 2 ? 'destination' : 'origin';
  // A tool's inner screen was a step of its own (openScreen pushes): Back is that step. A tool's list replaced
  // the overview (setActiveTab replaces), so its Back is the overview, the view the member came from.
  const goBack = () => {
    if (!screen) {
      // Return to the Library hub so every tool stays one tap away (never a blank chat-only overview).
      setMuseSurface('library');
      setActiveTab('overview');
    } else {
      screenBack(() => openScreen(screen === 'document' ? documentListScreen : null));
    }
  };
  // Each tool that has a guide shows it from its bar; the overview's is a row of its profile group.
  const guideTabs: readonly JourneyTab[] = ['documents', 'financial', 'prep', 'logistics', 'extra'];
  const levelDocs = screen === 'destination' ? docMetrics.l2 : docMetrics.l1;
  const levelDone = screen === 'destination' ? levelDocs.filter((doc) => doc.is_completed).length : docMetrics.l1Approved.length;

  // Handed over from the Home: the chat's own frame stands in for the page (with the member's words already on it) until the
  // real chat is on screen, so what they see after the tap is the chat — never the page's skeleton or overview first.
  const chatOnScreen = isDiscoveryChatOpen && isDiscoveryExpanded && Boolean(profile?.planning_stage);
  if (launchRequested && !launchGaveUp && !chatOnScreen && (loading || profile)) {
    return (
      <PanfiloOpeningShell
        message={launchMessage}
        // The chat's own placeholder (see its composer below), so the field does not change its words when the chat takes over.
        placeholder={profile?.planning_stage === 'has_plans' ? t('relocAssistantPlaceholder') : t('writeYourAnswer')}
        onBack={leavePage}
      />
    );
  }

  if (loading) {
    return <JourneySkeleton />;
  }

  // Panfilo.ai reads and changes the plan only on the server's v2 path (the tools live there); an
  // account the server keeps on the old /api/chat path keeps the discovery chat it had and no more.
  const panelChatAvailable = discoveryEngineRef.current !== 'legacy';

  const museShowEmptyHome = museSurface === 'chat'
    && !profile?.planning_stage
    && discoveryMessages.length === 0
    && !isDiscoveryChatOpen;

  // Panfilo chat page (Travel Dashboard): one PanfiloChatHeader only — never stacked on PageHeader.
  const showPanfiloChatPage = museSurface === 'chat'
    && isDiscoveryChatOpen
    && isDiscoveryExpanded
    && Boolean(profile?.planning_stage);

  const museHeaderMenuItems: PanfiloMenuItem[] = [
    {
      key: 'history',
      label: t('journeyMuseConversations') || 'Conversations',
      icon: <History size={18} />,
      onSelect: () => openMuseMenuRef.current(),
    },
    {
      key: 'new-chat',
      label: t('journeyMuseNewChat') || 'New chat',
      icon: <SquarePen size={18} />,
      onSelect: () => { void handleMuseNewChat(); },
    },
    {
      key: 'attach',
      label: t('journeyMuseAttachDocs') || t('documents'),
      icon: <Paperclip size={18} />,
      onSelect: () => handleMuseSurfaceChange('documents'),
    },
    ...(profile?.planning_stage !== 'exploring' ? [{
      key: 'briefing',
      label: t('relocBriefingButton'),
      icon: <Sparkles size={18} />,
      onSelect: () => void handleSendDiscoveryMessage(t('relocBriefingPrompt')),
      disabled: isDiscoverySending,
    }] : []),
    {
      key: 'starred',
      label: showDiscoveryStarredOnly ? t('showAllMessages') : t('showStarredOnly'),
      icon: <Star size={18} className={showDiscoveryStarredOnly ? 'fill-current' : ''} />,
      active: showDiscoveryStarredOnly,
      onSelect: () => setShowDiscoveryStarredOnly((v) => !v),
    },
    {
      key: 'library',
      label: t('journeyMuseLibrary') || t('myJourney'),
      icon: <LayoutGrid size={18} />,
      onSelect: () => handleMuseSurfaceChange('library'),
    },
    {
      key: 'restart-chat',
      label: t('restartConversation'),
      icon: <RotateCcw size={18} />,
      onSelect: () => { void handleResetDiscoveryChat(); },
      disabled: isDiscoverySending,
    },
    {
      key: 'restart-process',
      label: t('restartProcess'),
      icon: <RotateCcw size={18} />,
      onSelect: () => setIsResetConfirmOpen(true),
    },
  ];

  // `overflow-x: clip` on the root — never `overflow-hidden` / `overflow-y-auto`: that made
  // the page a scroll box and killed sticky PageHeader (same lesson as contact-profile).
  return (
    <JourneyMuseShell
      userId={user?.id}
      userName={user?.user_metadata?.full_name || account?.full_name || t('mockUserName')}
      avatar={<Avatar src={account?.avatar_url ?? ''} userId={account?.id} className="w-full h-full" />}
      planLabel={discoveryAiUsage?.plan?.name || undefined}
      conversations={museConversations}
      activeConversationId={activeMuseConversationId}
      surface={museSurface}
      showEmptyHome={museShowEmptyHome}
      hideBottomNav={showPanfiloChatPage}
      onSurfaceChange={handleMuseSurfaceChange}
      onNewChat={() => { void handleMuseNewChat(); }}
      onOpenConversation={(id) => { void handleMuseOpenConversation(id); }}
      onQuickStart={handleMuseQuickStart}
      onSignOut={() => { void signOut(); }}
      onOpenProfile={handleOpenProfileWizard}
      search={museSearch}
      onSearchChange={setMuseSearch}
      header={({ openMenu }) => {
        openMuseMenuRef.current = openMenu;
        if (activeTab !== 'overview') {
          return (
            <PageHeader
              onBack={goBack}
              title={screenTitle}
              right={guideTabs.includes(activeTab) && !screen ? (
                <button
                  type="button"
                  onClick={() => setActiveGuide(activeTab)}
                  className="ui-control"
                  aria-label={t('viewGuide')}
                  title={t('viewGuide')}
                >
                  <CircleHelp size={18} />
                </button>
              ) : undefined}
            />
          );
        }
        // Chat page draws PanfiloChatHeader inside the conversation — never stack PageHeader on it.
        if (showPanfiloChatPage) return null;
        // Library / entry: Painel PageHeader (back + myJourney + Muse actions).
        return (
          <PageHeader
            backTo="/"
            title={t('myJourney')}
            right={(
              <>
                <button
                  type="button"
                  className="ui-control"
                  onClick={openMenu}
                  aria-label={t('journeyMuseConversations') || 'Conversations'}
                  title={t('journeyMuseConversations') || 'Conversations'}
                >
                  <History size={18} />
                </button>
                <button
                  type="button"
                  className="ui-control"
                  onClick={() => { void handleMuseNewChat(); }}
                  aria-label={t('journeyMuseNewChat') || 'New chat'}
                  title={t('journeyMuseNewChat') || 'New chat'}
                >
                  <SquarePen size={18} />
                </button>
                <RoundMenu
                  label={t('moreOptions')}
                  icon={<MoreHorizontal size={18} aria-hidden="true" />}
                  items={museHeaderMenuItems.filter((item) => item.key !== 'history' && item.key !== 'new-chat')}
                  className="ui-control"
                />
                <button
                  type="button"
                  onClick={() => setIsResetConfirmOpen(true)}
                  className="ui-control"
                  aria-label={t('restartProcess')}
                  title={t('restartProcess')}
                >
                  <RotateCcw size={18} />
                </button>
              </>
            )}
          />
        );
      }}
    >
    <div
      className={cn(
        'ui-page bg-background text-foreground relative overflow-x-clip font-sans',
        // Chat fills the Muse column; Library / Planning grow with content so `.journey-muse__body` scrolls.
        showPanfiloChatPage ? 'flex flex-col flex-1 min-h-0' : undefined,
      )}
      data-loading={loading}
    >
      <main className={cn('ui-shell ui-shell--column', showPanfiloChatPage ? 'flex flex-col flex-1 min-h-0' : undefined)}>
        <AnimatePresence mode="wait">
          {activeTab === 'overview' && (
            <motion.div 
              key="overview"
              // Handed over from the Home the full-screen chat is inside this wrapper: fading or sliding it in would show the
              // page through the chat (a fixed child follows its ancestor's opacity and offset).
              initial={isDiscoveryExpanded ? false : { opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className={museSurface === 'chat' ? 'ui-list-page flex flex-col flex-1 min-h-0' : 'ui-list-page'}
            >
              {museSurface !== 'chat' ? (
              <section className="ui-card">
                <button type="button" className="ui-list-row" onClick={handleOpenProfileWizard}>
                  <span className="settings-avatar"><Avatar src={account?.avatar_url ?? ''} userId={account?.id} className="w-full h-full" /></span>
                  <span className="ui-list-main">
                    <span className="ui-list-title settings-name">{user?.user_metadata?.full_name || t('mockUserName')}</span>
                    <span className="ui-list-desc">{`${profile?.origin_country || t('originTBD')} — ${profile?.destination_country || t('destinationTBD')}`}</span>
                  </span>
                  <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                </button>
                <div className="ui-list-row">
                  <span className="ui-list-main">
                    <span className="ui-list-title">{t('profileReadinessAI')}</span>
                    <JourneyMeter value={completionPercentage} label={t('profileReadinessAI')} />
                    <span className="ui-list-desc">{completionPercentage < 100 ? t('journeyReadinessMore') : t('journeyReadinessDone')}</span>
                  </span>
                  <span className="ui-list-value text-accent">{completionPercentage}%</span>
                </div>
                <TopicRow icon={CircleHelp} label={t('viewGuide')} onOpen={() => setActiveGuide('overview')} />
              </section>
              ) : null}

              {/* Entry flow: which path is this user on? Asked once, stored on the profile. */}
              {!profile?.planning_stage && (
                <section>
                  <h2 className="ui-list-heading">{t('jnyEntryHeading')}</h2>
                  <nav className="ui-card" aria-label={t('jnyEntryHeading')}>
                    <TopicRow
                      icon={Compass}
                      label={t('jnyEntryNoIdea')}
                      note={t('jnyEntryNoIdeaNote')}
                      onOpen={() => handleUpdateProfile({ planning_stage: 'exploring' })}
                    />
                    <TopicRow
                      icon={CheckCircle2}
                      label={t('jnyEntryHasPlan')}
                      note={t('jnyEntryHasPlanNote')}
                      onOpen={handleChooseHasPlans}
                    />
                  </nav>
                  <div className="pt-2">
                    <p className="ui-card-hint">{t('jnyEntryHint')}</p>
                  </div>
                </section>
              )}

              {/* Path 2: no plan yet — Panfilo.ai builds one with the user, right here in Home. */}
              {profile?.planning_stage === 'exploring' && discoveryMessages.length === 0 && (
                <section>
                  <h2 className="ui-list-heading">{t('organiseIdeaWithPanfilo')}</h2>
                  <div className="ui-card">
                    <div className="ui-list-row">
                      <PanfiloAvatar className="h-10 w-10 shrink-0" />
                      <span className="ui-list-main ui-list-desc">{t('buildPlanTogether')}</span>
                    </div>
                    <TopicRow icon={MessageSquare} label={t('startConversation')} onOpen={handleStartDiscoveryChat} />
                    <TopicRow icon={ArrowLeft} label={t('changeMyChoice')} onOpen={() => handleUpdateProfile({ planning_stage: null })} />
                  </div>
                </section>
              )}

              {/* Conversation already started but collapsed: a compact group to reopen it. */}
              {profile?.planning_stage === 'exploring' && discoveryMessages.length > 0 && !isDiscoveryChatOpen && (
                <section>
                  <h2 className="ui-list-heading">{t('organiseIdeaWithPanfilo')}</h2>
                  <div className="ui-card">
                    <div className="ui-list-row">
                      <PanfiloAvatar className="h-10 w-10 shrink-0" />
                      <span className="ui-list-main ui-list-desc">{t('continueConversationDesc')}</span>
                    </div>
                    <TopicRow icon={MessageSquare} label={t('continueConversation')} onOpen={() => {
                      setIsDiscoveryChatOpen(true);
                      if (user?.id) openPanfiloJourneyChat(user.id);
                      expandPanfiloJourneyChat();
                    }} />
                    <TopicRow icon={ArrowLeft} label={t('changeMyChoice')} onOpen={() => handleUpdateProfile({ planning_stage: null })} />
                  </div>
                </section>
              )}

              {/* Travel Dashboard opens on this Panfilo.ai chat page (PanfiloChatHeader = sole chrome). */}
              {showPanfiloChatPage && (
                <motion.div
                  ref={discoveryChatCardRef}
                  // Full screen there is no page to fade in over — handed over from the Home it takes the shell's place at once.
                  initial={isDiscoveryExpanded ? false : { opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="journey-muse-chat flex flex-col flex-1 min-h-0"
                >
                  <PanfiloChatHeader
                    title="Panfilo.ai"
                    subtitle={t('myJourney')}
                    busy={isDiscoverySending}
                    floating={false}
                    onBack={() => {
                      minimizePanfiloJourneyChat();
                      leavePage();
                    }}
                    backLabel={t('close')}
                    menuLabel={t('moreOptions')}
                    menuItems={museHeaderMenuItems}
                  />

                  {/* Modo PANFILO.ai: the request in progress stays in view above the messages while it is open —
                      outside the list, so following the newest line never scrolls because of it. Folded it is one
                      bar under the header; unfolded it takes the messages' room down to the input — inside the
                      screen, so the input stays in view on a phone too — and folding gives it back. */}
                  {panfiloRequests.hasOpen && (
                    <div className={cn(
                      // In full screen its line under the bar ends where the composer does.
                      "overflow-y-auto border-b border-border/70 bg-background px-4",
                      isDiscoveryExpanded ? "sm:mx-6 sm:px-0" : "sm:px-6",
                      !discoveryTrackerExpanded ? "max-h-[45dvh] shrink-0 py-1"
                        : isDiscoveryExpanded ? "flex-1 min-h-0 py-3" : "min-h-[300px] max-h-[calc(100dvh_-_20rem)] py-3"
                    )}>
                      <div className={cn(isDiscoveryExpanded && "mx-auto w-full max-w-3xl")}>
                        <PanfiloRequestTracker variant="chat" onPropose={assistantProposals.propose} onExpandedChange={setDiscoveryTrackerExpanded} />
                      </div>
                    </div>
                  )}

                  <div
                    ref={discoveryFollow.setList}
                    onScroll={discoveryFollow.onScroll}
                    className={cn(
                    "panfilo-chat px-4 py-6 sm:px-6 bg-background overflow-y-auto flex flex-col gap-6 no-scrollbar",
                    // Opened in place it fills what is left of the card between its header and the composer, and scrolls.
                    isDiscoveryExpanded || toolsCardHeight !== null ? "flex-grow flex-1 min-h-0" : "min-h-[300px] max-h-[550px]",
                    discoveryTrackerExpanded && "hidden"
                  )}>
                    {showDiscoveryStarredOnly && shownDiscoveryMessages.filter((m) => m.id && discoveryStarredIds.has(m.id)).length === 0 && (
                      <p className="text-center text-xs text-muted-foreground font-semibold py-6">
                        {t('noStarredMessages')}
                      </p>
                    )}
                    {shownDiscoveryMessages.map((msg, index) => {
                      const isUser = msg.role === 'user';
                      const isStarred = !!msg.id && discoveryStarredIds.has(msg.id);
                      if (showDiscoveryStarredOnly && !isStarred) return null;
                      const parsed = isUser ? null : extractFieldRequests(msg.content);
                      const fieldSetParsed = isUser ? null : extractFieldSets(parsed!.cleanContent);
                      const docsParsed = isUser ? null : extractDocumentRequest(fieldSetParsed!.cleanContent);
                      const yesNoParsed = isUser ? null : extractYesNoCheck(docsParsed!.cleanContent);
                      const planParsed = isUser ? null : extractFinalPlan(yesNoParsed!.cleanContent);
                      // All hidden markers are stripped before display (FINAL_PLAN keeps its
                      // wrapped text, only the tags themselves disappear) — including one still
                      // arriving in the stream, and any internal context a model echoed.
                      const displayContent = isUser ? msg.content : displayAssistantText(planParsed!.cleanContent);
                      // Only the newest assistant message keeps active inputs; older
                      // requests were already answered further down the conversation.
                      const isLastMessage = index === shownDiscoveryMessages.length - 1;
                      const activeFields = !isUser && isLastMessage && !isDiscoverySending ? parsed!.fields : [];
                      // A real profile field takes priority if the AI (incorrectly) emitted both.
                      // `!discoveryUnderstandingConfirmed` is the hard guard: once the opening
                      // understanding check is answered, later markers are ignored outright, so
                      // ordinary open questions never render yes/no buttons.
                      const showYesNoCheck = !isUser && isLastMessage && !isDiscoverySending
                        && activeFields.length === 0 && yesNoParsed!.hasCheck
                        && !discoveryUnderstandingConfirmed;

                      return (
                        <React.Fragment key={msg.id || index}>
                        <div className={cn("w-full", isUser && "flex justify-end", isUser && isDiscoveryExpanded && "mx-auto max-w-3xl")}>
                          <div
                            className={cn(
                              isUser
                                ? "max-w-[88%] sm:max-w-[76%] rounded-2xl rounded-br-md bg-surface-2 px-4 py-3 text-foreground"
                                : "group relative mx-auto w-full max-w-3xl text-foreground"
                            )}
                          >
                            {!isUser && <PanfiloAnswerHeader name="Panfilo.ai" />}
                            <div className={cn(
                              "prose dark:prose-invert max-w-none prose-headings:text-foreground prose-strong:text-foreground prose-p:my-0 prose-p:text-foreground prose-li:my-1 prose-li:text-foreground",
                              isUser
                                ? "pf-question text-foreground"
                                : "pf-answer text-foreground"
                            )}>
                              <ChatMarkdown components={discoveryMarkdownComponents}>{displayContent}</ChatMarkdown>
                            </div>

                            {/* Exactly one field: full-featured widget (boolean auto-submits,
                                yes/no-gated fields reveal their real input on "Sim"). */}
                            {activeFields.length === 1 && (() => {
                              const activeField = activeFields[0];
                              const spec = DISCOVERY_FIELD_SPECS[activeField];
                              if (!spec) return null;
                              const draft = fieldRequestDrafts[activeField] || '';
                              const setDraft = (v: string) => setFieldRequestDrafts(prev => ({ ...prev, [activeField]: v }));
                              const showYesNo = spec.kind === 'boolean' || (spec.yesNoGate && !fieldGatesPassed[activeField]);
                              return (
                                <div className="mt-3 pt-3 border-t border-border/60 space-y-2">
                                  {!showYesNo && (
                                    <label className="ui-field-label ui-field-label--inline block">
                                      {t(spec.labelKey)}
                                    </label>
                                  )}
                                  {showYesNo ? (
                                    <div className="flex gap-2">
                                      <button
                                        onClick={() => (
                                          spec.kind === 'boolean'
                                            ? handleSubmitDiscoveryField(activeField, 'true')
                                            : setFieldGatesPassed(prev => ({ ...prev, [activeField]: true }))
                                        )}
                                        className="ui-pill ui-pill--primary flex-1"
                                      >
                                        {t('yes')}
                                      </button>
                                      <button
                                        onClick={() => (
                                          spec.kind === 'boolean'
                                            ? handleSubmitDiscoveryField(activeField, 'false')
                                            : handleSubmitDiscoveryField(activeField, '0')
                                        )}
                                        className="ui-pill flex-1"
                                      >
                                        {t('no')}
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="flex flex-col sm:flex-row gap-2">
                                      {spec.kind === 'select' && (
                                        <select
                                          value={draft}
                                          onChange={(e) => setDraft(e.target.value)}
                                          className="flex-1 rounded-[var(--ui-radius)] border border-border bg-surface-2 px-3.5 py-2.5 fs-14 font-medium text-foreground outline-none"
                                        >
                                          <option value="">{t('selectOption')}</option>
                                          {spec.options?.map(opt => <option key={opt} value={opt}>{storedOptionLabel(opt, t)}</option>)}
                                        </select>
                                      )}
                                      {spec.kind === 'textarea' && (
                                        <textarea
                                          value={draft}
                                          onChange={(e) => setDraft(e.target.value)}
                                          rows={6}
                                          autoFocus
                                          placeholder={spec.placeholderKey ? t(spec.placeholderKey) : undefined}
                                          className="flex-1 rounded-[var(--ui-radius)] border border-border bg-surface-2 px-3.5 py-2.5 fs-14 font-medium text-foreground outline-none"
                                        />
                                      )}
                                      {(spec.kind === 'text' || spec.kind === 'number' || spec.kind === 'date') && (
                                        <input
                                          type={spec.kind === 'text' ? 'text' : spec.kind}
                                          value={draft}
                                          onChange={(e) => setDraft(e.target.value)}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                              e.preventDefault();
                                              handleSubmitDiscoveryField(activeField);
                                            }
                                          }}
                                          autoFocus
                                          className="flex-1 rounded-[var(--ui-radius)] border border-border bg-surface-2 px-3.5 py-2.5 fs-14 font-medium text-foreground outline-none"
                                        />
                                      )}
                                      <button
                                        onClick={() => handleSubmitDiscoveryField(activeField)}
                                        disabled={!draft}
                                        className="ui-pill ui-pill--primary shrink-0 disabled:opacity-35"
                                      >
                                        OK
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })()}

                            {/* More than one field in the same message: stack every widget,
                                with a single shared OK button that submits them all together. */}
                            {activeFields.length > 1 && (() => {
                              // Enabled as soon as ONE field has a value — blanks are skipped,
                              // so a long list never traps the user on fields that don't apply.
                              const anyFilled = activeFields.some(
                                f => parseDiscoveryFieldValue(f, fieldRequestDrafts[f] || '') !== undefined
                              );
                              return (
                                <div className="mt-3 pt-3 border-t border-border/60 space-y-4">
                                  {activeFields.map(field => {
                                    const spec = DISCOVERY_FIELD_SPECS[field];
                                    if (!spec) return null;
                                    const draft = fieldRequestDrafts[field] || '';
                                    const setDraft = (v: string) => setFieldRequestDrafts(prev => ({ ...prev, [field]: v }));
                                    return (
                                      <UiField key={field} label={t(spec.labelKey)}>
                                        {spec.kind === 'boolean' ? (
                                          <div className="flex gap-2">
                                            <button
                                              type="button"
                                              onClick={() => setDraft('true')}
                                              className={cn('ui-pill flex-1', draft === 'true' && 'ui-pill--primary')}
                                            >
                                              {t('yes')}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setDraft('false')}
                                              className={cn('ui-pill flex-1', draft === 'false' && 'ui-pill--primary')}
                                            >
                                              {t('no')}
                                            </button>
                                          </div>
                                        ) : spec.kind === 'select' ? (
                                          <select
                                            value={draft}
                                            onChange={(e) => setDraft(e.target.value)}
                                          >
                                            <option value="">{t('selectOption')}</option>
                                            {spec.options?.map(opt => <option key={opt} value={opt}>{storedOptionLabel(opt, t)}</option>)}
                                          </select>
                                        ) : spec.kind === 'textarea' ? (
                                          <textarea
                                            value={draft}
                                            onChange={(e) => setDraft(e.target.value)}
                                            rows={4}
                                            placeholder={spec.placeholderKey ? t(spec.placeholderKey) : undefined}
                                          />
                                        ) : (
                                          <input
                                            type={spec.kind === 'text' ? 'text' : spec.kind}
                                            value={draft}
                                            onChange={(e) => setDraft(e.target.value)}
                                          />
                                        )}
                                      </UiField>
                                    );
                                  })}
                                  <p className="text-xs text-muted-foreground font-semibold">
                                    {t('fillWhatYouCanHint')}
                                  </p>
                                  <button
                                    onClick={() => handleSubmitDiscoveryFields(activeFields)}
                                    disabled={!anyFilled}
                                    className="ui-pill ui-pill--primary w-full disabled:opacity-35"
                                  >
                                    OK
                                  </button>
                                </div>
                              );
                            })()}

                            {/* Plain conversational yes/no check — not tied to any profile field. */}
                            {showYesNoCheck && (
                              <div className="mt-3 pt-3 border-t border-border/60 flex gap-2">
                                <button
                                  onClick={() => handleAnswerYesNoCheck('yes')}
                                  className="ui-pill ui-pill--primary flex-1"
                                >
                                  {t('yes')}
                                </button>
                                <button
                                  onClick={() => handleAnswerYesNoCheck('no')}
                                  className="ui-pill flex-1"
                                >
                                  {t('no')}
                                </button>
                              </div>
                            )}
                            {/* Copy, read aloud, star — under each answer, once it is written. */}
                            {!isUser && msg.id && !(isDiscoverySending && isLastMessage) && (
                              <PanfiloMessageActions
                                id={msg.id}
                                text={displayContent}
                                starred={isStarred}
                                onToggleStar={() => handleToggleDiscoveryStar(msg.id!)}
                              />
                            )}
                          </div>
                        </div>
                        {/* The changes this answer proposed, under it: nothing is made until the member confirms. */}
                        {!isUser && proposalCards(assistantProposals.proposals.filter((card) => card.messageId === msg.id))}
                        {!isUser && assistantProposals.notice?.messageId === msg.id && <ProposalNoticeLine notice={assistantProposals.notice} />}
                        </React.Fragment>
                      );
                    })}

                    {/* A card whose answer is no longer in the list stays reachable at the end. */}
                    {proposalCards(assistantProposals.proposals.filter((card) => !discoveryMessages.some((msg) => msg.id === card.messageId)))}
                    {!discoveryMessages.some((msg) => msg.id === assistantProposals.notice?.messageId) && <ProposalNoticeLine notice={assistantProposals.notice} />}

                    {discoveryAd && (
                      <div className="mx-auto w-full max-w-3xl">
                        <CompactAdCard key={discoveryAd.slotKey} choice={discoveryAd} viewerId={session?.user?.id ?? null} label={t('adsSponsoredPartner')} onNotRelevant={discoveryAds.notRelevant} />
                      </div>
                    )}

                    {discoveryAwaitingFirstToken && (
                      <div className="mx-auto flex w-full max-w-3xl items-center gap-3 py-2 text-xs text-muted-foreground">
                        <PanfiloAvatar className="h-7 w-7 shrink-0 border border-border" />
                        <div className="flex items-center gap-2">
                          <RefreshCw size={12} className="animate-spin" />
                          <span className="animate-pulse">{t(DISCOVERY_LOADING_VERB_KEYS[discoveryLoadingVerbIndex])}</span>
                        </div>
                      </div>
                    )}

                    {/* The question did not get its answer, even after the automatic retries (or the
                        conversation could not be read): why, in red, and what can be done — a
                        persistent row, never just a toast that fades. */}
                    <AssistantTurnNotice
                      failure={discoveryTurn.loadFailed ? CONVERSATION_LOAD_FAILURE : discoveryTurn.failure}
                      onRetry={discoveryTurn.loadFailed ? () => void loadDiscoveryConversation() : discoveryTurn.retry}
                    />

                    {/* Stands in for the reply that was refused, right where it would have appeared. */}
                    <AiLimitInlineNotice limitError={discoveryTurn.limitError} />
                  </div>

                  <AiUsageBanner
                    usage={discoveryAiUsage}
                    limitError={discoveryTurn.limitError}
                    onDismissLimitError={discoveryTurn.dismissLimit}
                  />

                  <PanfiloComposer
                    value={discoveryInput}
                    onChange={setDiscoveryInput}
                    onSend={() => void handleSendDiscoveryMessage()}
                    sending={isDiscoverySending}
                    sendDisabled={isDiscoverySending || discoveryTurn.loadFailed || !discoveryInput.trim()}
                    placeholder={profile?.planning_stage === 'exploring' ? t('writeYourAnswer') : t('relocAssistantPlaceholder')}
                    status={isDiscoverySending ? t('panfiloWritingStatus') : null}
                    usage={discoveryAiUsage}
                    safeAreaBottom={isDiscoveryExpanded}
                  />
                </motion.div>
              )}

              {/* Hub completo (perfil já acima): processo, ferramentas, alertas — Biblioteca / não-Chat.
                  No Chat ficam só a conversa e o fluxo de entrada, sem perder caminhos: Library + nav inferior. */}
              {museSurface !== 'chat' ? (
                <>
              {/* A member with a plan: Panfilo.ai in the panel — the one general chat. It reads the plan, finds jobs,
                  community groups and specialists, and proposes changes the member confirms. (A member who is
                  still exploring has the groups above; one who has not answered the entry question yet answers it
                  first — the Relocação tab's card opens the chat for them too.) */}
              {profile?.planning_stage === 'has_plans' && panelChatAvailable && !isDiscoveryChatOpen && (
                <section>
                  <h2 className="ui-list-heading">{t('panfiloPanelTitle')}</h2>
                  <div className="ui-card">
                    <div className="ui-list-row">
                      <PanfiloAvatar className="h-10 w-10 shrink-0" />
                      <span className="ui-list-main ui-list-desc">{t('panfiloPanelDesc')}</span>
                    </div>
                    <TopicRow icon={MessageSquare} label={discoveryMessages.length > 0 ? t('continueConversation') : t('panfiloPanelOpen')} onOpen={() => openAssistant()} />
                    <TopicRow icon={Sparkles} label={t('relocBriefingButton')} onOpen={() => openAssistant(t('relocBriefingPrompt'))} />
                    <TopicRow icon={ArrowLeft} label={t('changeMyChoice')} onOpen={() => handleUpdateProfile({ planning_stage: null })} />
                  </div>
                </section>
              )}

              {/* One guided command centre for the entire emigration process. */}
              <section>
                <h2 className="ui-list-heading">{t('jnyProcessHeading')}</h2>
                <div className="ui-card">
                  <div className="ui-list-row">
                    <span className="ui-list-main">
                      <span className="ui-list-title">{t('jnyStepOf').replace('{n}', String(currentJourneyPhaseIndex + 1)).replace('{total}', String(journeyPhases.length)).replace('{label}', currentJourneyPhase.label)}</span>
                      <JourneyMeter value={journeyOverallProgress} label={t('jnyOverallProgress')} />
                    </span>
                    <span className="ui-list-value text-accent">{journeyOverallProgress}%</span>
                  </div>
                  <button type="button" className="ui-list-row" onClick={handlePrimaryJourneyAction}>
                    <currentJourneyPhase.icon className="ui-list-icon" aria-hidden="true" />
                    <span className="ui-list-main">
                      <span className="ui-list-title">{journeyNextAction.title}</span>
                      <span className="ui-list-desc">{journeyNextAction.description}</span>
                    </span>
                    <span className="ui-list-badge">{t('bookingContinue')}</span>
                    <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                  </button>
                  <JourneyCaseRows onAsk={() => openAssistant()} />
                </div>
              </section>

              {/* The panel's tools — Muse Library surface + legacy list (all tabs preserved). */}
              <section ref={tabStripRef} className="scroll-mt-20">
                <h2 className="ui-list-heading">{t('hubYourTools')}</h2>
                <nav ref={measureToolsCard} className="ui-card" aria-label={t('myJourney')}>
                  {journeyTools.map((tool) => (
                    <TopicRow
                      key={tool.id}
                      icon={tool.icon}
                      label={tool.label}
                      value={tool.id === 'documents' && documents.length > 0
                        ? `${documents.filter((doc) => doc.status === 'approved' || doc.status === 'validated' || doc.is_completed).length}/${documents.length}`
                        : tool.id === 'financial' && profile?.initial_budget
                          ? formatJourneyMoney(currentBalance, profile?.budget_currency)
                          : undefined}
                      onOpen={() => {
                        // Keep bottom-nav in sync for the three mapped tools; other tools stay under Library.
                        if (tool.id === 'documents') setMuseSurface('documents');
                        else if (tool.id === 'planning') setMuseSurface('ideas');
                        else if (tool.id === 'relocation') setMuseSurface('goals');
                        else setMuseSurface('library');
                        setActiveTab(tool.id);
                      }}
                      guide={`journey-tool-${tool.id}`}
                    />
                  ))}
                </nav>
              </section>

              {journeyNextAction.kind !== 'financial' && currentBalance < (profile?.initial_budget || 0) * 0.2 && (
                <section>
                  <h2 className="ui-list-heading">{t('journeyAlerts')}</h2>
                  <div className="ui-card">
                    <button
                      type="button"
                      className="ui-list-row"
                      onClick={() => openTabFromCard('financial')}
                    >
                      <AlertCircle className="ui-list-icon journey-error" aria-hidden="true" />
                      <span className="ui-list-main">
                        <span className="ui-list-title journey-error">{t('lowBalanceAlert')}</span>
                        <span className="ui-list-desc">{t('yourCurrentBalanceIs')} {formatJourneyMoney(currentBalance, profile?.budget_currency)}.</span>
                      </span>
                      <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                    </button>
                  </div>
                </section>
              )}
                </>
              ) : null}

            {/* Reset confirmation — this wipes every journey table for the user, so it is
                deliberately explicit about what is about to be lost. */}
            {isResetConfirmOpen && (
              <div className="fixed inset-0 z-[200] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
                <div className="ui-card ui-card--flush ui-liquid-dialog w-full max-w-md flex flex-col">
                  <div className="ui-sheet-head">
                    <h3 className="ui-section-label">{t('restartProcess')}</h3>
                    <button
                      type="button"
                      onClick={() => setIsResetConfirmOpen(false)}
                      className="ui-control"
                      aria-label={t('close')}
                    >
                      <X size={18} />
                    </button>
                  </div>

                  <div className="flex flex-col gap-2 p-[14px]">
                    <p className="ui-row-title">{t('restartProcessWarning')}</p>
                    <p className="ui-row-desc">{t('restartProcessDetail')}</p>
                  </div>

                  <div className="ui-dialog-foot flex items-center justify-end gap-2 border-t border-border p-[14px]">
                    <button
                      type="button"
                      onClick={() => setIsResetConfirmOpen(false)}
                      disabled={isResetting}
                      className="ui-pill disabled:opacity-40"
                    >
                      {t('cancel')}
                    </button>
                    <button
                      type="button"
                      onClick={handleResetJourney}
                      disabled={isResetting}
                      className="ui-pill ui-pill--primary ui-pill--keep-label disabled:opacity-50"
                    >
                      {isResetting ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}
                      {t('confirmRestart')}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Unified Profile + Goal Wizard Modal */}
            {isProfileWizardOpen && (
              <div className="fixed inset-0 z-[200] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
                <div className="ui-card ui-card--flush ui-liquid-dialog w-full max-w-lg flex flex-col max-h-[85vh]">
                  <div className="ui-sheet-head">
                    <h3 className="ui-section-label">{t('profile')}</h3>
                    <p className="ui-row-desc">
                      {t('step')} {wizardStep + 1}/{PROFILE_WIZARD_STEPS.length} · {PROFILE_WIZARD_STEPS[wizardStep].label}
                    </p>
                    <button
                      type="button"
                      onClick={() => setIsProfileWizardOpen(false)}
                      className="ui-control"
                      aria-label={t('close')}
                    >
                      <X size={18} />
                    </button>
                  </div>

                  <div className="px-[14px] pt-[14px]">
                    <JourneyMeter value={((wizardStep + 1) / PROFILE_WIZARD_STEPS.length) * 100} label={t('profile')} />
                  </div>

                  <div className="overflow-y-auto">
                    {/* Step: Dados Pessoais */}
                    {PROFILE_WIZARD_STEPS[wizardStep].id === 'personal' && (
                      <div>
                        <UiField label={t('fullNameField')}>
                          <input
                            type="text"
                            value={editProfileData.full_name || ''}
                            onChange={(e) => setEditProfileData({ ...editProfileData, full_name: e.target.value })}
                          />
                        </UiField>
                        <div>
                          <UiField label={t('dateOfBirth')}>
                            <input
                              type="date"
                              value={editProfileData.date_of_birth || ''}
                              onChange={(e) => setEditProfileData({ ...editProfileData, date_of_birth: e.target.value })}
                            />
                          </UiField>
                          <UiField label={t('nationality')}>
                            <input
                              type="text"
                              value={editProfileData.nationality || ''}
                              onChange={(e) => setEditProfileData({ ...editProfileData, nationality: e.target.value })}
                            />
                          </UiField>
                        </div>
                        <div>
                          <UiField label={t('maritalStatus')}>
                            <select
                              value={editProfileData.marital_status || ''}
                              onChange={(e) => setEditProfileData({ ...editProfileData, marital_status: e.target.value })}
                            >
                              <option value="">{t('selectOption')}</option>
                              {MARITAL_STATUS_OPTIONS.map(opt => <option key={opt} value={opt}>{storedOptionLabel(opt, t)}</option>)}
                            </select>
                          </UiField>
                          <UiField label={t('dependents')}>
                            <input
                              type="number"
                              value={editProfileData.number_of_dependents || 0}
                              onChange={(e) => setEditProfileData({ ...editProfileData, number_of_dependents: parseInt(e.target.value) })}
                            />
                          </UiField>
                        </div>
                      </div>
                    )}

                    {/* Step: Meu Objetivo */}
                    {PROFILE_WIZARD_STEPS[wizardStep].id === 'goal' && (
                      <div>
                        <div>
                          <UiField label={t('goalsObjective')}>
                            <div className="relative group">
                              <select
                                value={editProfileData.goal_type || ''}
                                onChange={(e) => setEditProfileData({ ...editProfileData, goal_type: e.target.value })}
                              >
                                <option value="">{t('selectOption')}</option>
                                {GOAL_TYPE_OPTIONS.map(opt => <option key={opt} value={opt}>{storedOptionLabel(opt, t)}</option>)}
                              </select>
                              <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none group-focus-within:text-accent" size={14} />
                            </div>
                          </UiField>
                          <UiField label={t('timeExpectation')}>
                            <div className="relative group">
                              <select
                                value={editProfileData.timeline || ''}
                                onChange={(e) => setEditProfileData({ ...editProfileData, timeline: e.target.value })}
                              >
                                <option value="">{t('selectOption')}</option>
                                {TIMELINE_OPTIONS.map(opt => <option key={opt} value={opt}>{storedOptionLabel(opt, t)}</option>)}
                              </select>
                              <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none group-focus-within:text-accent" size={14} />
                            </div>
                          </UiField>
                        </div>

                        <UiField label={t('detailedReport')}>
                          <textarea
                            placeholder={t('purposePlaceholder')}
                            value={editProfileData.purpose || ''}
                            onChange={(e) => setEditProfileData({ ...editProfileData, purpose: e.target.value })}
                          />
                        </UiField>
                      </div>
                    )}

                    {/* Step: Informações Básicas / Destino */}
                    {PROFILE_WIZARD_STEPS[wizardStep].id === 'basic' && (
                      <div>
                        <UiField label={t('originCountry')}>
                          <input
                            type="text"
                            value={editProfileData.origin_country || ''}
                            onChange={(e) => setEditProfileData({ ...editProfileData, origin_country: e.target.value })}
                          />
                        </UiField>
                        <UiField label={t('destinationCountry')}>
                          <input
                            type="text"
                            value={editProfileData.destination_country || ''}
                            onChange={(e) => setEditProfileData({ ...editProfileData, destination_country: e.target.value })}
                          />
                        </UiField>
                        <UiField label={t('visaType')}>
                          <input
                            type="text"
                            value={editProfileData.visa_type || ''}
                            onChange={(e) => setEditProfileData({ ...editProfileData, visa_type: e.target.value })}
                          />
                        </UiField>
                        <UiField label={t('currentSituation')}>
                          <div className="relative">
                            <select
                              value={editProfileData.current_status || ''}
                              onChange={(e) => setEditProfileData({ ...editProfileData, current_status: e.target.value })}
                            >
                              <option value="">{t('selectOption')}</option>
                              {CURRENT_STATUS_OPTIONS.map(opt => <option key={opt} value={opt}>{storedOptionLabel(opt, t)}</option>)}
                            </select>
                            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" size={14} />
                          </div>
                        </UiField>
                      </div>
                    )}

                    {/* Step: Localização Atual */}
                    {PROFILE_WIZARD_STEPS[wizardStep].id === 'location' && (
                      <div>
                        <div>
                          <UiField label={t('currentCountry')}>
                            <input
                              type="text"
                              value={editProfileData.current_country || ''}
                              onChange={(e) => setEditProfileData({ ...editProfileData, current_country: e.target.value })}
                            />
                          </UiField>
                          <UiField label={t('currentCity')}>
                            <input
                              type="text"
                              value={editProfileData.current_city || ''}
                              onChange={(e) => setEditProfileData({ ...editProfileData, current_city: e.target.value })}
                            />
                          </UiField>
                        </div>
                        <UiField label={t('currentLegalStatus')}>
                          <select
                            value={editProfileData.legal_status || ''}
                            onChange={(e) => setEditProfileData({ ...editProfileData, legal_status: e.target.value })}
                          >
                            <option value="">{t('selectOption')}</option>
                            {LEGAL_STATUS_OPTIONS.map(opt => <option key={opt} value={opt}>{storedOptionLabel(opt, t)}</option>)}
                          </select>
                        </UiField>
                        <UiRow title={t('beenToDestination')}>
                          <Switch
                            checked={editProfileData.has_been_in_destination_country || false}
                            label={t('beenToDestination')}
                            onChange={(next) => setEditProfileData({ ...editProfileData, has_been_in_destination_country: next })}
                          />
                        </UiRow>
                      </div>
                    )}

                    {/* Step: Educação */}
                    {PROFILE_WIZARD_STEPS[wizardStep].id === 'education' && (
                      <div>
                        <UiField label={t('educationLevelLabel2')}>
                          <select
                            value={editProfileData.education_level || ''}
                            onChange={(e) => setEditProfileData({ ...editProfileData, education_level: e.target.value })}
                          >
                            <option value="">{t('selectOption')}</option>
                            {EDUCATION_LEVEL_OPTIONS.map(opt => <option key={opt} value={opt}>{storedOptionLabel(opt, t)}</option>)}
                          </select>
                        </UiField>
                        <UiField label={t('fieldOfStudy')}>
                          <input
                            type="text"
                            value={editProfileData.field_of_study || ''}
                            onChange={(e) => setEditProfileData({ ...editProfileData, field_of_study: e.target.value })}
                          />
                        </UiField>
                        <UiField label={t('institutionName')}>
                          <input
                            type="text"
                            value={editProfileData.institution_name || ''}
                            onChange={(e) => setEditProfileData({ ...editProfileData, institution_name: e.target.value })}
                          />
                        </UiField>
                      </div>
                    )}

                    {/* Step: Experiência Profissional */}
                    {PROFILE_WIZARD_STEPS[wizardStep].id === 'professional' && (
                      <div>
                        <UiField label={t('currentRole')}>
                          <input
                            type="text"
                            value={editProfileData.current_job_title || ''}
                            onChange={(e) => setEditProfileData({ ...editProfileData, current_job_title: e.target.value })}
                          />
                        </UiField>
                        <div>
                          <UiField label={t('yearsExpShort')}>
                            <input
                              type="number"
                              value={editProfileData.years_of_experience || 0}
                              onChange={(e) => setEditProfileData({ ...editProfileData, years_of_experience: parseInt(e.target.value) })}
                            />
                          </UiField>
                          <UiField label={t('professionalField')}>
                            <input
                              type="text"
                              value={editProfileData.professional_field || ''}
                              onChange={(e) => setEditProfileData({ ...editProfileData, professional_field: e.target.value })}
                            />
                          </UiField>
                        </div>
                        <UiRow title={t('hasJobOfferDestination')}>
                          <Switch
                            checked={editProfileData.has_job_offer_in_destination || false}
                            label={t('hasJobOfferDestination')}
                            onChange={(next) => setEditProfileData({ ...editProfileData, has_job_offer_in_destination: next })}
                          />
                        </UiRow>
                      </div>
                    )}

                    {/* Step: Situação Financeira */}
                    {PROFILE_WIZARD_STEPS[wizardStep].id === 'financial' && (
                      <div>
                        <UiField label={t('monthlyIncome')}>
                          <div className="grid grid-cols-2 gap-3">
                            <input
                              type="text"
                              placeholder={t('currency')}
                              value={parseMoneyValue(editProfileData.monthly_income_range).currency}
                              onChange={(e) => setEditProfileData({
                                ...editProfileData,
                                monthly_income_range: formatMoneyValue(e.target.value, parseMoneyValue(editProfileData.monthly_income_range).amount)
                              })}
                            />
                            <input
                              type="text"
                              placeholder={t('amount')}
                              value={parseMoneyValue(editProfileData.monthly_income_range).amount}
                              onChange={(e) => setEditProfileData({
                                ...editProfileData,
                                monthly_income_range: formatMoneyValue(parseMoneyValue(editProfileData.monthly_income_range).currency, e.target.value)
                              })}
                            />
                          </div>
                        </UiField>
                        <UiField label={t('availableSavings')}>
                          <div className="grid grid-cols-2 gap-3">
                            <input
                              type="text"
                              placeholder={t('currency')}
                              value={parseMoneyValue(editProfileData.savings_range).currency}
                              onChange={(e) => setEditProfileData({
                                ...editProfileData,
                                savings_range: formatMoneyValue(e.target.value, parseMoneyValue(editProfileData.savings_range).amount)
                              })}
                            />
                            <input
                              type="text"
                              placeholder={t('amount')}
                              value={parseMoneyValue(editProfileData.savings_range).amount}
                              onChange={(e) => setEditProfileData({
                                ...editProfileData,
                                savings_range: formatMoneyValue(parseMoneyValue(editProfileData.savings_range).currency, e.target.value)
                              })}
                            />
                          </div>
                        </UiField>
                        <UiRow title={t('hasSponsorQ')}>
                          <Switch
                            checked={editProfileData.has_sponsor || false}
                            label={t('hasSponsorQ')}
                            onChange={(next) => setEditProfileData({ ...editProfileData, has_sponsor: next })}
                          />
                        </UiRow>
                      </div>
                    )}

                    {/* Step: Histórico de Imigração */}
                    {PROFILE_WIZARD_STEPS[wizardStep].id === 'history' && (
                      <div>
                        <UiRow title={t('jnyLastStepTitle')} desc={t('jnyLastStepDesc')}>
                          <Sparkles size={18} aria-hidden="true" />
                        </UiRow>
                        {[
                          { id: 'previous_visa_refusal', label: t('visaRefusedBefore') },
                          { id: 'previous_deportation', label: t('alreadyDeported') },
                          { id: 'previous_illegal_entry', label: t('jnyIllegalEntry') },
                          { id: 'has_valid_visa', label: t('hasValidVisa') }
                        ].map(item => (
                          <UiRow key={item.id} title={item.label}>
                            <Switch
                              checked={(editProfileData as any)[item.id] || false}
                              label={item.label}
                              onChange={(next) => setEditProfileData({ ...editProfileData, [item.id]: next })}
                            />
                          </UiRow>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="ui-dialog-foot flex items-center justify-between gap-2 border-t border-border p-[14px]">
                    <button
                      type="button"
                      onClick={() => setWizardStep((s) => Math.max(0, s - 1))}
                      disabled={wizardStep === 0}
                      className="ui-pill disabled:opacity-30 disabled:pointer-events-none"
                    >
                      {t('previous')}
                    </button>
                    {wizardStep < PROFILE_WIZARD_STEPS.length - 1 ? (
                      <button
                        type="button"
                        onClick={() => setWizardStep((s) => Math.min(PROFILE_WIZARD_STEPS.length - 1, s + 1))}
                        className="ui-pill ui-pill--primary"
                      >
                        {t('next')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleFinishProfileAndAnalyze}
                        disabled={isAnalyzingSituation}
                        className="ui-pill ui-pill--primary ui-pill--keep-label disabled:cursor-wait disabled:opacity-50"
                      >
                        {isAnalyzingSituation ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                        {isAnalyzingSituation ? t('analyzingSituation') : t('jnySaveAnalyse')}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
              </motion.div>
            )}

          {activeTab === 'relocation' && (
            <motion.div
              key="relocation"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <Suspense fallback={<RelocationDashboardSkeleton />}>
                <RelocationDashboardView intro={<p className="reloc-muted mb-3">{t('relocSubtitle')}</p>} onOpenAssistant={panelChatAvailable ? openAssistant : undefined} onOpenTab={openTabFromCard} />
              </Suspense>
            </motion.div>
          )}

          {activeTab === 'planning' && (
            <motion.div
              key="planning"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              className="space-y-6"
            >
              <section>
                <article className="journey-paper min-h-[70vh] rounded-sm border border-[var(--paper-border)] border-t-4 border-t-accent bg-[var(--paper-sheet)] text-[var(--paper-ink)]">
                  <header className="border-b border-[var(--paper-border)] px-5 py-6 sm:px-10 sm:py-8">
                    <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex min-w-0 items-start gap-3">
                        <PanfiloAvatar className="h-11 w-11 shrink-0 border border-[var(--paper-border)]" />
                        <div className="min-w-0">
                          <p className="ui-row-desc uppercase">HIMMIH TRIP · Panfilo.ai</p>
                          <h1 className="mt-1 font-serif text-xl font-bold leading-tight text-[var(--paper-ink-strong)] sm:text-2xl">
                            {t('jnyPlanTitle')}
                          </h1>
                          <p className="mt-1 text-xs font-medium text-[var(--paper-muted)]">
                            {discoveryPlan ? t('jnyPlanAgreed') : t('jnyPlanDeep')}
                          </p>
                        </div>
                      </div>

                      <button
                        onClick={handleCopyAnalysis}
                        className="flex shrink-0 items-center justify-center gap-2 self-start rounded-md border border-[var(--paper-border)] bg-white px-3.5 py-2 text-xs font-bold text-[var(--paper-ink)] transition-colors hover:bg-[var(--paper-soft)]"
                      >
                        {copied ? <Check size={13} className="text-accent" /> : <Copy size={13} />}
                        {copied ? t('jnyDocCopied') : t('jnyCopyDoc')}
                      </button>
                    </div>

                    <dl className="mt-6 grid grid-cols-2 gap-x-5 gap-y-4 border-t border-[var(--paper-border)] pt-5 text-xs sm:grid-cols-4">
                      {[
                        { id: 'holder', label: t('jnyHolder'), value: profile?.full_name || user?.user_metadata?.full_name || t('jnyToDefine') },
                        { id: 'origin', label: t('origin'), value: profile?.origin_country || t('jnyToDefine') },
                        { id: 'destination', label: t('destination'), value: profile?.destination_country || t('jnyToDefine') },
                        { id: 'route', label: t('jnyImmigrationRoute'), value: profile?.visa_type || profile?.goal_type || t('jnyInReview') },
                      ].map(item => (
                        <div key={item.id} className="min-w-0">
                          <dt className="ui-row-desc uppercase">{item.label}</dt>
                          <dd className="mt-1 truncate font-bold text-[var(--paper-ink)]">{item.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </header>

                  <div className="px-5 py-8 sm:px-10 sm:py-12 lg:px-14">
                    <div className="mb-8 flex items-center justify-between gap-4 border-b border-[var(--paper-border)] pb-3">
                      <p className="font-serif text-sm font-bold uppercase tracking-[0.08em] text-[var(--paper-ink)]">{t('jnyGuidanceReport')}</p>
                      <p className="ui-row-desc uppercase">
                        {t('jnyIssuedOn').replace('{date}', new Date().toLocaleDateString())}
                      </p>
                    </div>

                    <div className="prose prose-sm max-w-none font-serif text-[var(--paper-ink)] prose-headings:font-serif prose-headings:font-bold prose-headings:text-[var(--paper-ink-strong)] prose-h1:text-2xl prose-h2:mt-10 prose-h2:border-b prose-h2:border-[var(--paper-border)] prose-h2:pb-2 prose-h2:text-xl prose-h3:mt-7 prose-h3:text-base prose-p:my-4 prose-p:leading-7 prose-p:text-[var(--paper-ink)] prose-a:font-semibold prose-a:text-[#087fc4] prose-strong:font-bold prose-strong:text-[var(--paper-ink-strong)] prose-li:my-1 prose-li:leading-7 prose-li:text-[var(--paper-ink)] prose-hr:border-[var(--paper-border)]">
                      <ChatMarkdown components={discoveryMarkdownComponents}>
                        {discoveryPlan || situationAnalysis || t('jnyAnalysisMissing').replace('{action}', t('jnySaveAnalyse'))}
                      </ChatMarkdown>
                    </div>
                  </div>

                  <footer className="border-t border-[var(--paper-border)] bg-[var(--paper-canvas)] px-5 py-4 sm:px-10">
                    <div className="ui-row-desc flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <p className="font-semibold">{t('jnyPaperFooter')}</p>
                      <p>{t('jnyPaperDisclaimer')}</p>
                    </div>
                  </footer>
                </article>

              </section>
            </motion.div>
          )}

          {activeTab === 'documents' && (
            <motion.div
              key="documents"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
            >
              {screen === null && (
                <div className="ui-list-page">
                  <section>
                    <h2 className="ui-list-heading">{t('jnyDocCenter')}</h2>
                    <nav className="ui-card" aria-label={t('jnyDocCenter')}>
                      {/* The add-document dialog asks the level itself, so it opens from here as well as from each level. */}
                      <AddRow label={t('addDocument')} onAdd={() => setIsAddingDocument({ level: 1 })} guide="journey-add-document" />
                      {(!profile?.destination_country || !profile?.visa_type) ? (
                        <TopicRow icon={User} label={t('jnyCompleteProfileFirst')} onOpen={handleOpenProfileWizard} />
                      ) : (
                        <button
                          type="button"
                          className="ui-list-row disabled:opacity-40"
                          onClick={() => void handleAutoListDocuments()}
                          disabled={isAutoListing}
                        >
                          {isAutoListing ? <RefreshCw className="ui-list-icon animate-spin" aria-hidden="true" /> : <Sparkles className="ui-list-icon" aria-hidden="true" />}
                          <span className="ui-list-main ui-list-title">{documents.length === 0 ? t('jnyGenerateList') : t('jnyUpdateList')}</span>
                        </button>
                      )}
                      <TopicRow
                        icon={FileText}
                        label={`${t('levelOne')}: ${t('origin')}`}
                        note={t('jnyLevelOneNote')}
                        value={`${docMetrics.l1Approved.length}/${docMetrics.l1.length}`}
                        onOpen={() => openScreen('origin')}
                      />
                      <TopicRow
                        icon={FileText}
                        label={`${t('levelTwo')}: ${t('destination')}`}
                        note={t('jnyLevelTwoNote')}
                        value={`${docMetrics.l2.filter((doc) => doc.is_completed).length}/${docMetrics.l2.length}`}
                        onOpen={() => openScreen('destination')}
                      />
                      <TopicRow icon={FilePlus} label={t('documentGenerator')} note={t('documentGeneratorDesc')} onOpen={() => openScreen('generate')} />
                      {documents.length > 0 && (
                        <button type="button" className="ui-list-row" onClick={handleDeleteAllDocuments}>
                          <Trash2 className="ui-list-icon" aria-hidden="true" />
                          <span className="ui-list-main ui-list-title">{t('deleteAll')}</span>
                        </button>
                      )}
                    </nav>
                    <div className="pt-2">
                      <p className="ui-card-hint">{t('jnyDocFlowHint')}</p>
                    </div>
                  </section>
                </div>
              )}

              {(screen === 'origin' || screen === 'destination') && (
                <div className="ui-list-page">
                  <section>
                    <div className="ui-list-heading-row">
                      <h2 className="ui-list-heading">{screen === 'origin' ? t('level1Progress') : t('level2Progress')}</h2>
                      <span className="ui-list-value--quiet mr-1">{Math.round((levelDone / Math.max(1, levelDocs.length)) * 100)}% {t('completed')}</span>
                    </div>
                    <div className="ui-card">
                      {levelDocs.map((doc) => (
                        <DocumentListRow
                          key={doc.id}
                          doc={doc}
                          done={screen === 'origin' ? doc.status === 'approved' || doc.status === 'validated' : doc.is_completed}
                          uploadedLabel={screen === 'origin' ? t('docStatusUploaded') : t('docStatusAnalyzing')}
                          onOpen={() => openScreen('document', doc.id)}
                        />
                      ))}
                      <AddRow label={t('addDocument')} onAdd={() => setIsAddingDocument({ level: screen === 'origin' ? 1 : 2 })} />
                    </div>
                  </section>

                  {screen === 'origin' ? (
                    <section>
                      <h2 className="ui-list-heading">{t('allSetForLevel1')}</h2>
                      <div className="ui-card">
                        <button
                          type="button"
                          className="ui-list-row disabled:opacity-40"
                          disabled={docMetrics.l1.length === 0 || docMetrics.l1PendingApproval.length > 0}
                          onClick={() => {
                            openScreen('destination');
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                        >
                          <Plane className="ui-list-icon" aria-hidden="true" />
                          <span className="ui-list-main">
                            <span className="ui-list-title">
                              {docMetrics.l1PendingApproval.length > 0
                                ? t('jnyMissingApprovals').replace('{n}', String(docMetrics.l1PendingApproval.length))
                                : t('jnyReadyToStart')}
                            </span>
                            <span className="ui-list-desc">{t('docsApprovedCanStart')}</span>
                          </span>
                          <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                        </button>
                      </div>
                    </section>
                  ) : (
                    <section>
                      <div className="ui-card">
                        <TopicRow icon={ArrowLeft} label={`${t('backToLevel')} ${t('levelOne')}`} onOpen={() => openScreen('origin')} />
                      </div>
                    </section>
                  )}
                </div>
              )}

              {screen === 'generate' && (
                <div className="ui-list-page">
                  <section>
                    <div className="ui-card">
                      <UiField label={t('documentName')}>
                        <input
                          type="text"
                          placeholder={t('documentNamePlaceholder')}
                          value={genDocName}
                          onChange={(e) => setGenDocName(e.target.value)}
                        />
                      </UiField>
                      <UiField label={t('documentCountry')}>
                        <input
                          type="text"
                          placeholder={t('countryListPlaceholder')}
                          value={genDocCountry}
                          onChange={(e) => setGenDocCountry(e.target.value)}
                        />
                      </UiField>
                      <UiField label={t('areaContext')}>
                        <input
                          type="text"
                          placeholder={t('areaContextPlaceholder')}
                          value={genDocArea}
                          onChange={(e) => setGenDocArea(e.target.value)}
                        />
                      </UiField>
                      <UiField label={t('additionalInformation')}>
                        <textarea
                          placeholder={t('additionalInfoPlaceholder')}
                          value={genDocAdditionalInfo}
                          onChange={(e) => setGenDocAdditionalInfo(e.target.value)}
                        />
                      </UiField>
                      <div className="ui-row ui-row--actions">
                        <button
                          type="button"
                          onClick={handleGenerateDocument}
                          disabled={isGenerating || !genDocName}
                          className="ui-pill ui-pill--primary ui-pill--keep-label disabled:opacity-35"
                        >
                          {isGenerating ? (
                            <>
                              <RefreshCw className="animate-spin" size={14} />
                              {t('generatingDocument')}
                            </>
                          ) : (
                            <>
                              <Sparkles size={14} />
                              {t('generateDocument')}
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                    <div className="pt-2">
                      <p className="ui-card-hint">{t('documentGeneratorDesc')}</p>
                    </div>
                  </section>
                </div>
              )}

              {screen === 'document' && openDocument && (
                <DocumentDetail
                  doc={openDocument}
                  levelLabel={openDocument.level === 2 ? `${t('levelTwo')}: ${t('destination')}` : `${t('levelOne')}: ${t('origin')}`}
                  uploadedLabel={openDocument.level === 2 ? t('docStatusAnalyzing') : t('docStatusUploaded')}
                  analyzing={openDocument.status === 'analyzing' || isAnalyzing}
                  completable={openDocument.level === 2}
                  onView={() => setViewingDocument(openDocument)}
                  onUpload={(file) => void uploadDocumentFile(openDocument.id, file)}
                  onAnalyze={() => analyzeDocument(openDocument.id, openDocument.image_url!)}
                  onTogglePin={() => handleTogglePinDocument(openDocument)}
                  onToggleDone={() => handleToggleDocument(openDocument)}
                  onDelete={() => {
                    handleDeleteDocument(openDocument.id);
                    openScreen(documentListScreen);
                  }}
                />
              )}
            </motion.div>
          )}

          {activeTab === 'financial' && (
            <JourneyFinancialTab
              profile={profile}
              expenses={expenses}
              income={income}
              setIncome={setIncome}
              totalSpent={totalSpent}
              currentBalance={currentBalance}
              handleAddIncome={handleAddIncome}
              handleAddExpense={handleAddExpense}
              handleDeleteExpense={handleDeleteExpense}
              screen={screen}
              onOpenScreen={openScreen}
              t={t}
            />
          )}

          {activeTab === 'logistics' && (
            <JourneyLogisticsTab
              packingList={packingList}
              handleAddPackingItem={handleAddPackingItem}
              handleTogglePackingItem={handleTogglePackingItem}
              arrivalChecklist={arrivalChecklist}
              handleAddArrivalStep={handleAddArrivalStep}
              handleToggleArrivalStep={handleToggleArrivalStep}
              emergencyContacts={emergencyContacts}
              handleAddEmergencyContact={handleAddEmergencyContact}
              screen={screen}
              onOpenScreen={openScreen}
              t={t}
            />
          )}

          {activeTab === 'prep' && (
            <JourneyPrepTab
              profile={profile}
              user={user}
              isPreparingInterview={isPreparingInterview}
              prepareInterview={prepareInterview}
              interviewContent={interviewContent}
              setInterviewContent={setInterviewContent}
              addToast={addToast}
              t={t}
              documents={documents}
              brainFor={brainFor}
              screen={screen}
              onOpenScreen={openScreen}
            />
          )}

          {activeTab === 'programs' && (
            <JourneyProgramsTab
              user={user}
              profile={profile}
              t={t}
              addToast={addToast}
              screen={screen}
              onOpenScreen={openScreen}
            />
          )}

          {activeTab === 'extra' && (
            <JourneyExtraTab
              onOpenActionPlan={() => openTabFromCard('relocation')}
              courses={courses}
              handleAddCourse={handleAddCourse}
              notes={notes}
              handleUpdateNotes={handleUpdateNotes}
              screen={screen}
              onOpenScreen={openScreen}
              t={t}
            />
          )}
        </AnimatePresence>
      </main>

      {/* Modals for Generated Content - Elegant Dark Mode Style */}
      <AnimatePresence>
        {activeGuide && (
          <div className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="ui-card ui-card--flush ui-liquid-dialog relative w-full max-w-md text-left"
            >
              <div className="ui-sheet-head">
                <h3 className="ui-section-label">
                  {t('viewGuide')}
                </h3>
                <button 
                  onClick={() => setActiveGuide(null)} 
                  className="ui-control"
                  aria-label={t('close')}
                >
                  <X size={18} />
                </button>
              </div>
              <div className="p-[14px]">
                <p className="text-foreground leading-relaxed text-xs font-semibold border-l-2 border-accent pl-4 py-1 block">
                  {activeGuide === 'overview' && t('jnyGuideOverview')}
                  {activeGuide === 'documents' && t('jnyGuideDocuments')}
                  {activeGuide === 'financial' && t('jnyGuideFinancial')}
                  {activeGuide === 'logistics' && t('jnyGuideLogistics')}
                  {activeGuide === 'prep' && t('jnyGuidePrep')}
                  {activeGuide === 'extra' && t('jnyGuideExtra')}
                </p>
              </div>
              <div className="ui-dialog-foot flex justify-end gap-2 border-t border-border p-[14px]">
                <button 
                  onClick={() => setActiveGuide(null)} 
                  className="ui-pill ui-pill--primary"
                >
                  {t('understood')}
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {isAddingDocument && (
          <div className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="ui-card ui-card--flush ui-liquid-dialog relative w-full max-w-md text-left"
            >
              <div className="ui-sheet-head">
                <h3 className="ui-section-label">{t('addDocument')}</h3>
                <button 
                  onClick={() => setIsAddingDocument(null)} 
                  className="ui-control"
                  aria-label={t('close')}
                >
                  <X size={18} />
                </button>
              </div>
              <div>
                <UiField label={t('level')}>
                  <UiSegmented<DocumentLevelChoice>
                    options={DOCUMENT_LEVEL_CHOICES}
                    value={String(isAddingDocument.level) as DocumentLevelChoice}
                    onChange={(choice) => setIsAddingDocument({ level: Number(choice) })}
                    renderLabel={(choice) => (choice === '1' ? t('origin') : t('destination'))}
                    semantics="radiogroup"
                    label={t('level')}
                  />
                </UiField>
                <UiField label={t('title')}>
                  <input
                    type="text"
                    value={newDocTitle}
                    onChange={(e) => setNewDocTitle(e.target.value)}
                    placeholder={t('docTypePlaceholder')}
                  />
                </UiField>
                <UiField label={t('description')}>
                  <textarea
                    value={newDocDesc}
                    onChange={(e) => setNewDocDesc(e.target.value)}
                    placeholder={t('shortDocDescPlaceholder')}
                  />
                </UiField>
                <UiField label={t('imageUpload')}>
                  <div className="relative">
                    <input 
                      type="file" 
                      className="hidden" 
                      id="doc-file-upload"
                      accept="image/*,application/pdf"
                      onChange={async (e) => {
                        const picked = e.target.files?.[0];
                        e.target.value = '';
                        if (!picked) return;
                        const framed = await requestCrop(picked, 'document');
                        if (framed) setNewDocFile(framed);
                      }}
                    />
                    <label 
                      htmlFor="doc-file-upload"
                      className="w-full h-24 border border-dashed border-border rounded-[var(--ui-radius)] flex flex-col items-center justify-center gap-2 cursor-pointer hover:bg-surface hover:border-accent/50 transition-all bg-surface/45"
                    >
                      <Upload size={18} className="text-muted-foreground" />
                      <span className="text-sm text-muted-foreground font-semibold text-center px-4 truncate max-w-full">
                        {newDocFile ? newDocFile.name : t('jnyPickFile')}
                      </span>
                    </label>
                  </div>
                </UiField>
              </div>
              <div className="ui-dialog-foot flex justify-end gap-2 border-t border-border p-[14px]">
                <button 
                  onClick={() => setIsAddingDocument(null)} 
                  className="ui-pill"
                >
                  {t('cancel')}
                </button>
                <button 
                  onClick={handleAddDocument}
                  disabled={!newDocTitle}
                  className="ui-pill ui-pill--primary disabled:opacity-35"
                >
                  {t('addNow')}
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {viewingDocument && (
          <div className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 sm:p-8">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="ui-card ui-card--flush ui-liquid-dialog relative w-full max-w-4xl max-h-[85vh] flex flex-col text-left"
            >
              <div className="ui-sheet-head">
                <h3 className="ui-section-label truncate">{viewingDocument.title}</h3>
                <p className="ui-row-desc">{t('protectedPreview')}</p>
                <button
                  type="button"
                  onClick={() => setViewingDocument(null)}
                  className="ui-control"
                  aria-label={t('close')}
                >
                  <X size={18} />
                </button>
              </div>

              <div className="flex-1 overflow-auto p-6 flex items-center justify-center bg-background min-h-[350px]">
                {/* The signed link ends in "?exp=…&sig=…", so the stored key says what the file is.
                    A PDF opens in its own tab: the private file is never framed inside the page. */}
                {/\.pdf$/i.test(viewingDocument.storage_key || viewingDocument.storage_path || '') ? (
                  <a
                    href={safeExternalHref(viewingDocument.image_url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ui-pill ui-pill--primary"
                  >
                    <FileText size={14} />
                    {t('openPdfDocument')}
                  </a>
                ) : (
                  <div className="relative group">
                    <img 
                      src={mediaSrc(viewingDocument.image_url!)} 
                      alt={viewingDocument.title} 
                      className="h-auto w-full max-h-[55vh] object-contain rounded-sm border border-border transition-transform duration-500 group-hover:scale-[1.01]"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        const target = e.target as HTMLImageElement;
                        target.style.display = 'none';
                        const parent = target.parentElement;
                        if (parent) {
                          const errorMsg = document.createElement('div');
                          errorMsg.className = 'text-center p-8 max-w-sm';
                          if (parent.querySelector('[data-document-load-error]')) return;
                          errorMsg.dataset.documentLoadError = 'true';
                          const heading = document.createElement('p');
                          heading.className = 'text-error font-semibold text-sm mb-2';
                          heading.textContent = t('sessionExpiredNetworkError');
                          const detail = document.createElement('p');
                          detail.className = 'text-xs text-muted-foreground mb-4 font-semibold leading-relaxed';
                          detail.textContent = t('couldNotLoadFile');
                          errorMsg.append(heading, detail);
                          const documentHref = safeExternalHref(viewingDocument.image_url);
                          if (documentHref) {
                            const retryLink = document.createElement('a');
                            retryLink.href = documentHref;
                            retryLink.target = '_blank';
                            retryLink.rel = 'noopener noreferrer';
                            retryLink.className = 'ui-pill';
                            retryLink.textContent = t('tryOpenNewTab');
                            errorMsg.appendChild(retryLink);
                          }
                          parent.appendChild(errorMsg);
                        }
                      }}
                    />
                  </div>
                )}
              </div>

              {viewingDocument.ai_feedback && (
                <div className="flex flex-col gap-1 border-t border-border p-[14px]">
                  <p className="ui-section-label">{t('panfiloAnalysis')}</p>
                  <p className="ui-row-title">{viewingDocument.ai_feedback}</p>
                </div>
              )}

              <div className="ui-dialog-foot flex justify-end gap-2 border-t border-border p-[14px]">
                <a
                  href={safeExternalHref(viewingDocument.image_url)}
                  download
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ui-pill ui-pill--keep-label"
                >
                  <Download size={14} />
                  {t('downloadOriginal')}
                </a>
              </div>
            </motion.div>
          </div>
        )}

        {generatedDoc && (
          <div className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 20 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="ui-card ui-card--flush ui-liquid-dialog relative w-full max-w-4xl max-h-[85vh] flex flex-col text-left"
            >
              <div className="ui-sheet-head">
                <h3 className="ui-section-label">
                  {t('aiDocumentPreview')}
                </h3>
                <button 
                  onClick={() => setGeneratedDoc(null)} 
                  className="ui-control"
                  aria-label={t('close')}
                >
                  <X size={18} />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-1">
                <div className="m-6 p-8 bg-[#fafafa] border border-border rounded-sm font-sans text-background leading-relaxed text-sm min-h-[350px] select-text">
                  {generatedDoc}
                </div>
              </div>
              <div className="ui-dialog-foot flex justify-end gap-2 border-t border-border p-[14px]">
                <button 
                  onClick={handleCopyToClipboard}
                  className="ui-pill"
                >
                  {t('copyTextBtn')}
                </button>
                <button 
                  onClick={handleDownloadPDF}
                  className="ui-pill ui-pill--primary"
                >
                  {t('downloadAsPdf')}
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {isFinancialModalOpen && (
          <div className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="ui-card ui-card--flush ui-liquid-dialog relative w-full max-w-md text-left"
            >
              <div className="ui-sheet-head">
                <h3 className="ui-section-label">
                  {financialModalType === 'income' ? t('addIncome') : t('addExpense')}
                </h3>
                <button 
                  onClick={() => setIsFinancialModalOpen(false)} 
                  className="ui-control"
                  aria-label={t('close')}
                >
                  <X size={18} />
                </button>
              </div>
              <div>
                <UiField label={t('description')}>
                  <input 
                    type="text"
                    value={financialDescription}
                    onChange={(e) => setFinancialDescription(e.target.value)}
                    placeholder={t('expenseNamePlaceholder')}
                  />
                </UiField>
                <UiField label={t('amount')}>
                  <input 
                    type="number" 
                    step="any"
                    min="0"
                    value={financialAmount}
                    onChange={(e) => setFinancialAmount(e.target.value)}
                    placeholder="0.00"
                  />
                </UiField>
                {financialModalType === 'expense' && (
                  <UiField label={t('category')}>
                    <select
                      value={financialCategory}
                      onChange={(e) => setFinancialCategory(e.target.value)}
                    >
                      <option value="general">{t('generalLabel')}</option>
                      <option value="housing">{t('categoryAccommodationRent')}</option>
                      <option value="transport">{t('catTransport')}</option>
                      <option value="food">{t('categoryFood')}</option>
                      <option value="visa">{t('categoryVisaFees')}</option>
                      <option value="education">{t('categoryEducationCourses')}</option>
                      <option value="leisure">{t('catLeisureTravel')}</option>
                      <option value="other">{t('catOthers')}</option>
                    </select>
                  </UiField>
                )}
              </div>
              <div className="ui-dialog-foot flex justify-end gap-2 border-t border-border p-[14px]">
                <button 
                  onClick={() => setIsFinancialModalOpen(false)} 
                  className="ui-pill"
                >
                  {t('cancel')}
                </button>
                <button 
                  onClick={handleSaveFinancialTransaction}
                  disabled={!financialDescription || !financialAmount}
                  className="ui-pill ui-pill--primary disabled:opacity-35"
                >
                  {t('addNow')}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {cropper}
    </div>
    </JourneyMuseShell>
  );
}
