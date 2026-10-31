import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowLeft, Mail, Calendar, UserPlus, Repeat, Trash2, Pencil, Loader2, Check } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { DashCard } from '../dashboard/DashKit';
import { LeadershipAssignModal } from './LeadershipAssignModal';
import { CommunityManagementPanel } from './community/CommunityManagementPanel';
import '../dashboard/people.css';

interface LeaderRow {
  id: string;
  full_name: string | null;
  email: string | null;
  appointed_at: string | null;
}

interface CoordinatorRow {
  id: string;
  full_name: string | null;
  leadership_city: string | null;
  appointed_at: string | null;
}

interface AdminLeadershipCountryDetailProps {
  countryId: string;
  countryName: string;
  countryFlag: string;
  onBack: () => void;
}

export function AdminLeadershipCountryDetail({ countryId, countryName, countryFlag, onBack }: AdminLeadershipCountryDetailProps) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [leader, setLeader] = useState<LeaderRow | null>(null);
  const [coordinators, setCoordinators] = useState<CoordinatorRow[]>([]);
  const [assignModal, setAssignModal] = useState<'appoint-leader' | 'replace-leader' | 'add-coordinator' | null>(null);
  const [editingCoordinator, setEditingCoordinator] = useState<CoordinatorRow | null>(null);
  const [editCity, setEditCity] = useState('');
  const [confirmRemove, setConfirmRemove] = useState<{ type: 'leader' | 'coordinator'; id: string; label: string } | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  const fetchDetail = async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const [{ data: leaderRow, error: leaderError }, { data: coordRows, error: coordError }] = await Promise.all([
        supabase.from('profiles_private').select('id, full_name, email, appointed_at')
          .eq('leadership_country_id', countryId).eq('platform_role', 'leader').maybeSingle(),
        supabase.from('profiles').select('id, full_name, leadership_city, appointed_at')
          .eq('leadership_country_id', countryId).eq('platform_role', 'coordinator').order('leadership_city'),
      ]);
      // A failed read must not look like "no leader, no coordinators".
      if (leaderError || coordError) throw leaderError ?? coordError;
      setLeader(leaderRow || null);
      setCoordinators(coordRows || []);
    } catch (err) {
      console.error('Error loading the country leadership:', err);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDetail();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countryId]);

  const formatDate = (value?: string | null) => (value ? new Date(value).toLocaleDateString() : '—');

  const handleRemove = async () => {
    if (!confirmRemove) return;
    setActionLoading(true);
    try {
      const { error } = confirmRemove.type === 'leader'
        ? await supabase.rpc('remove_national_leader', { p_country_id: countryId })
        : await supabase.rpc('remove_coordinator', { p_user_id: confirmRemove.id });
      if (error) throw error;
      addToast(t('profileSavedSuccessfully'), 'success');
      setConfirmRemove(null);
      fetchDetail();
    } catch (err: any) {
      addToast(err?.message || t('errorSavingProfile'), 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSaveCity = async () => {
    if (!editingCoordinator || !editCity.trim()) return;
    setActionLoading(true);
    try {
      const { error } = await supabase.rpc('update_coordinator_city', {
        p_user_id: editingCoordinator.id,
        p_new_city: editCity.trim(),
      });
      if (error) throw error;
      addToast(t('profileSavedSuccessfully'), 'success');
      setEditingCoordinator(null);
      fetchDetail();
    } catch (err: any) {
      addToast(err?.message || t('errorSavingProfile'), 'error');
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="dash-grid dash-people">
      <DashCard span={12} index={0}>
        <div className="people-bar">
          <button type="button" className="dash-btn" onClick={onBack}>
            <ArrowLeft size={15} aria-hidden="true" /> {t('back')}
          </button>
        </div>
        <div className="people-identity">
          <span className="people-flag" aria-hidden="true">{countryFlag}</span>
          <div className="people-who">
            <h2 className="people-name">{countryName}</h2>
          </div>
        </div>
      </DashCard>

      {loading ? (
        <>
          <div className="dash-skeleton dash-span-6" style={{ height: 200 }} aria-busy="true" />
          <div className="dash-skeleton dash-span-6" style={{ height: 200 }} />
          <div className="dash-skeleton dash-span-12" style={{ height: 240 }} />
        </>
      ) : (
        <>
          {loadFailed ? (
            <DashCard span={12} index={1}>
              <p className="people-error text-error" role="alert">
                {t('adminDashLoadError')}
                <button type="button" className="dash-btn" onClick={() => void fetchDetail()}>{t('tryAgain')}</button>
              </p>
            </DashCard>
          ) : (
            <>
              {/* National Leader card */}
              <DashCard span={6} index={1} title={t('nationalLeaderCard')}>
                {leader ? (
                  <>
                    <p className="dash-figure dash-figure--text">{leader.full_name || '—'}</p>
                    <dl className="people-facts">
                      <div className="people-fact">
                        <dt><Mail size={12} aria-hidden="true" /> {t('email')}</dt>
                        <dd>{leader.email || '—'}</dd>
                      </div>
                      <div className="people-fact">
                        <dt><Calendar size={12} aria-hidden="true" /> {t('appointedOnLabel')}</dt>
                        <dd>{formatDate(leader.appointed_at)}</dd>
                      </div>
                    </dl>
                    <div className="dash-actions">
                      <button type="button" className="dash-btn" onClick={() => setAssignModal('replace-leader')}>
                        <Repeat size={15} aria-hidden="true" /> {t('replaceLeader')}
                      </button>
                      <button type="button" className="dash-btn" onClick={() => setConfirmRemove({ type: 'leader', id: leader.id, label: leader.full_name || '' })}>
                        <Trash2 size={15} aria-hidden="true" /> {t('remove')}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="dash-empty">{t('noLeaderAssigned')}</p>
                    <div className="dash-actions people-center">
                      <button type="button" className="dash-btn dash-btn--ink" onClick={() => setAssignModal('appoint-leader')}>
                        <UserPlus size={15} aria-hidden="true" /> {t('appointLeader')}
                      </button>
                    </div>
                  </>
                )}
              </DashCard>

              {/* Coordinators */}
              <DashCard span={6} index={2} title={t('coordinatorsListTitle')}
                action={(
                  <button type="button" className="dash-btn dash-btn--ink" onClick={() => setAssignModal('add-coordinator')}>
                    <UserPlus size={15} aria-hidden="true" /> {t('addCoordinator')}
                  </button>
                )}>
                {coordinators.length === 0 ? (
                  <p className="dash-empty">{t('noCoordinatorsYet')}</p>
                ) : (
                  <ul className="dash-rows">
                    {coordinators.map((c) => (
                      <li key={c.id} className="dash-row dash-row--wrap">
                        <span className="dash-row-main">
                          <span className="dash-row-title">{c.leadership_city}</span>
                          <span className="dash-row-desc">{c.full_name || '—'} · {formatDate(c.appointed_at)}</span>
                        </span>
                        <span className="dash-row-actions">
                          <button
                            type="button"
                            className="dash-icon-btn"
                            onClick={() => { setEditingCoordinator(c); setEditCity(c.leadership_city || ''); }}
                            title={t('edit')}
                            aria-label={`${t('edit')}: ${c.full_name || c.leadership_city || ''}`}
                          >
                            <Pencil size={14} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="dash-icon-btn"
                            onClick={() => setConfirmRemove({ type: 'coordinator', id: c.id, label: c.full_name || '' })}
                            title={t('remove')}
                            aria-label={`${t('remove')}: ${c.full_name || c.leadership_city || ''}`}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </DashCard>
            </>
          )}

          {/* Community Management, scoped to this country. `forcedCountryId`
              pins CommunityManagementPanel here — it never shows its own
              global/country picker inside a page that already IS one country's
              detail view. `useUrlState={false}` keeps its internal tab/country
              selection in local state rather than the URL's `?tab=` param,
              which AdminPage's own sidebar already owns (it would otherwise
              silently navigate the sidebar away from Leadership the moment a
              community sub-tab were opened here). */}
          <DashCard span={12} index={3} title={t('communityManagement')}>
            <CommunityManagementPanel
              embedded
              useUrlState={false}
              forcedCountryId={countryId}
              forcedCountryName={countryName}
            />
          </DashCard>
        </>
      )}

      {assignModal && (
        <LeadershipAssignModal
          mode={assignModal}
          countryId={countryId}
          onClose={() => setAssignModal(null)}
          onSuccess={fetchDetail}
        />
      )}

      {/* Edit coordinator city modal */}
      <AnimatePresence>
        {editingCoordinator && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setEditingCoordinator(null)} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="ui-liquid-dialog relative w-full max-w-sm p-8">
              <h3 className="text-xl font-semibold tracking-tight text-foreground mb-6">{t('editCoordinatorCity')}</h3>
              <input
                type="text"
                value={editCity}
                onChange={(e) => setEditCity(e.target.value)}
                placeholder={t('leadershipCityPlaceholder')}
                autoFocus
                className="w-full px-5 py-4 bg-border border border-border rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent/50 transition-all"
              />
              <div className="flex gap-4 pt-6">
                <button onClick={() => setEditingCoordinator(null)} className="flex-1 py-4 bg-border hover:bg-surface-2 text-foreground rounded-xl font-semibold text-sm transition-all active:scale-95 border border-border">
                  {t('cancel')}
                </button>
                <button
                  onClick={handleSaveCity}
                  disabled={!editCity.trim() || actionLoading}
                  className="flex-1 py-4 bg-cta text-cta-foreground font-semibold text-sm rounded-xl transition-all flex items-center justify-center gap-3 active:scale-95 disabled:opacity-50"
                >
                  {actionLoading ? <Loader2 className="animate-spin" size={18} /> : <Check size={18} />} {t('saveCoordinatorCity')}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Confirm remove modal */}
      <AnimatePresence>
        {confirmRemove && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setConfirmRemove(null)} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="ui-liquid-dialog relative w-full max-w-sm p-8">
              <h3 className="text-xl font-semibold tracking-tight text-foreground mb-3">
                {confirmRemove.type === 'leader' ? t('confirmRemoveLeader') : t('confirmRemoveCoordinator')}
              </h3>
              <p className="text-sm text-muted-foreground mb-6">{confirmRemove.label}</p>
              <div className="flex gap-4">
                <button onClick={() => setConfirmRemove(null)} className="flex-1 py-4 bg-border hover:bg-surface-2 text-foreground rounded-xl font-semibold text-sm transition-all active:scale-95 border border-border">
                  {t('cancel')}
                </button>
                <button
                  onClick={handleRemove}
                  disabled={actionLoading}
                  className="flex-1 py-4 bg-cta hover:opacity-90 text-cta-foreground font-semibold text-sm rounded-xl transition-all flex items-center justify-center gap-3 active:scale-95 disabled:opacity-50"
                >
                  {actionLoading ? <Loader2 className="animate-spin" size={18} /> : <Trash2 size={18} />} {t('remove')}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
