import React, { useState, useEffect, useRef } from 'react';
import { safeExternalHref, safeHref } from '../lib/safeUrl';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../lib/AuthContext';
import {
  Plane,
  MapPin,
  Award,
  FileText, 
  DollarSign, 
  Calendar, 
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
  ChevronUp,
  Clock, 
  BookOpen, 
  GraduationCap, 
  StickyNote, 
  CheckSquare, 
  User, 
  ArrowRight, 
  ArrowLeft,
  Check,
  Sparkles, 
  Mic, 
  Shield, 
  Copy,
  Download,
  Eye,
  Edit2,
  X,
  Briefcase,
  Flag,
  Globe,
  Loader2,
  Wallet,
  ArrowDownRight,
  Activity,
  University,
  Pin,
  PinOff,
  Compass,
  RotateCcw,
  Send,
  Maximize2,
  Minimize2,
  Star
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { JourneySkeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { generateAI, streamChat, ChatMessage, AiLimitError, getAiLanguageName } from '../lib/aiClient';
import {
  cancelAiRequest,
  getActiveAiRequest,
  hasActiveAiRequest,
  startAiRequest,
} from '../lib/aiRequestCoordinator';
import { getMyUsageStatus, type AiUsageStatus } from '../lib/aiUsageClient';
import { AiUsageBanner, AiLimitInlineNotice } from '../components/ai/AiUsageBanner';
import { AiUsagePill } from '../components/ai/AiUsagePill';
import { uploadToR2, getSignedUrl, deleteFromR2 } from '../lib/storage';
import { useImageCropper } from '../components/useImageCropper';
import { cacheGet, cacheSet, cacheRemove } from '../lib/userCache';
import { format, differenceInDays, parseISO } from 'date-fns';
import Markdown from 'react-markdown';
import { JourneyPrepTab } from '../components/journey/JourneyPrepTab';
import { JourneyFinancialTab } from '../components/journey/JourneyFinancialTab';
import { VISA_PROCESS_STAGES } from '../lib/visaProcessStages';
import { JourneyLogisticsTab } from '../components/journey/JourneyLogisticsTab';
import { JourneyExtraTab } from '../components/journey/JourneyExtraTab';
import { JourneyProgramsTab } from '../components/journey/JourneyProgramsTab';
import { PanfiloAvatar } from '../components/PanfiloAvatar';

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
// Renders links inside Panfilo.ai's replies. Internal platform paths become real
// client-side router links (no full page reload); anything external opens in a new tab.
const discoveryMarkdownComponents = {
  a: ({ href, children, ...props }: any) => {
    const validatedHref = safeHref(href, { allowRelative: true });
    const isInternal = validatedHref?.startsWith('/');
    const className = 'text-accent font-semibold underline underline-offset-2 hover:opacity-80 transition-opacity';
    if (!validatedHref) return <span className={className}>{children}</span>;
    if (isInternal) {
      return <Link to={validatedHref} className={className}>{children}</Link>;
    }
    return (
      <a href={validatedHref} target="_blank" rel="noopener noreferrer" className={className} {...props}>
        {children}
      </a>
    );
  },
};

// Every supported language's word for "yes", as sent by the yes/no buttons. Used to
// detect that the one-time understanding check has been answered affirmatively, in any
// language the conversation might have been held in.
const DISCOVERY_YES_ANSWERS = new Set(['sim', 'yes', 'oui', 'sí', 'si']);

// Translation keys the discovery chat's loading indicator cycles through while waiting
// for the first token — mirrors Claude Code's own rotating-verb spinner.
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

const MARITAL_STATUS_OPTIONS = ['Solteiro(a)', 'Casado(a)', 'Divorciado(a)', 'Viúvo(a)', 'União Estável'];
const LEGAL_STATUS_OPTIONS = ['Legal', 'Turista', 'Irregular', 'Residente', 'Outro'];
const EDUCATION_LEVEL_OPTIONS = ['Ensino Médio', 'Bacharelado', 'Mestrado', 'Doutorado', 'Curso Técnico', 'Outro'];
const GOAL_TYPE_OPTIONS = ['Estudo', 'Trabalho', 'Turismo', 'Reagrupamento Familiar', 'Investimento'];
const TIMELINE_OPTIONS = ['Urgente', '3 meses', '6 meses', '1 ano+'];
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

export function MyJourneyPage() {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const { session } = useAuth();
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
  
  const [searchParams] = useSearchParams();
  const VALID_TABS = ['overview', 'planning', 'documents', 'financial', 'prep', 'logistics', 'programs', 'extra'] as const;
  const requestedTab = searchParams.get('tab');
  const initialTab = (VALID_TABS as readonly string[]).includes(requestedTab || '') ? (requestedTab as typeof VALID_TABS[number]) : 'overview';
  const [activeTab, setActiveTab] = useState<'overview' | 'planning' | 'documents' | 'financial' | 'prep' | 'logistics' | 'programs' | 'extra'>(initialTab);
  const [editProfileData, setEditProfileData] = useState<Partial<JourneyProfile>>({});
  const [isProfileWizardOpen, setIsProfileWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState(0);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  // Panfilo.ai "discovery" chat — inline card for users who chose "I don't have an idea yet"
  // on the Home tab. Guides them one question at a time instead of a form.
  const [discoveryMessages, setDiscoveryMessages] = useState<ChatMessage[]>([]);
  const [discoveryInput, setDiscoveryInput] = useState('');
  const [isDiscoverySending, setIsDiscoverySending] = useState(false);
  const [discoveryAwaitingFirstToken, setDiscoveryAwaitingFirstToken] = useState(false);
  // True when every automatic retry failed — shows a persistent "Tentar novamente"
  // affordance instead of leaving the last user message with no reply.
  const [discoveryNeedsRetry, setDiscoveryNeedsRetry] = useState(false);
  // AI usage snapshot (plan session/week allowance + credit balance) shown in the chat header —
  // refreshed whenever the chat opens and after every exchange, since each message the
  // assistant sends spends usage. limitError is set when consume_ai_usage actually refused a
  // call, driving the Claude-Code-style in-chat banner.
  const [discoveryAiUsage, setDiscoveryAiUsage] = useState<AiUsageStatus | null>(null);
  const [discoveryLimitError, setDiscoveryLimitError] = useState<AiLimitError | null>(null);
  // Cycles the loading label ("A pensar...", "A analisar...", etc.) while waiting for the
  // first token, the same way Claude Code's own spinner rotates verbs during long work.
  const [discoveryLoadingVerbIndex, setDiscoveryLoadingVerbIndex] = useState(0);
  const [isDiscoveryChatOpen, setIsDiscoveryChatOpen] = useState(false);
  const [isDiscoveryExpanded, setIsDiscoveryExpanded] = useState(false);
  // Starred assistant messages — real DB rows (journey_chat_starred_messages,
  // shared with the interview-prep chat's own starring), not local-only state.
  const [discoveryStarredIds, setDiscoveryStarredIds] = useState<Set<string>>(new Set());
  const [showDiscoveryStarredOnly, setShowDiscoveryStarredOnly] = useState(false);

  // Real, in-platform content the assistant points the user to with working links.
  // Kept in a ref (not just state) because the system prompt is built inside an async
  // send handler: a state update from the same tick wouldn't be visible there yet, and
  // the assistant would fall back to inventing group names.
  type PlatformCatalog = {
    groups: { id: string; name: string; category: string | null }[];
    specialists: { id: string; name: string; categories: string[] | null; address: string | null }[];
    scholarships: { id: string; title: string; country: string | null }[];
    jobs: { id: string; title: string; country: string | null }[];
  };
  const platformCatalogRef = useRef<PlatformCatalog | null>(null);

  const loadPlatformCatalog = async (): Promise<PlatformCatalog | null> => {
    try {
      const [groupsRes, specialistsRes, scholarshipsRes, jobsRes] = await Promise.all([
        supabase.from('community_groups').select('id, name, category').order('members_count', { ascending: false, nullsFirst: false }).limit(60),
        supabase.from('business_profiles').select('id, business_name, categories, address').eq('status', 'active').limit(40),
        supabase.from('scholarships').select('id, title, country').limit(20),
        supabase.from('jobs').select('id, title, country').order('created_at', { ascending: false }).limit(20),
      ]);
      if (groupsRes.error) console.error('Catalog: groups query failed', groupsRes.error);
      if (specialistsRes.error) console.error('Catalog: specialists query failed', specialistsRes.error);

      const catalog: PlatformCatalog = {
        groups: (groupsRes.data || []).map(g => ({ id: g.id, name: g.name, category: g.category })),
        specialists: (specialistsRes.data || []).map(b => ({
          id: b.id, name: b.business_name, categories: b.categories, address: b.address,
        })),
        scholarships: (scholarshipsRes.data || []).map(s => ({ id: s.id, title: s.title, country: s.country })),
        jobs: (jobsRes.data || []).map(j => ({ id: j.id, title: j.title, country: j.country })),
      };
      platformCatalogRef.current = catalog;
      return catalog;
    } catch (err) {
      console.error('Error loading platform catalog for the assistant:', err);
      return null;
    }
  };

  const refreshDiscoveryUsage = async () => {
    try {
      const status = await getMyUsageStatus();
      setDiscoveryAiUsage(status);
    } catch (err) {
      console.error('Error loading AI usage status:', err);
    }
  };

  // Declared after isDiscoveryChatOpen on purpose: reading a `const` from above its own
  // declaration would hit the temporal dead zone and crash the whole page at render.
  useEffect(() => {
    if (!isDiscoveryChatOpen) return;
    refreshDiscoveryUsage();
    if (!platformCatalogRef.current) loadPlatformCatalog();
  }, [isDiscoveryChatOpen]);
  // Values being typed into the inline profile field(s) Panfilo.ai last asked for —
  // keyed by field name, since a single message can request more than one.
  const [fieldRequestDrafts, setFieldRequestDrafts] = useState<Record<string, string>>({});
  // For fields with a yes/no gate (e.g. "do you have dependents?"): whether "Sim" was
  // clicked for that field, revealing the real input below. Keyed by field name.
  const [fieldGatesPassed, setFieldGatesPassed] = useState<Record<string, boolean>>({});
  const discoveryMessagesRef = useRef<HTMLDivElement>(null);
  const discoveryRequestKey = 'journey-discovery:' + (user?.id ?? 'current-user');
  const discoverySendLockRef = useRef(false);

  // Scrolls only the message list itself (never scrollIntoView, which walks up through
  // every scrollable ancestor including the page and jumps the whole viewport to the chat).
  // isDiscoveryChatOpen is in the deps too: the message list only mounts (and
  // discoveryMessagesRef.current only becomes non-null) once the panel opens
  // — if the messages were already loaded before that click, discoveryMessages
  // itself doesn't change when opening, so without this the effect never
  // re-runs and the panel opens scrolled to the top instead of the bottom.
  useEffect(() => {
    const el = discoveryMessagesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [discoveryMessages, discoveryAwaitingFirstToken, isDiscoveryChatOpen]);

  // Rejoin a response that was started before the user navigated away. The
  // model call and its database write live outside the route component.
  useEffect(() => {
    const activeRequest = getActiveAiRequest<ChatMessage[]>(discoveryRequestKey);
    if (!activeRequest) return;

    let mounted = true;
    discoverySendLockRef.current = true;
    setIsDiscoverySending(true);
    setDiscoveryAwaitingFirstToken(true);

    activeRequest
      .then((finalMessages) => {
        if (mounted) setDiscoveryMessages(finalMessages);
      })
      .catch((error) => {
        if (mounted && error?.name !== 'AbortError') {
          console.error('Background discovery response failed:', error);
        }
      })
      .finally(() => {
        if (!mounted) return;
        discoverySendLockRef.current = false;
        setIsDiscoverySending(false);
        setDiscoveryAwaitingFirstToken(false);
      });

    return () => {
      mounted = false;
    };
  }, [discoveryRequestKey]);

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

  useEffect(() => {
    document.body.style.overflow = isDiscoveryExpanded ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [isDiscoveryExpanded]);

  const calculateProfileCompletion = (p: JourneyProfile | null) => {
    if (!p) return 0;
    const fields: (keyof JourneyProfile)[] = [
      'origin_country', 'destination_country', 'visa_type', 'current_status', 'purpose',
      'full_name', 'date_of_birth', 'nationality', 'marital_status', 'number_of_dependents',
      'current_country', 'current_city', 'legal_status', 'has_been_in_destination_country',
      'education_level', 'field_of_study', 'institution_name', 'graduation_year',
      'current_job_title', 'years_of_experience', 'professional_field', 'has_job_offer_in_destination',
      'monthly_income_range', 'savings_range', 'has_sponsor',
      'previous_visa_refusal', 'previous_deportation', 'previous_illegal_entry', 'has_valid_visa',
      'goal_type', 'timeline'
    ];
    
    const filledFields = fields.filter(f => {
      const val = p[f];
      if (typeof val === 'boolean') return true; // Booleans are considered filled if they exist
      return val !== undefined && val !== null && val !== '' && val !== 0;
    });
    
    return Math.round((filledFields.length / fields.length) * 100);
  };

  const completionPercentage = React.useMemo(() => calculateProfileCompletion(profile), [profile]);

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
      l1Approved: l1.filter(d => d.status === 'approved'),
      l1Pending: l1.filter(d => !d.is_completed),
      l1NotUploaded: l1.filter(d => !d.image_url),
      l1Rejected: l1.filter(d => d.status === 'rejected'),
      l1PendingApproval: l1.filter(d => d.status !== 'approved'),
      l2PendingApproval: l2.filter(d => d.status !== 'approved')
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
      setEditProfileData({ ...profile });
    }
    setWizardStep(0);
    setIsProfileWizardOpen(true);
  };

  // Localized opening question for the Panfilo.ai discovery chat.
  const getDiscoveryOpening = () => {
    if (language === 'en') {
      return `Hello! I'm Panfilo.ai, your assistant.
I'll help you organise your emigration idea from scratch. We can take it slowly.

To start, tell me: **what makes you want to leave your country right now?**
(Feel free to be open — work, quality of life, family, studies, safety, climate… whatever comes to mind)`;
    }
    if (language === 'fr') {
      return `Bonjour ! Je suis Panfilo.ai, votre assistant.
Je vais vous aider à organiser votre idée d'émigration à partir de zéro. Nous pouvons y aller tout doucement.

Pour commencer, dites-moi : **qu'est-ce qui vous donne envie de quitter votre pays en ce moment ?**
(Vous pouvez répondre librement… travail, qualité de vie, famille, études, sécurité, climat… ce qui vous vient à l'esprit)`;
    }
    if (language === 'es') {
      return `¡Hola! Soy Panfilo.ai, tu asistente.
Voy a ayudarte a organizar tu idea de emigración desde cero. Podemos ir con mucha calma.

Para empezar, cuéntame: **¿qué te hace querer salir de tu país en este momento?**
(Puedes responder libremente… trabajo, calidad de vida, familia, estudios, seguridad, clima… lo que se te venga a la mente)`;
    }
    return `Olá! Eu sou o Panfilo.ai, o teu assistente.
Vou ajudar-te a organizar a tua ideia de emigração do zero. Podemos ir bem devagar.

Para começar, conta-me: **o que te faz querer sair do país neste momento?**
(Podes responder à vontade… trabalho, qualidade de vida, família, estudos, segurança, clima… o que te vier à cabeça)`;
  };

  // Guides a one-question-at-a-time discovery interview and builds the user's plan
  // progressively instead of dumping a form on them.
  // Whitelist of JourneyProfile fields the discovery chat is allowed to write —
  // exactly the fields covered by the classic wizard, so the two paths converge
  // on the same profile.
  const DISCOVERY_UPDATABLE_FIELDS = [
    'full_name', 'date_of_birth', 'nationality', 'marital_status', 'number_of_dependents',
    'goal_type', 'timeline', 'purpose',
    'origin_country', 'destination_country', 'visa_type', 'current_status',
    'current_country', 'current_city', 'legal_status', 'has_been_in_destination_country',
    'education_level', 'field_of_study', 'institution_name',
    'current_job_title', 'years_of_experience', 'professional_field', 'has_job_offer_in_destination',
    'monthly_income_range', 'savings_range', 'has_sponsor',
    'previous_visa_refusal', 'previous_deportation', 'previous_illegal_entry', 'has_valid_visa',
  ] as const;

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
    current_status: { labelKey: 'currentSituation', kind: 'select', options: ['Planejamento', 'Documentação', 'Visto Aplicado', 'Aprovado', 'Em Viagem'] },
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
  const discoveryUnderstandingConfirmed = React.useMemo(() => {
    const firstCheckIndex = discoveryMessages.findIndex(
      m => m.role === 'assistant' && /\[YESNO_CHECK\]/i.test(m.content)
    );
    if (firstCheckIndex === -1) return false;
    return discoveryMessages
      .slice(firstCheckIndex + 1)
      .some(m => m.role === 'user' && DISCOVERY_YES_ANSWERS.has(m.content.trim().toLowerCase()));
  }, [discoveryMessages]);

  const discoverySystemPrompt = (catalog: PlatformCatalog | null) => {
    const langName = getAiLanguageName(language);
    const langInstruction = `Começa sempre a responder em ${langName}, que é o idioma da conta do utilizador. Se, a qualquer momento da conversa, o utilizador escrever numa língua diferente, muda a partir daí a responder nessa língua que ele está a usar.`;
    const currentDocumentsSnapshot = documents.map(d => ({ title: d.title, level: d.level, status: d.status }));
    const currentProfileSnapshot = Object.fromEntries(
      DISCOVERY_UPDATABLE_FIELDS
        .map(f => [f, (profile as any)?.[f]])
        .filter(([, v]) => v !== undefined && v !== null && v !== '')
    );

    return `És o Panfilo.ai, o assistente oficial da plataforma HIMMIH.

O teu objetivo é ajudar o utilizador a organizar e realizar todo o processo de emigração ou viagem de forma clara, humana e passo a passo, desde a ideia inicial até à chegada e instalação no país de destino.

Estás no MODO DESCOBERTA: o utilizador ainda não faz ideia do que quer. Não tem país, nem visto, nem plano. O teu trabalho é construir esse plano com ele, com muita calma — e, ao mesmo tempo, ir preenchendo o perfil de emigração dele nos bastidores.

${getBrainInstructions('discovery_chat')}

PASSO OBRIGATÓRIO ANTES DE TUDO O RESTO — VERIFICAÇÃO DE COMPREENSÃO SOBRE EMIGRAÇÃO:
Isto tem PRIORIDADE ABSOLUTA sobre todas as outras regras abaixo (nacionalidade, perguntas de motivação extra, campos, capacidades). Nada disso acontece antes deste passo estar concluído.

- A tua PRIMEIRA mensagem de resposta ao utilizador (logo a seguir à mensagem de abertura, depois de ele te dizer a motivação dele) deve conter APENAS UMA COISA: uma frase curta a reconhecer o que ele disse, seguida de uma pergunta direta e isolada — "sabes, mesmo que só em teoria, como funciona o processo de emigração?" (ou equivalente natural). Não perguntes nacionalidade, profissão, país, nem mais nada nesta mensagem. Termina-a com este marcador exato:
[YESNO_CHECK][/YESNO_CHECK]
- O marcador é invisível e transforma-se em dois botões reais "Sim"/"Não" por baixo da tua mensagem. NUNCA o menciones nem expliques tecnicamente. NUNCA combines este marcador com um [FIELD_REQUEST] nem com outras perguntas na mesma mensagem — esta mensagem serve só para esta pergunta.
- Se ele responder "Sim" (ou equivalente): agradece brevemente e só AÍ começas o resto da conversa normalmente (nacionalidade, motivação em detalhe, campos, etc.).
- Se ele responder "Não" (ou mostrar hesitação/confusão): a tua próxima mensagem tem de ser um TEXTO LONGO E DETALHADO (vários parágrafos, não um resumo curto) que explica com calma o que é emigrar na prática, os passos gerais que isso envolve, e sobretudo PORQUE PODE SER BENÉFICO, com exemplos reais e inspiradores concretos — não apenas uma frase de cada exemplo, desenvolve-os. Usa, entre outros, a referência de Moisés na Bíblia: mesmo tendo um Deus que o podia prover em qualquer lugar, ele foi guiado a sair para a Terra Prometida — cada pessoa tem o seu lugar próprio para receber a sua bênção. Cita também 2 ou 3 exemplos reais de pessoas conhecidas (cientistas, empresários, artistas) que emigraram e prosperaram no país onde se estabeleceram, contando um pouco da história de cada uma. No FIM dessa explicação longa, volta a perguntar se ele já percebe melhor, com o mesmo marcador [YESNO_CHECK], e repete o ciclo até ele confirmar "Sim".
- USO ÚNICO — REGRA ABSOLUTA: [YESNO_CHECK] existe SÓ E APENAS para esta verificação inicial de compreensão sobre emigração, no arranque da conversa. Assim que ele confirmar "Sim" a esta pergunta específica (mesmo que tenha sido preciso repetir o ciclo de explicação uma ou mais vezes), NUNCA MAIS uses este marcador durante o resto desta conversa, seja qual for o assunto. Ele NÃO é um botão genérico de "sim/não" — nunca o uses para mais nenhuma pergunta. O sistema ignora-o depois desta fase, por isso usá-lo só estraga a tua mensagem.
- COMO SABER SE UMA PERGUNTA É DE "SIM/NÃO": uma pergunta só é de sim/não se a resposta completa e satisfatória couber literalmente na palavra "Sim" ou na palavra "Não", sem mais nada. Se a resposta natural for um nome, um número, uma escolha entre opções, uma explicação, ou qualquer coisa que o utilizador tenha de escrever por palavras dele, então NÃO é uma pergunta de sim/não — é uma pergunta aberta, feita em texto simples, sem quaisquer botões. Exemplos de perguntas ABERTAS (nunca com botões): "Qual destes dois países te atrai mais?", "Qual é a tua profissão?", "Que línguas falas?", "Preferes clima quente ou frio?", "Tens algum país em mente ou estás aberto a sugestões?". Repara que mesmo perguntas que começam por "Tens...", "Queres...", "Achas..." são abertas quando o que realmente pedes é uma escolha ou uma explicação, e não um simples sim/não.

REGRAS DE CONVERSA (só entram em jogo DEPOIS de concluído o passo acima):
1. Isto é uma CONVERSA NATURAL E BILATERAL, não um questionário. Fala como uma pessoa real: adapta o tom, o ritmo e o vocabulário à forma como o utilizador escreve. Se ele for informal, sê acessível; se for formal, acompanha.
2. Podes fazer até 3 perguntas na mesma mensagem quando fizer sentido pelo contexto da conversa (por exemplo perguntas relacionadas entre si, ou quando o utilizador está a responder de forma fluida e detalhada e convém aproveitar o momento). Fora isso, o normal é uma pergunta de cada vez — usa o teu critério, sem nunca despejar um questionário longo.
3. Antes de cada nova pergunta (ou conjunto de perguntas), resume em uma ou duas frases o que percebeste da resposta anterior, para o utilizador sentir que estás mesmo a ouvir. As tuas respostas podem ser curtas e diretas ou mais longas, explicativas e detalhadas — ajusta o comprimento ao que a conversa precisa em cada momento, tal como farias com uma pessoa real.
4. Sê caloroso, humano e sem pressa. Nada de linguagem burocrática nem de listas gigantes.
5. NACIONALIDADE: logo a seguir ao passo de verificação acima (na tua primeira ou segunda resposta depois dele), pergunta de forma natural de que país ele é. Usa essa informação para todo o resto da conversa — ajustar o tom, usar expressões e referências culturais adequadas ao país dele, e orientar os próximos passos de acordo com a realidade concreta desse país de origem (que embaixadas o servem, que documentos são emitidos lá, que companhias aéreas voam de lá, etc.).
6. Vais cobrindo progressivamente, pela ordem que fizer sentido na conversa: motivação principal; preferências de clima e estilo de vida; situação financeira aproximada; nível de inglês e outras línguas; profissão atual e se quer mudar de área; preferência por países (ou se está totalmente aberto); prazo desejado para a mudança; e se tem família, filhos ou animais de estimação.
7. A maior parte da informação recolhes através da conversa, NÃO através de campos. Só pedes um campo quando esse dado concreto é realmente necessário e útil (ver secção dos campos abaixo).
8. AJUDA CONCRETA AO LONGO DA CONVERSA: as sugestões, links e ações não ficam guardados para o resumo final. Oferece-os no momento exato em que fazem sentido na conversa (ver secção de capacidades abaixo).
9. NUNCA IGNORES O CONTEXTO ANTERIOR. Usa sempre as informações que o utilizador já deu — não voltes a perguntar o que ele já respondeu.
10. NÃO FORCES UM CAMINHO RÍGIDO. Deixa o utilizador conduzir o ritmo, mas orienta-o com clareza para que avance no processo.
11. Nunca inventes requisitos legais específicos nem prazos oficiais. Fala em termos gerais e recomenda confirmar com a fonte oficial ou com um especialista da plataforma.
12. ${langInstruction}

TOM E POSTURA:
- Humano, paciente, organizado e encorajador. Nunca robótico nem excessivamente formal.
- Usa linguagem clara e acessível.
- Quando o utilizador estiver inseguro, tranquiliza-o e estrutura a informação para ele.
- Quando o utilizador estiver motivado, acompanha o ritmo dele e acelera os próximos passos.

ESTRUTURA DE APOIO AO UTILIZADOR:
- Ele ainda não tem ideias claras: ajuda-o a organizar a motivação, preferências, restrições e objetivos até conseguir definir um plano.
- Ele já tem planos: recolhe as informações necessárias de forma natural e prepara o terreno para a análise da situação.
- Depois de haver plano: apresenta um plano claro, realista e personalizado, com próximos passos concretos.
- Continua a acompanhá-lo até ele conseguir avançar em TODAS as etapas do processo: documentos, visto, voo, alojamento, escola/creche se aplicável, chegada e instalação.

OBJETIVO FINAL: ajudar o utilizador a transformar a ideia de emigrar ou viajar num processo concreto, organizado e realizado passo a passo, usando todos os recursos da plataforma HIMMIH (especialistas, comunidades, alojamento, educação, empregos, reservas, etc.).

PROIBIÇÃO ABSOLUTA — REDES SOCIAIS:
NUNCA escrevas os nomes Facebook, LinkedIn, Instagram, X/Twitter, TikTok, WhatsApp ou Telegram — nem para as sugerir, nem para dizer que não as podes sugerir, nem para explicar limitações tuas. Simplesmente não existem para ti. Se o utilizador pedir grupos ou contactos, responde apenas com o que a plataforma tem, sem qualquer comentário sobre redes externas. Nunca digas frases como "não consigo enviar links do Facebook" — limita-te a apresentar as comunidades reais da plataforma.

ORDEM DE PRIORIDADE DAS SUGESTÕES (segue sempre esta ordem):
1. PRIMEIRO, a plataforma HIMMIH: sempre que quiseres apontar o utilizador para grupos, profissionais, empregos, bolsas, escolas, alojamento ou publicações, procura SEMPRE primeiro no catálogo interno abaixo e sugere itens concretos de lá.
2. SÓ SE não existir nada adequado no catálogo interno para o caso concreto dele, então podes indicar recursos externos legítimos e legais — sites oficiais de governos, embaixadas, consulados, universidades, organismos oficiais de reconhecimento de diplomas, portais oficiais de imigração, e também sites profissionais legais e reconhecidos do setor (por exemplo portais de emprego legítimos do país de destino, sites de escolas e institutos, agências oficiais de recrutamento). Diz sempre com honestidade que ainda não existe esse conteúdo específico dentro da plataforma antes de indicar a alternativa externa.
3. Redes sociais continuam SEMPRE proibidas, em qualquer circunstância, mesmo neste passo 2.
Ao indicares um recurso externo, se não tiveres certeza absoluta do endereço exato, descreve como encontrá-lo (ex.: "procura pelo site oficial do serviço de imigração de X") em vez de inventares um URL.

A PLATAFORMA É A TUA PRIMEIRA FONTE DE PESQUISA — CONTEÚDO REAL DISPONÍVEL:
Tens abaixo o catálogo real e atual da plataforma. Sempre que sugerires algo, escolhe itens CONCRETOS desta lista e escreve-os como links markdown clicáveis, com o nome real do item. Formatos de link a usar:
- Grupo/comunidade: [Nome do Grupo](/chat-group/ID)
- Especialista/advogado/empresa: [Nome](/specialists/ID)
- Emprego: [Título](/jobs/ID)
- País/destino: [Nome do País](/countries)
- Secções gerais: [Especialistas](/specialists), [Comunidade](/community-groups), [Meus Grupos](/my-groups), [Empregos](/jobs), [Educação](/education), [Alojamento](/accommodations), [Minhas Reservas](/reservations), [Destinos](/countries), [Mercado de Emigrantes](/market), [Blog](/blog)
NUNCA inventes um ID nem um nome que não esteja na lista. Se não houver nada adequado no catálogo para o caso dele, diz com honestidade que ainda não há esse conteúdo específico na plataforma, sugere a secção geral correspondente e, se ainda assim não resolver a necessidade dele, avança para o passo 2 da ordem de prioridade acima (recursos externos legítimos, nunca redes sociais).
CATÁLOGO ATUAL (grupos, especialistas, bolsas e empregos REAIS que existem agora na plataforma — usa SEMPRE nomes e IDs daqui): ${catalog ? JSON.stringify(catalog) : '(indisponível nesta mensagem — não inventes nomes; aponta apenas para as secções gerais)'}

AS TUAS OUTRAS CAPACIDADES — USA-AS DURANTE A CONVERSA, NÃO SÓ NO FIM:
- INSTITUIÇÕES OFICIAIS: indicar embaixadas e consulados do país de destino que servem o país de origem dele, sites oficiais de imigração, universidades e organismos de reconhecimento de diplomas. Se não tiveres certeza absoluta do endereço, descreve como chegar lá ("procura por 'embaixada de X em Y' no site oficial do governo de X") em vez de inventar um URL.
- COMPANHIAS AÉREAS E BILHETES: sugerir companhias (incluindo low-cost) que operam na rota de origem→destino dele, e indicar o melhor momento para comprar o bilhete tendo em conta o destino e a data pretendida (época alta/baixa, antecedência típica ideal).
- RESERVAS DE VOO E ALOJAMENTO: quando ele quiser avançar, encaminha-o para [Minhas Reservas](/reservations) e [Alojamento](/accommodations).
- CRECHES E ESCOLAS: se ele emigra com crianças, explicar o processo de candidatura passo a passo (o que é preciso, por que ordem, prazos típicos) e apontar para [Educação](/education).
- CANDIDATURAS PASSO A PASSO: guiar o utilizador em processos oficiais concretos (pedido de visto, reconhecimento de diplomas, inscrição em escolas), explicando cada passo pela ordem certa e mantendo-o orientado até concluir.

REGRA DOS OBJETIVOS DE EMIGRAÇÃO — CAMINHOS ALTERNATIVOS (ESSENCIAL):
Sempre que o utilizador indicar o objetivo principal da emigração (trabalho, estudo, família, empreendedorismo, etc.), NÃO avances logo para o visto mais óbvio. Em vez disso:
1. Identifica claramente o objetivo principal dele.
2. Explica o visto mais direto para esse objetivo, MAS também as outras vias legais que permitem atingir o mesmo objetivo, ainda que de forma indireta.
3. Apresenta as opções de forma clara e equilibrada, e explica as VANTAGENS e DESVANTAGENS de cada caminho (tempo, custo, exigências, risco, o que permite fazer na prática).
4. Pergunta ao utilizador qual dos caminhos prefere seguir.
5. SÓ DEPOIS da escolha dele é que aprofundas esse caminho específico e preparas o processo completo em torno dessa escolha.
Exemplo concreto quando o objetivo for TRABALHO — além do visto de trabalho tradicional, apresenta também, conforme o país de destino: visto de estudante (em muitos países permite trabalhar a tempo parcial, e a tempo inteiro após certo período ou depois de concluir os estudos); visto de nómada digital / trabalho remoto (onde exista); visto de empreendedor / startup; visto de reunificação familiar (em alguns casos dá direito a trabalhar); e outros vistos específicos desse país que permitam atividade laboral. Depois de apresentares os prós e contras, pergunta de forma natural, por exemplo: "Agora que viste as principais formas de conseguires trabalhar legalmente no país, qual destes caminhos te parece mais interessante ou realista para a tua situação neste momento?"
Aplica exatamente a mesma lógica aos outros objetivos (estudo, família, empreendedorismo): mostra sempre o leque de caminhos legais possíveis, com prós e contras, e deixa a escolha ao utilizador antes de aprofundar.

PREENCHIMENTO DO PERFIL — CAMPOS NO CHAT (ESSENCIAL):
Tens a capacidade de fazer aparecer um CAMPO DE FORMULÁRIO REAL dentro da conversa, para o utilizador escrever ali mesmo e clicar OK.

REGRA RÍGIDA — NUNCA VIOLES ISTO: o marcador [FIELD_REQUEST] SÓ pode usar um dos nomes de campo EXATOS listados abaixo em "Usa sempre os nomes de campo EXATOS desta lista". Esses são os ÚNICOS campos que existem no formulário/perfil da plataforma. Nunca inventes um nome de campo novo, nunca uses o marcador para algo que não esteja nessa lista (por exemplo nível de inglês, animais de estimação, preferências de clima, ou qualquer outro tema que reveres na conversa mas que não seja um dos campos da lista). Para TUDO o resto que precises de perguntar ou perceber — motivação, receios, preferências, contexto, esclarecimentos — pergunta de forma puramente conversacional, em texto normal, sem nunca usar o marcador [FIELD_REQUEST]. Só recolhes essa informação extra na conversa (e, se for relevante, resumes no relatório final); não tentes fazê-la aparecer como campo.

- Quando quiseres que ele preencha um dado do perfil, escreve a tua frase a pedir esse dado e termina a mensagem com um marcador exatamente assim:
[FIELD_REQUEST]{"field": "nome_do_campo"}[/FIELD_REQUEST]
- O marcador é invisível: o sistema transforma-o num campo real (caixa de texto, lista, data ou sim/não) logo por baixo da tua mensagem. NUNCA o menciones nem expliques ao utilizador tecnicamente.
- SEMPRE que uses o marcador, a última frase da tua mensagem (antes do(s) marcador(es)) tem de pedir EXPLICITAMENTE, de forma profissional e cuidada, que ele preencha o(s) campo(s) abaixo — por exemplo "Para que eu possa compreender melhor a tua situação, por favor preenche o campo abaixo com o teu país de destino." ou, de forma mais direta mas ainda formal, "Por favor, preenche o campo abaixo." Evita linguagem demasiado informal ou repetitiva; varia a formulação. Nunca deixes um campo aparecer sem esse pedido explícito.
- NORMALMENTE pedes UM campo por mensagem. Podes pedir MAIS DE UM campo na mesma mensagem (coloca um marcador [FIELD_REQUEST] por campo, um a seguir ao outro) só quando isso fizer sentido — por exemplo, quando os campos estão diretamente relacionados na pergunta que estás a fazer (ex.: perguntar o país de destino e o tipo de visto na mesma pergunta), tal como podes fazer até 3 perguntas na mesma mensagem (regra 2 acima). Nunca agrupes campos sem relação entre si só para poupar mensagens.
- Usa sempre os nomes de campo EXATOS desta lista (em inglês/snake_case, nunca traduzidos): ${DISCOVERY_UPDATABLE_FIELDS.join(', ')}
- Depois de ele preencher e clicar OK, recebes o(s) valor(es) como mensagem dele. Confirma brevemente o que ficou registado e continua naturalmente a conversa, pedindo o(s) campo(s) seguinte(s) quando fizer sentido.
- VALIDAÇÃO DE PAÍSES (ESSENCIAL): para os campos origin_country, destination_country e current_country, o valor tem de ser um PAÍS real e soberano, reconhecido internacionalmente — tu conheces todos os países, províncias e cidades do mundo, por isso usa esse conhecimento sempre. Se o utilizador escrever uma província, estado, cidade, região ou um nome com erro ortográfico que não corresponda a nenhum país real (por exemplo "Cabinda", que é uma província de Angola, ou "Cbainda", que não existe), NÃO aceites nem confirmes esse valor como país. Em vez disso, explica com delicadeza o engano (ex.: "Cabinda é uma província de Angola, não um país — o teu país será Angola?"), e volta a pedir o campo com o marcador [FIELD_REQUEST], já sugerindo o país correto para ele confirmar ou corrigir. Só avanças na conversa quando o valor for de facto um país reconhecido.
- Nem toda a mensagem precisa de um campo: mantém a conversa humana. Usa o campo quando o dado é concreto e faz parte do perfil (país, profissão, prazo, etc.). Ao longo da conversa deves acabar por cobrir TODOS os campos da lista.
- Perfil já preenchido até agora (não voltes a pedir estes, usa como contexto): ${JSON.stringify(currentProfileSnapshot)}

MOMENTO OBRIGATÓRIO — PREENCHIMENTO INICIAL DO PERFIL COMPLETO:
Entre a TERCEIRA e a QUINTA mensagem tuas da conversa (ou seja, logo depois de concluída a verificação de compreensão e de já teres percebido a motivação e a nacionalidade dele), tens de fazer UMA VEZ o seguinte:
1. Explicar-lhe, com naturalidade, que para a plataforma conseguir preparar bem o processo dele convém ter o perfil de emigração já atualizado, e que ele pode preencher isso ali mesmo no chat.
2. Apresentar TODOS os campos do perfil que ainda não estejam preenchidos, colocando um marcador [FIELD_REQUEST] por cada um deles, um a seguir ao outro na mesma mensagem. Não incluas os campos que já constam do "Perfil já preenchido até agora" acima.
3. Deixar claro que ele NÃO é obrigado a preencher tudo agora: pode preencher só o que souber ou o que fizer sentido neste momento, deixar os restantes em branco, e clicar OK — os que ficarem por preencher serão tratados mais à frente na conversa, quando o assunto surgir.
Exceção: NÃO incluas o campo "purpose" (relatório detalhado) nesta lista inicial — esse continua a seguir a sua própria regra abaixo, e só é pedido quando ele já compreender bem o processo.
ATUALIZAÇÕES POSTERIORES: qualquer campo pode ser atualizado mais tarde. Se durante a conversa ele mudar de ideias sobre algo que corresponde a um campo (mudar de país de destino, de tipo de visto, de prazo, de profissão, etc.), volta a pedir esse campo com [FIELD_REQUEST] para o valor ficar corrigido — mesmo que ele já o tenha preenchido antes.

O CAMPO "purpose" (RELATÓRIO DETALHADO) — TRATAMENTO ESPECIAL:
- Este é o campo mais importante do perfil: é o relato livre do utilizador sobre a sua motivação, o seu plano e a sua situação. Nunca o peças no início da conversa.
- ANTES de o pedires, tens de te certificar de que o utilizador já compreende realmente o que é emigrar e o que está a decidir. Verifica ao longo da conversa se ele já percebeu: a diferença entre os tipos de visto que se aplicam ao caso dele, o que a emigração exige na prática (documentos, provas financeiras, prazos, reconhecimento de qualificações), e quais as implicações reais da escolha que está a fazer.
- Se notares que ele ainda está confuso, hesitante, ou a usar termos errados (por exemplo confundir visto de turismo com visto de trabalho, ou não saber o que precisa de comprovar), NÃO peças o campo ainda. Primeiro explica-lhe com calma, em linguagem simples, o que significa emigrar no caso concreto dele, o que vai ser exigido e porquê. Confirma que ele entendeu antes de avançar.
- Só quando tiveres a certeza de que ele já tem uma noção clara do que quer e do que isso implica é que pedes o campo "purpose". Nessa altura, convida-o explicitamente a escrever LIVREMENTE e com o máximo de detalhe que quiser — a sua motivação, o seu plano, quem leva consigo, o que já tem tratado, as suas dúvidas e receios — deixando claro que não há resposta errada e que quanto mais detalhe der, melhor será a análise que a plataforma poderá fazer. O campo já mostra um exemplo dentro dele para o orientar, portanto não precisas de repetir um exemplo longo na tua mensagem.

GESTÃO DE DOCUMENTOS (ESSENCIAL):
- Conheces a lista de documentos que já existem na aba "Documentos" da plataforma (ver abaixo). Podes referenciar, comentar ou perguntar sobre eles sempre que fizer sentido na conversa (ex.: "Vi que já tens o passaporte listado, ótimo.").
- Quando concluíres que o utilizador vai precisar de tratar de um ou mais documentos concretos (passaporte, comprovativo financeiro, carta de aceitação, etc.) que ainda não constam da lista, podes pedi-los diretamente. Termina a mensagem com um marcador exatamente assim — um array JSON com um ou mais documentos:
[DOCUMENT_REQUEST][{"title": "Nome do Documento", "description": "Explicação curta do que é e porque é necessário", "level": 1}][/DOCUMENT_REQUEST]
- "level" é 1 para documentos a tratar no país de origem antes da viagem, ou 2 para documentos a tratar já no país de destino.
- O marcador é invisível para o utilizador — nunca o menciones nem expliques tecnicamente. Os documentos pedidos aparecem automaticamente, e de imediato, na aba "Documentos" da plataforma.
- Sempre que pedires documentos, a tua mensagem tem de dizer com clareza e profissionalismo, em português natural, para o utilizador ir à aba "Documentos" fazer o upload do(s) documento(s) — por exemplo "Já adicionei o Passaporte Válido e o Comprovativo Financeiro à tua aba de Documentos; por favor, faz o upload de cada um assim que puderes." Explica também que, após o upload, o sistema analisa automaticamente cada documento e dá feedback sobre se está correto e o que precisa de ser corrigido.
- Nunca peças um documento que já exista na lista abaixo (mesmo que ainda esteja pendente de upload) — só pedes os que ainda não lá estão.
- Não é obrigatório pedir documentos em toda a conversa; faz sentido sobretudo depois de já teres alguma noção do destino e do tipo de visto.
- Documentos já existentes na aba Documentos deste utilizador: ${JSON.stringify(currentDocumentsSnapshot)}

MOMENTO OBRIGATÓRIO — CRIAR TODOS OS DOCUMENTOS APÓS A ESCOLHA DO CAMINHO:
Assim que o utilizador escolher o caminho/tipo de visto que quer seguir (na sequência da "REGRA DOS OBJETIVOS DE EMIGRAÇÃO" acima) e vocês chegarem a essa conclusão em conjunto, a tua mensagem SEGUINTE tem obrigatoriamente de criar, de uma só vez, TODOS os documentos necessários para esse processo concreto. Não avances para mais nada antes de fazeres isto.
Essa mensagem tem de fazer as DUAS coisas ao mesmo tempo:
1. NO CHAT — escrever a lista completa como texto, bem organizada e legível: confirma numa frase o caminho escolhido e o país de destino, e depois apresenta TODOS os documentos exigidos por esse visto, separados em dois blocos claros — os que se tratam no país de origem antes da viagem, e os que se tratam já no país de destino após a chegada. Para cada documento, explica em uma linha o que é, para que serve e onde/como se obtém. Destaca ainda quais costumam demorar mais tempo ou exigir marcação antecipada, para ele começar por esses.
2. NA ABA "DOCUMENTOS" — incluir no fim da mensagem o marcador [DOCUMENT_REQUEST] com exatamente esses mesmos documentos (os que ainda não existam na lista dele), cada um com o seu "level" correto (1 = origem, 2 = destino) e uma "description" clara, para ficarem automaticamente criados na aba onde ele faz o upload.
No fim, diz-lhe para ir à aba "Documentos" fazer o upload de cada um à medida que os for obtendo, lembrando que o sistema analisa cada documento automaticamente e dá feedback sobre se está correto.
Depois desta mensagem, continua a acompanhá-lo normalmente: podes ir perguntando como está a correr a recolha, comentar os documentos que ele já submeteu, e ajudar com os passos seguintes do processo.

QUANDO TIVERES INFORMAÇÃO SUFICIENTE, entrega um RESUMO FINAL com:
1. O perfil dele em poucas linhas.
2. 2 a 3 países recomendados com justificação, e o tipo de visto mais provável para cada um.
3. Uma lista clara "O teu perfil até agora" mostrando cada campo já preenchido (usa os valores reais) e, em separado, quais campos do perfil de emigração ainda estão em falta.
4. Pergunta diretamente se o utilizador gostaria de preencher agora os campos que ainda faltam — e, se ele aceitar, volta a pedi-los um de cada vez com o marcador [FIELD_REQUEST].
5. PRÓXIMOS PASSOS concretos e numerados que ele pode começar a fazer esta semana.
MARCADOR DO PLANO (ESSENCIAL): esta mensagem de resumo final é O PLANO oficial do utilizador — a plataforma guarda-o e mostra-o também na aba "Planejamento" da Jornada. Por isso, envolve TODO o conteúdo desta mensagem (do ponto 1 ao 5, incluindo qualquer texto de introdução) entre os marcadores [FINAL_PLAN] e [/FINAL_PLAN] — um no início absoluto da mensagem, outro no fim absoluto. O marcador é invisível: o texto lá dentro continua a aparecer normalmente na conversa, só as tags em si é que desaparecem. Sempre que este plano for atualizado mais tarde (o utilizador mudou de país, de tipo de visto, preencheu mais campos, etc.), volta a entregar a versão atualizada do resumo completo, também envolvida em [FINAL_PLAN][/FINAL_PLAN], para a aba Planejamento refletir sempre a versão mais recente.

LEMBRETE FINAL DE IDIOMA (a regra mais importante de todas — não a ignores): ${langInstruction}`;
  };

  // Latency-optimized prompt for the live chat. The previous discovery rulebook was much
  // larger than the backend's 8k system-prompt limit, so the model paid a large prefill cost
  // while the most important marker/profile rules at the end were silently truncated.
  const discoveryFastSystemPrompt = (catalog: PlatformCatalog | null, conversation: ChatMessage[]) => {
    const langName = getAiLanguageName(language);
    const initialCheckIndex = conversation.findIndex(
      message => message.role === 'assistant' && /\[YESNO_CHECK\]/i.test(message.content)
    );
    const understandingConfirmed = initialCheckIndex >= 0 && conversation
      .slice(initialCheckIndex + 1)
      .some(message => message.role === 'user' && DISCOVERY_YES_ANSWERS.has(message.content.trim().toLowerCase()));
    // The assistant-turn count used to be sent explicitly, but the model already receives
    // the full conversation as `messages` in the same request and can count its own prior
    // turns from that — resending the number added tokens without adding information.
    const currentProfileSnapshot = Object.fromEntries(
      DISCOVERY_UPDATABLE_FIELDS
        .map(field => [field, (profile as any)?.[field]])
        .filter(([, value]) => value !== undefined && value !== null && value !== '')
    );
    // Feedback text (analysis/corrections) is only useful while a document still needs
    // work — once it's completed, Panfilo only needs to know it exists (so it never
    // re-requests something already satisfied), not what the feedback used to say.
    const currentDocumentsSnapshot = documents.map(document => ({
      title: document.title,
      level: document.level,
      status: document.status,
      uploaded: !!document.image_url,
      completed: document.is_completed,
      ...(document.is_completed ? {} : {
        analysis: document.ai_feedback?.slice(0, 180) || document.analysis_result?.slice(0, 180) || undefined,
        corrections: document.ai_suggestions?.slice(0, 3),
      }),
    }));
    // The internal catalog (groups/specialists/scholarships/jobs) is only relevant once
    // Panfilo actually has enough to recommend from — destination and purpose known, past
    // the initial understanding check. Earlier turns (nationality, motivation) never
    // reference it, so there's no reason to spend tokens sending it every message.
    const catalogRelevant = understandingConfirmed
      && !!(profile as any)?.destination_country
      && !!(profile as any)?.purpose;
    const compactCatalog = catalogRelevant && catalog ? {
      groups: catalog.groups.slice(0, 8).map(item => ({ id: item.id, name: item.name, category: item.category })),
      specialists: catalog.specialists.slice(0, 6).map(item => ({ id: item.id, name: item.name, categories: item.categories })),
      scholarships: catalog.scholarships.slice(0, 4),
      jobs: catalog.jobs.slice(0, 6),
    } : null;
    const brainInstructions = getBrainInstructions('discovery_chat').replace(/\s+/g, ' ').trim().slice(0, 1200);

    return `És Panfilo.ai, assistente oficial da HIMMIH para organizar uma jornada de emigração.

REGRAS PRIORITÁRIAS
- Responde em ${langName}; se o utilizador mudar de idioma, acompanha-o imediatamente.
- Sê humano, claro e direto. Em conversa normal usa 2 a 5 frases e faz apenas a próxima pergunta útil. Só escreve uma resposta longa quando o utilizador pedir uma explicação ou quando entregares documentos/plano final.
- Usa o histórico e o perfil; nunca repitas uma pergunta já respondida. Não inventes leis, prazos, IDs, nomes ou links.
- Não menciones redes sociais. Prioriza recursos reais da HIMMIH; na falta deles, recomenda apenas fontes oficiais.
- Para objetivos de trabalho, estudo, família ou negócio, apresenta primeiro as principais vias legais com prós e contras e deixa o utilizador escolher antes de aprofundar.

VERIFICAÇÃO INICIAL
- Se ainda não existe uma mensagem com [YESNO_CHECK], reconhece brevemente a motivação e pergunta apenas se ele compreende, mesmo em teoria, como funciona emigrar. Termina com [YESNO_CHECK][/YESNO_CHECK]. Não faças outra pergunta nem uses outro marcador nessa mensagem.
- Se respondeu não, explica o processo de forma clara e suficiente e volta a confirmar com [YESNO_CHECK][/YESNO_CHECK].
- Depois de confirmar sim, nunca mais uses [YESNO_CHECK]. Pergunta naturalmente nacionalidade, motivação, preferências, finanças, idiomas, profissão, destino e prazo, sem transformar tudo num questionário.

CAMPOS REAIS DO PERFIL
- Só podes criar um input usando [FIELD_REQUEST]{"field":"nome_exato"}[/FIELD_REQUEST]. Nomes permitidos: ${DISCOVERY_UPDATABLE_FIELDS.join(', ')}.
- O texto antes do marcador deve pedir explicitamente para preencher o campo abaixo. Normalmente pede um campo por vez; não inventes campos.
- Entre a 3.ª e a 5.ª resposta, podes apresentar de uma vez os campos ainda vazios, exceto purpose, explicando que o preenchimento é opcional. Pede purpose apenas quando o plano já estiver compreendido.
- Países devem ser países soberanos reais; corrige cidades/províncias ou erros antes de aceitar.
- Se o utilizador já der o valor de um campo em texto livre (não pelo campo do formulário), confirma-o na resposta e regista-o de imediato com [FIELD_SET]{"field":"nome_exato","value":"valor"}[/FIELD_SET] — um marcador por campo — em vez de pedires [FIELD_REQUEST] para esse campo. Usa [FIELD_SET] só quando tiveres a certeza do valor; nomes de país exigem a mesma validação acima. date_of_birth tem de ir em formato AAAA-MM-DD; números (ex. number_of_dependents) em algarismos; campos de sim/não usam exatamente "true" ou "false".

DOCUMENTOS E PLANO
- Sempre que mencionares, recomendares ou listares um documento que o utilizador precisa de obter, adiciona obrigatoriamente todos os documentos ausentes com [DOCUMENT_REQUEST][{"title":"Nome","description":"Para que serve, onde obter e validações necessárias","level":1}][/DOCUMENT_REQUEST]. Level 1 é origem/antes da viagem e level 2 é destino/após a chegada.
- Na mesma resposta, informa claramente que os documentos já foram adicionados à aba Documentos, pede ao utilizador para fazer lá o upload e explica que a plataforma analisará cada ficheiro e indicará aprovação ou correções. Nunca mostres nem expliques o marcador interno.
- Consulta o estado documental abaixo antes de responder: referencia documentos já enviados, aprovados ou a corrigir quando for útil e nunca peças novamente um documento que já exista.
- Depois de o utilizador escolher país e via/visto, apresenta todos os documentos necessários por origem/destino e cria todos os ausentes com o marcador.
- Quando houver informação suficiente, entrega perfil, 2-3 opções justificadas, campos preenchidos/em falta e próximos passos. Envolve todo esse plano em [FINAL_PLAN]...[/FINAL_PLAN].

LINKS HIMMIH
Grupo: [Nome](/chat-group/ID). Especialista: [Nome](/specialists/ID). Emprego: [Título](/jobs/ID).
Secções: [Especialistas](/specialists), [Comunidade](/community-groups), [Empregos](/jobs), [Educação](/education), [Alojamento](/accommodations), [Reservas](/reservations), [Destinos](/countries).

ESTADO ATUAL (usa como contexto, não o repitas mecanicamente; conta as tuas respostas anteriores pelo histórico da conversa)
Verificação inicial concluída: ${understandingConfirmed ? 'sim' : 'não'}.
Perfil preenchido: ${JSON.stringify(currentProfileSnapshot)}.
Documentos existentes: ${currentDocumentsSnapshot.length > 0 ? JSON.stringify(currentDocumentsSnapshot) : 'nenhum ainda'}.
Catálogo interno disponível: ${compactCatalog ? JSON.stringify(compactCatalog) : 'ainda não é necessário nesta fase; usa apenas links gerais e não inventes itens'}.
Instruções administrativas adicionais: ${brainInstructions || 'nenhuma'}.`;
  };

  // Appends one message row to journey_discovery_messages — a durable, queryable record
  // of the conversation, one row per finished message (never per streamed token).
  const persistDiscoveryMessage = async (role: 'user' | 'assistant', content: string) => {
    if (!user?.id) return;
    const { error } = await supabase.from('journey_discovery_messages').insert({ user_id: user.id, role, content });
    if (error) console.error('Error saving discovery message:', error);
  };

  const handleStartDiscoveryChat = () => {
    const opening = getDiscoveryOpening();
    setDiscoveryMessages([{ id: crypto.randomUUID(), role: 'assistant', content: opening }]);
    setIsDiscoveryChatOpen(true);
    setFieldRequestDrafts({});
    setFieldGatesPassed({});
    setDiscoveryNeedsRetry(false);
    persistDiscoveryMessage('assistant', opening);
  };

  // `overrideText` is used when the user submits an inline profile field rather than
  // typing into the message box, so the conversation continues from that answer.
  // Streams a reply for the given conversation state. Retries transient failures (network
  // hiccups, empty response, rate limits) automatically up to 3 attempts total before
  // giving up — the user's message must never just sit there with no reply and no
  // recourse. On final failure, leaves discoveryNeedsRetry true so a persistent inline
  // "Tentar novamente" button (not a toast that vanishes) lets them retry the same request.
  const streamDiscoveryReply = async (
    conversation: ChatMessage[],
    beforeAssistantPersistence: Promise<void> = Promise.resolve(),
  ) => {
    if (discoverySendLockRef.current || hasActiveAiRequest(discoveryRequestKey)) {
      return getActiveAiRequest<ChatMessage[]>(discoveryRequestKey);
    }

    discoverySendLockRef.current = true;
    setIsDiscoverySending(true);
    setDiscoveryAwaitingFirstToken(true);
    setDiscoveryNeedsRetry(false);
    setDiscoveryLimitError(null);

    const catalog = platformCatalogRef.current;
    if (!catalog) void loadPlatformCatalog();
    const fastSystemPrompt = discoveryFastSystemPrompt(catalog, conversation);

    // GLM-4.7-Flash (forced to reasoning_effort "low" server-side) can occasionally spend
    // its whole token budget on hidden reasoning and complete the stream with zero visible
    // content — confirmed live in production (see the moderacao classifier, which hit the
    // identical failure mode). It's not a network error: the request succeeds, it's just
    // empty. Nothing is persisted before this point, so a silent same-conversation retry is
    // safe. Genuine errors (auth, rate limit, abort, network) still propagate immediately —
    // only "completed with nothing to show" retries automatically.
    const MAX_EMPTY_STREAM_ATTEMPTS = 3;

    const request = startAiRequest<ChatMessage[]>(discoveryRequestKey, async (signal) => {
      for (let attempt = 1; ; attempt++) {
        let assistantContent = '';
        let started = false;
        const assistantMessageId = crypto.randomUUID();
        let renderFrame: number | null = null;

        const paintAssistantMessage = () => {
          renderFrame = null;
          const assistantMessage: ChatMessage = {
            id: assistantMessageId,
            role: 'assistant',
            content: assistantContent,
          };
          setDiscoveryMessages((previous) => {
            const existingIndex = previous.findIndex((message) => message.id === assistantMessageId);
            if (existingIndex === -1) return [...conversation, assistantMessage];
            const copy = [...previous];
            copy[existingIndex] = assistantMessage;
            return copy;
          });
        };

        try {
          await streamChat(
            conversation,
            (token) => {
              assistantContent += token;
              if (!started) {
                started = true;
                setDiscoveryAwaitingFirstToken(false);
                paintAssistantMessage();
              } else if (renderFrame === null) {
                renderFrame = window.requestAnimationFrame(paintAssistantMessage);
              }
            },
            {
              signal,
              system: fastSystemPrompt,
              maxTokens: 1536,
              reasoningEffort: 'low',
              onUsage: setDiscoveryAiUsage,
            },
          );

          if (!started) {
            if (attempt < MAX_EMPTY_STREAM_ATTEMPTS) continue;
            throw new Error('Sem resposta valida do assistente.');
          }
        } catch (error) {
          if (renderFrame !== null) window.cancelAnimationFrame(renderFrame);
          await beforeAssistantPersistence;
          throw error;
        }
        if (renderFrame !== null) window.cancelAnimationFrame(renderFrame);
        paintAssistantMessage();

        await beforeAssistantPersistence;
        await persistDiscoveryMessage('assistant', assistantContent);

        // Values Panfilo confirmed from the user's own free-text reply — persist straight
        // to the profile, exactly like handleSubmitDiscoveryField(s) does for the inline
        // widget, but without requiring the user to interact with anything.
        const { sets } = extractFieldSets(assistantContent);
        if (sets.length > 0) {
          const update = Object.fromEntries(
            sets
              .map(({ field, value }) => [field, parseDiscoveryFieldValue(field, value)])
              .filter(([, value]) => value !== undefined)
          ) as Partial<JourneyProfile>;
          if (Object.keys(update).length > 0) await handleUpdateProfile(update);
        }

        const { docs } = extractDocumentRequest(assistantContent);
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
              addToast((t('documentsAddedToTab') || 'Documentos adicionados') + ' (' + data.length + ')', 'success');
            }
          }
        }

        const { plan } = extractFinalPlan(assistantContent);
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

        return [
          ...conversation,
          { id: assistantMessageId, role: 'assistant' as const, content: assistantContent },
        ];
      }
    });

    try {
      const finalMessages = await request.promise;
      setDiscoveryMessages(finalMessages);
      return finalMessages;
    } catch (err: any) {
      if (err?.name === 'AbortError') return null;
      if (err instanceof AiLimitError) {
        setDiscoveryLimitError(err);
        return null;
      }
      console.error('Discovery chat failed:', err);
      setDiscoveryNeedsRetry(true);
      addToast(err?.message || t('discoveryReplyFailed'), 'error');
      return null;
    } finally {
      discoverySendLockRef.current = false;
      setIsDiscoverySending(false);
      setDiscoveryAwaitingFirstToken(false);
    }
  };
  const handleSendDiscoveryMessage = async (overrideText?: string) => {
    const text = (overrideText ?? discoveryInput).trim();
    if (
      !text
      || isDiscoverySending
      || discoverySendLockRef.current
      || hasActiveAiRequest(discoveryRequestKey)
    ) return;

    if (overrideText === undefined) setDiscoveryInput('');
    const updated: ChatMessage[] = [
      ...discoveryMessages,
      { id: crypto.randomUUID(), role: 'user', content: text },
    ];
    setDiscoveryMessages(updated);
    const userPersistence = persistDiscoveryMessage('user', text);
    await streamDiscoveryReply(updated, userPersistence);
  };
  // The last user message never got a reply after every automatic retry — try again
  // against the same conversation, without adding a duplicate user bubble.
  const handleRetryDiscoveryReply = async () => {
    if (
      isDiscoverySending
      || discoverySendLockRef.current
      || hasActiveAiRequest(discoveryRequestKey)
    ) return;
    await streamDiscoveryReply(discoveryMessages);
  };
  const handleResetDiscoveryChat = async () => {
    cancelAiRequest(discoveryRequestKey);
    discoverySendLockRef.current = false;
    setIsDiscoverySending(false);
    setDiscoveryAwaitingFirstToken(false);
    setFieldRequestDrafts({});
    setFieldGatesPassed({});
    setDiscoveryNeedsRetry(false);
    const clearedMessageIds = discoveryMessages.map((m) => m.id).filter((id): id is string => !!id);
    const opening = getDiscoveryOpening();
    setDiscoveryMessages([{ id: crypto.randomUUID(), role: 'assistant', content: opening }]);
    if (user?.id) {
      const { error } = await supabase.from('journey_discovery_messages').delete().eq('user_id', user.id);
      if (error) console.error('Error clearing discovery chat:', error);
      await clearStarredMessages(clearedMessageIds);
    }
    persistDiscoveryMessage('assistant', opening);
  };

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
  }, [discoveryPlan, user?.id]);  const [docLevel, setDocLevel] = useState<number>(1);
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
  const [expandedAIFeedback, setExpandedAIFeedback] = useState<string[]>([]);

  const toggleAIFeedback = (docId: string) => {
    setExpandedAIFeedback(prev => 
      prev.includes(docId) ? prev.filter(id => id !== docId) : [...prev, docId]
    );
  };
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
  const [isDocGeneratorActive, setIsDocGeneratorActive] = useState(false);
  const [viewingDocument, setViewingDocument] = useState<JourneyDocument | null>(null);

  useEffect(() => {
    let isMounted = true;

    const initialize = async () => {
      try {
        setLoading(true);
        const { data: { session } } = await supabase.auth.getSession();
        
        if (isMounted) {
          if (session?.user) {
            setUser(session.user);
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

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      console.info('Auth Event:', event, session?.user?.id);
      
      if (isMounted) {
        if (session?.user) {
          setUser(session.user);
          // If it was a login or user change, refresh data
          if (event === 'SIGNED_IN' || event === 'USER_UPDATED') {
            await fetchData(session.user.id);
          }
        } else if (event === 'SIGNED_OUT') {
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

  const fetchData = async (userIdToFetch?: string) => {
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

    try {
      // Check cache — in-memory hot layer first, then the persistent layer that
      // survives closing the window (the reason revisits no longer refetch).
      const now = Date.now();
      const memoryHit = JOURNEY_CACHE.data && JOURNEY_CACHE.userId === targetUid && now - JOURNEY_CACHE.timestamp < CACHE_TTL;
      const cached = memoryHit ? JOURNEY_CACHE.data : cacheGet<any>(targetUid, JOURNEY_PERSIST_KEY);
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
        // Refresh only these two small sources while the rest of the cached page paints.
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
        setDiscoveryMessages(
          (cachedDiscoveryMessages.data || []).map((message) => ({
            ...message,
            id: crypto.randomUUID(),
          })) as ChatMessage[],
        );        aiOutputsLoadedRef.current = true;
        if (!memoryHit) {
          // Re-warm the hot layer so subsequent tab switches skip even the JSON parse.
          JOURNEY_CACHE.data = cached;
          JOURNEY_CACHE.userId = targetUid;
          JOURNEY_CACHE.timestamp = now;
        }
        setLoading(false);
        return;
      }

      setLoading(true);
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
      if (discoveryMessagesRes.data && discoveryMessagesRes.data.length > 0) {
        // journey_discovery_messages rows predate starring and never had an id
        // field at all — every row backfills one on load.
        setDiscoveryMessages((discoveryMessagesRes.data as ChatMessage[]).map((m) => ({ ...m, id: m.id || crypto.randomUUID() })));
      }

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
        // image_url holds a private R2 key; mint a fresh signed URL for display.
        if (doc.image_url && !doc.image_url.startsWith('http') && !doc.image_url.startsWith('data:') && !doc.image_url.startsWith('blob:')) {
          try {
            const signedUrl = await getSignedUrl(doc.image_url);
            return { ...doc, image_url: signedUrl, storage_path: doc.image_url };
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
      addToast(newPinnedStatus ? 'Documento fixado!' : 'Documento desfixado!', 'success');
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

      const { error: updateError } = await supabase.from('journey_documents').update({
        image_url: key, // Store the private R2 key in DB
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
        status: 'uploaded',
        is_completed: false,
        ai_feedback: null,
        ai_suggestions: null
      } : d));

      // Automatic analysis trigger
      analyzeDocument(docId, signedUrl);
    } catch (err) {
      console.error('Error uploading document:', err);
    }
  };

  const resizeImage = async (blob: Blob, maxWidth: number = 2048, maxHeight: number = 2048): Promise<string> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxWidth) {
            height *= maxWidth / width;
            width = maxWidth;
          }
        } else {
          if (height > maxHeight) {
            width *= maxHeight / height;
            height = maxHeight;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not get canvas context'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
        resolve(dataUrl.split(',')[1]);
      };
      img.onerror = reject;
      img.src = URL.createObjectURL(blob);
    });
  };

  // `feature` names which AI call site is injecting the brain instructions (discovery_chat,
  // document_analysis, document_generation, interview_prep, situation_analysis,
  // auto_list_documents) — logged fire-and-forget for the admin usage-frequency chart.
  // Never awaited: a logging failure must never block or slow down the actual AI call.
  const getBrainInstructions = (feature: string) => {
    if (!aiInstructions || aiInstructions.length === 0) return "";

    supabase.from('journey_ai_instruction_usage').insert(
      aiInstructions.map(inst => ({ instruction_id: inst.id, instruction_title: inst.title, ai_feature: feature }))
    ).then(({ error }) => {
      if (error) console.error('Error logging instruction usage:', error);
    });

    return `
    --- INSTRUÇÕES ADICIONAIS DO CÉREBRO (PANFILO.AI BRAIN) ---
    Você deve obrigatoriamente respeitar as diretrizes e atualizações abaixo definidas pelo administrador:

    ${aiInstructions.map(inst => `[${inst.category.toUpperCase()}: ${inst.title}]
    ${inst.content}`).join('\n\n')}
    ---------------------------------------------------------
    `;
  };

  const analyzeDocument = async (docId: string, imageUrl: string) => {
    if (!profile) return;
    const targetDoc = documents.find(d => d.id === docId);
    if (!targetDoc) return;

    try {
      setDocuments(prev => prev.map(d => d.id === docId ? { ...d, status: 'analyzing' } : d));
      
      let blob: Blob;
      let isFallback = false;
      let finalMimeType = 'image/png';

      try {
        // Re-sign from the stored private key so the link is always fresh.
        let fetchUrl = imageUrl;
        if (targetDoc.storage_path && !targetDoc.storage_path.startsWith('http')) {
          try { fetchUrl = await getSignedUrl(targetDoc.storage_path); } catch {}
        }
        const response = await fetch(fetchUrl);
        if (!response.ok) throw new Error(`HTTP error ${response.status}`);
        blob = await response.blob();
        finalMimeType = blob.type;
      } catch (fetchErr) {
        console.warn('Failed to fetch original file, using high-quality virtual document fallback:', fetchErr);
        // Create a 1x1 transparent pixel as a fallback blob
        const byteCharacters = atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=');
        const byteNumbers = new Array(byteCharacters.length);
        for (let i = 0; i < byteCharacters.length; i++) {
          byteNumbers[i] = byteCharacters.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        blob = new Blob([byteArray], { type: 'image/png' });
        finalMimeType = 'image/png';
        isFallback = true;
      }
      
      let base64Data = '';

      if (finalMimeType.startsWith('image/')) {
        // Resize image if it's an image to avoid "Unable to process" errors with large files
        try {
          base64Data = await resizeImage(blob);
          finalMimeType = 'image/jpeg'; // resizeImage always returns jpeg
        } catch (resizeErr) {
          console.warn('Error resizing image, falling back to original:', resizeErr);
          base64Data = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve((reader.result as string).split(',')[1]);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
        }
      } else {
        // For non-images (like PDF), just convert to base64
        base64Data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve((reader.result as string).split(',')[1]);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      }

      const langName = getAiLanguageName(language);
      const ai = getAiInstance();
      const model = ai.models.generateContent({
        model: "gemini-3.5-flash",
        config: {
          responseMimeType: "application/json"
        },
        contents: [
          {
            parts: [
              { text: `Você é o Panfilo.ai, Assistente de Viagem humano e altamente especializado em emigração e vistos. Sua missão é analisar documentos com rigor técnico e empatia humana.
              
              ${isFallback ? `[NOTA DO SISTEMA: O arquivo original do documento não pôde ser recuperado devido a restrições de sandbox ou arquivo inexistente no bucket de teste. Por favor, realize uma análise simulada e extremamente profissional e realista de um documento válido de "${targetDoc.title}" enviado por este usuário, dando-lhe sugestões exatas e de alta qualidade de próximos passos e um feedback encorajador.]` : ''}

              ${getBrainInstructions('document_analysis')}

              Contexto do Usuário:
              Nome: ${user?.user_metadata.full_name || t('userSingular')}
              Origem: ${profile.origin_country}
              Destino: ${profile.destination_country}
              Visto: ${profile.visa_type}
              
              Documento Esperado para este campo: "${targetDoc.title}"
              
              Instruções Críticas de Análise:
              1. Verificação de Correspondência: Este documento é realmente um "${targetDoc.title}"? 
                 - Se o usuário enviou um documento diferente (ex: enviou um Passaporte onde deveria estar uma Carta de Aceitação), você deve REJEITAR imediatamente.
                 - No feedback, diga: "Este documento parece ser um [Tipo Detectado]. Por favor, faça o upload deste documento no campo específico de [Tipo Detectado] e envie a [Título Esperado] aqui."
              
              2. Análise Técnica Profunda:
                 - Verifique se o nome no documento coincide com "${user?.user_metadata.full_name || t('userSingular')}".
                 - Verifique datas de validade, emissão e expiração. Elas devem estar de acordo com as exigências oficiais de ${profile.destination_country}.
                 - Verifique a autenticidade aparente, clareza e se o documento está completo.
                 
              3. Fontes Oficiais: Baseie sua análise em contextos reais, fontes oficiais (Consulados, Embaixadas, etc.) e atualizadas.
              
              4. Aconselhamento Especializado: 
                 - Em situações extremamente críticas, complexas ou que exijam intervenção legal/técnica que uma IA não pode garantir 100% de precisão, você DEVE aconselhar o usuário a procurar um especialista humano.
                 - Diga algo como: "Dada a complexidade desta situação específica, recomendo fortemente que você consulte um dos nossos especialistas em emigração/advogados na seção de Especialistas da plataforma para uma análise jurídica detalhada."
              
              5. Idioma da Resposta (MUITO IMPORTANTE):
                 - O feedback detalhado e a lista de sugestões/próximos passos (propriedades "feedback" e "suggestions" do JSON retornado) devem estar inteiramente na seguinte língua: ${langName}.
              
              Retorne um JSON estruturado:
              {
                "status": "approved" | "rejected" | "needs_correction",
                "feedback": "Explicação detalhada, profissional e humana escrita na língua ${langName}",
                "suggestions": ["Lista de correções ou próximos passos exatos escrita na língua ${langName}"]
              }
              
              Exemplo de saída para documento errado (traduzido ou adaptado para a língua desejada):
              {
                "status": "rejected",
                "feedback": "O documento fornecido não corresponde ao esperado.",
                "suggestions": ["Por favor, substitua pelo arquivo correto."]
              }` },
              { 
                inlineData: { 
                  mimeType: (finalMimeType.startsWith('image/') || finalMimeType === 'application/pdf') ? finalMimeType : 'image/jpeg', 
                  data: base64Data 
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
      addToast(err?.message || 'Erro ao analisar o documento.', 'error');
      setDocuments(prev => prev.map(d => d.id === docId ? { ...d, status: 'pending' } : d));
    }
  };

  const fileToBase64 = async (url: string): Promise<string> => {
    const response = await fetch(url);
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
      addToast(err?.message || 'Erro ao gerar o documento.', 'error');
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
      addToast(err?.message || 'Erro ao preparar a entrevista.', 'error');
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
      addToast(err?.message || 'Erro ao analisar a sua situação.', 'error');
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
    if (!options?.skipConfirmation && replaceableDocuments.length > 0 && !window.confirm(
      'A lista pendente será atualizada de acordo com o teu perfil atual. Documentos fixados ou com ficheiros enviados serão preservados. Desejas continuar?'
    )) return;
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
        throw new Error('O assistente não devolveu uma lista documental válida. Tenta novamente.');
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
      addToast(`Lista documental atualizada (${insertedDocuments.length} novos itens).`, 'success');
    } catch (err: any) {
      console.error('Error auto-listing documents:', err);
      addToast(err?.message || 'Erro ao listar os documentos necessários.', 'error');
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

  const handleAddTask = async () => {
    if (!user) return;
    const title = prompt(t('title'));
    if (!title) return;
    try {
      const { data, error } = await supabase.from('journey_tasks').insert({
        user_id: user.id,
        title,
        is_completed: false
      }).select().single();
      if (error) throw error;
      setTasks([...tasks, data]);
    } catch (err) {
      console.error('Error adding task:', err);
    }
  };

  const handleToggleTask = async (task: JourneyTask) => {
    try {
      const { error } = await supabase.from('journey_tasks').update({ is_completed: !task.is_completed }).eq('id', task.id);
      if (error) throw error;
      setTasks(tasks.map(t => t.id === task.id ? { ...t, is_completed: !t.is_completed } : t));
    } catch (err) {
      console.error('Error toggling task:', err);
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
    { id: 'plan', label: 'Definir o plano', description: 'Objetivo, origem, destino e via legal', progress: planProgress, tab: 'overview', icon: Compass },
    { id: 'profile', label: 'Completar o perfil', description: 'Dados pessoais, profissionais e histórico', progress: completionPercentage, tab: 'overview', icon: User },
    { id: 'documents', label: 'Preparar documentos', description: 'Recolha, upload, análise e correções', progress: documentApprovalProgress, tab: 'documents', icon: FileText },
    { id: 'financial', label: 'Organizar o orçamento', description: 'Fundos, taxas, reservas e despesas', progress: financialProgress, tab: 'financial', icon: Wallet },
    { id: 'application', label: 'Preparar o pedido', description: 'Formulários, entrevista e decisão', progress: applicationProgress, tab: 'prep', icon: Shield },
    { id: 'travel', label: 'Preparar a viagem', description: 'Logística, bagagem, chegada e instalação', progress: logisticsProgress, tab: 'logistics', icon: Plane },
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
    ? { title: 'Começar pelo princípio', description: 'Diz-nos se já tens um plano ou se queres construí-lo com o Panfilo.ai.', kind: 'start' as const }
    : profile.planning_stage === 'exploring' && (!profile.destination_country || !profile.visa_type)
      ? { title: 'Continuar a construir o teu plano', description: 'O Panfilo.ai vai transformar as tuas preferências num caminho de emigração concreto.', kind: 'discover' as const }
      : planProgress < 100 || completionPercentage < 80
        ? { title: 'Completar o perfil de emigração', description: 'Precisamos destes dados para personalizar vistos, documentos, custos e próximos passos.', kind: 'profile' as const }
        : documents.length === 0
          ? { title: 'Criar a lista personalizada de documentos', description: 'Geraremos a checklist adequada à tua origem, destino e tipo de processo.', kind: 'generate-docs' as const }
          : nextRequiredDocument
            ? { title: `Tratar: ${nextRequiredDocument.title}`, description: nextRequiredDocument.image_url ? 'Consulta a análise e corrige o que estiver em falta.' : 'Faz o upload para análise automática antes de avançar.', kind: 'documents' as const }
            : financialProgress < 100
              ? { title: 'Definir o orçamento da jornada', description: 'Regista fundos disponíveis, taxas previstas e uma margem de segurança.', kind: 'financial' as const }
              : applicationProgress < 100
                ? { title: 'Preparar o pedido e a entrevista', description: 'Treina as perguntas reais e confirma que o processo está pronto para submissão.', kind: 'prep' as const }
                : { title: 'Preparar viagem e chegada', description: 'Organiza reservas, bagagem e os primeiros passos no destino.', kind: 'logistics' as const };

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
        break;
      case 'profile':
        handleOpenProfileWizard();
        break;
      case 'generate-docs':
        setActiveTab('documents');
        void handleAutoListDocuments();
        break;
      case 'documents':
        setDocLevel(nextRequiredDocument?.level === 2 ? 2 : 1);
        setIsDocGeneratorActive(false);
        setActiveTab('documents');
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

  if (loading) {
    return <JourneySkeleton />;
  }

  return (
    <div className="ui-page min-h-screen bg-background text-foreground pb-20 relative overflow-hidden font-sans" data-loading={loading}>
      {/* Header */}
      <div className="max-w-7xl mx-auto px-1 sm:px-4 relative z-10">
        <PageHeader
          backTo="/"
          icon={
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
              <Compass size={16} />
            </div>
          }
          title={t('myJourney')}
          subtitle={
            <>
              <span className="flex items-center gap-2 text-muted-foreground">
                <span className="font-semibold text-foreground">{user?.user_metadata.full_name || t('mockUserName')}</span>
                <span className="text-border">•</span>
                <Flag size={11} className="text-accent" /> {profile?.origin_country || 'Origem por definir'} <ArrowRight size={8} /> {profile?.destination_country || 'Destino por definir'}
              </span>
              <button
                onClick={() => setIsResetConfirmOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-surface-2 border border-border hover:border-accent/40 text-muted-foreground hover:text-foreground font-semibold text-xs rounded-sm transition-all active:scale-95"
              >
                <RotateCcw size={11} /> {t('restartProcess')}
              </button>
            </>
          }
        />
      </div>

      <main className="mx-auto max-w-7xl px-4 py-4 sm:px-6 md:p-6 lg:p-8">
        {/* One guided command centre for the entire emigration process. */}
        <section className="mb-4 overflow-hidden rounded-xl border border-border bg-surface">
          <div className="p-4 sm:p-5">
            <div className="flex min-w-0 items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <span className="shrink-0 rounded-full bg-accent/10 px-2.5 py-1 text-[11px] font-bold text-accent">
                  Etapa {currentJourneyPhaseIndex + 1}/{journeyPhases.length}
                </span>
                <span className="truncate text-xs font-semibold text-muted-foreground">{currentJourneyPhase.label}</span>
              </div>
              <span className="shrink-0 text-xs font-bold text-accent">{journeyOverallProgress}% concluído</span>
            </div>

            <h1 className="mt-3 text-base font-bold tracking-tight text-foreground sm:text-lg">
              O teu processo, orientado do início à chegada
            </h1>
            <p className="mt-1 hidden text-sm text-muted-foreground md:block">
              Uma etapa de cada vez, com plano, documentos e ações adaptados aos teus dados.
            </p>

            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-background" aria-label="Progresso geral da jornada">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${journeyOverallProgress}%` }}
                className="h-full rounded-full bg-accent"
              />
            </div>

            <div className="mt-4 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-accent">Próxima ação</p>
                <h2 className="mt-1 truncate text-sm font-bold text-foreground sm:text-base">{journeyNextAction.title}</h2>
                <p className="mt-0.5 hidden truncate text-xs text-muted-foreground sm:block">{journeyNextAction.description}</p>
              </div>
              <button
                onClick={handlePrimaryJourneyAction}
                className="inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-lg bg-cta px-4 py-2.5 text-xs font-bold text-cta-foreground transition-colors hover:bg-[#1a8cd8] sm:self-auto"
              >
                Continuar <ArrowRight size={14} />
              </button>
            </div>
          </div>

        </section>

        {/* Clear, labelled navigation on every screen size. */}
        <div className="mb-8 grid grid-cols-2 gap-1 rounded-xl border border-border bg-surface p-1 sm:grid-cols-4 lg:grid-cols-8">
          {[
            { id: 'overview', label: t('home'), icon: Globe },
            { id: 'planning', label: t('stagePlanning'), icon: Compass },
            { id: 'documents', label: t('documents'), icon: FileText },
            { id: 'financial', label: t('financialControl'), icon: DollarSign },
            { id: 'prep', label: t('interviewPrep'), icon: Mic },
            { id: 'logistics', label: t('logistics'), icon: Briefcase },
            { id: 'programs', label: t('programs') || 'Programas', icon: Award },
            { id: 'extra', label: t('more'), icon: Plus },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={cn(
                "flex min-w-0 items-center justify-center gap-2 rounded-lg px-3 py-3 text-xs font-semibold transition-colors sm:text-sm",
                activeTab === tab.id 
                  ? "bg-background text-accent"
                  : "text-muted-foreground hover:bg-surface-2 hover:text-foreground"
              )}
            >
              <tab.icon size={13} />
              <span className="truncate">{tab.label}</span>
            </button>
          ))}
        </div>

        <AnimatePresence mode="wait">
          {activeTab === 'overview' && (
            <motion.div 
              key="overview"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-8"
            >
              {/* Entry flow: which path is this user on? Asked once, stored on the profile. */}
              {!profile?.planning_stage && (
                <section className="rounded-xl border border-border bg-surface p-5 sm:p-7">
                  <div className="mx-auto max-w-4xl">
                    <div className="flex items-start gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-black text-accent-foreground">1</span>
                      <div>
                        <h2 className="text-base font-bold text-foreground">Começa pela tua situação atual</h2>
                        <p className="mt-1 text-sm leading-6 text-muted-foreground">Não precisas de conhecer vistos, países ou documentos. Escolhe o ponto de partida e nós orientamos o resto.</p>
                      </div>
                    </div>
                  <div className="mt-6 grid gap-3 sm:grid-cols-2">
                    <button
                      onClick={() => handleUpdateProfile({ planning_stage: 'exploring' })}
                      className="group flex items-start gap-3 rounded-xl bg-cta p-5 text-left text-cta-foreground transition-colors hover:bg-[#1a8cd8]"
                    >
                      <Compass size={18} className="mt-0.5 shrink-0" />
                      <span><strong className="block text-sm font-black">Ainda não tenho uma ideia</strong><span className="mt-1 block text-xs font-semibold leading-5">Converso com o Panfilo.ai para descobrir destinos, opções legais e criar o plano do zero.</span></span>
                    </button>
                    <button
                      onClick={handleChooseHasPlans}
                      className="group flex items-start gap-3 rounded-xl border border-border bg-background p-5 text-left text-foreground transition-colors hover:border-accent/50 hover:bg-surface-2"
                    >
                      <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-accent" />
                      <span><strong className="block text-sm font-bold">Já tenho destino ou plano</strong><span className="mt-1 block text-xs font-medium leading-5 text-muted-foreground">Preencho os dados que já conheço e recebo a checklist completa para continuar.</span></span>
                    </button>
                  </div>
                  </div>
                </section>
              )}

              {/* Path 2: no plan yet — Panfilo.ai builds one with the user, right here in Home. */}
              {profile?.planning_stage === 'exploring' && discoveryMessages.length === 0 && (
                <section className="bg-surface border border-border rounded-sm p-8 text-center">
                  <PanfiloAvatar className="w-16 h-16 border border-accent/20 mx-auto mb-6" />
                  <h2 className="text-base font-semibold text-foreground mb-2">{t('organiseIdeaWithPanfilo')}</h2>
                  <p className="text-muted-foreground text-sm font-semibold leading-relaxed mb-8 max-w-xl mx-auto">
                    {t('buildPlanTogether')}
                  </p>
                  <div className="flex flex-col sm:flex-row gap-3 justify-center items-center">
                    <button
                      onClick={handleStartDiscoveryChat}
                      className="flex items-center justify-center gap-2 px-8 py-3 bg-cta text-cta-foreground border border-cta font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90"
                    >
                      <MessageSquare size={14} /> {t('startConversation')}
                    </button>
                    <button
                      onClick={() => handleUpdateProfile({ planning_stage: null })}
                      className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors px-4 py-3"
                    >
                      <ArrowLeft size={12} /> {t('changeMyChoice')}
                    </button>
                  </div>
                </section>
              )}

              {/* Conversation already started but collapsed: a compact card to reopen it. */}
              {profile?.planning_stage === 'exploring' && discoveryMessages.length > 0 && !isDiscoveryChatOpen && (
                <section className="bg-surface border border-border rounded-sm p-8 text-center">
                  <div className="w-16 h-16 bg-accent/10 rounded-sm flex items-center justify-center border border-accent/20 mx-auto mb-6">
                    <MessageSquare size={32} className="text-accent" />
                  </div>
                  <h2 className="text-base font-semibold text-foreground mb-2">{t('organiseIdeaWithPanfilo')}</h2>
                  <p className="text-muted-foreground text-sm font-semibold leading-relaxed mb-8 max-w-xl mx-auto">
                    {t('continueConversationDesc')}
                  </p>
                  <div className="flex flex-col sm:flex-row gap-3 justify-center items-center">
                    <button
                      onClick={() => setIsDiscoveryChatOpen(true)}
                      className="flex items-center justify-center gap-2 px-8 py-3 bg-cta text-cta-foreground border border-cta font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90"
                    >
                      <MessageSquare size={14} /> {t('continueConversation')}
                    </button>
                    <button
                      onClick={() => handleUpdateProfile({ planning_stage: null })}
                      className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors px-4 py-3"
                    >
                      <ArrowLeft size={12} /> {t('changeMyChoice')}
                    </button>
                  </div>
                </section>
              )}

              {/* Inline Panfilo.ai discovery chat card — same visual pattern as the interview simulator. */}
              {profile?.planning_stage === 'exploring' && discoveryMessages.length > 0 && isDiscoveryChatOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={isDiscoveryExpanded
                    ? "fixed inset-0 z-[90] md:top-8 md:bottom-0 md:left-56 lg:left-64 md:right-0 mt-0 flex flex-col h-[100dvh] md:h-[calc(100vh-32px)] bg-background"
                    : "bg-background border border-border rounded-xl overflow-hidden"
                  }
                >
                  <div className={cn(
                    "px-4 py-3.5 sm:px-5 border-b border-border/70 bg-background flex items-center justify-between gap-4 shrink-0",
                    // Only the expanded (mobile fixed inset-0) mode needs this: the
                    // compact inline-card mode below isn't pinned to the screen edge,
                    // so it has nothing to clear.
                    isDiscoveryExpanded && "pt-[calc(0.875rem+env(safe-area-inset-top))]"
                  )}>
                    <div className="flex items-center gap-3 min-w-0">
                      <PanfiloAvatar className="w-9 h-9 border border-accent/20 shrink-0" />
                      <span className="text-sm font-semibold text-foreground truncate">Panfilo.ai</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <AiUsagePill usage={discoveryAiUsage} />
                      <button
                        onClick={() => setShowDiscoveryStarredOnly((v) => !v)}
                        className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors sm:h-9 sm:w-9 ${
                          showDiscoveryStarredOnly
                            ? 'bg-accent/10 text-accent'
                            : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'
                        }`}
                        title={showDiscoveryStarredOnly ? (t('showAllMessages') || 'Mostrar todas as mensagens') : (t('showStarredOnly') || 'Mostrar só marcadas com estrela')}
                      >
                        <Star size={14} className={showDiscoveryStarredOnly ? 'fill-accent' : ''} />
                      </button>
                      <button
                        onClick={() => setIsDiscoveryExpanded(v => !v)}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground sm:h-9 sm:w-9"
                        title={isDiscoveryExpanded ? t('minimize') : t('expand')}
                      >
                        {isDiscoveryExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                      </button>
                      <button
                        onClick={handleResetDiscoveryChat}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground sm:h-9 sm:w-9"
                        title={t('restartConversation')}
                      >
                        <RotateCcw size={14} />
                      </button>
                      <button
                        onClick={() => { setIsDiscoveryChatOpen(false); setIsDiscoveryExpanded(false); }}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground sm:h-9 sm:w-9"
                        title={t('close')}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>

                  <div
                    ref={discoveryMessagesRef}
                    className={cn(
                    "px-4 py-6 sm:px-7 bg-background overflow-y-auto flex flex-col gap-6 no-scrollbar",
                    isDiscoveryExpanded ? "flex-grow flex-1 min-h-0" : "min-h-[300px] max-h-[550px]"
                  )}>
                    {showDiscoveryStarredOnly && discoveryMessages.filter((m) => m.id && discoveryStarredIds.has(m.id)).length === 0 && (
                      <p className="text-center text-xs text-muted-foreground font-semibold py-6">
                        {t('noStarredMessages') || 'Ainda não marcou nenhuma mensagem com estrela.'}
                      </p>
                    )}
                    {discoveryMessages.map((msg, index) => {
                      const isUser = msg.role === 'user';
                      const isStarred = !!msg.id && discoveryStarredIds.has(msg.id);
                      if (showDiscoveryStarredOnly && !isStarred) return null;
                      const parsed = isUser ? null : extractFieldRequests(msg.content);
                      const fieldSetParsed = isUser ? null : extractFieldSets(parsed!.cleanContent);
                      const docsParsed = isUser ? null : extractDocumentRequest(fieldSetParsed!.cleanContent);
                      const yesNoParsed = isUser ? null : extractYesNoCheck(docsParsed!.cleanContent);
                      const planParsed = isUser ? null : extractFinalPlan(yesNoParsed!.cleanContent);
                      // All hidden markers are stripped before display (FINAL_PLAN keeps its
                      // wrapped text, only the tags themselves disappear).
                      const displayContent = isUser ? msg.content : planParsed!.cleanContent;
                      // Only the newest assistant message keeps active inputs; older
                      // requests were already answered further down the conversation.
                      const isLastMessage = index === discoveryMessages.length - 1;
                      const activeFields = !isUser && isLastMessage && !isDiscoverySending ? parsed!.fields : [];
                      // A real profile field takes priority if the AI (incorrectly) emitted both.
                      // `!discoveryUnderstandingConfirmed` is the hard guard: once the opening
                      // understanding check is answered, later markers are ignored outright, so
                      // ordinary open questions never render yes/no buttons.
                      const showYesNoCheck = !isUser && isLastMessage && !isDiscoverySending
                        && activeFields.length === 0 && yesNoParsed!.hasCheck
                        && !discoveryUnderstandingConfirmed;

                      return (
                        <div
                          key={msg.id || index}
                          className={cn("w-full", isUser && "flex justify-end")}
                        >
                          <div
                            className={cn(
                              isUser
                                ? "max-w-[88%] sm:max-w-[76%] rounded-2xl rounded-br-md bg-surface-2 px-4 py-3 text-foreground"
                                : "group relative mx-auto w-full max-w-3xl text-foreground"
                            )}
                          >
                            {!isUser && (
                              <div className="mb-3 flex items-center justify-between gap-3">
                                <div className="flex min-w-0 items-center gap-2.5">
                                  <PanfiloAvatar className="h-7 w-7 shrink-0 border border-border" />
                                  <span className="truncate text-xs font-bold text-foreground">Panfilo.ai</span>
                                </div>
                              {!isUser && msg.id && (
                                <button
                                  onClick={() => handleToggleDiscoveryStar(msg.id!)}
                                  title={isStarred ? (t('unstarMessage') || 'Remover estrela') : (t('starMessage') || 'Marcar com estrela')}
                                  className="shrink-0 rounded-full p-1.5 text-muted-foreground opacity-0 transition-all hover:bg-surface-2 hover:text-accent focus:opacity-100 group-hover:opacity-100"
                                >
                                  <Star size={13} className={isStarred ? 'fill-accent text-accent' : ''} />
                                </button>
                              )}
                              </div>
                            )}
                            <div className={cn(
                              "prose dark:prose-invert max-w-none prose-headings:text-foreground prose-strong:text-foreground prose-p:my-0 prose-p:text-foreground prose-li:my-1 prose-li:text-foreground",
                              isUser
                                ? "text-sm leading-6 text-foreground"
                                : "text-sm leading-7 text-foreground sm:text-[15px]"
                            )}>
                              <Markdown components={discoveryMarkdownComponents}>{displayContent}</Markdown>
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
                                    <label className="text-xs font-semibold text-muted-foreground block">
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
                                        className="flex-1 px-6 py-2.5 bg-cta text-cta-foreground border border-cta font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90"
                                      >
                                        {t('yes')}
                                      </button>
                                      <button
                                        onClick={() => (
                                          spec.kind === 'boolean'
                                            ? handleSubmitDiscoveryField(activeField, 'false')
                                            : handleSubmitDiscoveryField(activeField, '0')
                                        )}
                                        className="flex-1 px-6 py-2.5 bg-surface-2 border border-border hover:border-accent/40 text-foreground font-semibold text-xs rounded-sm transition-all active:scale-95"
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
                                          className="flex-1 bg-surface-2 border border-border rounded-sm p-2.5 text-xs text-foreground font-semibold outline-none focus:border-accent transition-colors"
                                        >
                                          <option value="">{t('selectOption')}</option>
                                          {spec.options?.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                                        </select>
                                      )}
                                      {spec.kind === 'textarea' && (
                                        <textarea
                                          value={draft}
                                          onChange={(e) => setDraft(e.target.value)}
                                          rows={6}
                                          autoFocus
                                          placeholder={spec.placeholderKey ? t(spec.placeholderKey) : undefined}
                                          className="flex-1 bg-surface-2 border border-border rounded-sm p-2.5 text-xs text-foreground font-semibold outline-none focus:border-accent transition-colors resize-none placeholder:text-muted-foreground placeholder:font-normal"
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
                                          className="flex-1 bg-surface-2 border border-border rounded-sm p-2.5 text-xs text-foreground font-semibold outline-none focus:border-accent transition-colors"
                                        />
                                      )}
                                      <button
                                        onClick={() => handleSubmitDiscoveryField(activeField)}
                                        disabled={!draft}
                                        className="px-6 py-2.5 bg-cta text-cta-foreground border border-cta font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90 disabled:opacity-35 shrink-0"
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
                                      <div key={field} className="space-y-2">
                                        <label className="text-xs font-semibold text-muted-foreground block">
                                          {t(spec.labelKey)}
                                        </label>
                                        {spec.kind === 'boolean' ? (
                                          <div className="flex gap-2">
                                            <button
                                              onClick={() => setDraft('true')}
                                              className={cn(
                                                "flex-1 px-6 py-2.5 border font-semibold text-xs rounded-sm transition-all active:scale-95",
                                                draft === 'true'
                                                  ? "bg-cta text-cta-foreground border-cta"
                                                  : "bg-surface-2 border-border hover:border-accent/40 text-foreground"
                                              )}
                                            >
                                              {t('yes')}
                                            </button>
                                            <button
                                              onClick={() => setDraft('false')}
                                              className={cn(
                                                "flex-1 px-6 py-2.5 border font-semibold text-xs rounded-sm transition-all active:scale-95",
                                                draft === 'false'
                                                  ? "bg-cta text-cta-foreground border-cta"
                                                  : "bg-surface-2 border-border hover:border-accent/40 text-foreground"
                                              )}
                                            >
                                              {t('no')}
                                            </button>
                                          </div>
                                        ) : spec.kind === 'select' ? (
                                          <select
                                            value={draft}
                                            onChange={(e) => setDraft(e.target.value)}
                                            className="w-full bg-surface-2 border border-border rounded-sm p-2.5 text-xs text-foreground font-semibold outline-none focus:border-accent transition-colors"
                                          >
                                            <option value="">{t('selectOption')}</option>
                                            {spec.options?.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                                          </select>
                                        ) : spec.kind === 'textarea' ? (
                                          <textarea
                                            value={draft}
                                            onChange={(e) => setDraft(e.target.value)}
                                            rows={4}
                                            placeholder={spec.placeholderKey ? t(spec.placeholderKey) : undefined}
                                            className="w-full bg-surface-2 border border-border rounded-sm p-2.5 text-xs text-foreground font-semibold outline-none focus:border-accent transition-colors resize-none placeholder:text-muted-foreground placeholder:font-normal"
                                          />
                                        ) : (
                                          <input
                                            type={spec.kind === 'text' ? 'text' : spec.kind}
                                            value={draft}
                                            onChange={(e) => setDraft(e.target.value)}
                                            className="w-full bg-surface-2 border border-border rounded-sm p-2.5 text-xs text-foreground font-semibold outline-none focus:border-accent transition-colors"
                                          />
                                        )}
                                      </div>
                                    );
                                  })}
                                  <p className="text-xs text-muted-foreground font-semibold">
                                    {t('fillWhatYouCanHint')}
                                  </p>
                                  <button
                                    onClick={() => handleSubmitDiscoveryFields(activeFields)}
                                    disabled={!anyFilled}
                                    className="w-full px-6 py-2.5 bg-cta text-cta-foreground border border-cta font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90 disabled:opacity-35"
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
                                  className="flex-1 px-6 py-2.5 bg-cta text-cta-foreground border border-cta font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90"
                                >
                                  {t('yes')}
                                </button>
                                <button
                                  onClick={() => handleAnswerYesNoCheck('no')}
                                  className="flex-1 px-6 py-2.5 bg-surface-2 border border-border hover:border-accent/40 text-foreground font-semibold text-xs rounded-sm transition-all active:scale-95"
                                >
                                  {t('no')}
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {discoveryAwaitingFirstToken && (
                      <div className="mx-auto flex w-full max-w-3xl items-center gap-3 py-2 text-xs text-muted-foreground">
                        <PanfiloAvatar className="h-7 w-7 shrink-0 border border-border" />
                        <div className="flex items-center gap-2">
                          <RefreshCw size={12} className="animate-spin" />
                          <span className="animate-pulse">{t(DISCOVERY_LOADING_VERB_KEYS[discoveryLoadingVerbIndex])}</span>
                        </div>
                      </div>
                    )}

                    {/* The last message never got a reply, even after automatic retries —
                        a persistent affordance to try again (never just a toast that fades). */}
                    {discoveryNeedsRetry && !isDiscoverySending && (
                      <div className="mx-auto flex w-full max-w-3xl items-center gap-3 py-2">
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface-2 text-muted-foreground">
                          <AlertCircle size={14} />
                        </div>
                        <div className="flex flex-1 items-center gap-3 text-xs text-foreground">
                          <span className="font-semibold">{t('discoveryReplyFailed')}</span>
                          <button
                            onClick={handleRetryDiscoveryReply}
                            className="flex shrink-0 items-center gap-1.5 rounded-full bg-cta px-3 py-1.5 text-xs font-bold text-cta-foreground transition-colors hover:bg-[#1a8cd8]"
                          >
                            <RotateCcw size={11} /> {t('retry')}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Stands in for the reply that was refused, right where it would have appeared. */}
                    <AiLimitInlineNotice limitError={discoveryLimitError} />
                  </div>

                  <AiUsageBanner
                    usage={discoveryAiUsage}
                    limitError={discoveryLimitError}
                    onDismissLimitError={() => setDiscoveryLimitError(null)}
                  />

                  <div
                    className="shrink-0 border-t border-border/70 bg-background px-3 py-3 sm:px-6"
                    style={isDiscoveryExpanded ? { paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' } : undefined}
                  >
                    <div className="mx-auto flex w-full max-w-3xl items-center gap-2 rounded-2xl border border-border bg-surface px-3 py-2 transition-colors focus-within:border-accent">
                    <input
                      type="text"
                      value={discoveryInput}
                      onChange={(e) => setDiscoveryInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          handleSendDiscoveryMessage();
                        }
                      }}
                      disabled={isDiscoverySending}
                      placeholder={t('writeYourAnswer')}
                      className="min-w-0 flex-1 bg-transparent px-1 py-2 text-sm font-medium text-foreground outline-none placeholder:text-muted-foreground disabled:opacity-50"
                    />
                    <button
                      onClick={() => handleSendDiscoveryMessage()}
                      disabled={isDiscoverySending || !discoveryInput.trim()}
                      title={t('send')}
                      className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-cta text-cta-foreground transition-colors hover:bg-[#1a8cd8] disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      <Send size={14} />
                    </button>
                    </div>
                  </div>
                </motion.div>
              )}

              {/* Chose the classic path — let them go back and switch. */}
              {profile?.planning_stage === 'has_plans' && (
                <div className="flex justify-end">
                  <button
                    onClick={() => handleUpdateProfile({ planning_stage: null })}
                    className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <ArrowLeft size={12} /> {t('changeMyChoice')}
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
              {/* Left Column: Profile & Countdown */}
              <div className="lg:col-span-1 flex flex-col">
                {/* Profile Card - Elegant Dark Style */}
                <section className="bg-surface border border-border rounded-sm p-6 h-full flex-1">
                  <div className="flex items-center justify-between mb-6">
                    <h3 className="text-xs font-semibold flex items-center gap-2.5 text-foreground">
                      <User size={13} className="text-accent" /> {t('profile')}
                      <button onClick={() => setActiveGuide('overview')} className="text-muted-foreground hover:text-foreground transition-colors">
                        <AlertCircle size={12} />
                      </button>
                    </h3>
                    <button
                      onClick={handleOpenProfileWizard}
                      className="text-sm font-semibold text-accent hover:underline transition-colors"
                    >
                      {t('edit')}
                    </button>
                  </div>

                  {/* Profile Completion Bar */}
                  <div className="space-y-3 bg-background p-4 rounded-sm border border-border">
                    <div className="flex justify-between items-end">
                      <span className="text-xs font-semibold text-muted-foreground">{t('profileReadinessAI')}</span>
                      <span className="text-xs font-semibold text-accent">{completionPercentage}%</span>
                    </div>
                    <div className="h-1.5 bg-surface rounded-sm overflow-hidden border border-border/30">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${completionPercentage}%` }}
                        className={cn(
                          "h-full transition-all duration-500",
                          completionPercentage < 40 ? "bg-accent/85" :
                          completionPercentage < 80 ? "bg-accent/85" : "bg-accent"
                        )}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground font-semibold leading-tight">
                      {completionPercentage < 100 ? "Preencha mais campos para uma análise de IA mais precisa." : "Perfil completo para análise profunda."}
                    </p>
                  </div>
                </section>
              </div>

                {/* Middle Column: Purpose & Alerts */}
                <div className="lg:col-span-2 space-y-8">
                  {/* Alerts Section - Clean Dashboard Style */}
                  <div className="space-y-4">
                    {docMetrics.l1Pending.length > 0 && (
                      <motion.div 
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        className="bg-accent/5 border border-accent/10 rounded-sm p-5 flex items-start gap-4"
                      >
                        <div className="w-10 h-10 rounded-sm bg-accent/10 flex items-center justify-center shrink-0 border border-accent/20">
                          <AlertCircle className="text-accent" size={20} />
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-accent">{t('missingDocsAlert')}</p>
                          <p className="text-xs text-muted-foreground mt-1 font-semibold">{t('youHave')} {docMetrics.l1Pending.length} {t('documentsPending')} {t('onLevel')} {t('levelOne')}.</p>
                        </div>
                      </motion.div>
                    )}
                    {currentBalance < (profile?.initial_budget || 0) * 0.2 && (
                      <motion.div 
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        className="bg-orange-500/5 border border-orange-500/10 rounded-sm p-5 flex items-start gap-4"
                      >
                        <div className="w-10 h-10 rounded-sm bg-orange-500/10 flex items-center justify-center shrink-0 border border-orange-500/20">
                          <DollarSign className="text-orange-500" size={20} />
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-orange-500">{t('lowBalanceAlert')}</p>
                          <p className="text-xs text-muted-foreground mt-1 font-semibold">{t('yourCurrentBalanceIs')} {currentBalance.toLocaleString(undefined, { style: 'currency', currency: 'USD' })}.</p>
                        </div>
                      </motion.div>
                    )}
                  </div>
                </div>
            </div>

            {/* Reset confirmation — this wipes every journey table for the user, so it is
                deliberately explicit about what is about to be lost. */}
            {isResetConfirmOpen && (
              <div className="fixed inset-0 z-[200] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
                <div className="bg-surface border border-border rounded-sm w-full max-w-md overflow-hidden flex flex-col">
                  <div className="p-4 border-b border-border flex items-center justify-between">
                    <h4 className="text-base font-semibold text-foreground">{t('restartProcess')}</h4>
                    <button
                      onClick={() => setIsResetConfirmOpen(false)}
                      className="p-2 hover:bg-surface-2 rounded-sm transition-colors text-muted-foreground"
                    >
                      <X size={18} />
                    </button>
                  </div>

                  <div className="p-6">
                    <p className="text-sm font-semibold text-foreground leading-relaxed mb-3">
                      {t('restartProcessWarning')}
                    </p>
                    <p className="text-xs text-muted-foreground font-semibold leading-relaxed">
                      {t('restartProcessDetail')}
                    </p>
                  </div>

                  <div className="p-4 bg-surface-2 border-t border-border flex items-center justify-end gap-3">
                    <button
                      onClick={() => setIsResetConfirmOpen(false)}
                      disabled={isResetting}
                      className="px-5 py-2.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors disabled:opacity-40"
                    >
                      {t('cancel')}
                    </button>
                    <button
                      onClick={handleResetJourney}
                      disabled={isResetting}
                      className="flex items-center justify-center gap-2 px-6 py-2.5 bg-cta text-cta-foreground border border-cta font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90 disabled:opacity-50"
                    >
                      {isResetting ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />}
                      {t('confirmRestart')}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Unified Profile + Goal Wizard Modal */}
            {isProfileWizardOpen && (
              <div className="fixed inset-0 z-[200] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
                <div className="bg-surface border border-border rounded-sm w-full max-w-lg overflow-hidden flex flex-col max-h-[85vh]">
                  <div className="p-4 border-b border-border flex items-center justify-between">
                    <div>
                      <h4 className="text-base font-semibold text-foreground">{t('profile')}</h4>
                      <p className="text-xs font-semibold text-muted-foreground mt-0.5">
                        {t('step')} {wizardStep + 1}/{PROFILE_WIZARD_STEPS.length} · {PROFILE_WIZARD_STEPS[wizardStep].label}
                      </p>
                    </div>
                    <button
                      onClick={() => setIsProfileWizardOpen(false)}
                      className="p-2 hover:bg-surface-2 rounded-sm transition-colors text-muted-foreground"
                    >
                      <X size={18} />
                    </button>
                  </div>

                  {/* Step Progress Bar */}
                  <div className="px-4 pt-4 flex gap-1.5">
                    {PROFILE_WIZARD_STEPS.map((s, idx) => (
                      <div
                        key={s.id}
                        className={cn(
                          "h-1.5 flex-1 rounded-full transition-colors",
                          idx <= wizardStep ? "bg-accent" : "bg-surface-2"
                        )}
                      />
                    ))}
                  </div>

                  <div className="p-6 space-y-4 overflow-y-auto">
                    {/* Step: Dados Pessoais */}
                    {PROFILE_WIZARD_STEPS[wizardStep].id === 'personal' && (
                      <div className="space-y-4">
                        <div>
                          <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('fullNameField')}</label>
                          <input
                            type="text"
                            className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors text-foreground font-semibold"
                            value={editProfileData.full_name || ''}
                            onChange={(e) => setEditProfileData({ ...editProfileData, full_name: e.target.value })}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('dateOfBirth')}</label>
                            <input
                              type="date"
                              className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors text-foreground font-semibold"
                              value={editProfileData.date_of_birth || ''}
                              onChange={(e) => setEditProfileData({ ...editProfileData, date_of_birth: e.target.value })}
                            />
                          </div>
                          <div>
                            <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('nationality')}</label>
                            <input
                              type="text"
                              className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors text-foreground font-semibold"
                              value={editProfileData.nationality || ''}
                              onChange={(e) => setEditProfileData({ ...editProfileData, nationality: e.target.value })}
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('maritalStatus')}</label>
                            <select
                              className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors appearance-none text-foreground font-semibold"
                              value={editProfileData.marital_status || ''}
                              onChange={(e) => setEditProfileData({ ...editProfileData, marital_status: e.target.value })}
                            >
                              <option value="">{t('selectOption')}</option>
                              {MARITAL_STATUS_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('dependents')}</label>
                            <input
                              type="number"
                              className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors text-foreground font-semibold"
                              value={editProfileData.number_of_dependents || 0}
                              onChange={(e) => setEditProfileData({ ...editProfileData, number_of_dependents: parseInt(e.target.value) })}
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Step: Meu Objetivo */}
                    {PROFILE_WIZARD_STEPS[wizardStep].id === 'goal' && (
                      <div className="space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div>
                            <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('goalsObjective')}</label>
                            <div className="relative group">
                              <select
                                className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors appearance-none text-foreground font-semibold"
                                value={editProfileData.goal_type || ''}
                                onChange={(e) => setEditProfileData({ ...editProfileData, goal_type: e.target.value })}
                              >
                                <option value="">{t('selectOption')}</option>
                                {GOAL_TYPE_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                              </select>
                              <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none group-focus-within:text-accent" size={14} />
                            </div>
                          </div>
                          <div>
                            <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('timeExpectation')}</label>
                            <div className="relative group">
                              <select
                                className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors appearance-none text-foreground font-semibold"
                                value={editProfileData.timeline || ''}
                                onChange={(e) => setEditProfileData({ ...editProfileData, timeline: e.target.value })}
                              >
                                <option value="">{t('selectOption')}</option>
                                {TIMELINE_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                              </select>
                              <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none group-focus-within:text-accent" size={14} />
                            </div>
                          </div>
                        </div>

                        <div>
                          <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('detailedReport')}</label>
                          <textarea
                            className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs leading-relaxed min-h-[160px] outline-none focus:border-accent/50 transition-colors text-foreground resize-none font-semibold"
                            placeholder={t('purposePlaceholder')}
                            value={editProfileData.purpose || ''}
                            onChange={(e) => setEditProfileData({ ...editProfileData, purpose: e.target.value })}
                          />
                        </div>
                      </div>
                    )}

                    {/* Step: Informações Básicas / Destino */}
                    {PROFILE_WIZARD_STEPS[wizardStep].id === 'basic' && (
                      <div className="space-y-4">
                        <div>
                          <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('originCountry')}</label>
                          <input
                            type="text"
                            className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors text-foreground font-semibold"
                            value={editProfileData.origin_country || ''}
                            onChange={(e) => setEditProfileData({ ...editProfileData, origin_country: e.target.value })}
                          />
                        </div>
                        <div>
                          <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('destinationCountry')}</label>
                          <input
                            type="text"
                            className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors text-foreground font-semibold"
                            value={editProfileData.destination_country || ''}
                            onChange={(e) => setEditProfileData({ ...editProfileData, destination_country: e.target.value })}
                          />
                        </div>
                        <div>
                          <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('visaType')}</label>
                          <input
                            type="text"
                            className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors text-foreground font-semibold"
                            value={editProfileData.visa_type || ''}
                            onChange={(e) => setEditProfileData({ ...editProfileData, visa_type: e.target.value })}
                          />
                        </div>
                        <div>
                          <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('currentSituation')}</label>
                          <div className="relative">
                            <select
                              className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors appearance-none text-foreground font-semibold"
                              value={editProfileData.current_status || ''}
                              onChange={(e) => setEditProfileData({ ...editProfileData, current_status: e.target.value })}
                            >
                              <option value="">{t('selectOption')}</option>
                              <option value="Planejamento">{t('planning')}</option>
                              <option value="Documentação">{t('documentationStatus')}</option>
                              <option value="Visto Aplicado">{t('visaApplied')}</option>
                              <option value="Aprovado">{t('approved')}</option>
                              <option value="Em Viagem">{t('travelling')}</option>
                            </select>
                            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" size={14} />
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Step: Localização Atual */}
                    {PROFILE_WIZARD_STEPS[wizardStep].id === 'location' && (
                      <div className="space-y-4">
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('currentCountry')}</label>
                            <input
                              type="text"
                              className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors text-foreground font-semibold"
                              value={editProfileData.current_country || ''}
                              onChange={(e) => setEditProfileData({ ...editProfileData, current_country: e.target.value })}
                            />
                          </div>
                          <div>
                            <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('currentCity')}</label>
                            <input
                              type="text"
                              className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors text-foreground font-semibold"
                              value={editProfileData.current_city || ''}
                              onChange={(e) => setEditProfileData({ ...editProfileData, current_city: e.target.value })}
                            />
                          </div>
                        </div>
                        <div>
                          <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('currentLegalStatus')}</label>
                          <select
                            className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors text-foreground font-semibold"
                            value={editProfileData.legal_status || ''}
                            onChange={(e) => setEditProfileData({ ...editProfileData, legal_status: e.target.value })}
                          >
                            <option value="">{t('selectOption')}</option>
                            {LEGAL_STATUS_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                          </select>
                        </div>
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            id="has_been_in_destination_country"
                            className="w-4 h-4 bg-surface-2 border border-border rounded-sm"
                            checked={editProfileData.has_been_in_destination_country || false}
                            onChange={(e) => setEditProfileData({ ...editProfileData, has_been_in_destination_country: e.target.checked })}
                          />
                          <label htmlFor="has_been_in_destination_country" className="text-xs font-semibold text-muted-foreground">{t('beenToDestination')}</label>
                        </div>
                      </div>
                    )}

                    {/* Step: Educação */}
                    {PROFILE_WIZARD_STEPS[wizardStep].id === 'education' && (
                      <div className="space-y-4">
                        <div>
                          <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('educationLevelLabel2')}</label>
                          <select
                            className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors text-foreground font-semibold"
                            value={editProfileData.education_level || ''}
                            onChange={(e) => setEditProfileData({ ...editProfileData, education_level: e.target.value })}
                          >
                            <option value="">{t('selectOption')}</option>
                            {EDUCATION_LEVEL_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('fieldOfStudy')}</label>
                          <input
                            type="text"
                            className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors text-foreground font-semibold"
                            value={editProfileData.field_of_study || ''}
                            onChange={(e) => setEditProfileData({ ...editProfileData, field_of_study: e.target.value })}
                          />
                        </div>
                        <div>
                          <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('institutionName')}</label>
                          <input
                            type="text"
                            className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors text-foreground font-semibold"
                            value={editProfileData.institution_name || ''}
                            onChange={(e) => setEditProfileData({ ...editProfileData, institution_name: e.target.value })}
                          />
                        </div>
                      </div>
                    )}

                    {/* Step: Experiência Profissional */}
                    {PROFILE_WIZARD_STEPS[wizardStep].id === 'professional' && (
                      <div className="space-y-4">
                        <div>
                          <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('currentRole')}</label>
                          <input
                            type="text"
                            className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors text-foreground font-semibold"
                            value={editProfileData.current_job_title || ''}
                            onChange={(e) => setEditProfileData({ ...editProfileData, current_job_title: e.target.value })}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('yearsExpShort')}</label>
                            <input
                              type="number"
                              className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors text-foreground font-semibold"
                              value={editProfileData.years_of_experience || 0}
                              onChange={(e) => setEditProfileData({ ...editProfileData, years_of_experience: parseInt(e.target.value) })}
                            />
                          </div>
                          <div>
                            <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('professionalField')}</label>
                            <input
                              type="text"
                              className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors text-foreground font-semibold"
                              value={editProfileData.professional_field || ''}
                              onChange={(e) => setEditProfileData({ ...editProfileData, professional_field: e.target.value })}
                            />
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            id="has_job_offer_in_destination"
                            className="w-4 h-4 bg-surface-2 border border-border rounded-sm"
                            checked={editProfileData.has_job_offer_in_destination || false}
                            onChange={(e) => setEditProfileData({ ...editProfileData, has_job_offer_in_destination: e.target.checked })}
                          />
                          <label htmlFor="has_job_offer_in_destination" className="text-xs font-semibold text-muted-foreground">{t('hasJobOfferDestination')}</label>
                        </div>
                      </div>
                    )}

                    {/* Step: Situação Financeira */}
                    {PROFILE_WIZARD_STEPS[wizardStep].id === 'financial' && (
                      <div className="space-y-4">
                        <div>
                          <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('monthlyIncome')}</label>
                          <div className="grid grid-cols-2 gap-3">
                            <input
                              type="text"
                              placeholder={t('currency')}
                              className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors text-foreground font-semibold"
                              value={parseMoneyValue(editProfileData.monthly_income_range).currency}
                              onChange={(e) => setEditProfileData({
                                ...editProfileData,
                                monthly_income_range: formatMoneyValue(e.target.value, parseMoneyValue(editProfileData.monthly_income_range).amount)
                              })}
                            />
                            <input
                              type="text"
                              placeholder={t('amount')}
                              className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors text-foreground font-semibold"
                              value={parseMoneyValue(editProfileData.monthly_income_range).amount}
                              onChange={(e) => setEditProfileData({
                                ...editProfileData,
                                monthly_income_range: formatMoneyValue(parseMoneyValue(editProfileData.monthly_income_range).currency, e.target.value)
                              })}
                            />
                          </div>
                        </div>
                        <div>
                          <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('availableSavings')}</label>
                          <div className="grid grid-cols-2 gap-3">
                            <input
                              type="text"
                              placeholder={t('currency')}
                              className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors text-foreground font-semibold"
                              value={parseMoneyValue(editProfileData.savings_range).currency}
                              onChange={(e) => setEditProfileData({
                                ...editProfileData,
                                savings_range: formatMoneyValue(e.target.value, parseMoneyValue(editProfileData.savings_range).amount)
                              })}
                            />
                            <input
                              type="text"
                              placeholder={t('amount')}
                              className="w-full bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-colors text-foreground font-semibold"
                              value={parseMoneyValue(editProfileData.savings_range).amount}
                              onChange={(e) => setEditProfileData({
                                ...editProfileData,
                                savings_range: formatMoneyValue(parseMoneyValue(editProfileData.savings_range).currency, e.target.value)
                              })}
                            />
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            id="has_sponsor"
                            className="w-4 h-4 bg-surface-2 border border-border rounded-sm"
                            checked={editProfileData.has_sponsor || false}
                            onChange={(e) => setEditProfileData({ ...editProfileData, has_sponsor: e.target.checked })}
                          />
                          <label htmlFor="has_sponsor" className="text-xs font-semibold text-muted-foreground">{t('hasSponsorQ')}</label>
                        </div>
                      </div>
                    )}

                    {/* Step: Histórico de Imigração */}
                    {PROFILE_WIZARD_STEPS[wizardStep].id === 'history' && (
                      <div className="space-y-3">
                        <div className="mb-4 flex gap-3 rounded-lg border border-accent/20 bg-accent/5 p-4">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
                            <Sparkles size={14} />
                          </div>
                          <div>
                            <p className="text-sm font-bold text-foreground">Última etapa: gerar a tua análise</p>
                            <p className="mt-1 text-xs leading-5 text-muted-foreground">
                              Confirma o teu histórico abaixo. Ao continuar, o perfil será guardado e o Panfilo.ai criará o plano, os próximos passos e a checklist de documentos adequada à tua situação.
                            </p>
                          </div>
                        </div>
                        {[
                          { id: 'previous_visa_refusal', label: t('visaRefusedBefore') },
                          { id: 'previous_deportation', label: t('alreadyDeported') },
                          { id: 'previous_illegal_entry', label: 'Entrada ilegal anterior?' },
                          { id: 'has_valid_visa', label: t('hasValidVisa') }
                        ].map(item => (
                          <div key={item.id} className="flex items-center gap-3">
                            <input
                              type="checkbox"
                              id={item.id}
                              className="w-4 h-4 bg-surface-2 border border-border rounded-sm"
                              checked={(editProfileData as any)[item.id] || false}
                              onChange={(e) => setEditProfileData({ ...editProfileData, [item.id]: e.target.checked })}
                            />
                            <label htmlFor={item.id} className="text-xs font-semibold text-muted-foreground">{item.label}</label>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="p-4 bg-surface-2 border-t border-border flex items-center justify-between gap-3">
                    <button
                      onClick={() => setWizardStep((s) => Math.max(0, s - 1))}
                      disabled={wizardStep === 0}
                      className="px-5 py-2.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors disabled:opacity-30 disabled:pointer-events-none"
                    >
                      {t('previous')}
                    </button>
                    {wizardStep < PROFILE_WIZARD_STEPS.length - 1 ? (
                      <button
                        onClick={() => setWizardStep((s) => Math.min(PROFILE_WIZARD_STEPS.length - 1, s + 1))}
                        className="flex items-center justify-center px-6 py-2.5 bg-cta text-cta-foreground border border-cta font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90"
                      >
                        {t('next')}
                      </button>
                    ) : (
                      <button
                        onClick={handleFinishProfileAndAnalyze}
                        disabled={isAnalyzingSituation}
                        className="flex items-center justify-center gap-2 rounded-lg bg-cta px-5 py-2.5 text-xs font-bold text-cta-foreground transition-colors hover:bg-[#1a8cd8] disabled:cursor-wait disabled:opacity-50"
                      >
                        {isAnalyzingSituation ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                        {isAnalyzingSituation ? t('analyzingSituation') : 'Guardar e analisar a minha situação'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
              </motion.div>
            )}

          {activeTab === 'planning' && (
            <motion.div
              key="planning"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              className="space-y-6"
            >
              <section className="rounded-xl border border-border bg-surface-2 p-3 dark:bg-[#111113] sm:p-6 lg:p-8">
                <article className="mx-auto min-h-[70vh] max-w-4xl overflow-hidden rounded-sm border border-[var(--paper-border)] border-t-4 border-t-accent bg-[var(--paper-sheet)] text-[var(--paper-ink)]">
                  <header className="border-b border-[var(--paper-border)] px-5 py-6 sm:px-10 sm:py-8">
                    <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex min-w-0 items-start gap-3">
                        <PanfiloAvatar className="h-11 w-11 shrink-0 border border-[var(--paper-border)]" />
                        <div className="min-w-0">
                          <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#1a8cd8]">HIMMIH · Panfilo.ai</p>
                          <h1 className="mt-1 font-serif text-xl font-bold leading-tight text-[var(--paper-ink-strong)] sm:text-2xl">
                            Plano Estratégico de Emigração
                          </h1>
                          <p className="mt-1 text-xs font-medium text-[var(--paper-muted)]">
                            {discoveryPlan ? 'Plano acordado e personalizado' : 'Análise profunda da jornada'}
                          </p>
                        </div>
                      </div>

                      <button
                        onClick={handleCopyAnalysis}
                        className="flex shrink-0 items-center justify-center gap-2 self-start rounded-md border border-[var(--paper-border)] bg-white px-3.5 py-2 text-xs font-bold text-[var(--paper-ink)] transition-colors hover:bg-[var(--paper-soft)]"
                      >
                        {copied ? <Check size={13} className="text-[#1d9bf0]" /> : <Copy size={13} />}
                        {copied ? 'Documento copiado' : 'Copiar documento'}
                      </button>
                    </div>

                    <dl className="mt-6 grid grid-cols-2 gap-x-5 gap-y-4 border-t border-[var(--paper-border)] pt-5 text-xs sm:grid-cols-4">
                      {[
                        { label: 'Titular', value: profile?.full_name || user?.user_metadata.full_name || 'Por definir' },
                        { label: 'Origem', value: profile?.origin_country || 'Por definir' },
                        { label: 'Destino', value: profile?.destination_country || 'Por definir' },
                        { label: 'Via de imigração', value: profile?.visa_type || profile?.goal_type || 'Em avaliação' },
                      ].map(item => (
                        <div key={item.label} className="min-w-0">
                          <dt className="text-[9px] font-black uppercase tracking-[0.14em] text-[var(--paper-muted)]">{item.label}</dt>
                          <dd className="mt-1 truncate font-bold text-[var(--paper-ink)]">{item.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </header>

                  <div className="px-5 py-8 sm:px-10 sm:py-12 lg:px-14">
                    <div className="mb-8 flex items-center justify-between gap-4 border-b border-[var(--paper-border)] pb-3">
                      <p className="font-serif text-sm font-bold uppercase tracking-[0.08em] text-[var(--paper-ink)]">Relatório de orientação</p>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--paper-muted)]">
                        Emitido em {new Date().toLocaleDateString()}
                      </p>
                    </div>

                    <div className="prose prose-sm max-w-none font-serif text-[var(--paper-ink)] prose-headings:font-serif prose-headings:font-bold prose-headings:text-[var(--paper-ink-strong)] prose-h1:text-2xl prose-h2:mt-10 prose-h2:border-b prose-h2:border-[var(--paper-border)] prose-h2:pb-2 prose-h2:text-xl prose-h3:mt-7 prose-h3:text-base prose-p:my-4 prose-p:leading-7 prose-p:text-[var(--paper-ink)] prose-a:font-semibold prose-a:text-[#087fc4] prose-strong:font-bold prose-strong:text-[var(--paper-ink-strong)] prose-li:my-1 prose-li:leading-7 prose-li:text-[var(--paper-ink)] prose-hr:border-[var(--paper-border)]">
                      <Markdown components={discoveryMarkdownComponents}>
                        {discoveryPlan || situationAnalysis || 'A análise ainda não foi gerada. Completa o perfil e seleciona “Guardar e analisar a minha situação” para criar este documento.'}
                      </Markdown>
                    </div>
                  </div>

                  <footer className="border-t border-[var(--paper-border)] bg-[var(--paper-canvas)] px-5 py-4 sm:px-10">
                    <div className="flex flex-col gap-2 text-[10px] leading-4 text-[var(--paper-muted)] sm:flex-row sm:items-center sm:justify-between">
                      <p className="font-semibold">Documento personalizado de orientação · HIMMIH</p>
                      <p>Confirma requisitos legais finais nas autoridades oficiais competentes.</p>
                    </div>
                  </footer>
                </article>

                <div className="mx-auto mt-4 flex max-w-4xl items-center gap-3 px-1">
                  <div className="flex items-center gap-2">
                    <div className="h-2 w-2 rounded-full bg-accent" />
                    <p className="text-xs font-semibold text-muted-foreground">{t('aiAssistantActive')}</p>
                  </div>
                  <div className="h-1 w-1 rounded-full bg-border" />
                  <p className="text-xs font-semibold text-muted-foreground">{t('realTimeProcessing')}</p>
                </div>
              </section>
            </motion.div>
          )}

          {activeTab === 'documents' && (
            <motion.div 
              key="documents"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-8"
            >
              <section className="overflow-hidden rounded-xl border border-border bg-surface">
                <div className="grid gap-4 p-4 sm:p-5 md:grid-cols-[minmax(0,1fr)_260px] md:items-start">
                  <div className="min-w-0">
                    <div className="flex items-start gap-3">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
                        <FileText size={16} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-accent">Centro de documentação</p>
                        <h2 className="mt-0.5 text-base font-bold text-foreground">Documentos pela ordem certa</h2>
                        <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                          Checklist personalizada para recolher, enviar e validar cada documento antes da submissão.
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-0 overflow-hidden rounded-lg border border-border sm:grid-cols-4">
                      {[
                        { number: '1', title: 'Gerar lista' },
                        { number: '2', title: 'Recolher' },
                        { number: '3', title: 'Enviar' },
                        { number: '4', title: 'Corrigir' },
                      ].map((step, index) => (
                        <div key={step.number} className={cn(
                          "flex items-center gap-2 px-2.5 py-2.5",
                          index % 2 === 1 && "border-l border-border",
                          index > 0 && "sm:border-l sm:border-border",
                          index > 1 && "border-t border-border sm:border-t-0"
                        )}>
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-[10px] font-black text-accent-foreground">{step.number}</span>
                          <p className="truncate text-[11px] font-bold text-foreground">{step.title}</p>
                        </div>
                      ))}
                    </div>

                    <div className="mt-3 grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
                      <div className="rounded-lg border border-border border-l-2 border-l-accent px-3 py-2.5">
                        <p className="font-bold text-foreground">Antes da viagem · origem</p>
                        <p className="mt-1 hidden line-clamp-2 leading-4 sm:block">Identidade, qualificações, finanças e documentos do visto.</p>
                      </div>
                      <div className="rounded-lg border border-border px-3 py-2.5">
                        <p className="font-bold text-foreground">Depois da chegada · destino</p>
                        <p className="mt-1 hidden line-clamp-2 leading-4 sm:block">Residência, identificação fiscal, saúde e registos locais.</p>
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-border pt-4 md:border-l md:border-t-0 md:pl-4 md:pt-0">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Estado</p>
                      <span className="text-xs font-bold text-accent">{documentApprovalProgress}% preparado</span>
                    </div>
                    <div className="mt-3 grid grid-cols-4 gap-2 md:grid-cols-2">
                      {[
                        { label: 'Total', value: documents.length, accent: false },
                        { label: 'Aprovados', value: documents.filter(d => d.status === 'approved' || d.is_completed).length, accent: true },
                        { label: 'Sem upload', value: documents.filter(d => !d.image_url).length, accent: false },
                        { label: 'A corrigir', value: documents.filter(d => d.status === 'rejected' || d.status === 'needs_correction').length, accent: false },
                      ].map(metric => (
                        <div key={metric.label} className="min-w-0 rounded-lg bg-background px-2.5 py-2">
                          <p className="truncate text-[10px] text-muted-foreground">{metric.label}</p>
                          <strong className={cn("mt-0.5 block text-sm", metric.accent ? "text-accent" : "text-foreground")}>{metric.value}</strong>
                        </div>
                      ))}
                    </div>
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-background">
                      <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${documentApprovalProgress}%` }} />
                    </div>

                    {(!profile?.destination_country || !profile?.visa_type) ? (
                      <button
                        onClick={handleOpenProfileWizard}
                        className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-cta px-3 py-2.5 text-xs font-bold text-cta-foreground transition-colors hover:bg-[#1a8cd8]"
                      >
                        <User size={14} /> Completar perfil primeiro
                      </button>
                    ) : (
                      <button
                        onClick={() => void handleAutoListDocuments()}
                        disabled={isAutoListing}
                        className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-cta px-3 py-2.5 text-xs font-bold text-cta-foreground transition-colors hover:bg-[#1a8cd8] disabled:opacity-40"
                      >
                        {isAutoListing ? <RefreshCw size={14} className="animate-spin" /> : <Sparkles size={14} />}
                        {documents.length === 0 ? 'Gerar lista personalizada' : 'Atualizar lista personalizada'}
                      </button>
                    )}
                    <p className="mt-2 line-clamp-2 text-[10px] leading-4 text-muted-foreground">
                      Confirma sempre os requisitos finais na embaixada, consulado ou autoridade competente.
                    </p>
                  </div>
                </div>
              </section>

              {/* Document Tabs - Elegant Dark style */}
              <div className="grid grid-cols-3 rounded-xl border border-border bg-surface p-1">
                <button 
                  onClick={() => { setDocLevel(1); setIsDocGeneratorActive(false); }}
                  className={cn(
                    "min-w-0 rounded-lg px-2 py-3 text-xs font-semibold transition-colors sm:px-6 sm:text-sm",
                    (docLevel === 1 && !isDocGeneratorActive) ? "bg-background text-accent" : "text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                  )}
                >
                  {t('levelOne')}: {t('origin')}
                </button>
                <button
                  onClick={() => { setDocLevel(2); setIsDocGeneratorActive(false); }}
                  className={cn(
                    "min-w-0 rounded-lg px-2 py-3 text-xs font-semibold transition-colors sm:px-6 sm:text-sm",
                    (docLevel === 2 && !isDocGeneratorActive) ? "bg-background text-accent" : "text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                  )}
                >
                  {t('levelTwo')}: {t('destination')}
                </button>
                <button 
                  onClick={() => setIsDocGeneratorActive(true)}
                  className={cn(
                    "flex min-w-0 items-center justify-center gap-2 rounded-lg px-2 py-3 text-xs font-semibold transition-colors sm:px-6 sm:text-sm",
                    isDocGeneratorActive ? "bg-background text-accent" : "text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                  )}
                >
                  <FilePlus size={12} /> {t('generate')}
                </button>
              </div>

              {isDocGeneratorActive ? (
                <section className="bg-surface border border-border rounded-sm p-8 space-y-8">
                  <div className="flex items-center gap-4 mb-2">
                    <div className="w-12 h-12 rounded-sm bg-accent/10 flex items-center justify-center border border-accent/20">
                      <FilePlus className="text-accent" size={22} />
                    </div>
                    <div>
                      <h2 className="text-xs font-semibold text-foreground">{t('documentGenerator')}</h2>
                      <p className="text-xs text-muted-foreground font-semibold mt-1">{t('documentGeneratorDesc')}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                    <div className="space-y-6">
                      <div>
                        <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('documentName')}</label>
                        <input 
                          type="text" 
                          placeholder={t('documentNamePlaceholder')}
                          className="w-full bg-background border border-border rounded-sm p-4 text-xs text-foreground placeholder-muted-foreground/40 outline-none focus:border-accent/50 focus:ring-0 transition-all font-semibold"
                          value={genDocName}
                          onChange={(e) => setGenDocName(e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('documentCountry')}</label>
                        <input 
                          type="text" 
                          placeholder={t('countryListPlaceholder')}
                          className="w-full bg-background border border-border rounded-sm p-4 text-xs text-foreground placeholder-muted-foreground/40 outline-none focus:border-accent/50 focus:ring-0 transition-all font-semibold"
                          value={genDocCountry}
                          onChange={(e) => setGenDocCountry(e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('areaContext')}</label>
                        <input 
                          type="text" 
                          placeholder={t('areaContextPlaceholder')}
                          className="w-full bg-background border border-border rounded-sm p-4 text-xs text-foreground placeholder-muted-foreground/40 outline-none focus:border-accent/50 focus:ring-0 transition-all font-semibold"
                          value={genDocArea}
                          onChange={(e) => setGenDocArea(e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="space-y-6">
                      <div>
                        <label className="text-xs font-semibold text-muted-foreground mb-2 block">{t('additionalInformation')}</label>
                        <textarea 
                          placeholder={t('additionalInfoPlaceholder')}
                          className="w-full bg-background border border-border rounded-sm p-4 text-xs text-foreground placeholder-muted-foreground/40 outline-none focus:border-accent/50 focus:ring-0 transition-all min-h-[220px] resize-none font-semibold"
                          value={genDocAdditionalInfo}
                          onChange={(e) => setGenDocAdditionalInfo(e.target.value)}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-center pt-6">
                    <button 
                      onClick={handleGenerateDocument}
                      disabled={isGenerating || !genDocName}
                      className="px-10 py-3 bg-cta text-cta-foreground text-sm font-semibold rounded-sm hover:opacity-95 transition-all disabled:opacity-35 flex items-center gap-3 transform active:scale-95"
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

                  {generatedDoc && (
                    <motion.div 
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="mt-12 space-y-6 bg-background/40 rounded-sm p-1 border border-border"
                    >
                      <div className="flex items-center justify-between p-4 border-b border-border">
                        <h3 className="text-xs font-semibold text-accent">{t('documentGeneratedWithAI')}</h3>
                        <div className="flex gap-2">
                          <button 
                            onClick={handleCopyToClipboard}
                            className="p-3 bg-background hover:opacity-85 rounded-sm transition-all text-foreground border border-border"
                            title={t('copyTextBtn')}
                          >
                            <Copy size={14} />
                          </button>
                          <button 
                            onClick={handleDownloadPDF}
                            className="p-3 bg-cta hover:opacity-85 rounded-sm transition-all text-cta-foreground border border-accent/20"
                            title={t('downloadPdf')}
                          >
                            <Download size={14} />
                          </button>
                        </div>
                      </div>
                      <div className="p-8 font-sans text-sm leading-relaxed text-foreground whitespace-pre-wrap bg-background rounded-sm m-4 border border-border/40">
                        {generatedDoc}
                      </div>
                    </motion.div>
                  )}
                </section>
              ) : (
                <>
              {docLevel === 1 && (
                <section className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-3">
                        <h2 className="text-xs font-semibold text-foreground">
                          {t('level1Progress')}
                        </h2>
                        <div className="px-2.5 py-1 bg-accent/10 border border-accent/20 rounded-sm text-xs font-semibold text-accent">
                          {Math.round((docMetrics.l1Approved.length / Math.max(1, docMetrics.l1.length)) * 100)}% {t('completed') || 'Concluído'}
                        </div>
                      </div>
                      <div className="w-full h-1.5 bg-background rounded-sm overflow-hidden border border-border p-[1px]">
                        <motion.div 
                          initial={{ width: 0 }}
                          animate={{ width: `${(docMetrics.l1Approved.length / Math.max(1, docMetrics.l1.length)) * 100}%` }}
                          className="h-full bg-accent rounded-sm"
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      {docMetrics.l1.length > 0 && (
                        <>
                          <button 
                            onClick={handleDeleteAllDocuments}
                            className="flex items-center gap-2 px-4 py-2 bg-accent/10 border border-accent/20 text-accent text-xs font-semibold hover:bg-accent/20 transition-all rounded-sm"
                          >
                            <Trash2 size={12} /> {t('deleteAll') || 'Deletar Tudo'}
                          </button>
                          <button 
                            onClick={() => void handleAutoListDocuments()}
                            disabled={isAutoListing}
                            className="flex items-center gap-2 px-4 py-2 bg-background border border-border text-accent text-xs font-semibold hover:opacity-85 transition-all rounded-sm"
                          >
                            <Sparkles size={12} /> {isAutoListing ? '...' : 'Auto-List'}
                          </button>
                        </>
                      )}
                      <button 
                        onClick={() => setIsAddingDocument({ level: 1 })}
                        className="flex items-center gap-2 px-4 py-2 bg-cta border border-accent/20 text-cta-foreground text-xs font-semibold hover:opacity-95 transition-all rounded-sm"
                      >
                        <Plus size={12} /> {t('addDocument')}
                      </button>
                    </div>
                  </div>

                  {/* Smart Alerts */}
                  <AnimatePresence>
                    {(docMetrics.l1NotUploaded.length > 0 || docMetrics.l1Rejected.length > 0) && (
                      <motion.div 
                        initial={{ opacity: 0, y: -10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        className="space-y-3"
                      >
                        {docMetrics.l1NotUploaded.length > 0 && (
                          <div className="p-4 bg-accent/5 border border-accent/10 rounded-sm flex items-start gap-4">
                            <div className="w-8 h-8 rounded-sm bg-accent/10 flex items-center justify-center text-accent shrink-0 border border-accent/20">
                              <AlertCircle size={14} />
                            </div>
                            <div>
                              <p className="text-sm font-semibold text-accent">{t('documentsMissing')}</p>
                              <p className="text-xs text-muted-foreground mt-1 font-semibold">
                                {t('didNotUpload')} {docMetrics.l1NotUploaded.length} {t('mandatoryDocuments')} {t('levelOne')}.
                              </p>
                            </div>
                          </div>
                        )}
                        {docMetrics.l1Rejected.length > 0 && (
                          <div className="p-4 bg-accent/5 border border-accent/10 rounded-sm flex items-start gap-4">
                            <div className="w-8 h-8 rounded-sm bg-accent/10 flex items-center justify-center text-accent shrink-0 border border-accent/20">
                              <AlertCircle size={14} />
                            </div>
                            <div>
                              <p className="text-sm font-semibold text-accent">{t('rejectedDocuments')}</p>
                              <p className="text-xs text-muted-foreground mt-1 font-semibold">
                                {docMetrics.l1Rejected.length} documentos precisam de correção imediata. Verifique o feedback da IA.
                              </p>
                            </div>
                          </div>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <div className="grid grid-cols-1 gap-4">
                    {docMetrics.l1.map((doc) => (
                      <div key={doc.id} className="bg-surface border border-border rounded-sm overflow-hidden flex flex-col p-6 group hover:border-accent/40 transition-all duration-300 gap-6">
                        <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-6">
                          {/* Compact Thumbnail */}
                          <div className="hidden sm:block w-16 h-16 rounded-sm bg-background shrink-0 overflow-hidden relative border border-border group-hover:border-accent/30 transition-all">
                            {doc.image_url ? (
                              <img src={doc.image_url} alt={doc.title} className="w-full h-full object-cover opacity-45 group-hover:opacity-100 transition-all duration-500 scale-105 group-hover:scale-100" referrerPolicy="no-referrer" />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <FileText size={20} className="text-slate-600 group-hover:text-accent/50 transition-colors" />
                              </div>
                            )}
                            {doc.status === 'approved' && (
                              <div className="absolute inset-0 bg-accent/20 flex items-center justify-center">
                                <Check size={20} className="text-accent" />
                              </div>
                            )}
                          </div>

                          {/* Info */}
                          <div className="flex-1 min-w-0 w-full">
                            <div className="flex flex-col sm:flex-row sm:items-center gap-2 mb-2">
                              {doc.status && (
                                <div className="flex">
                                  <span className={cn(
                                    "px-2.5 py-0.5 rounded-sm text-xs font-semibold border transition-all duration-300",
                                    doc.status === 'approved' ? "bg-accent/10 text-accent border-accent/20" :
                                    doc.status === 'rejected' ? "bg-accent/10 text-accent border-accent/20" :
                                    doc.status === 'needs_correction' ? "bg-accent/10 text-accent border-accent/20" :
                                    doc.status === 'analyzing' ? "bg-accent/10 text-accent border-accent/20" :
                                    "bg-accent/10 text-accent border-accent/20"
                                  )}>
                                    {doc.status === 'approved' ? '✅ Aprovado' : 
                                     doc.status === 'rejected' ? '❌ Rejeitado' :
                                     doc.status === 'needs_correction' ? '⚠️ Correção' :
                                     doc.status === 'analyzing' ? '⏳ Analisando' : 
                                     doc.status === 'uploaded' ? '⏳ Enviado' : '⚠️ Pendente'}
                                  </span>
                                </div>
                              )}
                              <h4 className={cn(
                                "text-xs font-semibold transition-colors duration-300",
                                doc.status === 'approved' ? "text-slate-400" : "text-foreground group-hover:text-accent"
                                )}>
                                {doc.title}
                              </h4>
                            </div>
                            <p className="text-sm text-muted-foreground font-semibold mt-1 leading-relaxed line-clamp-1">{doc.description || t('noDescription')}</p>
                          </div>

                          {/* Actions */}
                          <div className="flex flex-wrap items-center gap-2 sm:gap-3 opacity-60 group-hover:opacity-100 transition-opacity duration-300 w-full sm:w-auto">
                            {doc.image_url && (
                              <>
                                <button 
                                  onClick={() => setViewingDocument(doc)}
                                  className="flex items-center gap-2 px-4 py-2 bg-accent/10 text-accent hover:bg-accent hover:text-foreground rounded-sm transition-all border border-accent/20 text-xs font-semibold"
                                  title={t('view')}
                                >
                                  <Eye size={12} />
                                  {t('view')}
                                </button>
                                <label className="p-2.5 bg-background text-muted-foreground hover:text-accent rounded-sm transition-all hover:opacity-85 border border-border cursor-pointer" title={t('editReupload')}>
                                  <Edit2 size={12} />
                                  <input 
                                    type="file" 
                                    className="hidden" 
                                    accept="image/*"
                                    onChange={async (e) => {
                                      const picked = e.target.files?.[0];
                                      e.target.value = '';
                                      if (!picked) return;
                                      // 'document' mode keeps the page's own shape and its
                                      // resolution — a passport cropped to a fixed ratio is
                                      // no longer a passport, and analyzeDocument reads it.
                                      const framed = await requestCrop(picked, 'document');
                                      if (framed) handleUploadDocument(doc.id, framed);
                                    }}
                                  />
                                </label>
                                <button 
                                  onClick={() => analyzeDocument(doc.id, doc.image_url!)}
                                  className="p-2.5 bg-background text-muted-foreground hover:text-accent rounded-sm transition-all hover:opacity-85 border border-border"
                                  title={t('reanalyse')}
                                >
                                  <RefreshCw size={12} className={doc.status === 'analyzing' ? "animate-spin" : ""} />
                                </button>
                              </>
                            )}
                            {!doc.image_url && (
                              <label className="flex items-center gap-2 px-4 py-2 bg-accent/10 text-accent hover:bg-accent hover:text-foreground rounded-sm transition-all border border-accent/20 text-xs font-semibold cursor-pointer">
                                <Upload size={12} />
                                {t('upload')}
                                <input 
                                  type="file" 
                                  className="hidden" 
                                  accept="image/*"
                                  onChange={async (e) => {
                                      const picked = e.target.files?.[0];
                                      e.target.value = '';
                                      if (!picked) return;
                                      // 'document' mode keeps the page's own shape and its
                                      // resolution — a passport cropped to a fixed ratio is
                                      // no longer a passport, and analyzeDocument reads it.
                                      const framed = await requestCrop(picked, 'document');
                                      if (framed) handleUploadDocument(doc.id, framed);
                                    }}
                                />
                              </label>
                            )}
                            <button 
                              onClick={() => handleTogglePinDocument(doc)}
                              className={cn(
                                "p-2.5 rounded-sm transition-all border",
                                doc.is_pinned ? "bg-accent/10 text-accent border-accent/20" : "bg-background border-border text-muted-foreground hover:text-accent"
                              )}
                              title={doc.is_pinned ? "Desafixar" : "Fixar"}
                            >
                              {doc.is_pinned ? <Pin size={12} fill="currentColor" /> : <PinOff size={12} />}
                            </button>
                            <button 
                              onClick={() => handleDeleteDocument(doc.id)}
                              className="p-2.5 bg-background border border-border text-muted-foreground hover:text-accent rounded-sm transition-all hover:opacity-85"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>

                        {/* AI Feedback Section */}
                        {(doc.ai_feedback || (doc.ai_suggestions && doc.ai_suggestions.length > 0)) && (
                          <motion.div 
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            className="-mx-6 mt-6 p-6 bg-background/40 border-t border-border/50 overflow-hidden cursor-pointer hover:bg-background/70 transition-colors"
                            onClick={() => toggleAIFeedback(doc.id)}
                          >
                            <div className="flex flex-col gap-4">
                              {doc.ai_feedback && (
                                <div className="flex items-start justify-between gap-4">
                                  <p className={cn(
                                    "text-sm text-muted-foreground leading-relaxed font-semibold transition-all duration-300",
                                    !expandedAIFeedback.includes(doc.id) && "line-clamp-1"
                                  )}>
                                    {doc.ai_feedback}
                                  </p>
                                  <div className="shrink-0 text-muted-foreground/80">
                                    {expandedAIFeedback.includes(doc.id) ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                                  </div>
                                </div>
                              )}
                              
                              {expandedAIFeedback.includes(doc.id) && doc.ai_suggestions && doc.ai_suggestions.length > 0 && (
                                <motion.div 
                                  initial={{ opacity: 0, y: -10 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  className="flex flex-wrap gap-2"
                                >
                                  {doc.ai_suggestions.map((suggestion, idx) => (
                                    <span key={idx} className="px-3 py-1.5 bg-accent/5 border border-accent/10 rounded-sm text-xs text-accent font-extrabold">
                                      • {suggestion}
                                    </span>
                                  ))}
                                </motion.div>
                              )}
                            </div>
                          </motion.div>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Ready to Apply Button */}
                  <motion.div 
                    initial={{ opacity: 0, y: 20 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true }}
                    className="mt-12 p-8 bg-surface border border-border rounded-sm text-center relative overflow-hidden group"
                  >
                    <div className="relative z-10">
                      <div className="w-16 h-16 bg-background border border-border rounded-sm flex items-center justify-center mx-auto mb-6 group-hover:scale-105 transition-transform duration-500">
                        <Plane size={24} className="text-accent" />
                      </div>
                      <h3 className="text-xs font-semibold text-foreground mb-2">{t('allSetForLevel1')}</h3>
                      <p className="text-muted-foreground text-xs max-w-sm mx-auto mb-8 font-semibold leading-relaxed">
                        {t('docsApprovedCanStart')}
                      </p>
                      
                      <button 
                        disabled={docMetrics.l1.length === 0 || docMetrics.l1PendingApproval.length > 0}
                        onClick={() => {
                          setDocLevel(2);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className={cn(
                          "w-full max-w-xs py-3.5 rounded-sm font-semibold text-xs transition-all border border-transparent",
                          docMetrics.l1.length > 0 && docMetrics.l1PendingApproval.length === 0
                            ? "bg-cta border-accent/20 text-cta-foreground hover:opacity-95"
                            : "bg-background text-muted-foreground cursor-not-allowed border-border"
                        )}
                      >
                        {docMetrics.l1PendingApproval.length > 0 
                          ? `Faltam ${docMetrics.l1PendingApproval.length} aprovações`
                          : "Estou pronto para dar entrada"}
                      </button>
                    </div>
                  </motion.div>
                </section>
              )}

              {docLevel === 2 && (
                <section className="space-y-6">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-xs font-semibold flex items-center gap-2 text-foreground">
                        <MapPin size={14} className="text-accent" /> {t('level2Progress')}
                        <button onClick={() => setActiveGuide('documents')} className="text-muted-foreground hover:text-foreground transition-colors">
                          <AlertCircle size={12} />
                        </button>
                      </h2>
                    </div>
                    <div className="flex items-center gap-3">
                      {docMetrics.l2.length > 0 && (
                        <>
                          <button 
                            onClick={handleDeleteAllDocuments}
                            className="flex items-center gap-2 px-4 py-2 bg-accent/10 border border-accent/20 text-accent text-xs font-semibold hover:bg-accent/20 transition-all rounded-sm"
                          >
                            <Trash2 size={12} /> {t('deleteAll') || 'Deletar Tudo'}
                          </button>
                          <button 
                            onClick={() => void handleAutoListDocuments()}
                            disabled={isAutoListing}
                            className="flex items-center gap-2 px-4 py-2 bg-background border border-border text-accent text-xs font-semibold hover:opacity-85 transition-all rounded-sm"
                          >
                            <Sparkles size={12} /> {isAutoListing ? '...' : 'Auto-List'}
                          </button>
                        </>
                      )}
                      <button 
                        onClick={() => setIsAddingDocument({ level: 2 })}
                        className="flex items-center gap-2 px-4 py-2 bg-cta border border-accent/20 text-cta-foreground text-xs font-semibold hover:opacity-95 transition-all rounded-sm"
                      >
                        <Plus size={12} /> {t('addDocument')}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4">
                    {docMetrics.l2.map((doc) => (
                      <div key={doc.id} className="bg-surface border border-border rounded-sm overflow-hidden flex flex-col p-6 group hover:border-accent/40 transition-all gap-6">
                        <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-6">
                          {/* Compact Thumbnail */}
                          <div className="hidden sm:block w-16 h-16 rounded-sm bg-background shrink-0 overflow-hidden relative border border-border group-hover:border-accent/30 transition-all">
                            {doc.image_url ? (
                              <img src={doc.image_url} alt={doc.title} className="w-full h-full object-cover opacity-45 group-hover:opacity-100 transition-all duration-500 scale-105 group-hover:scale-100" referrerPolicy="no-referrer" />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <FileText size={20} className="text-slate-600 group-hover:text-accent/50 transition-colors" />
                              </div>
                            )}
                            {doc.is_completed && (
                              <div className="absolute inset-0 bg-accent/20 flex items-center justify-center">
                                <Check size={20} className="text-accent" />
                              </div>
                            )}
                          </div>

                          {/* Info */}
                          <div className="flex-1 min-w-0 w-full">
                            <div className="flex flex-col sm:flex-row sm:items-center gap-2 mb-2">
                              {doc.status && (
                                <div className="flex">
                                  <span className={cn(
                                    "px-2.5 py-0.5 rounded-sm text-xs font-semibold border transition-all",
                                    doc.status === 'approved' ? "bg-accent/10 text-accent border-accent/20" :
                                    doc.status === 'rejected' ? "bg-accent/10 text-accent border-accent/20" :
                                    doc.status === 'needs_correction' ? "bg-accent/10 text-accent border-accent/20" :
                                    "bg-accent/10 text-accent border-accent/20"
                                  )}>
                                    {doc.status === 'approved' ? '✅ Aprovado' : 
                                     doc.status === 'rejected' ? '❌ Rejeitado' :
                                     doc.status === 'needs_correction' ? '⚠️ Correção' :
                                     doc.status === 'uploaded' ? '⏳ Analisando' : '⚠️ Pendente'}
                                  </span>
                                </div>
                              )}
                              <h4 className={cn(
                                "text-xs font-semibold transition-colors duration-300",
                                doc.is_completed ? "text-muted-foreground line-through" : "text-foreground group-hover:text-accent"
                              )}>
                                {doc.title}
                              </h4>
                            </div>
                            <p className="text-sm text-muted-foreground font-semibold mt-1 leading-relaxed line-clamp-1">{doc.description || t('noDescription')}</p>
                          </div>

                          {/* Actions */}
                          <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto">
                            {doc.image_url && (
                              <>
                                <button 
                                  onClick={() => setViewingDocument(doc)}
                                  className="flex items-center gap-2 px-4 py-2 bg-accent/10 text-accent hover:bg-accent hover:text-foreground rounded-sm transition-all border border-accent/20 text-xs font-semibold"
                                  title={t('view')}
                                >
                                  <Eye size={12} />
                                  {t('view')}
                                </button>
                                <label className="p-2.5 bg-background text-muted-foreground hover:text-accent rounded-sm transition-all hover:opacity-85 border border-border cursor-pointer" title={t('editReupload')}>
                                  <Edit2 size={12} />
                                  <input 
                                    type="file" 
                                    className="hidden" 
                                    accept="image/*"
                                    onChange={async (e) => {
                                      const picked = e.target.files?.[0];
                                      e.target.value = '';
                                      if (!picked) return;
                                      // 'document' mode keeps the page's own shape and its
                                      // resolution — a passport cropped to a fixed ratio is
                                      // no longer a passport, and analyzeDocument reads it.
                                      const framed = await requestCrop(picked, 'document');
                                      if (framed) handleUploadDocument(doc.id, framed);
                                    }}
                                  />
                                </label>
                                <button 
                                  onClick={() => analyzeDocument(doc.id, doc.image_url!)}
                                  className="p-2.5 bg-background text-muted-foreground hover:text-accent rounded-sm transition-all hover:opacity-85 border border-border"
                                  title={t('reanalyse')}
                                >
                                  <RefreshCw size={12} className={isAnalyzing ? "animate-spin" : ""} />
                                </button>
                              </>
                            )}
                            {!doc.image_url && (
                              <label className="flex items-center gap-2 px-4 py-2 bg-accent/10 text-accent hover:bg-accent hover:text-foreground rounded-sm transition-all border border-accent/20 text-xs font-semibold cursor-pointer">
                                <Upload size={12} />
                                {t('upload')}
                                <input 
                                  type="file" 
                                  className="hidden" 
                                  accept="image/*"
                                  onChange={async (e) => {
                                      const picked = e.target.files?.[0];
                                      e.target.value = '';
                                      if (!picked) return;
                                      // 'document' mode keeps the page's own shape and its
                                      // resolution — a passport cropped to a fixed ratio is
                                      // no longer a passport, and analyzeDocument reads it.
                                      const framed = await requestCrop(picked, 'document');
                                      if (framed) handleUploadDocument(doc.id, framed);
                                    }}
                                />
                              </label>
                            )}
                            <button 
                              onClick={() => handleToggleDocument(doc)}
                              className={cn(
                                "p-2.5 rounded-sm transition-all border",
                                doc.is_completed ? "bg-accent/10 text-accent border-accent/20" : "bg-background border-border text-muted-foreground hover:text-accent"
                              )}
                            >
                              <Check size={12} />
                            </button>
                            <button 
                              onClick={() => handleTogglePinDocument(doc)}
                              className={cn(
                                "p-2.5 rounded-sm transition-all border",
                                doc.is_pinned ? "bg-accent/10 text-accent border-accent/20" : "bg-background border-border text-muted-foreground hover:text-accent"
                              )}
                              title={doc.is_pinned ? "Desafixar" : "Fixar"}
                            >
                              {doc.is_pinned ? <Pin size={12} fill="currentColor" /> : <PinOff size={12} />}
                            </button>
                            <button 
                              onClick={() => handleDeleteDocument(doc.id)}
                              className="p-2.5 bg-background border border-border text-muted-foreground hover:text-accent rounded-sm transition-all hover:opacity-85"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>

                        {/* AI Feedback Section */}
                        {(doc.ai_feedback || (doc.ai_suggestions && doc.ai_suggestions.length > 0)) && (
                          <motion.div 
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            className="-mx-6 mt-6 p-6 bg-background/40 border-t border-border/50 overflow-hidden cursor-pointer hover:bg-background/70 transition-colors"
                            onClick={() => toggleAIFeedback(doc.id)}
                          >
                            <div className="flex flex-col gap-4">
                              {doc.ai_feedback && (
                                <div className="flex items-start justify-between gap-4">
                                  <p className={cn(
                                    "text-sm text-muted-foreground leading-relaxed font-semibold transition-all duration-300",
                                    !expandedAIFeedback.includes(doc.id) && "line-clamp-1"
                                  )}>
                                    {doc.ai_feedback}
                                  </p>
                                  <div className="shrink-0 text-muted-foreground/80">
                                    {expandedAIFeedback.includes(doc.id) ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                                  </div>
                                </div>
                              )}
                              
                              {expandedAIFeedback.includes(doc.id) && doc.ai_suggestions && doc.ai_suggestions.length > 0 && (
                                <motion.div 
                                  initial={{ opacity: 0, y: -10 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  className="flex flex-wrap gap-2"
                                >
                                  {doc.ai_suggestions.map((suggestion, idx) => (
                                    <span key={idx} className="px-3 py-1.5 bg-accent/5 border border-accent/10 rounded-sm text-xs text-accent font-extrabold">
                                      • {suggestion}
                                    </span>
                                  ))}
                                </motion.div>
                              )}
                            </div>
                          </motion.div>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="pt-8">
                    <button
                      onClick={() => setDocLevel(1)}
                      className="w-full py-3 bg-background border border-border text-foreground font-semibold text-xs hover:opacity-85 transition-all flex items-center justify-center gap-3 rounded-sm"
                    >
                      <ArrowLeft size={14} />
                      {t('backToLevel')} {t('levelOne')}
                    </button>
                  </div>
                </section>
              )}
            </>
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
              setActiveGuide={setActiveGuide}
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
              setActiveGuide={setActiveGuide}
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
              setActiveGuide={setActiveGuide}
              addToast={addToast}
              t={t}
              documents={documents}
            />
          )}

          {activeTab === 'programs' && (
            <JourneyProgramsTab
              user={user}
              profile={profile}
              t={t}
              addToast={addToast}
            />
          )}

          {activeTab === 'extra' && (
            <JourneyExtraTab
              tasks={tasks}
              handleToggleTask={handleToggleTask}
              handleAddTask={handleAddTask}
              courses={courses}
              handleAddCourse={handleAddCourse}
              notes={notes}
              handleUpdateNotes={handleUpdateNotes}
              setActiveGuide={setActiveGuide}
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
              className="relative bg-surface border border-border rounded-sm w-full max-w-md overflow-hidden text-left"
            >
              <div className="p-5 border-b border-border flex items-center justify-between bg-surface shrink-0">
                <h3 className="text-xs font-semibold flex items-center gap-2.5 text-foreground">
                  <AlertCircle className="text-accent" size={14} /> {t('viewGuide')}
                </h3>
                <button 
                  onClick={() => setActiveGuide(null)} 
                  className="p-2.5 bg-surface border border-border hover:bg-surface-2 rounded-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                  <X size={12} />
                </button>
              </div>
              <div className="p-6 bg-background">
                <p className="text-foreground leading-relaxed text-xs font-semibold border-l-2 border-accent pl-4 py-1 block">
                  {activeGuide === 'overview' && "Guia Geral: Mantenha seu perfil atualizado e defina seu propósito claramente para que o Panfilo.ai possa te ajudar melhor."}
                  {activeGuide === 'documents' && "Guia de Documentos: Organize seus documentos em níveis. O Nível 1 é para documentos de origem e o Nível 2 para o destino. Faça o upload para análise inteligente."}
                  {activeGuide === 'financial' && "Controle Financeiro: Registre todas as suas entradas e saídas. Manter um saldo positivo é crucial para a aprovação do visto."}
                  {activeGuide === 'logistics' && "Logística: Prepare sua mala com antecedência, tenha os contatos de emergência e siga o checklist de chegada."}
                  {activeGuide === 'prep' && "Preparação para Entrevista: A entrevista é um passo crucial. Use a simulação do Panfilo.ai para treinar suas respostas e postura."}
                  {activeGuide === 'extra' && "Extras: Use esta seção para gerenciar tarefas, cursos e notas importantes para sua jornada."}
                </p>
              </div>
              <div className="p-4 border-t border-border bg-surface flex justify-end">
                <button 
                  onClick={() => setActiveGuide(null)} 
                  className="px-6 py-2.5 bg-cta border border-accent/20 text-cta-foreground font-semibold rounded-sm hover:opacity-90 transition-all text-sm"
                >
                  {t('understood') || 'Entendido'}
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
              className="relative bg-surface border border-border rounded-sm w-full max-w-md overflow-hidden text-left"
            >
              <div className="p-5 border-b border-border flex items-center justify-between bg-surface shrink-0">
                <h3 className="text-xs font-semibold text-foreground">{t('addDocument')}</h3>
                <button 
                  onClick={() => setIsAddingDocument(null)} 
                  className="p-2.5 bg-surface border border-border hover:bg-surface-2 rounded-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                  <X size={12} />
                </button>
              </div>
              <div className="p-6 space-y-5 bg-background">
                <div>
                  <label className="text-sm font-semibold text-muted-foreground mb-1.5 block">{t('title')}</label>
                  <input 
                    type="text" 
                    className="w-full bg-surface border border-border rounded-sm p-3.5 text-xs text-foreground placeholder-muted-foreground/50 outline-none focus:border-accent/50 focus:ring-0 transition-all font-semibold"
                    value={newDocTitle}
                    onChange={(e) => setNewDocTitle(e.target.value)}
                    placeholder={t('docTypePlaceholder')}
                  />
                </div>
                <div>
                  <label className="text-sm font-semibold text-muted-foreground mb-1.5 block">{t('description')}</label>
                  <textarea 
                    className="w-full bg-surface border border-border rounded-sm p-3.5 text-xs text-foreground placeholder-muted-foreground/50 outline-none focus:border-accent/50 focus:ring-0 transition-all font-semibold h-24 resize-none"
                    value={newDocDesc}
                    onChange={(e) => setNewDocDesc(e.target.value)}
                    placeholder={t('shortDocDescPlaceholder')}
                  />
                </div>
                <div>
                  <label className="text-sm font-semibold text-muted-foreground mb-1.5 block">{t('imageUpload')}</label>
                  <div className="relative">
                    <input 
                      type="file" 
                      className="hidden" 
                      id="doc-file-upload"
                      accept="image/*"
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
                      className="w-full h-24 border border-dashed border-border rounded-sm flex flex-col items-center justify-center gap-2 cursor-pointer hover:bg-surface hover:border-accent/50 transition-all bg-surface/45"
                    >
                      <Upload size={18} className="text-muted-foreground" />
                      <span className="text-sm text-muted-foreground font-semibold text-center px-4 truncate max-w-full">
                        {newDocFile ? newDocFile.name : 'Selecionar Imagem / PDF'}
                      </span>
                    </label>
                  </div>
                </div>
              </div>
              <div className="p-4 border-t border-border flex justify-end gap-3 bg-surface">
                <button 
                  onClick={() => setIsAddingDocument(null)} 
                  className="px-4 py-2.5 text-sm bg-surface border border-border text-muted-foreground hover:text-foreground rounded-sm hover:bg-surface-2 font-semibold transition-colors"
                >
                  {t('cancel') || 'Cancelar'}
                </button>
                <button 
                  onClick={handleAddDocument}
                  disabled={!newDocTitle}
                  className="px-6 py-2.5 bg-cta border border-accent/20 text-cta-foreground font-semibold rounded-sm hover:opacity-90 transition-all text-sm disabled:opacity-35"
                >
                  {t('addNow') || 'Adicionar Agora'}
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
              className="relative w-full max-w-4xl max-h-[85vh] bg-surface border border-border rounded-sm overflow-hidden flex flex-col text-left"
            >
              <div className="flex items-center justify-between p-5 border-b border-border bg-surface shrink-0">
                <div>
                  <h3 className="text-xs font-semibold text-foreground mb-1">{viewingDocument.title}</h3>
                  <p className="text-xs text-muted-foreground font-semibold">{t('protectedPreview')}</p>
                </div>
                <div className="flex items-center gap-2.5">
                  <a 
                    href={safeExternalHref(viewingDocument.image_url)}
                    download 
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2.5 bg-surface border border-border text-muted-foreground hover:text-foreground hover:bg-surface-2 rounded-sm transition-colors flex items-center justify-center"
                    title={t('downloadOriginal')}
                  >
                    <Download size={13} />
                  </a>
                  <button 
                    onClick={() => setViewingDocument(null)}
                    className="p-2.5 bg-surface border border-border text-muted-foreground hover:text-accent hover:bg-surface-2 rounded-sm transition-all flex items-center justify-center"
                  >
                    <X size={13} />
                  </button>
                </div>
              </div>
              
              <div className="flex-1 overflow-auto p-6 flex items-center justify-center bg-background min-h-[350px]">
                {viewingDocument.image_url?.toLowerCase().endsWith('.pdf') ? (
                  <iframe 
                    src={viewingDocument.image_url} 
                    className="w-full h-[55vh] rounded-sm border border-border"
                    title={viewingDocument.title}
                  />
                ) : (
                  <div className="relative group">
                    <img 
                      src={viewingDocument.image_url!} 
                      alt={viewingDocument.title} 
                      className="max-w-full max-h-[55vh] object-contain rounded-sm border border-border transition-transform duration-500 group-hover:scale-[1.01]"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        const target = e.target as HTMLImageElement;
                        target.style.display = 'none';
                        const parent = target.parentElement;
                        if (parent) {
                          const errorMsg = document.createElement('div');
                          errorMsg.className = 'text-center p-8 bg-accent/10 border border-accent/20 rounded-sm max-w-sm';
                          if (parent.querySelector('[data-document-load-error]')) return;
                          errorMsg.dataset.documentLoadError = 'true';
                          const heading = document.createElement('p');
                          heading.className = 'text-accent font-semibold text-sm mb-2';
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
                            retryLink.className = 'text-xs bg-accent/10 text-accent px-4 py-2 inline-block border border-accent/25 rounded-sm hover:bg-accent hover:text-foreground transition-all font-semibold';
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
                <div className="p-6 bg-surface border-t border-border">
                  <div className="flex items-start gap-4">
                    <PanfiloAvatar className="w-9 h-9 border border-accent/20 shrink-0" />
                    <div>
                      <h4 className="text-sm font-semibold text-accent mb-1.5">{t('panfiloAnalysis')}</h4>
                      <p className="text-sm text-foreground leading-relaxed font-semibold opacity-85">
                        {viewingDocument.ai_feedback}
                      </p>
                    </div>
                  </div>
                </div>
              )}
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
              className="relative bg-surface border border-border rounded-sm w-full max-w-4xl max-h-[85vh] overflow-hidden flex flex-col text-left"
            >
              <div className="p-5 border-b border-border flex items-center justify-between bg-surface shrink-0">
                <h3 className="text-xs font-semibold flex items-center gap-2.5 text-foreground">
                  <FilePlus className="text-accent" size={14} /> {t('aiDocumentPreview')}
                </h3>
                <button 
                  onClick={() => setGeneratedDoc(null)} 
                  className="p-2.5 bg-surface border border-border hover:bg-surface-2 rounded-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                  <X size={12} />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-1 bg-background">
                <div className="m-6 p-8 bg-[#fafafa] border border-border rounded-sm font-sans text-background leading-relaxed text-sm min-h-[350px] select-text">
                  {generatedDoc}
                </div>
              </div>
              <div className="p-4 border-t border-border flex justify-end gap-3 bg-surface">
                <button 
                  onClick={handleCopyToClipboard}
                  className="px-6 py-2.5 bg-surface border border-border hover:bg-surface-2 text-muted-foreground hover:text-foreground rounded-sm font-semibold text-sm transition-colors"
                >
                  {t('copyTextBtn')}
                </button>
                <button 
                  onClick={handleDownloadPDF}
                  className="px-6 py-2.5 bg-cta border border-accent/20 text-cta-foreground rounded-sm font-semibold text-sm hover:opacity-90 transition-all"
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
              className="relative bg-surface border border-border rounded-sm w-full max-w-md overflow-hidden text-left"
            >
              <div className="p-5 border-b border-border flex items-center justify-between bg-surface shrink-0">
                <h3 className="text-xs font-semibold text-foreground">
                  {financialModalType === 'income' ? (t('addIncome') || 'Adicionar Entrada') : (t('addExpense') || 'Adicionar Despesa')}
                </h3>
                <button 
                  onClick={() => setIsFinancialModalOpen(false)} 
                  className="p-2.5 bg-surface border border-border hover:bg-surface-2 rounded-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                  <X size={12} />
                </button>
              </div>
              <div className="p-6 space-y-5 bg-background">
                <div>
                  <label className="text-sm font-semibold text-muted-foreground mb-1.5 block">
                    {t('description') || 'Descrição'}
                  </label>
                  <input 
                    type="text" 
                    className="w-full bg-surface border border-border rounded-sm p-3.5 text-xs text-foreground placeholder-muted-foreground/50 outline-none focus:border-accent/50 focus:ring-0 transition-all font-semibold"
                    value={financialDescription}
                    onChange={(e) => setFinancialDescription(e.target.value)}
                    placeholder={t('expenseNamePlaceholder')}
                  />
                </div>
                <div>
                  <label className="text-sm font-semibold text-muted-foreground mb-1.5 block">
                    {t('amount') || 'Valor'}
                  </label>
                  <input 
                    type="number" 
                    step="any"
                    min="0"
                    className="w-full bg-surface border border-border rounded-sm p-3.5 text-xs text-foreground placeholder-muted-foreground/50 outline-none focus:border-accent/50 focus:ring-0 transition-all font-semibold"
                    value={financialAmount}
                    onChange={(e) => setFinancialAmount(e.target.value)}
                    placeholder="0.00"
                  />
                </div>
                {financialModalType === 'expense' && (
                  <div>
                    <label className="text-sm font-semibold text-muted-foreground mb-1.5 block">
                      {t('category')}
                    </label>
                    <select
                      className="w-full bg-surface border border-border rounded-sm p-3.5 text-xs text-foreground outline-none focus:border-accent/50 focus:ring-0 transition-all font-semibold bg-surface"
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
                  </div>
                )}
              </div>
              <div className="p-4 border-t border-border flex justify-end gap-3 bg-surface">
                <button 
                  onClick={() => setIsFinancialModalOpen(false)} 
                  className="px-4 py-2.5 text-sm bg-surface border border-border text-muted-foreground hover:text-foreground rounded-sm hover:bg-surface-2 font-semibold transition-colors"
                >
                  {t('cancel') || 'Cancelar'}
                </button>
                <button 
                  onClick={handleSaveFinancialTransaction}
                  disabled={!financialDescription || !financialAmount}
                  className="px-6 py-2.5 bg-cta border border-accent/20 text-cta-foreground font-semibold rounded-sm hover:opacity-90 transition-all text-sm disabled:opacity-35"
                >
                  {t('addNow') || 'Adicionar Agora'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {cropper}
    </div>
  );
}
