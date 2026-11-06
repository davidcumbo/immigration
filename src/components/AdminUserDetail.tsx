import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, Globe, MapPin, Calendar, Hash, Languages, Users, Building2,
  Sparkles, Coins, FileText, MessageSquare, CheckCircle2, XCircle, Ban, Trash2,
  User as UserIcon, Camera, Crosshair, ExternalLink, Loader2, UserCog, X
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Avatar } from './Avatar';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import { createWorker } from '../lib/financeClient';
import { VerifiedBadge } from './VerifiedBadge';
import { DashCard, DashFigure } from '../dashboard/DashKit';
import { statusChipClass } from './console/consoleUi';
import '../dashboard/people.css';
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
        {error && <p className="text-xs font-semibold text-error mt-2" role="alert">{t('incorrectWord') || 'Palavra incorreta'}</p>}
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

/** A figure that counts up when it is a number, and is written as it came when it is not (a dash, a text). */
function Figure({ value, format }: { value: unknown; format: (value: number) => string }) {
  return typeof value === 'number' && Number.isFinite(value)
    ? <DashFigure value={value} format={format} small />
    : <p className="dash-figure dash-figure--sm">{value === null || value === undefined || value === '' ? '—' : String(value)}</p>;
}

export function AdminUserDetail({ userId, onBack, onMessage, onAction, refreshKey = 0, canManageWorkers = false }: AdminUserDetailProps) {
  const { t, language } = useLanguage();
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

  const number = (value: number) => new Intl.NumberFormat(language, { maximumFractionDigits: 2 }).format(value);

  const groupRoleLabel = (role?: string | null) => {
    if (role === 'admin') return t('groupRoleAdmin');
    if (role === 'moderator') return t('groupRoleModerator');
    return t('groupRoleMember');
  };

  if (loading) {
    return (
      <div className="dash-grid dash-people" aria-busy="true">
        <div className="dash-skeleton dash-span-12" style={{ height: 190 }} />
        <div className="dash-skeleton dash-span-12" style={{ height: 96 }} />
        <div className="dash-skeleton dash-span-6" style={{ height: 300 }} />
        <div className="dash-skeleton dash-span-6" style={{ height: 300 }} />
        <div className="dash-skeleton dash-span-12" style={{ height: 220 }} />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="dash-grid dash-people">
        <DashCard span={12}>
          <p className="dash-empty">{t('userNotFound')}</p>
          <div className="dash-actions people-center">
            <button type="button" className="dash-btn" onClick={onBack}>
              <ArrowLeft size={15} aria-hidden="true" /> {t('backToUsers')}
            </button>
          </div>
        </DashCard>
      </div>
    );
  }

  const infoRows = [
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

  const photoDemand = pendingDemand('photo');
  const gpsDemand = pendingDemand('gps');
  const roleName = profile.platform_role === 'leader'
    ? t('platformRoleLeader')
    : profile.platform_role === 'coordinator' ? t('platformRoleCoordinator') : t('platformRoleUser');
  let order = 0;
  const next = () => order++;

  return (
    <div className="dash-grid dash-people">
      {/* The person, with the same actions the list offers */}
      <DashCard span={12} index={next()}>
        <div className="people-bar">
          <button type="button" className="dash-btn" onClick={onBack}>
            <ArrowLeft size={15} aria-hidden="true" /> {t('backToUsers')}
          </button>
          <div className="people-actions">
            <button type="button" className="dash-icon-btn" onClick={() => onMessage(profile)} title={t('sendMessage')} aria-label={t('sendMessage')}>
              <MessageSquare size={15} aria-hidden="true" />
            </button>
            {profile.status === 'active' ? (
              <button type="button" className="dash-icon-btn" onClick={() => onAction(profile.id, 'deactivate')} title={t('deactivate')} aria-label={t('deactivate')}>
                <XCircle size={15} aria-hidden="true" />
              </button>
            ) : (
              <button type="button" className="dash-icon-btn" onClick={() => onAction(profile.id, 'activate')} title={t('activate')} aria-label={t('activate')}>
                <CheckCircle2 size={15} aria-hidden="true" />
              </button>
            )}
            <button type="button" className="dash-icon-btn" onClick={() => onAction(profile.id, 'ban')} title={t('ban')} aria-label={t('ban')}>
              <Ban size={15} aria-hidden="true" />
            </button>
            <button type="button" className="dash-icon-btn" onClick={() => onAction(profile.id, 'delete')} title={t('delete')} aria-label={t('delete')}>
              <Trash2 size={15} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="people-identity">
          <Avatar src={profile.avatar_url} alt="" className="people-avatar" />
          <div className="people-who">
            <h2 className="people-name">{profile.full_name || t('user')}</h2>
            <p className="dash-card-desc">{profile.email || '—'}</p>
            <div className="people-chips">
              <span className="dash-chip">{profile.role === 'admin' ? t('admin') : (profile.role || t('user'))}</span>
              <span className={statusChipClass(profile.status)}>{t(profile.status) || profile.status}</span>
              {profile.is_banned && <span className="dash-chip dash-chip--bad">{t('banned')}</span>}
            </div>
          </div>
        </div>

        {/* Forced compliance — the demand locks the user's app until fulfilled */}
        <div className="dash-actions">
          {canManageWorkers && (
            isWorker ? (
              <Link to="/?tab=financial" className="dash-btn">
                <UserCog size={15} aria-hidden="true" /> {t('viewWorkerPermissions') || 'Ver Permissões de Funcionário'}
              </Link>
            ) : (
              <button type="button" className="dash-btn dash-btn--ink" onClick={() => setShowWorkerConfirm(true)} title={t('addAsWorker') || 'Adicionar como Funcionário'}>
                <UserCog size={15} aria-hidden="true" /> {t('addAsWorker') || 'Adicionar como Funcionário'}
              </button>
            )
          )}
          <button
            type="button"
            className={cn('dash-btn', photoDemand && 'dash-btn--accent')}
            onClick={() => (photoDemand ? cancelCompliance(photoDemand.id) : requestCompliance('photo'))}
            disabled={demandBusy !== null}
            title={photoDemand ? t('cancelPhotoDemand') : t('forcePhotoUpdate')}
          >
            {demandBusy === 'photo'
              ? <Loader2 className="animate-spin" size={15} aria-hidden="true" />
              : photoDemand ? <XCircle size={15} aria-hidden="true" /> : <Camera size={15} aria-hidden="true" />}
            {photoDemand ? t('cancelPhotoDemand') : t('forcePhotoUpdate')}
          </button>
          <button
            type="button"
            className={cn('dash-btn', gpsDemand && 'dash-btn--accent')}
            onClick={() => (gpsDemand ? cancelCompliance(gpsDemand.id) : requestCompliance('gps'))}
            disabled={demandBusy !== null}
            title={gpsDemand ? t('cancelGpsDemand') : t('forceGpsShare')}
          >
            {demandBusy === 'gps'
              ? <Loader2 className="animate-spin" size={15} aria-hidden="true" />
              : gpsDemand ? <XCircle size={15} aria-hidden="true" /> : <Crosshair size={15} aria-hidden="true" />}
            {gpsDemand ? t('cancelGpsDemand') : t('forceGpsShare')}
          </button>
        </div>
      </DashCard>

      <div className="people-stats people-stats--4">
        {stats.map((stat) => (
          <DashCard key={stat.label} index={next()} title={stat.label}
            action={<span className="people-ico"><stat.icon size={15} aria-hidden="true" /></span>}>
            <Figure value={stat.value} format={number} />
          </DashCard>
        ))}
      </div>

      <DashCard span={6} index={next()} title={t('profileInfo')}>
        <dl className="people-facts">
          {infoRows.map((row) => (
            <div key={row.label} className={cn('people-fact', row.mono && 'people-fact--mono')}>
              <dt><row.icon size={12} aria-hidden="true" /> {row.label}</dt>
              <dd>{row.value || '—'}</dd>
            </div>
          ))}
        </dl>
      </DashCard>

      {/* Verification demands + location evidence */}
      <DashCard span={6} index={next()} title={t('verificationAndLocation')} description={t('verificationHint')}>
        <div className="people-panels">
          <div className="people-panel">
            <p className="people-panel-label"><MapPin size={13} aria-hidden="true" /> {t('lastGpsLocation')}</p>
            {lastLocation ? (
              <>
                <p className="people-value people-mono">
                  {Number(lastLocation.latitude).toFixed(5)}, {Number(lastLocation.longitude).toFixed(5)}
                </p>
                <p className="dash-card-desc">
                  {t('accuracy')}: {lastLocation.accuracy_meters ? `${Math.round(lastLocation.accuracy_meters)} m` : '—'}
                  {' · '}{formatDateTime(lastLocation.captured_at)}
                </p>
                {lastLocation.client_country && (
                  <p className="dash-card-desc">{t('ipCountry')}: {lastLocation.client_country}</p>
                )}
                <a
                  href={`https://www.google.com/maps?q=${lastLocation.latitude},${lastLocation.longitude}`}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="dash-btn"
                >
                  <ExternalLink size={13} aria-hidden="true" /> {t('openInMaps')}
                </a>
              </>
            ) : (
              <p className="dash-card-desc">{t('locationNotRegistered')}</p>
            )}
          </div>

          <div className="people-panel">
            <p className="people-panel-label"><Camera size={13} aria-hidden="true" /> {t('lastPhotoEvidence')}</p>
            {evidenceUrl ? (
              <img src={mediaSrc(evidenceUrl)} alt={t('lastPhotoEvidence')} className="people-evidence" />
            ) : (
              <p className="dash-card-desc">{t('noPhotoEvidence')}</p>
            )}
          </div>
        </div>

        {demands.length > 0 && (
          <ul className="dash-rows">
            {demands.map((demand) => (
              <li key={demand.id} className="dash-row dash-row--wrap">
                <span className="people-ico">
                  {demand.demand_type === 'photo' ? <Camera size={14} aria-hidden="true" /> : <Crosshair size={14} aria-hidden="true" />}
                </span>
                <span className="dash-row-main">
                  <span className="dash-row-title">
                    {demand.demand_type === 'photo' ? t('forcePhotoUpdate') : t('forceGpsShare')}
                  </span>
                  <span className="dash-row-desc people-wrap">
                    {formatDateTime(demand.requested_at)}
                    {demand.fulfilled_at && ` · ${t('fulfilledAt')} ${formatDateTime(demand.fulfilled_at)}`}
                  </span>
                </span>
                <span className="dash-row-actions">
                  <span className={cn(
                    'dash-chip',
                    demand.status === 'pending' && 'dash-chip--accent',
                    demand.status === 'fulfilled' && 'dash-chip--good'
                  )}>
                    {demand.status === 'pending' ? t('demandPending')
                      : demand.status === 'fulfilled' ? t('demandFulfilled')
                      : t('demandCancelledLabel')}
                  </span>
                  {demand.status === 'pending' && (
                    <button
                      type="button"
                      className="dash-icon-btn"
                      onClick={() => cancelCompliance(demand.id)}
                      disabled={demandBusy !== null}
                      title={t('cancelDemand')}
                      aria-label={t('cancelDemand')}
                    >
                      {demandBusy === demand.id ? <Loader2 className="animate-spin" size={14} aria-hidden="true" /> : <XCircle size={14} aria-hidden="true" />}
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DashCard>

      {/* Platform role (Leadership module) */}
      <DashCard span={6} index={next()} title={t('platformRoleSectionTitle')}>
        <p className="dash-figure dash-figure--text">{roleName}</p>
        {(profile.platform_role === 'leader' || profile.platform_role === 'coordinator') && (
          <dl className="people-facts">
            <div className="people-fact">
              <dt>{t('country')}</dt>
              <dd>{profile.leadership_country?.name || '—'}</dd>
            </div>
            {profile.platform_role === 'coordinator' && (
              <div className="people-fact">
                <dt>{t('city')}</dt>
                <dd>{profile.leadership_city || '—'}</dd>
              </div>
            )}
          </dl>
        )}
      </DashCard>

      {/* Balances: real-money AI credits and in-app market coins are separate ledgers */}
      <DashCard span={6} index={next()} title={t('walletsTitle')}>
        <div className="people-panels">
          <div className="people-panel">
            <p className="people-panel-label"><Sparkles size={13} aria-hidden="true" /> {t('aiCredits')}</p>
            {creditWallet ? (
              <>
                <Figure value={creditWallet.balance} format={number} />
                <p className="dash-card-desc">
                  {t('creditsPurchased')}: {creditWallet.lifetime_purchased} · {t('creditsConsumed')}: {creditWallet.lifetime_used}
                </p>
              </>
            ) : (
              <p className="dash-card-desc">{t('noWalletData')}</p>
            )}
          </div>
          <div className="people-panel">
            <p className="people-panel-label"><Coins size={13} aria-hidden="true" /> {t('emigrantCoinsBalance')}</p>
            {marketWallet ? (
              <>
                <Figure value={marketWallet.balance} format={number} />
                <p className="dash-card-desc">
                  {t('coinsEarned')}: {marketWallet.total_earned} · {t('coinsSpent')}: {marketWallet.total_spent}
                </p>
              </>
            ) : (
              <p className="dash-card-desc">{t('noWalletData')}</p>
            )}
          </div>
        </div>
      </DashCard>

      {/* Immigration journey profile */}
      <DashCard span={12} index={next()} title={t('journeyProfileTitle')}>
        {journeyFields.length > 0 ? (
          <dl className="people-facts">
            {journeyFields.map((field) => (
              <div key={field.label} className="people-fact">
                <dt>{field.label}</dt>
                <dd>{field.value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="dash-empty">{t('noJourneyProfile')}</p>
        )}
      </DashCard>

      {/* Community groups the user belongs to */}
      <DashCard span={6} index={next()} title={t('groupsMembership')}
        description={`${memberships.length} ${memberships.length === 1 ? t('groupSingular') : t('groups')}`}>
        {memberships.length > 0 ? (
          <ul className="dash-rows">
            {memberships.map((m) => (
              <li key={m.id} className="dash-row dash-row--wrap">
                <span className="dash-row-main">
                  <span className="dash-row-title">
                    {m.group?.flag && <span aria-hidden="true">{m.group.flag} </span>}
                    {m.group?.name || '—'}
                  </span>
                  <span className="dash-row-desc">{m.group?.category || '—'}</span>
                </span>
                <span className="dash-row-actions">
                  <span className="dash-chip">{groupRoleLabel(m.role)}</span>
                  <span className="dash-row-meta">{t('joinedOn')} {formatDate(m.joined_at)}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="dash-empty">{t('adminNoGroupsJoined')}</p>
        )}
      </DashCard>

      {/* Business pages owned by the user */}
      <DashCard span={6} index={next()} title={t('businessPagesTitle')}>
        {businesses.length > 0 ? (
          <ul className="dash-rows">
            {businesses.map((biz) => (
              <li key={biz.id} className="dash-row dash-row--wrap">
                <span className="dash-row-main">
                  <span className="dash-row-title inline-flex items-center gap-1.5">
                    {biz.business_name || biz.name || '—'}
                    {biz.is_verified && <VerifiedBadge size={15} label={t('verified') || 'Verificado'} />}
                  </span>
                  <span className="dash-row-desc">{biz.category || '—'} · {formatDate(biz.created_at)}</span>
                </span>
                <span className="dash-row-actions">
                  <span className={statusChipClass(biz.status)}>{t(biz.status) || biz.status}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="dash-empty">{t('noBusinessPages')}</p>
        )}
      </DashCard>

      {/* Latest content published by the user */}
      <DashCard span={6} index={next()} title={t('recentPostsTitle')}>
        {posts.length > 0 ? (
          <ul className="dash-rows">
            {posts.map((post) => (
              <li key={post.id} className="dash-row">
                {post.image_url ? (
                  <img src={mediaSrc(post.image_url)} alt="" className="dash-thumb" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                ) : (
                  <span className="dash-thumb people-thumb-empty"><FileText size={16} aria-hidden="true" /></span>
                )}
                <span className="dash-row-main">
                  <span className="dash-row-title">{post.title || (post.content || '').slice(0, 60) || '—'}</span>
                  <span className="dash-row-desc">{formatDate(post.created_at)}{post.is_turismo ? ` · ${t('turismo')}` : ''}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="dash-empty">{t('noPostsFromUser')}</p>
        )}
      </DashCard>

      {/* Moderation history */}
      <DashCard span={6} index={next()} title={t('reportsReceived')}>
        {reports.length > 0 ? (
          <ul className="dash-rows">
            {reports.map((report) => (
              <li key={report.id} className="dash-row dash-row--wrap">
                <span className="dash-row-main">
                  <span className="dash-row-title people-wrap">{report.reason || '—'}</span>
                  <span className="dash-row-desc">{formatDate(report.created_at)}</span>
                </span>
                {report.status && (
                  <span className="dash-row-actions"><span className="dash-chip">{t(report.status) || report.status}</span></span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="dash-empty">{t('noReportsReceived')}</p>
        )}
      </DashCard>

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
