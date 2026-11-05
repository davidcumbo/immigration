import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, Mail, Globe, MapPin, Calendar, Hash, Languages, Users, Building2,
  Sparkles, Coins, FileText, AlertTriangle, MessageSquare, CheckCircle2, XCircle,
  AlertCircle, Plus, User as UserIcon, Camera, Crosshair, Plane,
  ExternalLink, Loader2, Clock, Crown, UserCog, X
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Avatar } from './Avatar';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import { createWorker } from '../lib/financeClient';
import { VerifiedBadge } from './VerifiedBadge';
import { mediaSrc } from '../lib/platform';

interface AdminUserDetailProps {
  userId: string;
  onBack: () => void;
  onMessage: (user: any) => void;
  onAction: (userId: string, action: 'delete' | 'ban' | 'activate' | 'deactivate') => void;
  /** Bumped by the admin page whenever the user list is refetched, so the detail stays in sync. */
  refreshKey?: number;
  /** True admins only — workers never get to turn other users into workers. */
  canManageWorkers?: boolean;
}

const WORKER_CONFIRM_WORD = 'FUNCIONÁRIO';

const WorkerConfirmModal: React.FC<{ userId: string; onClose: () => void; onConfirmed: () => void }> = ({ userId, onClose, onConfirmed }) => {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [word, setWord] = useState('');
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleConfirm = async () => {
    if (word.trim() !== WORKER_CONFIRM_WORD) {
      setError(true);
      return;
    }
    setSaving(true);
    try {
      await createWorker(userId);
      addToast(t('workerCreatedSuccess') || 'Funcionário adicionado com sucesso.', 'success');
      onConfirmed();
    } catch (err: any) {
      addToast(err?.message || t('finGenericError') || 'Erro ao adicionar funcionário.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
      <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="ui-liquid-dialog relative w-full max-w-sm p-8">
        <div className="flex items-center justify-between mb-6">
          <h3 className="ui-section-label">{t('workerConfirmTitle') || 'Confirmação de Funcionário'}</h3>
          <button onClick={onClose} className="p-1.5 hover:bg-surface-2 rounded-sm text-muted-foreground"><X size={16} /></button>
        </div>
        <p className="text-xs text-muted-foreground mb-4 leading-relaxed">
          {t('workerConfirmText') || 'Digite a palavra'} <span className="font-bold text-foreground">{WORKER_CONFIRM_WORD}</span> {t('workerConfirmTextSuffix') || 'para confirmar.'}
        </p>
        <input
          autoFocus
          value={word}
          onChange={(e) => { setWord(e.target.value); setError(false); }}
          placeholder={WORKER_CONFIRM_WORD}
          className={cn(
            "w-full px-4 py-3 bg-surface-2 border rounded-sm text-sm text-foreground outline-none transition-colors",
            error ? "border-danger/50 focus:border-danger" : "border-border focus:border-accent"
          )}
        />
        {error && <p className="text-xs font-semibold text-danger mt-2">{t('incorrectWord') || 'Palavra incorreta'}</p>}
        <div className="flex gap-3 mt-6">
          <button onClick={onClose} className="flex-1 py-3 bg-surface-2 border border-border text-foreground rounded-sm text-xs font-semibold hover:bg-border transition-all">
            {t('cancel') || 'Cancelar'}
          </button>
          <button
            onClick={handleConfirm}
            disabled={saving || !word}
            className="flex-1 py-3 bg-cta text-cta-foreground border border-cta rounded-sm text-xs font-semibold hover:opacity-90 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <UserCog size={14} />}
            {t('confirm') || 'Confirmar'}
          </button>
        </div>
      </motion.div>
    </div>
  );
};

export function AdminUserDetail({ userId, onBack, onMessage, onAction, refreshKey = 0, canManageWorkers = false }: AdminUserDetailProps) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<any>(null);
  const [memberships, setMemberships] = useState<any[]>([]);
  const [businesses, setBusinesses] = useState<any[]>([]);
  const [creditWallet, setCreditWallet] = useState<any>(null);
  const [marketWallet, setMarketWallet] = useState<any>(null);
  const [posts, setPosts] = useState<any[]>([]);
  const [postCount, setPostCount] = useState(0);
  const [reports, setReports] = useState<any[]>([]);
  const [demands, setDemands] = useState<any[]>([]);
  const [locations, setLocations] = useState<any[]>([]);
  const [journey, setJourney] = useState<any>(null);
  const [evidenceUrl, setEvidenceUrl] = useState<string | null>(null);
  const [demandBusy, setDemandBusy] = useState<string | null>(null);
  const [localRefresh, setLocalRefresh] = useState(0);
  const [isWorker, setIsWorker] = useState(false);
  const [showWorkerConfirm, setShowWorkerConfirm] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const fetchDetail = async () => {
      try {
        setLoading(true);
        // Each query is independent: a table blocked by RLS resolves to null/[] and its
        // section simply renders empty instead of failing the whole view.
        const [
          { data: profileData },
          { data: groupRows },
          { data: bizRows },
          { data: wallet },
          { data: coins },
          { data: postRows, count: postsTotal },
          { data: reportRows },
          { data: demandRows },
          { data: locationRows },
          { data: journeyRow },
          { data: workerRow },
        ] = await Promise.all([
          supabase.from('profiles_private').select('*, leadership_country:countries!leadership_country_id(name)').eq('id', userId).maybeSingle(),
          supabase
            .from('group_members')
            .select('id, role, joined_at, group:community_groups(id, name, flag, country_code, category, member_count, members_count)')
            .eq('user_id', userId)
            .order('joined_at', { ascending: false }),
          supabase
            .from('business_profiles')
            .select('id, business_name, name, category, status, is_verified, created_at, public_id, logo_url')
            .eq('owner_id', userId)
            .order('created_at', { ascending: false }),
          supabase.from('ai_credit_wallets').select('balance, lifetime_purchased, lifetime_used').eq('id', userId).maybeSingle(),
          supabase.from('market_wallets').select('balance, total_earned, total_spent').eq('id', userId).maybeSingle(),
          supabase
            .from('posts')
            .select('id, title, content, created_at, image_url, is_turismo', { count: 'exact' })
            .eq('author_id', userId)
            .order('created_at', { ascending: false })
            .limit(5),
          supabase
            .from('reports')
            .select('id, reason, status, created_at')
            .eq('reported_user_id', userId)
            .order('created_at', { ascending: false })
            .limit(5),
          supabase
            .from('compliance_demands')
            .select('*')
            .eq('user_id', userId)
            .order('requested_at', { ascending: false })
            .limit(10),
          supabase
            .from('user_locations')
            .select('*')
            .eq('user_id', userId)
            .order('captured_at', { ascending: false })
            .limit(5),
          // Readable by admins since migration 20260726000002 added the SELECT policy.
          supabase.from('journey_profiles').select('*').eq('id', userId).maybeSingle(),
          supabase.from('workers').select('id').eq('id', userId).maybeSingle(),
        ]);

        if (cancelled) return;

        setProfile(profileData);
        setMemberships(groupRows || []);
        setBusinesses(bizRows || []);
        setCreditWallet(wallet);
        setMarketWallet(coins);
        setPosts(postRows || []);
        setPostCount(postsTotal || 0);
        setReports(reportRows || []);
        setDemands(demandRows || []);
        setLocations(locationRows || []);
        setJourney(journeyRow);
        setIsWorker(Boolean(workerRow));

        // The evidence bucket is private: mint a short-lived link for the admin.
        const lastEvidence = (demandRows || []).find((d: any) => d.evidence_path);
        if (lastEvidence) {
          const { data: signed } = await supabase.storage
            .from('compliance-photos')
            .createSignedUrl(lastEvidence.evidence_path, 300);
          if (!cancelled) setEvidenceUrl(signed?.signedUrl || null);
        } else if (!cancelled) {
          setEvidenceUrl(null);
        }
      } catch (err) {
        console.error('Error fetching user detail:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchDetail();
    return () => { cancelled = true; };
  }, [userId, refreshKey, localRefresh]);

  const pendingDemand = (type: 'photo' | 'gps') =>
    demands.find((d) => d.demand_type === type && d.status === 'pending');

  const requestCompliance = async (type: 'photo' | 'gps') => {
    setDemandBusy(type);
    try {
      const { error } = await supabase.rpc('admin_request_compliance', {
        p_user_id: userId,
        p_type: type,
        p_reason: null,
      });
      if (error) throw error;
      addToast(type === 'photo' ? t('photoDemandSent') : t('gpsDemandSent'), 'success');
      setLocalRefresh((v) => v + 1);
    } catch (err: any) {
      addToast(err?.message || t('forcedSubmitError'), 'error');
    } finally {
      setDemandBusy(null);
    }
  };

  const cancelCompliance = async (demandId: string) => {
    setDemandBusy(demandId);
    try {
      const { error } = await supabase.rpc('admin_cancel_compliance', { p_demand_id: demandId });
      if (error) throw error;
      addToast(t('demandCancelled'), 'success');
      setLocalRefresh((v) => v + 1);
    } catch (err: any) {
      addToast(err?.message || t('forcedSubmitError'), 'error');
    } finally {
      setDemandBusy(null);
    }
  };

  const formatDate = (value?: string | null) =>
    value ? new Date(value).toLocaleDateString() : '—';

  const formatDateTime = (value?: string | null) =>
    value ? new Date(value).toLocaleString() : '—';

  const statusClass = (status?: string | null) => cn(
    "px-3 py-1 rounded-sm text-xs font-semibold border",
    status === 'deactivated'
      ? "bg-muted-foreground/10 text-muted-foreground border-muted-foreground/20"
      : "bg-accent/10 text-accent border-accent/20"
  );

  const groupRoleLabel = (role?: string | null) => {
    if (role === 'admin') return t('groupRoleAdmin');
    if (role === 'moderator') return t('groupRoleModerator');
    return t('groupRoleMember');
  };

  if (loading) {
    return (
      <div className="space-y-8">
        <div className="h-12 bg-background border border-border rounded-sm animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="h-96 bg-background border border-border rounded-sm animate-pulse" />
          <div className="lg:col-span-2 space-y-8">
            <div className="h-28 bg-background border border-border rounded-sm animate-pulse" />
            <div className="h-64 bg-background border border-border rounded-sm animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="bg-background border border-border rounded-sm p-12 text-center">
        <AlertCircle size={32} className="text-muted-foreground mx-auto mb-4" />
        <p className="text-sm font-semibold text-foreground">{t('userNotFound')}</p>
        <button
          onClick={onBack}
          className="mt-6 px-4 py-2 bg-accent/10 text-accent border border-accent/20 text-xs font-semibold rounded-sm inline-flex items-center gap-2"
        >
          <ArrowLeft size={14} /> {t('backToUsers')}
        </button>
      </div>
    );
  }

  const infoRows = [
    { icon: Mail, label: t('email'), value: profile.email },
    { icon: UserIcon, label: t('usernameLabel'), value: profile.username },
    { icon: MapPin, label: t('country'), value: profile.country },
    { icon: Globe, label: t('continent'), value: profile.continent },
    { icon: Languages, label: t('preferredLanguageLabel'), value: profile.preferred_language || profile.language },
    { icon: Calendar, label: t('memberSince'), value: formatDate(profile.created_at) },
    { icon: Hash, label: t('userIdLabel'), value: profile.id, mono: true },
  ];

  const lastLocation = locations[0] || null;

  const yesNo = (value?: boolean | null) =>
    value === null || value === undefined ? null : (value ? t('yes') : t('no'));

  // Only fields the user actually filled in are rendered.
  const journeyFields = (journey
    ? [
        { label: t('nationality'), value: journey.nationality },
        { label: t('dateOfBirth'), value: journey.date_of_birth ? formatDate(journey.date_of_birth) : null },
        { label: t('maritalStatus'), value: journey.marital_status },
        { label: t('numberOfDependents'), value: journey.number_of_dependents },
        { label: t('currentSituation'), value: journey.current_status },
        { label: t('originCountry'), value: journey.origin_country },
        { label: t('currentCountry'), value: journey.current_country },
        { label: t('currentCity'), value: journey.current_city },
        { label: t('destinationCountry'), value: journey.destination_country },
        { label: t('purposeLabel'), value: journey.purpose },
        { label: t('goalType'), value: journey.goal_type },
        { label: t('timelineLabel'), value: journey.timeline },
        { label: t('travelDate'), value: journey.travel_date ? formatDate(journey.travel_date) : null },
        { label: t('legalStatus'), value: journey.legal_status },
        { label: t('visaType'), value: journey.visa_type },
        { label: t('hasValidVisa'), value: yesNo(journey.has_valid_visa) },
        { label: t('beenToDestination'), value: yesNo(journey.has_been_in_destination_country) },
        { label: t('hasJobOffer'), value: yesNo(journey.has_job_offer_in_destination) },
        { label: t('hasSponsor'), value: yesNo(journey.has_sponsor) },
        { label: t('educationLevelField'), value: journey.education_level },
        { label: t('fieldOfStudy'), value: journey.field_of_study },
        { label: t('institutionName'), value: journey.institution_name },
        { label: t('graduationYear'), value: journey.graduation_year },
        { label: t('currentJobTitleField'), value: journey.current_job_title },
        { label: t('professionalField'), value: journey.professional_field },
        { label: t('yearsExpShort'), value: journey.years_of_experience },
        { label: t('monthlyIncomeRange'), value: journey.monthly_income_range },
        { label: t('savingsRange'), value: journey.savings_range },
        {
          label: t('initialBudget'),
          value: journey.initial_budget
            ? `${journey.initial_budget} ${journey.budget_currency || ''}`.trim()
            : null,
        },
        { label: t('financialCapacity'), value: journey.financial_capacity },
        { label: t('riskLevel'), value: journey.risk_level },
        { label: t('previousVisaRefusal'), value: yesNo(journey.previous_visa_refusal) },
        { label: t('previousDeportation'), value: yesNo(journey.previous_deportation) },
        { label: t('previousIllegalEntry'), value: yesNo(journey.previous_illegal_entry) },
      ]
    : []
  ).filter((field) => field.value !== null && field.value !== undefined && field.value !== '');

  const stats = [
    { icon: Users, label: t('groups'), value: memberships.length },
    { icon: FileText, label: t('posts'), value: postCount },
    { icon: Building2, label: t('tabBusinesses'), value: businesses.length },
    { icon: Sparkles, label: t('aiCredits'), value: creditWallet ? creditWallet.balance : '—' },
  ];

  return (
    <div className="space-y-8">
      {/* Detail header with the same actions available in the list */}
      <div className="bg-background border border-border rounded-sm p-6 flex flex-col md:flex-row md:items-center gap-4 justify-between">
        <button
          onClick={onBack}
          className="flex items-center gap-3 text-xs font-semibold text-muted-foreground hover:text-accent transition-colors"
        >
          <span className="p-2 bg-surface border border-border rounded-sm">
            <ArrowLeft size={16} />
          </span>
          {t('backToUsers')}
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {canManageWorkers && (
            isWorker ? (
              <Link
                to="/?tab=financial"
                className="px-4 py-2 text-xs font-semibold rounded-sm border flex items-center gap-2 transition-all bg-accent/10 text-accent border-accent/20 hover:bg-accent/20"
              >
                <UserCog size={14} /> {t('viewWorkerPermissions') || 'Ver Permissões de Funcionário'}
              </Link>
            ) : (
              <button
                onClick={() => setShowWorkerConfirm(true)}
                className="px-4 py-2 text-xs font-semibold rounded-sm border flex items-center gap-2 active:scale-95 transition-all bg-accent/10 text-accent border-accent/20 hover:bg-accent/20"
                title={t('addAsWorker') || 'Adicionar como Funcionário'}
              >
                <UserCog size={14} /> {t('addAsWorker') || 'Adicionar como Funcionário'}
              </button>
            )
          )}

          {/* Forced compliance — the demand locks the user's app until fulfilled */}
          <button
            onClick={() => (pendingDemand('photo') ? cancelCompliance(pendingDemand('photo').id) : requestCompliance('photo'))}
            disabled={demandBusy !== null}
            className={cn(
              "px-4 py-2 text-xs font-semibold rounded-sm border flex items-center gap-2 active:scale-95 transition-all disabled:opacity-60",
              pendingDemand('photo')
                ? "bg-amber-500/10 text-amber-500 border-amber-500/20"
                : "bg-accent/10 text-accent border-accent/20 hover:bg-accent/20"
            )}
            title={pendingDemand('photo') ? t('cancelPhotoDemand') : t('forcePhotoUpdate')}
          >
            {demandBusy === 'photo'
              ? <Loader2 className="animate-spin" size={14} />
              : pendingDemand('photo') ? <XCircle size={14} /> : <Camera size={14} />}
            {pendingDemand('photo') ? t('cancelPhotoDemand') : t('forcePhotoUpdate')}
          </button>
          <button
            onClick={() => (pendingDemand('gps') ? cancelCompliance(pendingDemand('gps').id) : requestCompliance('gps'))}
            disabled={demandBusy !== null}
            className={cn(
              "px-4 py-2 text-xs font-semibold rounded-sm border flex items-center gap-2 active:scale-95 transition-all disabled:opacity-60",
              pendingDemand('gps')
                ? "bg-amber-500/10 text-amber-500 border-amber-500/20"
                : "bg-accent/10 text-accent border-accent/20 hover:bg-accent/20"
            )}
            title={pendingDemand('gps') ? t('cancelGpsDemand') : t('forceGpsShare')}
          >
            {demandBusy === 'gps'
              ? <Loader2 className="animate-spin" size={14} />
              : pendingDemand('gps') ? <XCircle size={14} /> : <Crosshair size={14} />}
            {pendingDemand('gps') ? t('cancelGpsDemand') : t('forceGpsShare')}
          </button>

          <span className="w-px h-6 bg-border mx-1" />

          <button
            onClick={() => onMessage(profile)}
            className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm active:scale-95 transition-all"
            title={t('sendMessage')}
          >
            <MessageSquare size={16} />
          </button>
          {profile.status === 'active' ? (
            <button
              onClick={() => onAction(profile.id, 'deactivate')}
              className="p-2 hover:bg-muted-foreground/10 text-muted-foreground border border-transparent hover:border-muted-foreground/20 rounded-sm active:scale-95 transition-all"
              title={t('deactivate')}
            >
              <XCircle size={16} />
            </button>
          ) : (
            <button
              onClick={() => onAction(profile.id, 'activate')}
              className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm active:scale-95 transition-all"
              title={t('activate')}
            >
              <CheckCircle2 size={16} />
            </button>
          )}
          <button
            onClick={() => onAction(profile.id, 'ban')}
            className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm active:scale-95 transition-all"
            title={t('ban')}
          >
            <AlertCircle size={16} />
          </button>
          <button
            onClick={() => onAction(profile.id, 'delete')}
            className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm active:scale-95 transition-all"
            title={t('delete')}
          >
            <Plus className="rotate-45" size={16} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Identity card */}
        <div className="bg-background border border-border rounded-sm overflow-hidden h-fit">
          <div className="p-8 border-b border-border flex flex-col items-center text-center">
            <Avatar
              src={profile.avatar_url}
              alt={profile.full_name || t('user')}
              className="w-24 h-24 rounded-sm border border-border"
            />
            <h3 className="mt-4 text-sm font-semibold text-foreground">{profile.full_name || t('user')}</h3>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <span className="px-3 py-1 rounded-sm text-xs font-semibold border bg-surface text-muted-foreground border-border">
                {profile.role === 'admin' ? t('admin') : (profile.role || t('user'))}
              </span>
              <span className={statusClass(profile.status)}>{t(profile.status) || profile.status}</span>
              {profile.is_banned && (
                <span className="px-3 py-1 rounded-sm text-xs font-semibold border bg-red-500/10 text-red-500 border-red-500/20">
                  {t('banned')}
                </span>
              )}
            </div>
          </div>
          <div className="divide-y divide-border/40">
            {infoRows.map((row) => (
              <div key={row.label} className="px-8 py-4 flex items-start gap-3">
                <row.icon size={14} className="text-muted-foreground mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-muted-foreground">{row.label}</p>
                  <p className={cn(
                    "text-xs text-foreground mt-1 break-words",
                    row.mono && "font-mono opacity-80"
                  )}>
                    {row.value || '—'}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-2 space-y-8">
          {/* Stat tiles */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {stats.map((stat) => (
              <div key={stat.label} className="bg-background border border-border rounded-sm p-6">
                <div className="flex items-center gap-3 mb-4">
                  <div className="p-2 bg-accent/10 rounded-sm text-accent border border-accent/20">
                    <stat.icon size={16} />
                  </div>
                </div>
                <p className="text-2xl font-semibold text-foreground">{stat.value}</p>
                <p className="text-xs font-semibold text-muted-foreground mt-1">{stat.label}</p>
              </div>
            ))}
          </div>

          {/* Verification demands + location evidence */}
          <div className="bg-background border border-border rounded-sm overflow-hidden">
            <div className="p-6 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground">{t('verificationAndLocation')}</h3>
              <p className="text-xs font-semibold text-muted-foreground mt-1 opacity-70">{t('verificationHint')}</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-border/40">
              <div className="p-6">
                <div className="flex items-center gap-3 mb-4">
                  <div className="p-2 bg-accent/10 rounded-sm text-accent border border-accent/20">
                    <MapPin size={16} />
                  </div>
                  <h4 className="text-xs font-semibold text-muted-foreground">{t('lastGpsLocation')}</h4>
                </div>
                {lastLocation ? (
                  <div className="space-y-2">
                    <p className="text-sm font-semibold text-foreground font-mono">
                      {Number(lastLocation.latitude).toFixed(5)}, {Number(lastLocation.longitude).toFixed(5)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t('accuracy')}: {lastLocation.accuracy_meters ? `${Math.round(lastLocation.accuracy_meters)} m` : '—'}
                      {' · '}{formatDateTime(lastLocation.captured_at)}
                    </p>
                    {lastLocation.client_country && (
                      <p className="text-xs text-muted-foreground">
                        {t('ipCountry')}: {lastLocation.client_country}
                      </p>
                    )}
                    <a
                      href={`https://www.google.com/maps?q=${lastLocation.latitude},${lastLocation.longitude}`}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex items-center gap-2 text-xs font-semibold text-accent mt-2"
                    >
                      <ExternalLink size={12} /> {t('openInMaps')}
                    </a>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">{t('locationNotRegistered')}</p>
                )}
              </div>

              <div className="p-6">
                <div className="flex items-center gap-3 mb-4">
                  <div className="p-2 bg-accent/10 rounded-sm text-accent border border-accent/20">
                    <Camera size={16} />
                  </div>
                  <h4 className="text-xs font-semibold text-muted-foreground">{t('lastPhotoEvidence')}</h4>
                </div>
                {evidenceUrl ? (
                  <img
                    src={mediaSrc(evidenceUrl)}
                    alt={t('lastPhotoEvidence')}
                    className="w-28 h-28 object-cover rounded-sm border border-border"
                  />
                ) : (
                  <p className="text-xs text-muted-foreground">{t('noPhotoEvidence')}</p>
                )}
              </div>
            </div>

            {demands.length > 0 && (
              <div className="border-t border-border divide-y divide-border/40">
                {demands.map((demand) => (
                  <div key={demand.id} className="p-4 px-6 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {demand.demand_type === 'photo'
                        ? <Camera size={14} className="text-muted-foreground shrink-0" />
                        : <Crosshair size={14} className="text-muted-foreground shrink-0" />}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-foreground">
                          {demand.demand_type === 'photo' ? t('forcePhotoUpdate') : t('forceGpsShare')}
                        </p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {formatDateTime(demand.requested_at)}
                          {demand.fulfilled_at && ` · ${t('fulfilledAt')} ${formatDateTime(demand.fulfilled_at)}`}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={cn(
                        "px-2 py-0.5 rounded-sm text-xs font-semibold border",
                        demand.status === 'pending'
                          ? "bg-amber-500/10 text-amber-500 border-amber-500/20"
                          : demand.status === 'fulfilled'
                            ? "bg-accent/10 text-accent border-accent/20"
                            : "bg-muted-foreground/10 text-muted-foreground border-muted-foreground/20"
                      )}>
                        {demand.status === 'pending' ? t('demandPending')
                          : demand.status === 'fulfilled' ? t('demandFulfilled')
                          : t('demandCancelledLabel')}
                      </span>
                      {demand.status === 'pending' && (
                        <button
                          onClick={() => cancelCompliance(demand.id)}
                          disabled={demandBusy !== null}
                          className="p-1.5 text-muted-foreground hover:text-accent border border-transparent hover:border-accent/20 rounded-sm transition-all disabled:opacity-60"
                          title={t('cancelDemand')}
                        >
                          {demandBusy === demand.id ? <Loader2 className="animate-spin" size={14} /> : <XCircle size={14} />}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Platform role (Leadership module) */}
          <div className="bg-background border border-border rounded-sm overflow-hidden">
            <div className="p-6 border-b border-border flex items-center gap-3">
              <Crown size={16} className="text-accent" />
              <h3 className="text-sm font-semibold text-foreground">{t('platformRoleSectionTitle')}</h3>
            </div>
            <div className="p-6">
              {profile.platform_role === 'leader' ? (
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-foreground">{t('platformRoleLeader')}</p>
                  <p className="text-xs text-muted-foreground">{t('country')}: {profile.leadership_country?.name || '—'}</p>
                </div>
              ) : profile.platform_role === 'coordinator' ? (
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-foreground">{t('platformRoleCoordinator')}</p>
                  <p className="text-xs text-muted-foreground">{t('country')}: {profile.leadership_country?.name || '—'}</p>
                  <p className="text-xs text-muted-foreground">{t('city')}: {profile.leadership_city || '—'}</p>
                </div>
              ) : (
                <p className="text-sm font-semibold text-foreground">{t('platformRoleUser')}</p>
              )}
            </div>
          </div>

          {/* Immigration journey profile */}
          <div className="bg-background border border-border rounded-sm overflow-hidden">
            <div className="p-6 border-b border-border flex items-center gap-3">
              <Plane size={16} className="text-accent" />
              <h3 className="text-sm font-semibold text-foreground">{t('journeyProfileTitle')}</h3>
            </div>
            {journeyFields.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 divide-border/40">
                {journeyFields.map((field, index) => (
                  <div
                    key={field.label}
                    className={cn(
                      "px-6 py-4 border-border/40",
                      index % 2 === 0 ? "sm:border-r" : "",
                      index >= 2 ? "sm:border-t" : ""
                    )}
                  >
                    <p className="text-xs font-semibold text-muted-foreground">{field.label}</p>
                    <p className="text-xs text-foreground mt-1 break-words">{field.value}</p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-muted-foreground">{t('noJourneyProfile')}</div>
            )}
          </div>

          {/* Community groups the user belongs to */}
          <div className="bg-background border border-border rounded-sm overflow-hidden">
            <div className="p-6 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground">{t('groupsMembership')}</h3>
              <p className="text-xs font-semibold text-muted-foreground mt-1 opacity-70">
                {memberships.length} {memberships.length === 1 ? t('groupSingular') : t('groups')}
              </p>
            </div>
            {memberships.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-surface/60 text-xs font-semibold text-muted-foreground border-b border-border">
                      <th className="px-6 py-4">{t('name')}</th>
                      <th className="px-6 py-4">{t('category')}</th>
                      <th className="px-6 py-4">{t('userRole')}</th>
                      <th className="px-6 py-4">{t('joinedOn')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {memberships.map((m) => (
                      <tr key={m.id} className="hover:bg-white/[0.01] transition-colors">
                        <td className="px-6 py-4 text-xs font-bold text-foreground">
                          <span className="flex items-center gap-2">
                            {m.group?.flag && <span aria-hidden="true">{m.group.flag}</span>}
                            {m.group?.name || '—'}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-xs text-muted-foreground">{m.group?.category || '—'}</td>
                        <td className="px-6 py-4">
                          <span className="px-2 py-0.5 rounded-sm text-xs font-semibold border bg-accent/10 text-accent border-accent/20">
                            {groupRoleLabel(m.role)}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-xs text-muted-foreground">{formatDate(m.joined_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-muted-foreground">{t('adminNoGroupsJoined')}</div>
            )}
          </div>

          {/* Business pages owned by the user */}
          <div className="bg-background border border-border rounded-sm overflow-hidden">
            <div className="p-6 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground">{t('businessPagesTitle')}</h3>
            </div>
            {businesses.length > 0 ? (
              <div className="divide-y divide-border/40">
                {businesses.map((biz) => (
                  <div key={biz.id} className="p-6 flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-foreground flex items-center gap-2">
                        {biz.business_name || biz.name || '—'}
                        {biz.is_verified && <VerifiedBadge size={15} label={t('verified') || 'Verificado'} />}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {biz.category || '—'} · {formatDate(biz.created_at)}
                      </p>
                    </div>
                    <span className={statusClass(biz.status)}>{t(biz.status) || biz.status}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-muted-foreground">{t('noBusinessPages')}</div>
            )}
          </div>

          {/* Balances: real-money AI credits and in-app market coins are separate ledgers */}
          <div className="bg-background border border-border rounded-sm overflow-hidden">
            <div className="p-6 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground">{t('walletsTitle')}</h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-border/40">
              <div className="p-6">
                <div className="flex items-center gap-3 mb-4">
                  <div className="p-2 bg-accent/10 rounded-sm text-accent border border-accent/20">
                    <Sparkles size={16} />
                  </div>
                  <h4 className="text-xs font-semibold text-muted-foreground">{t('aiCredits')}</h4>
                </div>
                {creditWallet ? (
                  <>
                    <p className="text-2xl font-semibold text-foreground">{creditWallet.balance}</p>
                    <p className="text-xs text-muted-foreground mt-2">
                      {t('creditsPurchased')}: {creditWallet.lifetime_purchased} · {t('creditsConsumed')}: {creditWallet.lifetime_used}
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">{t('noWalletData')}</p>
                )}
              </div>
              <div className="p-6">
                <div className="flex items-center gap-3 mb-4">
                  <div className="p-2 bg-amber-500/10 rounded-sm text-amber-500 border border-amber-500/20">
                    <Coins size={16} />
                  </div>
                  <h4 className="text-xs font-semibold text-muted-foreground">{t('emigrantCoinsBalance')}</h4>
                </div>
                {marketWallet ? (
                  <>
                    <p className="text-2xl font-semibold text-foreground">{marketWallet.balance}</p>
                    <p className="text-xs text-muted-foreground mt-2">
                      {t('coinsEarned')}: {marketWallet.total_earned} · {t('coinsSpent')}: {marketWallet.total_spent}
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">{t('noWalletData')}</p>
                )}
              </div>
            </div>
          </div>

          {/* Latest content published by the user */}
          <div className="bg-background border border-border rounded-sm overflow-hidden">
            <div className="p-6 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground">{t('recentPostsTitle')}</h3>
            </div>
            {posts.length > 0 ? (
              <div className="divide-y divide-border/40">
                {posts.map((post) => (
                  <div key={post.id} className="p-6 flex items-start gap-4">
                    {post.image_url ? (
                      <img src={mediaSrc(post.image_url)} alt="" className="w-12 h-12 object-cover rounded-sm border border-border shrink-0" />
                    ) : (
                      <div className="w-12 h-12 bg-surface border border-border rounded-sm flex items-center justify-center shrink-0">
                        <FileText size={16} className="text-muted-foreground" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-foreground truncate">
                        {post.title || (post.content || '').slice(0, 60) || '—'}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {formatDate(post.created_at)}{post.is_turismo ? ` · ${t('turismo')}` : ''}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-muted-foreground">{t('noPostsFromUser')}</div>
            )}
          </div>

          {/* Moderation history */}
          <div className="bg-background border border-border rounded-sm overflow-hidden">
            <div className="p-6 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground">{t('reportsReceived')}</h3>
            </div>
            {reports.length > 0 ? (
              <div className="divide-y divide-border/40">
                {reports.map((report) => (
                  <div key={report.id} className="p-6 flex items-start gap-4">
                    <AlertTriangle size={16} className="text-amber-500 mt-0.5 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-foreground leading-relaxed">{report.reason || '—'}</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {formatDate(report.created_at)}{report.status ? ` · ${report.status}` : ''}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-muted-foreground">{t('noReportsReceived')}</div>
            )}
          </div>
        </div>
      </div>

      <AnimatePresence>
        {showWorkerConfirm && (
          <WorkerConfirmModal
            userId={userId}
            onClose={() => setShowWorkerConfirm(false)}
            onConfirmed={() => { setShowWorkerConfirm(false); setIsWorker(true); }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

export default AdminUserDetail;
