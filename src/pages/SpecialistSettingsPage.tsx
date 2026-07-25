import React, { useState, useEffect } from 'react';
import { 
  Building2, 
  MapPin, 
  Globe, 
  Briefcase, 
  Image as ImageIcon, 
  Loader2, 
  Save, 
  ChevronRight, 
  Mail, 
  Smartphone, 
  Check,
  AlertCircle,
  ArrowLeft,
  Layout
} from 'lucide-react';
import { motion } from 'motion/react';
import { Avatar } from '../components/Avatar';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { uploadToR2 } from '../lib/storage';
import { useAuth } from '../lib/AuthContext';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { SettingsSkeleton } from '../components/ui/Skeleton';

export function SpecialistSettingsPage() {
  const { t, translateValue } = useLanguage();
  const { addToast } = useToast();
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [activeSection, setActiveSection] = useState<'info' | 'contact' | 'appearance'>('info');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [isUploading, setIsUploading] = useState({ logo: false, cover: false });
  const [continents, setContinents] = useState<any[]>([]);
  const [countries, setCountries] = useState<any[]>([]);
  const [loadingLocations, setLoadingLocations] = useState(false);

  const [formData, setFormData] = useState({
    bio: '',
    address: '',
    email: '',
    phone: '',
    logo_url: '',
    cover_url: '',
    continent_id: '',
    country_id: ''
  });
  const [originalData, setOriginalData] = useState<any>(null);

  useEffect(() => {
    if (user) {
      fetchBusinessProfile();
    }
  }, [user]);

  const fetchBusinessProfile = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('business_profiles')
        .select('*')
        .eq('owner_id', user?.id)
        .maybeSingle();

      if (error) throw error;
      
      if (!data) {
        addToast(t('noBusinessProfileFound') || 'Perfil de especialista não encontrado.', 'error');
        navigate('/profile');
        return;
      }

      const initialValues = {
        bio: data.bio || '',
        address: data.address || '',
        email: data.email || '',
        phone: data.phone || '',
        logo_url: data.logo_url || '',
        cover_url: data.cover_url || '',
        continent_id: data.continent_id || '',
        country_id: data.country_id || ''
      };

      setFormData(initialValues);
      setOriginalData(initialValues);

      if (data.continent_id) {
        fetchCountries(data.continent_id);
      }
    } catch (err) {
      console.error('Error fetching business profile:', err);
      addToast(t('errorLoadingBusinessProfile'), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchContinents();
  }, []);

  const fetchContinents = async () => {
    try {
      const { data, error } = await supabase
        .from('continents')
        .select('*')
        .order('name');
      if (error) throw error;
      setContinents(data || []);
    } catch (err) {
      console.error('Error fetching continents:', err);
    }
  };

  const fetchCountries = async (continentId: any) => {
    try {
      setLoadingLocations(true);
      const { data, error } = await supabase
        .from('countries')
        .select('*')
        .eq('continent_id', continentId)
        .order('name');
      if (error) throw error;
      setCountries(data || []);
    } catch (err) {
      console.error('Error fetching countries:', err);
    } finally {
      setLoadingLocations(false);
    }
  };

  const handleContinentChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const continentId = e.target.value;
    setFormData({ ...formData, continent_id: continentId, country_id: '' });
    if (continentId) {
      fetchCountries(continentId);
    } else {
      setCountries([]);
    }
  };

  // Auto-save logic
  useEffect(() => {
    const timer = setTimeout(() => {
      if (originalData && (
        formData.bio !== originalData.bio ||
        formData.address !== originalData.address ||
        formData.email !== originalData.email ||
        formData.phone !== originalData.phone ||
        formData.logo_url !== originalData.logo_url ||
        formData.cover_url !== originalData.cover_url ||
        formData.continent_id !== originalData.continent_id ||
        formData.country_id !== originalData.country_id
      )) {
        handleSave();
      }
    }, 1000);

    return () => clearTimeout(timer);
  }, [formData]);

  const handleSave = async () => {
    try {
      setSaving(true);
      if (!user) return;

      const updatePayload = {
        bio: formData.bio,
        address: formData.address,
        email: formData.email,
        phone: formData.phone,
        logo_url: formData.logo_url,
        cover_url: formData.cover_url,
        continent_id: formData.continent_id || null,
        country_id: formData.country_id || null,
      };

      const { error } = await supabase
        .from('business_profiles')
        .update(updatePayload)
        .eq('owner_id', user.id);

      if (error) throw error;
      
      setOriginalData({ ...formData });
      queryClient.invalidateQueries({ queryKey: ['business-profile', user.id] });
      addToast(t('specialistProfileSaved') || 'Perfil de especialista atualizado com sucesso!', 'success');
    } catch (err) {
      console.error('Error saving business profile:', err);
      addToast(t('errorSavingProfile'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>, type: 'logo' | 'cover') => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    try {
      setIsUploading({ ...isUploading, [type]: true });
      const { url: publicUrl } = await uploadToR2('avatars', file);
      setFormData({ ...formData, [type === 'logo' ? 'logo_url' : 'cover_url']: publicUrl });
    } catch (err) {
      console.error(`Error uploading ${type}:`, err);
      addToast(t('errorUploadingImage'), 'error');
    } finally {
      setIsUploading({ ...isUploading, [type]: false });
    }
  };

  const menuItems = [
    { id: 'info', label: t('basicInfo') || 'Informações Básicas', icon: Building2 },
    { id: 'contact', label: t('contact') || 'Contacto', icon: Smartphone },
    { id: 'appearance', label: t('visualIdentity') || 'Identidade Visual', icon: Layout },
  ];

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <SettingsSkeleton />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-6xl mx-auto px-4 py-16">
        <header className="mb-12 flex flex-col sm:flex-row sm:items-end justify-between gap-6 border-b border-border pb-8 relative overflow-hidden">
          <div className="absolute top-0 right-0 w-1/4 h-full bg-gradient-to-l from-accent/5 to-transparent pointer-events-none" />
          <div>
            <div className="flex items-center gap-2 mb-4">
              <button 
                onClick={() => navigate('/settings')}
                className="p-2 hover:bg-foreground/5 rounded-sm transition-colors text-muted-foreground border border-transparent hover:border-border"
              >
                <ArrowLeft size={18} />
              </button>
              <h1 className="text-[15px] font-semibold text-foreground">{t('specialistSettings') || 'Página do Especialista'}</h1>
            </div>
            <p className="text-muted-foreground text-[10px] font-semibold opacity-85">{t('editSpecialistDesc') || 'Edite as informações da sua página de especialista.'}</p>
          </div>
          
          <div className="flex items-center gap-4">
            {saving && (
              <div className="flex items-center gap-2 text-accent text-[9px] font-semibold animate-pulse">
                <Loader2 size={16} className="animate-spin" />
                {t('saving') || 'A guardar...'}
              </div>
            )}
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Sidebar Navigation */}
          <aside className="lg:col-span-3">
            <nav className="space-y-2 bg-surface p-3 rounded-sm border border-border">
              {menuItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => setActiveSection(item.id as any)}
                    className={cn(
                      "w-full flex items-center gap-3 px-4 py-3.5 rounded-sm text-[10px] font-semibold transition-all border",
                      activeSection === item.id 
                        ? "bg-accent border-accent text-accent-foreground shadow-sm" 
                        : "bg-transparent border-transparent text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                    )}
                  >
                    <Icon size={16} />
                    {item.label}
                    {activeSection === item.id && <ChevronRight size={14} className="ml-auto opacity-70" />}
                  </button>
                );
              })}
            </nav>
            
            <div className="mt-4 p-4 bg-accent/5 border border-accent/10 rounded-sm flex gap-3">
              <AlertCircle className="text-accent shrink-0" size={18} />
              <p className="text-[10px] text-accent/80 leading-relaxed font-semibold">
                {t('specialistChangesNotice') || 'As alterações serão visíveis na sua página pública de especialista.'}
              </p>
            </div>
          </aside>

          {/* Settings Content */}
          <main className="lg:col-span-9">
            <div className="bg-surface rounded-sm border border-border overflow-hidden">
              {activeSection === 'info' && (
                <div className="p-8">
                  <h2 className="text-[12px] font-semibold text-foreground mb-8 flex items-center gap-3 pb-4 border-b border-border">
                    <Building2 className="text-accent" size={20} />
                    {t('basicInfo')}
                  </h2>

                  <div className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div>
                        <label className="text-[10px] font-semibold text-muted-foreground mb-3 block">{t('continent')}</label>
                        <div className="relative">
                          <select
                            value={formData.continent_id}
                            onChange={handleContinentChange}
                            className="w-full bg-surface border border-border rounded-sm p-4 text-[10px] font-semibold text-foreground/90 focus:border-accent focus:ring-1 focus:ring-accent/50 focus:outline-none appearance-none"
                          >
                            <option value="" className="bg-surface text-foreground">{t('selectContinent')}</option>
                            {continents.map(c => (
                              <option key={c.id} value={c.id} className="bg-surface text-foreground">{c.name}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="text-[10px] font-semibold text-muted-foreground mb-3 block">{t('country')}</label>
                        <div className="relative">
                          <select
                            value={formData.country_id}
                            disabled={!formData.continent_id || loadingLocations}
                            onChange={(e) => setFormData({ ...formData, country_id: e.target.value })}
                            className="w-full bg-surface border border-border rounded-sm p-4 text-[10px] font-semibold text-foreground/90 focus:border-accent focus:ring-1 focus:ring-accent/50 focus:outline-none appearance-none disabled:opacity-50"
                          >
                            <option value="" className="bg-surface text-foreground">{t('selectCountry')}</option>
                            {countries.map(c => (
                              <option key={c.id} value={c.id} className="bg-surface text-foreground">{c.name}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="text-[10px] font-semibold text-muted-foreground mb-3 block">{t('bio')}</label>
                      <textarea 
                        value={formData.bio}
                        onChange={(e) => setFormData({ ...formData, bio: e.target.value })}
                        className="w-full bg-surface border border-border rounded-sm p-4 text-[10px] font-semibold text-foreground focus:border-accent focus:ring-1 focus:ring-accent/50 focus:outline-none resize-none h-40 placeholder-muted-foreground"
                        placeholder="Descreva as suas competências e experiência..."
                      />
                    </div>
                  </div>
                </div>
              )}

              {activeSection === 'contact' && (
                <div className="p-8">
                  <h2 className="text-[12px] font-semibold text-foreground mb-8 flex items-center gap-3 pb-4 border-b border-border">
                    <Smartphone className="text-accent" size={20} />
                    {t('contact')}
                  </h2>

                  <div className="space-y-6">
                    <div>
                      <label className="text-[10px] font-semibold text-muted-foreground mb-3 block">{t('emailContact')}</label>
                      <div className="relative">
                        <div className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground">
                          <Mail size={18} />
                        </div>
                        <input 
                          type="email" 
                          value={formData.email}
                          onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                          className="w-full bg-surface border border-border rounded-sm p-4 pl-12 text-[10px] font-semibold text-foreground focus:border-accent focus:ring-1 focus:ring-accent/50 focus:outline-none placeholder-muted-foreground"
                          placeholder="email@exemplo.com"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-[10px] font-semibold text-muted-foreground mb-3 block">{t('phoneContact')}</label>
                      <div className="relative">
                        <div className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground">
                          <Smartphone size={18} />
                        </div>
                        <input 
                          type="tel" 
                          value={formData.phone}
                          onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                          className="w-full bg-surface border border-border rounded-sm p-4 pl-12 text-[10px] font-semibold text-foreground focus:border-accent focus:ring-1 focus:ring-accent/50 focus:outline-none placeholder-muted-foreground"
                          placeholder="+351 9XX XXX XXX"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-[10px] font-semibold text-muted-foreground mb-3 block">{t('fullAddress')}</label>
                      <div className="relative">
                        <div className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground">
                          <MapPin size={18} />
                        </div>
                        <input 
                          type="text" 
                          value={formData.address}
                          onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                          className="w-full bg-surface border border-border rounded-sm p-4 pl-12 text-[10px] font-semibold text-foreground focus:border-accent focus:ring-1 focus:ring-accent/50 focus:outline-none placeholder-muted-foreground"
                          placeholder="Morada completa..."
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeSection === 'appearance' && (
                <div className="p-8">
                  <h2 className="text-[12px] font-semibold text-foreground mb-8 flex items-center gap-3 pb-4 border-b border-border">
                    <Layout className="text-accent" size={20} />
                    {t('visualIdentity')}
                  </h2>

                  <div className="space-y-8">
                    {/* Avatar Upload */}
                    <div>
                      <label className="text-[10px] font-semibold text-muted-foreground mb-4 block">{t('avatar')}</label>
                      <div className="flex flex-col sm:flex-row items-center gap-6">
                        <div className="relative group">
                          <div className="w-24 h-24 rounded-sm bg-surface overflow-hidden border border-border">
                            <Avatar src={formData.logo_url} className="w-full h-full" />
                          </div>
                          {isUploading.logo && (
                            <div className="absolute inset-0 bg-black/60 rounded-sm flex items-center justify-center">
                              <Loader2 className="animate-spin text-foreground" size={24} />
                            </div>
                          )}
                        </div>
                        <div className="text-center sm:text-left space-y-3">
                          <label 
                            htmlFor="specialist-logo-upload"
                            className="inline-flex items-center gap-2 px-6 py-3.5 bg-accent/10 hover:bg-accent/20 text-accent rounded-sm text-[9px] font-semibold transition-all cursor-pointer border border-accent/20"
                          >
                            <ImageIcon size={14} />
                            {t('changePhoto')}
                          </label>
                          <input 
                            type="file" 
                            id="specialist-logo-upload" 
                            className="hidden" 
                            accept="image/*" 
                            onChange={(e) => handleImageUpload(e, 'logo')}
                          />
                          <p className="text-[9px] text-muted-foreground font-semibold opacity-80">
                            JPG, PNG ou WebP. Proporção 1:1 recomendada.
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Cover Upload */}
                    <div className="pt-8 border-t border-border">
                      <label className="text-[10px] font-semibold text-muted-foreground mb-4 block">{t('coverImage')}</label>
                      <div className="space-y-4">
                        <div className="relative w-full h-40 rounded-sm bg-surface overflow-hidden border border-border group">
                          {formData.cover_url ? (
                            <img src={formData.cover_url} alt="Cover" className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center">
                              <ImageIcon size={48} className="text-muted-foreground" />
                            </div>
                          )}
                          {isUploading.cover && (
                            <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                              <Loader2 className="animate-spin text-foreground" size={32} />
                            </div>
                          )}
                        </div>
                        <div className="flex justify-start">
                          <label 
                            htmlFor="specialist-cover-upload"
                            className="inline-flex items-center gap-2 px-6 py-3.5 bg-accent/10 hover:bg-accent/20 text-accent rounded-sm text-[9px] font-semibold transition-all cursor-pointer border border-accent/20"
                          >
                            <ImageIcon size={14} />
                            {t('btFundo')}
                          </label>
                          <input 
                            type="file" 
                            id="specialist-cover-upload" 
                            className="hidden" 
                            accept="image/*" 
                            onChange={(e) => handleImageUpload(e, 'cover')}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
