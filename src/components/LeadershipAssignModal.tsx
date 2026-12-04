import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Search, Loader2, UserCheck, X } from 'lucide-react';
import { Avatar } from './Avatar';
import { supabase } from '../lib/supabase';
import { postgrestSearchTerm } from '../lib/textSecurity';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';

type AssignMode = 'appoint-leader' | 'replace-leader' | 'add-coordinator';

interface SearchResult {
  id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
  platform_role: string;
  leadership_city: string | null;
  leadership_country: { name: string } | null;
}

interface LeadershipAssignModalProps {
  mode: AssignMode;
  countryId: string;
  onClose: () => void;
  onSuccess: () => void;
}

export function LeadershipAssignModal({ mode, countryId, onClose, onSuccess }: LeadershipAssignModalProps) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [selectedUser, setSelectedUser] = useState<SearchResult | null>(null);
  const [city, setCity] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const q = postgrestSearchTerm(query);
    if (q.length < 2) {
      setResults([]);
      return;
    }
    setSearching(true);
    const timer = setTimeout(async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, username, avatar_url, platform_role, leadership_city, leadership_country:countries!leadership_country_id(name)')
        .or(`full_name.ilike.%${q}%,username.ilike.%${q}%`)
        .limit(8);
      if (!error) setResults((data as any) || []);
      setSearching(false);
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  const title = mode === 'appoint-leader' ? t('appointLeader')
    : mode === 'replace-leader' ? t('replaceLeader')
    : t('addCoordinator');

  const roleHint = (user: SearchResult) => {
    if (user.platform_role === 'leader') return `${t('platformRoleLeader')} — ${user.leadership_country?.name || ''}`;
    if (user.platform_role === 'coordinator') return `${t('platformRoleCoordinator')} — ${user.leadership_city || ''}, ${user.leadership_country?.name || ''}`;
    return null;
  };

  const handleConfirm = async () => {
    if (!selectedUser) return;
    if (mode === 'add-coordinator' && !city.trim()) return;

    setSubmitting(true);
    try {
      let error;
      if (mode === 'appoint-leader') {
        ({ error } = await supabase.rpc('appoint_national_leader', { p_country_id: countryId, p_user_id: selectedUser.id }));
      } else if (mode === 'replace-leader') {
        ({ error } = await supabase.rpc('replace_national_leader', { p_country_id: countryId, p_new_user_id: selectedUser.id }));
      } else {
        ({ error } = await supabase.rpc('add_coordinator', { p_country_id: countryId, p_user_id: selectedUser.id, p_city: city.trim() }));
      }
      if (error) throw error;
      addToast(t('profileSavedSuccessfully'), 'success');
      onSuccess();
      onClose();
    } catch (err: any) {
      addToast(err?.message || t('errorSavingProfile'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const canConfirm = !!selectedUser && (mode !== 'add-coordinator' || city.trim().length > 0);

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
        <motion.div
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0 bg-black/80 backdrop-blur-sm"
        />
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }}
          className="ui-liquid-dialog relative w-full max-w-md p-8"
        >
          <div className="flex items-center justify-between mb-6">
            <h3 className="ui-section-label">{title}</h3>
            <button onClick={onClose} className="p-1.5 text-muted-foreground hover:text-foreground transition-colors">
              <X size={20} />
            </button>
          </div>

          <div className="space-y-6">
            {!selectedUser ? (
              <div className="space-y-3">
                <div className="relative">
                  <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t('searchUserPlaceholder')}
                    autoFocus
                    className="w-full pl-11 pr-5 py-4 bg-input border border-border rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent/50 transition-all"
                  />
                </div>

                {searching && (
                  <div className="flex justify-center py-4">
                    <Loader2 size={18} className="animate-spin text-muted-foreground" />
                  </div>
                )}

                {!searching && query.trim().length >= 2 && results.length === 0 && (
                  <p className="text-xs text-muted-foreground text-center py-4">{t('noUsersFound')}</p>
                )}

                {!searching && results.length > 0 && (
                  <div className="space-y-1 max-h-72 overflow-y-auto">
                    {results.map((user) => (
                      <button
                        key={user.id}
                        onClick={() => setSelectedUser(user)}
                        className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-border transition-all text-left"
                      >
                        <Avatar src={user.avatar_url} alt={user.full_name || ''} userId={user.id} className="w-9 h-9 rounded-full shrink-0" />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-foreground truncate">{user.full_name || user.username}</p>
                          {roleHint(user) && (
                            <p className="text-xs text-error truncate">{t('alreadyHasRoleHint')}: {roleHint(user)}</p>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-6">
                <div className="flex items-center gap-3 p-4 bg-surface-2 rounded-xl">
                  <Avatar src={selectedUser.avatar_url} alt={selectedUser.full_name || ''} userId={selectedUser.id} className="w-10 h-10 rounded-full shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground truncate">{selectedUser.full_name || selectedUser.username}</p>
                    {roleHint(selectedUser) && (
                      <p className="text-xs text-error truncate">{t('alreadyHasRoleHint')}: {roleHint(selectedUser)}</p>
                    )}
                  </div>
                  <button onClick={() => setSelectedUser(null)} className="p-1.5 text-muted-foreground hover:text-foreground transition-colors shrink-0">
                    <X size={16} />
                  </button>
                </div>

                {mode === 'add-coordinator' && (
                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-slate-500 block opacity-70">{t('city')}</label>
                    <input
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder={t('leadershipCityPlaceholder')}
                      className="w-full px-5 py-4 bg-input border border-border rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent/50 transition-all"
                    />
                  </div>
                )}
              </div>
            )}

            <div className="flex gap-4 pt-2">
              <button onClick={onClose} className="flex-1 py-4 bg-surface-2 hover:bg-border text-foreground rounded-xl font-semibold text-sm transition-all active:scale-95 border border-border">
                {t('cancel')}
              </button>
              <button
                onClick={handleConfirm}
                disabled={!canConfirm || submitting}
                className={cn(
                  "flex-1 py-4 bg-cta text-cta-foreground font-semibold text-sm rounded-xl transition-all flex items-center justify-center gap-3 active:scale-95",
                  (!canConfirm || submitting) && "opacity-50"
                )}
              >
                {submitting ? <Loader2 className="animate-spin" size={18} /> : <UserCheck size={18} />}
                {t('confirm')}
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
