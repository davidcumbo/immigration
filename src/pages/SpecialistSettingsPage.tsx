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
  Layout
} from 'lucide-react';
import { motion } from 'motion/react';
import { Avatar } from '../components/Avatar';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { fetchContinents as fetchContinentsReference, fetchCountriesByContinent } from '../lib/referenceGeo';
import { uploadToR2 } from '../lib/storage';
import { useImageCropper } from '../components/useImageCropper';
import { useAuth } from '../lib/AuthContext';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { SettingsSkeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { useCanvasEntry } from '../hooks/useCanvasCatalog';
import { resolveCanvasUrl } from '../lib/canvas/catalog';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';

export function SpecialistSettingsPage() {
  const { t, translateValue } = useLanguage();
  const { addToast } = useToast();
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // Settings include private contact fields, so this key lives under a
  // non-persisted viewer-scoped root rather than the public business cache.
  const businessKey = queryKeys.admin.specialistSettings(user?.id);
  const cachedBusinessProfile = queryClient.getQueryData<any>(businessKey);
  const formValues = (data: any) => ({
    bio: data?.bio || '',
    address: data?.address || '',
    email: data?.email || '',
    phone: data?.phone || '',
    logo_url: data?.logo_url || '',
    cover_url: data?.cover_url || '',
    // The cartaz can be a Canvas photo instead of an upload (BusinessPage's editor sets it).
    // Carried here so a cover uploaded on this page replaces it instead of losing to it:
    // the page resolves the Canvas pick first, so leaving it set would hide the new upload.
    cover_background_id: data?.cover_background_id || '',
    continent_id: data?.continent_id || '',
    country_id: data?.country_id || '',
  });
  // The Professional Hub's My Page section deep-links straight to one group of
  // fields (?section=contact), so the opening section comes from the URL.
  const [searchParams] = useSearchParams();
  const requestedSection = searchParams.get('section');
  const [activeSection, setActiveSection] = useState<'info' | 'contact' | 'appearance'>(
    requestedSection === 'contact' || requestedSection === 'appearance' ? requestedSection : 'info',
  );
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(() => !cachedBusinessProfile);
  const [isUploading, setIsUploading] = useState({ logo: false, cover: false });
  const { requestCrop, cropper } = useImageCropper();
  const [continents, setContinents] = useState<any[]>([]);
  const [countries, setCountries] = useState<any[]>([]);
  const [loadingLocations, setLoadingLocations] = useState(false);

  const [formData, setFormData] = useState(() => formValues(cachedBusinessProfile));
  const [originalData, setOriginalData] = useState<any>(() => cachedBusinessProfile ? formValues(cachedBusinessProfile) : null);
  const { data: coverCanvasEntry } = useCanvasEntry(formData.cover_background_id || null);

  useEffect(() => {
    if (user) {
      fetchBusinessProfile();
    }
  }, [user]);

  const fetchBusinessProfile = async () => {
    try {
      setLoading(!queryClient.getQueryData(businessKey));
      const data = await queryClient.fetchQuery({
        ...sensitiveQueryOptions(),
        queryKey: businessKey,
        queryFn: async () => {
          const { data, error } = await supabase
            .from('business_profiles')
            .select('*')
            .eq('owner_id', user?.id)
            .maybeSingle();
          if (error) throw error;
          return data;
        },
      });
      
      if (!data) {
        addToast(t('noBusinessProfileFound') || 'Perfil de especialista não encontrado.', 'error');
        navigate('/profile');
        return;
      }

      const initialValues = formValues(data);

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
      setContinents(await fetchContinentsReference());
    } catch (err) {
      console.error('Error fetching continents:', err);
    }
  };

  const fetchCountries = async (continentId: any) => {
    try {
      setLoadingLocations(true);
      setCountries(await fetchCountriesByContinent(continentId));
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
        formData.cover_background_id !== originalData.cover_background_id ||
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
        // '' is refused by the column's CHECK; unset is NULL, same as BusinessPage writes it.
        cover_background_id: formData.cover_background_id || null,
        continent_id: formData.continent_id || null,
        country_id: formData.country_id || null,
      };

      const { error } = await supabase
        .from('business_profiles')
        .update(updatePayload)
        .eq('owner_id', user.id);

      if (error) throw error;
      
      setOriginalData({ ...formData });
      queryClient.setQueryData(businessKey, (current: any) => ({ ...current, ...updatePayload }));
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
    e.target.value = '';
    if (!file) return;

    // The logo sits in a square Avatar tile; the cartaz is the full-height backdrop
    // behind the profile — each is framed to the shape it will actually be displayed in.
    const cropped = await requestCrop(file, type === 'logo' ? 'avatar' : 'poster');
    if (!cropped) return;

    try {
      setIsUploading({ ...isUploading, [type]: true });
      const { url: publicUrl } = await uploadToR2('avatars', cropped);
      // Functional update: the upload takes a while, and `formData` captured when the picker
      // opened would roll back anything typed meanwhile. A new cover replaces a Canvas pick —
      // the same mutual exclusivity BusinessPage's editor and /profile/edit apply.
      setFormData((current) => (type === 'logo'
        ? { ...current, logo_url: publicUrl }
        : { ...current, cover_url: publicUrl, cover_background_id: '' }));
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
      <div className="ui-page min-h-screen bg-background">
        <SettingsSkeleton />
      </div>
    );
  }

  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="max-w-6xl mx-auto px-1 sm:px-4 pb-16">
        <PageHeader
          // Back returns where the user actually came from: the Hub's My Page
          // deep-links with ?section=, everything else still reaches this from
          // Settings.
          onBack={() => navigate(requestedSection ? '/dashboard?section=mypage' : '/settings')}
          icon={<Briefcase className="text-accent shrink-0" size={28} />}
          title={t('specialistSettings') || 'Página do Especialista'}
          subtitle={t('editSpecialistDesc') || 'Edite as informações da sua página de especialista.'}
          right={saving && (
            <div className="flex items-center gap-2 text-accent text-xs font-semibold animate-pulse">
              <Loader2 size={16} className="animate-spin" />
              {t('saving') || 'A guardar...'}
            </div>
          )}
        />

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
                      "w-full flex items-center gap-3 px-4 py-3.5 rounded-sm text-sm font-semibold transition-all border",
                      activeSection === item.id 
                        ? "bg-cta border-cta text-cta-foreground" 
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
              <p className="text-sm text-accent/80 leading-relaxed font-semibold">
                {t('specialistChangesNotice') || 'As alterações serão visíveis na sua página pública de especialista.'}
              </p>
            </div>
          </aside>

          {/* Settings Content */}
          <main className="lg:col-span-9">
            <div className="bg-surface rounded-sm border border-border overflow-hidden">
              {activeSection === 'info' && (
                <div className="p-8">
                  <h2 className="text-sm font-semibold text-foreground mb-8 flex items-center gap-3 pb-4 border-b border-border">
                    <Building2 className="text-accent" size={20} />
                    {t('basicInfo')}
                  </h2>

                  <div className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div>
                        <label className="text-sm font-semibold text-muted-foreground mb-3 block">{t('continent')}</label>
                        <div className="relative">
                          <select
                            value={formData.continent_id}
                            onChange={handleContinentChange}
                            className="w-full bg-surface border border-border rounded-sm p-4 text-sm font-semibold text-foreground/90 focus:border-accent focus:ring-1 focus:ring-accent/50 focus:outline-none appearance-none"
                          >
                            <option value="" className="bg-surface text-foreground">{t('selectContinent')}</option>
                            {continents.map(c => (
                              <option key={c.id} value={c.id} className="bg-surface text-foreground">{c.name}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="text-sm font-semibold text-muted-foreground mb-3 block">{t('country')}</label>
                        <div className="relative">
                          <select
                            value={formData.country_id}
                            disabled={!formData.continent_id || loadingLocations}
                            onChange={(e) => setFormData({ ...formData, country_id: e.target.value })}
                            className="w-full bg-surface border border-border rounded-sm p-4 text-sm font-semibold text-foreground/90 focus:border-accent focus:ring-1 focus:ring-accent/50 focus:outline-none appearance-none disabled:opacity-50"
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
                      <label className="text-sm font-semibold text-muted-foreground mb-3 block">{t('bio')}</label>
                      <textarea 
                        value={formData.bio}
                        onChange={(e) => setFormData({ ...formData, bio: e.target.value })}
                        className="w-full bg-surface border border-border rounded-sm p-4 text-sm font-semibold text-foreground focus:border-accent focus:ring-1 focus:ring-accent/50 focus:outline-none resize-none h-40 placeholder-muted-foreground"
                        placeholder={t('describeSkillsPlaceholder')}
                      />
                    </div>
                  </div>
                </div>
              )}

              {activeSection === 'contact' && (
                <div className="p-8">
                  <h2 className="text-sm font-semibold text-foreground mb-8 flex items-center gap-3 pb-4 border-b border-border">
                    <Smartphone className="text-accent" size={20} />
                    {t('contact')}
                  </h2>

                  <div className="space-y-6">
                    <div>
                      <label className="text-sm font-semibold text-muted-foreground mb-3 block">{t('emailContact')}</label>
                      <div className="relative">
                        <div className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground">
                          <Mail size={18} />
                        </div>
                        <input 
                          type="email" 
                          value={formData.email}
                          onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                          className="w-full bg-surface border border-border rounded-sm p-4 pl-12 text-sm font-semibold text-foreground focus:border-accent focus:ring-1 focus:ring-accent/50 focus:outline-none placeholder-muted-foreground"
                          placeholder={t('emailExamplePlaceholder')}
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-sm font-semibold text-muted-foreground mb-3 block">{t('phoneContact')}</label>
                      <div className="relative">
                        <div className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground">
                          <Smartphone size={18} />
                        </div>
                        <input 
                          type="tel" 
                          value={formData.phone}
                          onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                          className="w-full bg-surface border border-border rounded-sm p-4 pl-12 text-sm font-semibold text-foreground focus:border-accent focus:ring-1 focus:ring-accent/50 focus:outline-none placeholder-muted-foreground"
                          placeholder="+351 9XX XXX XXX"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-sm font-semibold text-muted-foreground mb-3 block">{t('fullAddress')}</label>
                      <div className="relative">
                        <div className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground">
                          <MapPin size={18} />
                        </div>
                        <input 
                          type="text" 
                          value={formData.address}
                          onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                          className="w-full bg-surface border border-border rounded-sm p-4 pl-12 text-sm font-semibold text-foreground focus:border-accent focus:ring-1 focus:ring-accent/50 focus:outline-none placeholder-muted-foreground"
                          placeholder={t('fullAddressPlaceholder')}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeSection === 'appearance' && (
                <div className="p-8">
                  <h2 className="text-sm font-semibold text-foreground mb-8 flex items-center gap-3 pb-4 border-b border-border">
                    <Layout className="text-accent" size={20} />
                    {t('visualIdentity')}
                  </h2>

                  <div className="space-y-8">
                    {/* Avatar Upload */}
                    <div>
                      <label className="text-sm font-semibold text-muted-foreground mb-4 block">{t('avatar')}</label>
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
                            className="inline-flex items-center gap-2 px-6 py-3.5 bg-accent/10 hover:bg-accent/20 text-accent rounded-sm text-xs font-semibold transition-all cursor-pointer border border-accent/20"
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
                          <p className="text-xs text-muted-foreground font-semibold opacity-80">
                            {t('avatarRatioHint')}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Cover Upload */}
                    <div className="pt-8 border-t border-border">
                      <label className="text-sm font-semibold text-muted-foreground mb-4 block">{t('posterImage')}</label>
                      <div className="space-y-4">
                        <div className="relative w-40 aspect-[9/16] rounded-sm bg-surface overflow-hidden border border-border group">
                          {formData.cover_url ? (
                            <img src={formData.cover_url} alt={t('posterImage')} className="w-full h-full object-cover" />
                          ) : coverCanvasEntry ? (
                            <img src={resolveCanvasUrl(coverCanvasEntry, 'thumb')} alt={t('posterImage')} className="w-full h-full object-cover" />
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
                            className="inline-flex items-center gap-2 px-6 py-3.5 bg-accent/10 hover:bg-accent/20 text-accent rounded-sm text-xs font-semibold transition-all cursor-pointer border border-accent/20"
                          >
                            <ImageIcon size={14} />
                            {t('posterImage')}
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
      {cropper}
    </div>
  );
}
