import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowLeft, Crown, MapPin, Mail, Calendar, UserPlus, Repeat, Trash2, Pencil, Loader2, X, Check, Users2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { LeadershipAssignModal } from './LeadershipAssignModal';
import { CommunityManagementPanel } from './community/CommunityManagementPanel';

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
  const [leader, setLeader] = useState<LeaderRow | null>(null);
  const [coordinators, setCoordinators] = useState<CoordinatorRow[]>([]);
  const [assignModal, setAssignModal] = useState<'appoint-leader' | 'replace-leader' | 'add-coordinator' | null>(null);
  const [editingCoordinator, setEditingCoordinator] = useState<CoordinatorRow | null>(null);
  const [editCity, setEditCity] = useState('');
  const [confirmRemove, setConfirmRemove] = useState<{ type: 'leader' | 'coordinator'; id: string; label: string } | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  const fetchDetail = async () => {
    setLoading(true);
    const [{ data: leaderRow }, { data: coordRows }] = await Promise.all([
      supabase.from('profiles_private').select('id, full_name, email, appointed_at')
        .eq('leadership_country_id', countryId).eq('platform_role', 'leader').maybeSingle(),
      supabase.from('profiles').select('id, full_name, leadership_city, appointed_at')
        .eq('leadership_country_id', countryId).eq('platform_role', 'coordinator').order('leadership_city'),
    ]);
    setLeader(leaderRow || null);
    setCoordinators(coordRows || []);
    setLoading(false);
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
    <div className="space-y-8">
      <button onClick={onBack} className="flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors">
        <ArrowLeft size={16} /> {t('back')}
      </button>

      <div className="flex items-center gap-4">
        <span className="text-3xl">{countryFlag}</span>
        <h2 className="text-xl font-semibold text-foreground">{countryName}</h2>
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 size={24} className="animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
          {/* National Leader card */}
          <div className="bg-background border border-border rounded-sm overflow-hidden">
            <div className="p-6 border-b border-border flex items-center gap-3">
              <Crown size={16} className="text-accent" />
              <h3 className="text-sm font-semibold text-foreground">{t('nationalLeaderCard')}</h3>
            </div>
            <div className="p-6">
              {leader ? (
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-foreground">{leader.full_name || '—'}</p>
                    <p className="text-xs text-muted-foreground flex items-center gap-1.5"><Mail size={12} /> {leader.email || '—'}</p>
                    <p className="text-xs text-muted-foreground flex items-center gap-1.5"><Calendar size={12} /> {t('appointedOnLabel')}: {formatDate(leader.appointed_at)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setAssignModal('replace-leader')}
                      className="flex items-center gap-2 px-4 py-2.5 bg-accent/10 hover:bg-accent/20 text-accent border border-accent/20 rounded-sm text-xs font-semibold transition-all"
                    >
                      <Repeat size={14} /> {t('replaceLeader')}
                    </button>
                    <button
                      onClick={() => setConfirmRemove({ type: 'leader', id: leader.id, label: leader.full_name || '' })}
                      className="flex items-center gap-2 px-4 py-2.5 bg-red-500/10 hover:bg-red-500/20 text-red-500 border border-red-500/20 rounded-sm text-xs font-semibold transition-all"
                    >
                      <Trash2 size={14} /> {t('remove')}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-4">
                  <p className="text-sm text-muted-foreground">{t('noLeaderAssigned')}</p>
                  <button
                    onClick={() => setAssignModal('appoint-leader')}
                    className="flex items-center gap-2 px-4 py-2.5 bg-accent text-accent-foreground rounded-sm text-xs font-semibold transition-all hover:opacity-90"
                  >
                    <UserPlus size={14} /> {t('appointLeader')}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Coordinators */}
          <div className="bg-background border border-border rounded-sm overflow-hidden">
            <div className="p-6 border-b border-border flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <MapPin size={16} className="text-accent" />
                <h3 className="text-sm font-semibold text-foreground">{t('coordinatorsListTitle')}</h3>
              </div>
              <button
                onClick={() => setAssignModal('add-coordinator')}
                className="flex items-center gap-2 px-4 py-2.5 bg-accent text-accent-foreground rounded-sm text-xs font-semibold transition-all hover:opacity-90"
              >
                <UserPlus size={14} /> {t('addCoordinator')}
              </button>
            </div>

            {coordinators.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground">{t('noCoordinatorsYet')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="bg-surface/60 text-xs font-semibold text-muted-foreground border-b border-border">
                      <th className="px-6 py-3">{t('city')}</th>
                      <th className="px-6 py-3">{t('name')}</th>
                      <th className="px-6 py-3">{t('appointedOnLabel')}</th>
                      <th className="px-6 py-3 text-right">&nbsp;</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {coordinators.map((c) => (
                      <tr key={c.id}>
                        <td className="px-6 py-4 text-sm font-semibold text-foreground">{c.leadership_city}</td>
                        <td className="px-6 py-4 text-sm text-foreground">{c.full_name || '—'}</td>
                        <td className="px-6 py-4 text-xs text-muted-foreground">{formatDate(c.appointed_at)}</td>
                        <td className="px-6 py-4">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              onClick={() => { setEditingCoordinator(c); setEditCity(c.leadership_city || ''); }}
                              className="p-2 hover:bg-accent/10 text-accent border border-transparent hover:border-accent/20 rounded-sm active:scale-95 transition-all"
                              title={t('edit')}
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              onClick={() => setConfirmRemove({ type: 'coordinator', id: c.id, label: c.full_name || '' })}
                              className="p-2 hover:bg-red-500/10 text-red-500 border border-transparent hover:border-red-500/20 rounded-sm active:scale-95 transition-all"
                              title={t('remove')}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Community Management, scoped to this country. `forcedCountryId`
              pins CommunityManagementPanel here — it never shows its own
              global/country picker inside a page that already IS one country's
              detail view. `useUrlState={false}` keeps its internal tab/country
              selection in local state rather than the URL's `?tab=` param,
              which AdminPage's own sidebar already owns (it would otherwise
              silently navigate the sidebar away from Leadership the moment a
              community sub-tab were opened here). */}
          <div className="bg-background border border-border rounded-sm overflow-hidden">
            <div className="p-6 border-b border-border flex items-center gap-3">
              <Users2 size={16} className="text-accent" />
              <h3 className="text-sm font-semibold text-foreground">{t('communityManagement')}</h3>
            </div>
            <div className="p-6">
              <CommunityManagementPanel
                embedded
                useUrlState={false}
                forcedCountryId={countryId}
                forcedCountryName={countryName}
              />
            </div>
          </div>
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
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="relative w-full max-w-sm bg-surface-2 border border-border rounded-2xl p-8">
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
                  className="flex-1 py-4 bg-accent text-accent-foreground font-semibold text-sm rounded-xl transition-all flex items-center justify-center gap-3 active:scale-95 disabled:opacity-50"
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
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="relative w-full max-w-sm bg-surface-2 border border-border rounded-2xl p-8">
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
                  className="flex-1 py-4 bg-red-500/10 hover:bg-red-500/20 text-red-500 border border-red-500/20 font-semibold text-sm rounded-xl transition-all flex items-center justify-center gap-3 active:scale-95 disabled:opacity-50"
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
