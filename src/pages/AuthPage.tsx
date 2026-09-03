import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Mail, Lock, User, ArrowRight, ShieldCheck, Globe, CheckCircle2, Camera, MapPin, Loader2, Info, Phone, Eye, EyeOff } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { supabase } from '../lib/supabase';
import { fetchContinents as fetchContinentsReference, fetchCountriesByContinent } from '../lib/referenceGeo';
import { uploadToR2 } from '../lib/storage';
import { useImageCropper } from '../components/useImageCropper';
import { savePendingAvatar } from '../lib/pendingAvatar';
import { useLanguage, Language } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import { TurnstileWidget, TurnstileWidgetHandle } from '../components/TurnstileWidget';

import logoImg from '../assets/images/regenerated_image_1778660882384.png';

export function AuthPage() {
  const [isLogin, setIsLogin] = useState(true);
  const [isForgotPassword, setIsForgotPassword] = useState(false);
  const [usePhone, setUsePhone] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const { language, setLanguage, t } = useLanguage();
  const [showLangMenu, setShowLangMenu] = useState(false);
  const [resetEmailSent, setResetEmailSent] = useState(false);
  const { addToast } = useToast();
  const [captchaToken, setCaptchaToken] = useState('');
  const turnstileRef = useRef<TurnstileWidgetHandle>(null);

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
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const { requestCrop, cropper } = useImageCropper();
  const [avatarPreview, setAvatarPreview] = useState('');

  useEffect(() => {
    if (!isLogin) {
      fetchContinents();
    }
  }, [isLogin]);

  // Signup runs with no session, so these cannot query Supabase directly — anonymous database
  // access was revoked platform-wide. Both go through the public Worker route instead, which
  // serves a fixed public projection and needs no token. One request per page load; switching
  // continent filters the payload already in memory rather than asking again.
  const fetchContinents = async () => {
    try {
      setContinents(await fetchContinentsReference());
    } catch (err) {
      console.error('Error fetching continents:', err);
    }
  };

  const fetchCountries = async (continentId: string) => {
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
          captchaToken: captchaToken || undefined,
        });
        if (error) throw error;
        setResetEmailSent(true);
        addToast(t('resetEmailSent'), 'info');
      } else if (isLogin) {
        // signInWithPassword takes either {email,password} or {phone,password} —
        // a phone number sent under `email` fails Supabase Auth's email format
        // check, so the phone-login toggle never actually worked.
        const { error } = await supabase.auth.signInWithPassword(
          usePhone
            ? { phone: formData.phone, password: formData.password, options: { captchaToken: captchaToken || undefined } }
            : { email: formData.email, password: formData.password, options: { captchaToken: captchaToken || undefined } }
        );
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: formData.email,
          password: formData.password,
          options: {
            emailRedirectTo: `${window.location.origin}/`,
            captchaToken: captchaToken || undefined,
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

        // Supabase hides email enumeration: signing up with an address that is
        // already registered returns 200 with an obfuscated user and NO email
        // sent. The only marker is an empty `identities` array.
        if (data.user && data.user.identities?.length === 0) {
          setError(t('emailAlreadyRegistered'));
          return;
        }

        if (data.user) {
          if (data.session && avatarFile) {
            // Email confirmation is off and we already have a session: upload now.
            try {
              const { url } = await uploadToR2('avatars', avatarFile);
              await supabase.from('profiles').update({ avatar_url: url }).eq('id', data.user.id);
            } catch (avatarErr) {
              console.warn('Could not upload avatar at signup:', avatarErr);
            }
          } else if (avatarFile) {
            // Email confirmation is on: there is no session yet to authorize the
            // upload. Park the picture and AuthContext claims it once the user
            // confirms and logs in (see src/lib/pendingAvatar.ts).
            await savePendingAvatar(avatarFile, formData.email);
          }
          setSignUpSuccess(true);
          addToast(t('checkEmailConfirmation'), 'info');
        }
      }
    } catch (err: any) {
      setError(err.message || t('authError'));
    } finally {
      setLoading(false);
      turnstileRef.current?.reset();
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col justify-between font-sans relative overflow-hidden">
      {/* Top Header / Language Switcher */}
      <div className="p-6 flex items-center justify-between z-30 max-w-7xl w-full mx-auto">
        <Link to="/" className="flex items-center gap-3">
          <div className="w-10 h-10 bg-white rounded-sm border border-border flex items-center justify-center p-1.5">
            <img src={logoImg} alt={t('logoAlt')} className="w-full h-full object-contain" />
          </div>
          <span className="font-semibold text-lg text-foreground hidden sm:inline">
            HIMMIH
          </span>
        </Link>

        {/* Language Selector */}
        <div className="relative">
          <button
            onClick={() => setShowLangMenu(!showLangMenu)}
            className="flex items-center gap-2 px-4 py-2 bg-surface hover:bg-surface-2 rounded-sm border border-border transition-colors text-xs font-semibold text-foreground"
          >
            <Globe size={15} className="text-accent" />
            <span>{languages.find(l => l.code === language)?.label}</span>
          </button>

          <AnimatePresence>
            {showLangMenu && (
              <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.95 }}
                className="absolute right-0 mt-2 w-44 bg-surface border border-border rounded-sm overflow-hidden z-50 p-1"
              >
                {languages.map((lang) => (
                  <button
                    key={lang.code}
                    onClick={() => {
                      setLanguage(lang.code);
                      setShowLangMenu(false);
                    }}
                    className={cn(
                      "w-full flex items-center gap-3 px-4 py-2.5 text-xs font-semibold rounded-sm transition-colors",
                      language === lang.code ? "text-accent bg-accent/10 border border-accent/20" : "text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                    )}
                  >
                    <span className="text-base">{lang.flag}</span>
                    <span className="">{lang.label}</span>
                    {language === lang.code && <CheckCircle2 size={13} className="ml-auto text-accent" />}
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
          <h1 className="mb-2 text-2xl font-bold tracking-tight text-foreground">
            {language === 'pt' ? 'Acontecendo agora.' : language === 'fr' ? 'Ça se passe maintenant.' : 'Happening now.'}
          </h1>

          <h2 className="text-xs sm:text-sm font-semibold text-muted-foreground mb-6">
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
                className="bg-surface p-6 rounded-sm border border-border text-center"
              >
                <CheckCircle2 size={44} className="text-accent mx-auto mb-4" />
                <h3 className="text-lg font-semibold mb-2 text-foreground">{t('checkEmailConfirmationTitle')}</h3>
                <p className="text-muted-foreground text-xs font-semibold mb-6 leading-relaxed">
                  {t('resetEmailSent')}
                </p>
                <button 
                  onClick={() => {
                    setResetEmailSent(false);
                    setIsForgotPassword(false);
                    setIsLogin(true);
                  }}
                  className="w-full py-3.5 bg-accent text-accent-foreground font-semibold rounded-sm hover:bg-accent-hover transition-colors text-xs"
                >
                  {t('backToLogin')}
                </button>
              </motion.div>
            ) : signUpSuccess ? (
              <motion.div
                key="success"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-surface p-6 rounded-sm border border-border text-center"
              >
                <Mail size={44} className="text-accent mx-auto mb-4" />
                <h3 className="text-lg font-semibold mb-2 text-foreground">{t('checkEmailConfirmationTitle')}</h3>
                <p className="text-muted-foreground text-xs font-semibold mb-6 leading-relaxed">
                  {t('checkEmailConfirmation')}
                </p>
                <button 
                  onClick={() => {
                    setSignUpSuccess(false);
                    setIsLogin(true);
                  }}
                  className="w-full py-3.5 bg-accent text-accent-foreground font-semibold rounded-sm hover:bg-accent-hover transition-colors text-xs"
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
                      className="w-full py-3.5 px-4 bg-white hover:bg-slate-100 text-black font-semibold rounded-sm border border-border transition-all flex items-center justify-center gap-3 text-xs active:scale-[0.99]"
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
                      <div className="flex-1 h-[1px] bg-border" />
                      <span className="text-sm text-muted-foreground font-semibold">
                        {language === 'pt' ? 'ou' : language === 'fr' ? 'ou' : 'or'}
                      </span>
                      <div className="flex-1 h-[1px] bg-border" />
                    </div>
                  </div>
                )}

                {/* Info / Notice Banner */}
                {error && (
                  <div className="p-3 bg-accent/10 border border-accent/20 rounded-sm text-accent text-xs font-semibold flex items-center gap-2">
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
                          <div className="w-16 h-16 bg-surface rounded-sm border border-border overflow-hidden flex items-center justify-center">
                            {(avatarPreview || formData.avatar_url) ? (
                              <img src={avatarPreview || formData.avatar_url} alt={t('avatarAlt')} className="w-full h-full object-cover" />
                            ) : (
                              <User size={26} className="text-muted-foreground" />
                            )}
                          </div>
                          <label className="absolute bottom-0 right-0 p-1.5 bg-accent rounded-sm cursor-pointer hover:bg-accent-hover transition-colors">
                            <Camera size={12} className="text-black" />
                            <input 
                              type="file" 
                              accept="image/*"
                              className="hidden"
                              onChange={async (e) => {
                                const picked = e.target.files?.[0];
                                e.target.value = '';
                                if (!picked) return;
                                // Framed square here rather than after signup: the file is
                                // parked in pendingAvatar.ts and claimed by AuthContext once
                                // a session exists, so this is the only moment the person
                                // who chose it is still around to frame it.
                                const file = await requestCrop(picked, 'avatar');
                                if (!file) return;
                                // Preview only; the avatar is uploaded to R2 after signup
                                // (or later in Settings), since R2 uploads require a session.
                                setAvatarFile(file);
                                setAvatarPreview((previous) => {
                                  // Revoke a previously-picked file's preview before
                                  // replacing it — picking twice used to leak the
                                  // first blob URL for the rest of the session.
                                  if (previous) URL.revokeObjectURL(previous);
                                  return URL.createObjectURL(file);
                                });
                              }}
                            />
                          </label>
                        </div>
                        <span className="text-xs font-semibold text-muted-foreground">{t('uploadAvatar')}</span>
                      </div>

                      {/* Name input */}
                      <div className="relative rounded-sm bg-background border border-border focus-within:border-accent transition-all p-3">
                        <label className="block text-sm font-semibold text-muted-foreground mb-1">
                          {t('fullNamePlaceholder')}
                        </label>
                        <input 
                          type="text" 
                          required
                          className="w-full bg-transparent text-xs font-semibold text-foreground outline-none placeholder-muted-foreground/50"
                          placeholder={t('fullNamePlaceholder')}
                          value={formData.name}
                          onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        />
                      </div>

                      {/* Continent / Country */}
                      <div className="grid grid-cols-2 gap-3">
                        <div className="rounded-sm bg-background border border-border focus-within:border-accent transition-all p-2.5">
                          <label className="block text-xs font-semibold text-muted-foreground mb-1">{t('continent')}</label>
                          <select
                            required
                            className="w-full bg-transparent text-xs font-semibold text-foreground outline-none cursor-pointer"
                            value={formData.continent}
                            onChange={handleContinentChange}
                          >
                            <option value="" className="bg-surface">{t('continent')}</option>
                            {continents.map(c => (
                              <option key={c.id} value={c.name} className="bg-surface">{c.name}</option>
                            ))}
                          </select>
                        </div>

                        <div className="rounded-sm bg-background border border-border focus-within:border-accent transition-all p-2.5">
                          <label className="block text-xs font-semibold text-muted-foreground mb-1">{t('country')}</label>
                          <select
                            required
                            disabled={!formData.continent || loadingLocations}
                            className="w-full bg-transparent text-xs font-semibold text-foreground outline-none cursor-pointer disabled:opacity-40"
                            value={formData.country}
                            onChange={(e) => setFormData({ ...formData, country: e.target.value })}
                          >
                            <option value="" className="bg-surface">{t('country')}</option>
                            {countries.map(c => (
                              <option key={c.id} value={c.name} className="bg-surface">{c.name}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Main Input Box (Email or Phone) */}
                  <div className="relative rounded-sm bg-background border border-border focus-within:border-accent transition-all p-3">
                    <label className="block text-sm font-semibold text-accent mb-1">
                      {usePhone 
                        ? (language === 'pt' ? 'Número de telefone' : 'Phone number') 
                        : (language === 'pt' ? 'E-mail ou nome de utilizador' : language === 'fr' ? 'E-mail ou nom d\'utilisateur' : 'Email or username')}
                    </label>
                    {usePhone ? (
                      <input 
                        type="tel" 
                        required
                        className="w-full bg-transparent text-xs font-semibold text-foreground outline-none placeholder-muted-foreground/50"
                        placeholder="+351 910 000 000"
                        value={formData.phone}
                        onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                      />
                    ) : (
                      <input 
                        type="email" 
                        required
                        className="w-full bg-transparent text-xs font-semibold text-foreground outline-none placeholder-muted-foreground/50"
                        placeholder={t('authEmailPlaceholder')}
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      />
                    )}
                  </div>

                  {/* Password Input (if not forgot password) */}
                  {!isForgotPassword && (
                    <div className="relative rounded-sm bg-background border border-border focus-within:border-accent transition-all p-3">
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-sm font-semibold text-accent">
                          {t('password')}
                        </label>
                        {isLogin && (
                          <button
                            type="button"
                            onClick={() => setIsForgotPassword(true)}
                            className="text-sm font-semibold text-accent hover:underline"
                          >
                            {t('forgot')}
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type={showPassword ? "text" : "password"}
                          required
                          className="flex-1 bg-transparent text-xs font-semibold text-foreground outline-none placeholder-muted-foreground/50"
                          placeholder="••••••••"
                          value={formData.password}
                          onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="p-2 text-muted-foreground hover:text-foreground transition-colors flex items-center justify-center"
                          title={showPassword ? 'Hide password' : 'Show password'}
                        >
                          {showPassword ? (
                            <EyeOff size={16} />
                          ) : (
                            <Eye size={16} />
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  <TurnstileWidget ref={turnstileRef} onToken={setCaptchaToken} />

                  {/* Buttons in Parallel */}
                  <div className="grid grid-cols-2 gap-3 mt-4">
                    <button
                      type="submit"
                      disabled={loading || (!!import.meta.env.VITE_TURNSTILE_SITE_KEY && !captchaToken)}
                      className="w-full py-3.5 px-2 bg-accent hover:bg-accent-hover text-accent-foreground font-semibold rounded-sm transition-all flex items-center justify-center gap-2 disabled:opacity-50 text-xs active:scale-[0.98]"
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
                        className="w-full py-3.5 px-2 bg-transparent border border-border text-foreground font-semibold rounded-sm hover:bg-surface-2 transition-colors text-xs"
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
                        className="w-full py-3.5 px-2 bg-transparent border border-accent text-accent font-semibold rounded-sm hover:bg-accent/10 transition-colors text-xs"
                      >
                        {isLogin 
                          ? (language === 'pt' ? 'Inscrever-se' : 'Sign up') 
                          : (language === 'pt' ? 'Entrar na conta' : 'Sign in')}
                      </button>
                    )}
                  </div>
                </form>

                {/* Legal notice */}
                <p className="text-sm font-medium text-muted-foreground leading-relaxed mt-4">
                  {t('legalAgreePrefix')}{' '}
                  <Link to="/terms" className="text-accent font-semibold hover:underline">
                    {t('termsOfServiceLink')}
                  </Link>
                  ,{' '}
                  <Link to="/privacy" className="text-accent font-semibold hover:underline">
                    {t('privacyPolicyLink')}
                  </Link>{' '}
                  {t('and')}{' '}
                  <Link to="/cookies" className="text-accent font-semibold hover:underline">
                    {t('cookieUseLink')}
                  </Link>.
                </p>

              </div>
            )}
          </AnimatePresence>
        </div>

        {/* Right Airplane Brand Emblem Column (Desktop) */}
        <div className="hidden lg:flex items-center justify-center relative min-h-[500px]">
          {/* Subtle radial glow */}
          <div className="absolute w-96 h-96 bg-accent/20 rounded-full blur-3xl pointer-events-none" />

          {/* Giant Airplane Logo Badge */}
          <div className="relative z-10 w-80 h-80 sm:w-[340px] sm:h-[340px] rounded-full bg-white p-6 border-4 border-white/20 flex items-center justify-center transition-transform hover:scale-105 duration-300">
            <img 
              src={logoImg} 
              alt={t('airplaneLogoAlt')} 
              className="w-full h-full object-contain"
            />
          </div>
        </div>

      </div>

      {/* Footer Links */}
      <footer className="p-6 text-center text-xs text-muted-foreground z-20 border-t border-border max-w-7xl w-full mx-auto flex flex-wrap items-center justify-between gap-4 font-semibold">
        <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
          <Link to="/about" className="hover:underline hover:text-foreground transition-colors">
            {language === 'pt' ? 'Sobre' : language === 'fr' ? 'À propos' : 'About'}
          </Link>

          <a 
            href="#download" 
            onClick={(e) => {
              e.preventDefault();
              addToast(
                language === 'pt' ? 'Aplicação HIMMIH disponível em breve na App Store e Google Play!' : 
                language === 'fr' ? 'Application HIMMIH bientôt disponible sur App Store et Google Play !' : 
                'HIMMIH mobile app coming soon on App Store & Google Play!',
                'info'
              );
            }} 
            className="hover:underline hover:text-foreground transition-colors"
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
            className="hover:underline hover:text-foreground transition-colors"
          >
            {language === 'pt' ? 'Centro de Ajuda' : language === 'fr' ? 'Centre d\'aide' : 'Help Center'}
          </a>

          <Link to="/terms" className="hover:underline hover:text-foreground transition-colors">
            {language === 'pt' ? 'Termos de Serviço' : language === 'fr' ? 'Conditions d\'utilisation' : 'Terms of Service'}
          </Link>

          <Link to="/privacy" className="hover:underline hover:text-foreground transition-colors">
            {language === 'pt' ? 'Política de Privacidade' : language === 'fr' ? 'Politique de Confidentialité' : 'Privacy Policy'}
          </Link>

          <Link to="/cookies" className="hover:underline hover:text-foreground transition-colors">
            {language === 'pt' ? 'Política de cookies' : language === 'fr' ? 'Utilisation des cookies' : 'Cookie Policy'}
          </Link>

          <Link to="/accessibility" className="hover:underline hover:text-foreground transition-colors">
            {language === 'pt' ? 'Acessibilidade' : language === 'fr' ? 'Accessibilité' : 'Accessibility'}
          </Link>
        </div>
        <div className="text-sm text-muted-foreground w-full sm:w-auto">
          © {new Date().getFullYear()} HIMMIH, Inc.
        </div>
      </footer>
      {cropper}
    </div>
  );
}
