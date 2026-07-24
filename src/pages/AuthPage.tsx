import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Mail, Lock, User, ArrowRight, ShieldCheck, Globe, CheckCircle2, Camera, MapPin, Loader2, Info, Phone } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { supabase } from '../lib/supabase';
import { useLanguage, Language } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';

import logoImg from '../assets/images/regenerated_image_1778660882384.png';

export function AuthPage() {
  const [isLogin, setIsLogin] = useState(true);
  const [isForgotPassword, setIsForgotPassword] = useState(false);
  const [usePhone, setUsePhone] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { language, setLanguage, t } = useLanguage();
  const [showLangMenu, setShowLangMenu] = useState(false);
  const [resetEmailSent, setResetEmailSent] = useState(false);
  const { addToast } = useToast();

  const languages: { code: Language; label: string; flag: string }[] = [
    { code: 'en', label: 'English', flag: '🇺🇸' },
    { code: 'pt', label: 'Português', flag: '🇵🇹' },
    { code: 'fr', label: 'Français', flag: '🇫🇷' },
  ];

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    avatar_url: '',
    continent: '',
    country: '',
  });

  const [continents, setContinents] = useState<any[]>([]);
  const [countries, setCountries] = useState<any[]>([]);
  const [loadingLocations, setLoadingLocations] = useState(false);
  const [signUpSuccess, setSignUpSuccess] = useState(false);

  useEffect(() => {
    if (!isLogin) {
      fetchContinents();
    }
  }, [isLogin]);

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

  const fetchCountries = async (continentId: number) => {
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
    const continentName = e.target.value;
    const continent = continents.find(c => c.name === continentName);
    setFormData({ ...formData, continent: continentName, country: '' });
    if (continent) {
      fetchCountries(continent.id);
    } else {
      setCountries([]);
    }
  };

  const handleGoogleLogin = async () => {
    setLoading(true);
    setError(null);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/`,
        },
      });
      if (error) throw error;
    } catch (err: any) {
      console.error('OAuth Google Error:', err);
      setError(err.message || 'Erro ao conectar com o Google. Tente o login por email.');
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      if (isForgotPassword) {
        const { error } = await supabase.auth.resetPasswordForEmail(formData.email, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw error;
        setResetEmailSent(true);
        addToast(t('resetEmailSent'), 'info');
      } else if (isLogin) {
        const loginIdentifier = usePhone ? formData.phone : formData.email;
        const { error } = await supabase.auth.signInWithPassword({
          email: loginIdentifier,
          password: formData.password,
        });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: formData.email,
          password: formData.password,
          options: {
            data: {
              full_name: formData.name,
              phone: formData.phone,
              avatar_url: formData.avatar_url,
              continent: formData.continent,
              country: formData.country,
            },
          },
        });
        if (error) throw error;

        if (data.user) {
          setSignUpSuccess(true);
          addToast(t('checkEmailConfirmation'), 'info');
        }
      }
    } catch (err: any) {
      setError(err.message || t('authError'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0a0a0b] text-[#d7dadc] flex flex-col justify-between font-sans relative overflow-hidden">
      {/* Top Header / Language Switcher */}
      <div className="p-6 flex items-center justify-between z-30 max-w-7xl w-full mx-auto">
        <Link to="/" className="flex items-center gap-3">
          <div className="w-10 h-10 bg-white rounded-sm border border-[#343536] flex items-center justify-center p-1.5 shadow-md">
            <img src={logoImg} alt="Logo" className="w-full h-full object-contain" />
          </div>
          <span className="font-black italic tracking-widest text-lg uppercase text-white hidden sm:inline">
            IMMIGRATION7
          </span>
        </Link>

        {/* Language Selector */}
        <div className="relative">
          <button
            onClick={() => setShowLangMenu(!showLangMenu)}
            className="flex items-center gap-2 px-4 py-2 bg-[#1a1a1b] hover:bg-[#272729] rounded-sm border border-[#343536] transition-colors text-xs font-black text-white uppercase tracking-widest italic shadow-lg"
          >
            <Globe size={15} className="text-[#1d9bf0]" />
            <span>{languages.find(l => l.code === language)?.label}</span>
          </button>

          <AnimatePresence>
            {showLangMenu && (
              <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.95 }}
                className="absolute right-0 mt-2 w-44 bg-[#1a1a1b] border border-[#343536] rounded-sm shadow-2xl overflow-hidden z-50 p-1"
              >
                {languages.map((lang) => (
                  <button
                    key={lang.code}
                    onClick={() => {
                      setLanguage(lang.code);
                      setShowLangMenu(false);
                    }}
                    className={cn(
                      "w-full flex items-center gap-3 px-4 py-2.5 text-xs font-black uppercase tracking-widest italic rounded-sm transition-colors",
                      language === lang.code ? "text-[#1d9bf0] bg-[#1d9bf0]/10 border border-[#1d9bf0]/20" : "text-[#818384] hover:bg-[#272729] hover:text-white"
                    )}
                  >
                    <span className="text-base">{lang.flag}</span>
                    <span className="tracking-widest uppercase">{lang.label}</span>
                    {language === lang.code && <CheckCircle2 size={13} className="ml-auto text-[#1d9bf0]" />}
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Main Grid Section */}
      <div className="max-w-7xl w-full mx-auto px-6 py-4 flex-1 grid grid-cols-1 lg:grid-cols-2 gap-12 items-center z-20">
        
        {/* Left Form & CTA Column */}
        <div className="flex flex-col justify-center max-w-md w-full mx-auto lg:mx-0">
          <h1 className="text-xl sm:text-2xl font-black italic uppercase tracking-widest text-white mb-2">
            {language === 'pt' ? 'Acontecendo agora.' : language === 'fr' ? 'Ça se passe maintenant.' : 'Happening now.'}
          </h1>

          <h2 className="text-xs sm:text-sm font-black uppercase tracking-widest text-[#818384] italic mb-6">
            {isForgotPassword 
              ? t('resetPassword') 
              : isLogin 
                ? (language === 'pt' ? 'Aceda à sua conta.' : language === 'fr' ? 'Accédez à votre compte.' : 'Sign in to your account.')
                : (language === 'pt' ? 'Inscreva-se hoje.' : language === 'fr' ? 'Inscrivez-vous aujourd\'hui.' : 'Join today.')}
          </h2>

          <AnimatePresence mode="wait">
            {resetEmailSent ? (
              <motion.div
                key="reset-success"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-[#1a1a1b] p-6 rounded-sm border border-[#343536] text-center"
              >
                <CheckCircle2 size={44} className="text-[#1d9bf0] mx-auto mb-4" />
                <h3 className="text-lg font-black italic uppercase tracking-widest mb-2 text-white">{t('checkEmailConfirmationTitle')}</h3>
                <p className="text-[#818384] text-xs font-black uppercase tracking-widest italic mb-6 leading-relaxed">
                  {t('resetEmailSent')}
                </p>
                <button 
                  onClick={() => {
                    setResetEmailSent(false);
                    setIsForgotPassword(false);
                    setIsLogin(true);
                  }}
                  className="w-full py-3.5 bg-[#1d9bf0] text-black font-black rounded-sm hover:bg-[#1a8cd8] transition-colors text-xs uppercase tracking-widest italic"
                >
                  {t('backToLogin')}
                </button>
              </motion.div>
            ) : signUpSuccess ? (
              <motion.div
                key="success"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-[#1a1a1b] p-6 rounded-sm border border-[#343536] text-center"
              >
                <Mail size={44} className="text-[#1d9bf0] mx-auto mb-4" />
                <h3 className="text-lg font-black italic uppercase tracking-widest mb-2 text-white">{t('checkEmailConfirmationTitle')}</h3>
                <p className="text-[#818384] text-xs font-black uppercase tracking-widest italic mb-6 leading-relaxed">
                  {t('checkEmailConfirmation')}
                </p>
                <button 
                  onClick={() => {
                    setSignUpSuccess(false);
                    setIsLogin(true);
                  }}
                  className="w-full py-3.5 bg-[#1d9bf0] text-black font-black rounded-sm hover:bg-[#1a8cd8] transition-colors text-xs uppercase tracking-widest italic"
                >
                  {t('backToLogin')}
                </button>
              </motion.div>
            ) : (
              <div key="auth-form-content" className="space-y-4">
                
                {/* Social Buttons */}
                {!isForgotPassword && (
                  <div className="space-y-3">
                    {/* Google button */}
                    <button
                      type="button"
                      onClick={handleGoogleLogin}
                      className="w-full py-3.5 px-4 bg-white hover:bg-slate-100 text-black font-black rounded-sm border border-[#343536] transition-all flex items-center justify-center gap-3 text-xs uppercase tracking-widest italic shadow-md active:scale-[0.99]"
                    >
                      <svg className="w-5 h-5" viewBox="0 0 24 24">
                        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                      </svg>
                      <span>
                        {language === 'pt' ? 'Continuar com o Google' : language === 'fr' ? 'Continuer avec Google' : 'Continue with Google'}
                      </span>
                    </button>

                    {/* Divider */}
                    <div className="flex items-center gap-4 my-4">
                      <div className="flex-1 h-[1px] bg-[#343536]" />
                      <span className="text-[10px] text-[#818384] uppercase tracking-widest font-black italic">
                        {language === 'pt' ? 'ou' : language === 'fr' ? 'ou' : 'or'}
                      </span>
                      <div className="flex-1 h-[1px] bg-[#343536]" />
                    </div>
                  </div>
                )}

                {/* Info / Notice Banner */}
                {error && (
                  <div className="p-3 bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 rounded-sm text-[#1d9bf0] text-xs font-black uppercase tracking-widest italic flex items-center gap-2">
                    <Info size={16} className="shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                {/* Form Fields */}
                <form onSubmit={handleSubmit} className="space-y-4">
                  
                  {/* Extra registration fields if signup */}
                  {!isLogin && !isForgotPassword && (
                    <div className="space-y-3">
                      {/* Avatar Upload */}
                      <div className="flex items-center gap-4 py-2">
                        <div className="relative group">
                          <div className="w-16 h-16 bg-[#1a1a1b] rounded-sm border border-[#343536] overflow-hidden flex items-center justify-center">
                            {formData.avatar_url ? (
                              <img src={formData.avatar_url} alt="Avatar" className="w-full h-full object-cover" />
                            ) : (
                              <User size={26} className="text-[#818384]" />
                            )}
                          </div>
                          <label className="absolute bottom-0 right-0 p-1.5 bg-[#1d9bf0] rounded-sm cursor-pointer hover:bg-[#1a8cd8] transition-colors shadow-lg">
                            <Camera size={12} className="text-black" />
                            <input 
                              type="file" 
                              accept="image/*"
                              className="hidden"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                
                                const fileExt = file.name.split('.').pop();
                                const fileName = `${Math.random()}.${fileExt}`;
                                const filePath = `avatars/${fileName}`;
                                
                                const { error: uploadError } = await supabase.storage
                                  .from('avatars')
                                  .upload(filePath, file);
                                
                                if (uploadError) {
                                  console.error('Error uploading avatar:', uploadError);
                                  addToast(t('errorUploadingAvatar'), 'error');
                                  return;
                                }
                                
                                const { data: { publicUrl } } = supabase.storage
                                  .from('avatars')
                                  .getPublicUrl(filePath);
                                  
                                setFormData({ ...formData, avatar_url: publicUrl });
                              }}
                            />
                          </label>
                        </div>
                        <span className="text-xs font-black text-[#818384] uppercase tracking-widest italic">{t('uploadAvatar')}</span>
                      </div>

                      {/* Name input */}
                      <div className="relative rounded-sm bg-[#030303] border border-[#343536] focus-within:border-[#1d9bf0] transition-all p-3">
                        <label className="block text-[10px] font-black uppercase tracking-widest text-[#818384] mb-1 italic">
                          {t('fullNamePlaceholder')}
                        </label>
                        <input 
                          type="text" 
                          required
                          className="w-full bg-transparent text-xs font-black uppercase tracking-widest italic text-white outline-none placeholder-[#818384]/50"
                          placeholder={t('fullNamePlaceholder')}
                          value={formData.name}
                          onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        />
                      </div>

                      {/* Continent / Country */}
                      <div className="grid grid-cols-2 gap-3">
                        <div className="rounded-sm bg-[#030303] border border-[#343536] focus-within:border-[#1d9bf0] transition-all p-2.5">
                          <label className="block text-[9px] font-black uppercase text-[#818384] mb-1 italic">{t('continent')}</label>
                          <select
                            required
                            className="w-full bg-transparent text-xs font-black uppercase tracking-widest italic text-white outline-none cursor-pointer"
                            value={formData.continent}
                            onChange={handleContinentChange}
                          >
                            <option value="" className="bg-[#1a1a1b]">{t('continent')}</option>
                            {continents.map(c => (
                              <option key={c.id} value={c.name} className="bg-[#1a1a1b]">{c.name}</option>
                            ))}
                          </select>
                        </div>

                        <div className="rounded-sm bg-[#030303] border border-[#343536] focus-within:border-[#1d9bf0] transition-all p-2.5">
                          <label className="block text-[9px] font-black uppercase text-[#818384] mb-1 italic">{t('country')}</label>
                          <select
                            required
                            disabled={!formData.continent || loadingLocations}
                            className="w-full bg-transparent text-xs font-black uppercase tracking-widest italic text-white outline-none cursor-pointer disabled:opacity-40"
                            value={formData.country}
                            onChange={(e) => setFormData({ ...formData, country: e.target.value })}
                          >
                            <option value="" className="bg-[#1a1a1b]">{t('country')}</option>
                            {countries.map(c => (
                              <option key={c.id} value={c.name} className="bg-[#1a1a1b]">{c.name}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Main Input Box (Email or Phone) */}
                  <div className="relative rounded-sm bg-[#030303] border border-[#343536] focus-within:border-[#1d9bf0] transition-all p-3">
                    <label className="block text-[10px] font-black uppercase tracking-widest text-[#1d9bf0] mb-1 italic">
                      {usePhone 
                        ? (language === 'pt' ? 'Número de telefone' : 'Phone number') 
                        : (language === 'pt' ? 'E-mail ou nome de utilizador' : language === 'fr' ? 'E-mail ou nom d\'utilisateur' : 'Email or username')}
                    </label>
                    {usePhone ? (
                      <input 
                        type="tel" 
                        required
                        className="w-full bg-transparent text-xs font-black uppercase tracking-widest italic text-white outline-none placeholder-[#818384]/50"
                        placeholder="+351 910 000 000"
                        value={formData.phone}
                        onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                      />
                    ) : (
                      <input 
                        type="email" 
                        required
                        className="w-full bg-transparent text-xs font-black uppercase tracking-widest italic text-white outline-none placeholder-[#818384]/50"
                        placeholder="exemplo@email.com"
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      />
                    )}
                  </div>

                  {/* Password Input (if not forgot password) */}
                  {!isForgotPassword && (
                    <div className="relative rounded-sm bg-[#030303] border border-[#343536] focus-within:border-[#1d9bf0] transition-all p-3">
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-[10px] font-black uppercase tracking-widest text-[#1d9bf0] italic">
                          {t('password')}
                        </label>
                        {isLogin && (
                          <button 
                            type="button" 
                            onClick={() => setIsForgotPassword(true)}
                            className="text-[10px] font-black text-[#1d9bf0] hover:underline uppercase tracking-widest italic"
                          >
                            {t('forgot')}
                          </button>
                        )}
                      </div>
                      <input 
                        type="password" 
                        required
                        className="w-full bg-transparent text-xs font-black uppercase tracking-widest italic text-white outline-none placeholder-[#818384]/50"
                        placeholder="••••••••"
                        value={formData.password}
                        onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                      />
                    </div>
                  )}

                  {/* Buttons in Parallel */}
                  <div className="grid grid-cols-2 gap-3 mt-4">
                    <button 
                      type="submit"
                      disabled={loading}
                      className="w-full py-3.5 px-2 bg-[#1d9bf0] hover:bg-[#1a8cd8] text-black font-black rounded-sm transition-all flex items-center justify-center gap-2 disabled:opacity-50 text-xs uppercase tracking-widest italic shadow-lg active:scale-[0.98]"
                    >
                      {loading ? (
                        <Loader2 className="w-5 h-5 animate-spin text-black" />
                      ) : (
                        <span>
                          {isForgotPassword 
                            ? t('sendResetLink') 
                            : isLogin 
                              ? (language === 'pt' ? 'Entrar' : 'Sign in') 
                              : (language === 'pt' ? 'Criar conta' : 'Create account')}
                        </span>
                      )}
                    </button>

                    {isForgotPassword ? (
                      <button 
                        type="button"
                        onClick={() => setIsForgotPassword(false)}
                        className="w-full py-3.5 px-2 bg-transparent border border-[#343536] text-white font-black rounded-sm hover:bg-[#272729] transition-colors text-xs uppercase tracking-widest italic"
                      >
                        {t('backToLogin')}
                      </button>
                    ) : (
                      <button 
                        type="button"
                        onClick={() => {
                          setIsLogin(!isLogin);
                          setError(null);
                        }}
                        className="w-full py-3.5 px-2 bg-transparent border border-[#1d9bf0] text-[#1d9bf0] font-black rounded-sm hover:bg-[#1d9bf0]/10 transition-colors text-xs uppercase tracking-widest italic"
                      >
                        {isLogin 
                          ? (language === 'pt' ? 'Inscrever-se' : 'Sign up') 
                          : (language === 'pt' ? 'Entrar na conta' : 'Sign in')}
                      </button>
                    )}
                  </div>
                </form>

                {/* Legal notice */}
                <p className="text-[11px] font-medium text-[#818384] leading-relaxed mt-4 italic">
                  {language === 'pt' ? (
                    <>
                      Ao continuar, concordas com os nossos{' '}
                      <Link to="/terms" className="text-[#1d9bf0] font-black hover:underline">
                        Termos de Serviço
                      </Link>
                      ,{' '}
                      <Link to="/privacy" className="text-[#1d9bf0] font-black hover:underline">
                        Política de Privacidade
                      </Link>{' '}
                      e{' '}
                      <Link to="/cookies" className="text-[#1d9bf0] font-black hover:underline">
                        Uso de cookies
                      </Link>.
                    </>
                  ) : language === 'fr' ? (
                    <>
                      En continuant, vous acceptez nos{' '}
                      <Link to="/terms" className="text-[#1d9bf0] font-black hover:underline">
                        Conditions d'utilisation
                      </Link>
                      ,{' '}
                      <Link to="/privacy" className="text-[#1d9bf0] font-black hover:underline">
                        Politique de Confidentialité
                      </Link>{' '}
                      et{' '}
                      <Link to="/cookies" className="text-[#1d9bf0] font-black hover:underline">
                        Utilisation des cookies
                      </Link>.
                    </>
                  ) : (
                    <>
                      By continuing, you agree to our{' '}
                      <Link to="/terms" className="text-[#1d9bf0] font-black hover:underline">
                        Terms of Service
                      </Link>
                      ,{' '}
                      <Link to="/privacy" className="text-[#1d9bf0] font-black hover:underline">
                        Privacy Policy
                      </Link>{' '}
                      and{' '}
                      <Link to="/cookies" className="text-[#1d9bf0] font-black hover:underline">
                        Cookie Use
                      </Link>.
                    </>
                  )}
                </p>

              </div>
            )}
          </AnimatePresence>
        </div>

        {/* Right Airplane Brand Emblem Column (Desktop) */}
        <div className="hidden lg:flex items-center justify-center relative min-h-[500px]">
          {/* Subtle radial glow */}
          <div className="absolute w-96 h-96 bg-[#1d9bf0]/20 rounded-full blur-3xl pointer-events-none" />

          {/* Giant Airplane Logo Badge */}
          <div className="relative z-10 w-80 h-80 sm:w-[340px] sm:h-[340px] rounded-full bg-white p-6 shadow-[0_0_60px_rgba(29,155,240,0.3)] border-4 border-white/20 flex items-center justify-center transition-transform hover:scale-105 duration-300">
            <img 
              src={logoImg} 
              alt="Airplane Logo" 
              className="w-full h-full object-contain"
            />
          </div>
        </div>

      </div>

      {/* Footer Links */}
      <footer className="p-6 text-center text-xs text-[#818384] z-20 border-t border-[#343536] max-w-7xl w-full mx-auto flex flex-wrap items-center justify-between gap-4 font-black uppercase tracking-widest italic">
        <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[10px] text-[#818384]">
          <Link to="/about" className="hover:underline hover:text-white transition-colors">
            {language === 'pt' ? 'Sobre' : language === 'fr' ? 'À propos' : 'About'}
          </Link>

          <a 
            href="#download" 
            onClick={(e) => {
              e.preventDefault();
              addToast(
                language === 'pt' ? 'Aplicação IMMIGRATION7 disponível em breve na App Store e Google Play!' : 
                language === 'fr' ? 'Application IMMIGRATION7 bientôt disponible sur App Store et Google Play !' : 
                'IMMIGRATION7 mobile app coming soon on App Store & Google Play!',
                'info'
              );
            }} 
            className="hover:underline hover:text-white transition-colors"
          >
            {language === 'pt' ? 'Descarregar a aplicação' : language === 'fr' ? 'Télécharger l\'application' : 'Download App'}
          </a>

          <a 
            href="#help" 
            onClick={(e) => {
              e.preventDefault();
              addToast(
                language === 'pt' ? 'Suporte ao Cliente: support@immigration7.com' : 
                language === 'fr' ? 'Support client : support@immigration7.com' : 
                'Customer Support: support@immigration7.com',
                'info'
              );
            }} 
            className="hover:underline hover:text-white transition-colors"
          >
            {language === 'pt' ? 'Centro de Ajuda' : language === 'fr' ? 'Centre d\'aide' : 'Help Center'}
          </a>

          <Link to="/terms" className="hover:underline hover:text-white transition-colors">
            {language === 'pt' ? 'Termos de Serviço' : language === 'fr' ? 'Conditions d\'utilisation' : 'Terms of Service'}
          </Link>

          <Link to="/privacy" className="hover:underline hover:text-white transition-colors">
            {language === 'pt' ? 'Política de Privacidade' : language === 'fr' ? 'Politique de Confidentialité' : 'Privacy Policy'}
          </Link>

          <Link to="/cookies" className="hover:underline hover:text-white transition-colors">
            {language === 'pt' ? 'Política de cookies' : language === 'fr' ? 'Utilisation des cookies' : 'Cookie Policy'}
          </Link>

          <Link to="/accessibility" className="hover:underline hover:text-white transition-colors">
            {language === 'pt' ? 'Acessibilidade' : language === 'fr' ? 'Accessibilité' : 'Accessibility'}
          </Link>
        </div>
        <div className="text-[10px] text-[#818384] w-full sm:w-auto">
          © {new Date().getFullYear()} IMMIGRATION7, Inc.
        </div>
      </footer>
    </div>
  );
}
