import React, { useState, useEffect } from 'react';
import { Loader2, Info, MapPin } from 'lucide-react';
import { motion } from 'motion/react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../lib/LanguageContext';
import logoImg from '../assets/images/regenerated_image_1778660882384.png';

// Google sign-in never provides continent/country (handle_new_user() reads those
// from raw_user_meta_data, which the email/password signup form populates via
// signUp({ options: { data } }) but Google's OAuth claims don't include). App.tsx
// gates on this for session.user.app_metadata.provider === 'google' profiles
// missing either field, so this only ever appears right after a first Google login.
export function CompleteProfilePage({ userId, onComplete }: { userId: string; onComplete: () => void }) {
  const { t } = useLanguage();
  const [continents, setContinents] = useState<any[]>([]);
  const [countries, setCountries] = useState<any[]>([]);
  const [continent, setContinent] = useState('');
  const [country, setCountry] = useState('');
  const [loadingLocations, setLoadingLocations] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchContinents();
  }, []);

  const fetchContinents = async () => {
    try {
      const { data, error } = await supabase.from('continents').select('*').order('name');
      if (error) throw error;
      setContinents(data || []);
    } catch (err) {
      console.error('Error fetching continents:', err);
    }
  };

  const fetchCountries = async (continentId: string) => {
    try {
      setLoadingLocations(true);
      const { data, error } = await supabase.from('countries').select('*').eq('continent_id', continentId).order('name');
      if (error) throw error;
      setCountries(data || []);
    } catch (err) {
      console.error('Error fetching countries:', err);
    } finally {
      setLoadingLocations(false);
    }
  };

  const handleContinentChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const continentName = e.target.value;
    const found = continents.find((c) => c.name === continentName);
    setContinent(continentName);
    setCountry('');
    if (found) fetchCountries(found.id);
    else setCountries([]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const { error } = await supabase.from('profiles').update({ continent, country }).eq('id', userId);
      if (error) throw error;
      onComplete();
    } catch (err: any) {
      setError(err.message || t('authError'));
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="max-w-md w-full"
      >
        <div className="flex items-center gap-3 mb-8 justify-center">
          <div className="w-10 h-10 bg-white rounded-sm border border-border flex items-center justify-center p-1.5">
            <img src={logoImg} alt={t('logoAlt')} className="w-full h-full object-contain" />
          </div>
          <span className="font-semibold text-lg text-foreground">HIMMIH</span>
        </div>

        <h1 className="mb-2 text-center text-2xl font-bold tracking-tight text-foreground">
          {t('completeProfileTitle')}
        </h1>
        <p className="text-xs sm:text-sm font-semibold text-muted-foreground mb-6 text-center leading-relaxed">
          {t('completeProfileSubtitle')}
        </p>

        {error && (
          <div className="p-3 mb-4 bg-accent/10 border border-accent/20 rounded-sm text-accent text-xs font-semibold flex items-center gap-2">
            <Info size={16} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-sm bg-surface border border-border focus-within:border-accent transition-all p-2.5">
              <label className="block text-xs font-semibold text-muted-foreground mb-1">{t('continent')}</label>
              <select
                required
                className="w-full bg-transparent text-xs font-semibold text-foreground outline-none cursor-pointer"
                value={continent}
                onChange={handleContinentChange}
              >
                <option value="" className="bg-surface">{t('selectContinent')}</option>
                {continents.map((c) => (
                  <option key={c.id} value={c.name} className="bg-surface">{c.name}</option>
                ))}
              </select>
            </div>

            <div className="rounded-sm bg-surface border border-border focus-within:border-accent transition-all p-2.5">
              <label className="block text-xs font-semibold text-muted-foreground mb-1">{t('country')}</label>
              <select
                required
                disabled={!continent || loadingLocations}
                className="w-full bg-transparent text-xs font-semibold text-foreground outline-none cursor-pointer disabled:opacity-40"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
              >
                <option value="" className="bg-surface">{t('selectCountry')}</option>
                {countries.map((c) => (
                  <option key={c.id} value={c.name} className="bg-surface">{c.name}</option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={saving || !continent || !country}
            className="w-full py-3.5 bg-accent text-accent-foreground font-semibold rounded-sm hover:bg-accent-hover transition-colors text-xs flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {saving ? <Loader2 className="animate-spin" size={16} /> : <MapPin size={16} />}
            {t('completeProfileCta')}
          </button>
        </form>
      </motion.div>
    </div>
  );
}
