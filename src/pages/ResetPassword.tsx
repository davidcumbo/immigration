import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, ArrowRight, Loader2, Info, CheckCircle2, Globe } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { supabase } from '../lib/supabase';
import { useLanguage, Language } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import logoImg from '../assets/images/regenerated_image_1778660882384.png';

export function ResetPassword() {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const { language, setLanguage, t } = useLanguage();
  const [showLangMenu, setShowLangMenu] = useState(false);
  const { addToast } = useToast();
  const navigate = useNavigate();

  const languages: { code: Language; label: string; flag: string }[] = [
    { code: 'en', label: 'English', flag: '🇺🇸' },
    { code: 'pt', label: 'Português', flag: '🇵🇹' },
    { code: 'fr', label: 'Français', flag: '🇫🇷' },
    { code: 'es', label: 'Español', flag: '🇪🇸' },
    { code: 'sw', label: 'Kiswahili', flag: '🇹🇿' },
  ];

  useEffect(() => {
    // Supabase handles the recovery token in the URL automatically.
    // We just check if a session was established.
    const checkSession = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        // Give it a small timeout to ensure the client has parsed the hash
        setTimeout(async () => {
          const { data: { session: retrySession } } = await supabase.auth.getSession();
          if (!retrySession) {
            navigate('/auth');
          }
        }, 1000);
      }
    };
    checkSession();
  }, [navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirmPassword) {
      setError(t('passwordsDontMatch'));
      return;
    }

    if (password.length < 8) {
      setError(t('passwordMinLength'));
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const { error } = await supabase.auth.updateUser({
        password: password
      });

      if (error) throw error;

      setSuccess(true);
      addToast(t('passwordUpdatedSuccess'), 'success');
      
      setTimeout(() => {
        navigate('/auth');
      }, 3000);
    } catch (err: any) {
      setError(err.message || t('authError'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="ui-page min-h-screen bg-background flex items-center justify-center p-4 font-sans text-foreground relative">
      {/* Language Switcher */}
      <div className="absolute top-6 right-6 z-50">
        <div className="relative">
          <button
            onClick={() => setShowLangMenu(!showLangMenu)}
            className="flex items-center gap-2 px-3 py-2 bg-surface-2 hover:bg-border rounded-full border border-border transition-colors text-xs font-bold text-foreground"
          >
            <Globe size={14} className="text-accent" />
            <span>{languages.find(l => l.code === language)?.label}</span>
          </button>

          <AnimatePresence>
            {showLangMenu && (
              <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.95 }}
                className="absolute right-0 mt-2 w-40 bg-surface border border-border rounded-xl overflow-hidden z-50"
              >
                {languages.map((lang) => (
                  <button
                    key={lang.code}
                    onClick={() => {
                      setLanguage(lang.code);
                      setShowLangMenu(false);
                    }}
                    className={cn(
                      "w-full flex items-center gap-3 px-4 py-3 text-xs font-medium transition-colors hover:bg-foreground/5 text-left",
                      language === lang.code ? "text-accent bg-accent/10" : "text-muted-foreground"
                    )}
                  >
                    <span className="text-base">{lang.flag}</span>
                    <span className="font-bold tracking-tight">{lang.label}</span>
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <motion.div 
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-[400px] bg-surface p-6 md:p-10 relative z-10 rounded-xl"
      >
        <div className="text-center mb-8 flex flex-col items-center">
          <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center overflow-hidden border border-border mb-6 mx-auto">
            <img 
              src={logoImg} 
              alt={t('edxLogoAlt')} 
              className="w-full h-full object-contain p-2"
            />
          </div>
          <h1 className="text-2xl font-bold tracking-tight mb-2 text-foreground">
            {t('resetPassword')}
          </h1>
          <p className="text-muted-foreground text-sm leading-relaxed mb-6">
            {t('enterNewPasswordDesc')}
          </p>
        </div>

        {success ? (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-center"
          >
            <CheckCircle2 size={40} className="text-accent mx-auto mb-6" />
            <p className="text-foreground font-bold mb-4">{t('passwordUpdatedSuccess')}</p>
            <p className="text-muted-foreground text-sm">
              {t('redirectingToLogin')}
            </p>
          </motion.div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="p-3 bg-accent/10 border border-accent/20 rounded-lg text-accent text-xs flex items-center gap-2">
                <Info size={14} className="shrink-0" />
                {error}
              </div>
            )}

            <div className="relative">
              <input 
                type="password" 
                required
                placeholder={t('newPassword')}
                className="w-full px-5 py-3.5 bg-surface-2 border border-transparent rounded-full focus:outline-none focus:border-accent focus:bg-surface transition-all text-sm text-foreground placeholder-muted-foreground"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            <div className="relative">
              <input 
                type="password" 
                required
                placeholder={t('confirmNewPassword')}
                className="w-full px-5 py-3.5 bg-surface-2 border border-transparent rounded-full focus:outline-none focus:border-accent focus:bg-surface transition-all text-sm text-foreground placeholder-muted-foreground"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>

            <button 
              disabled={loading}
              className="w-full py-4 bg-cta text-cta-foreground font-bold rounded-full hover:bg-cta transition-colors flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed mt-4 active:scale-[0.98] text-xs"
            >
              {loading ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <>
                  {t('updatePassword')} <ArrowRight size={18} />
                </>
              )}
            </button>
          </form>
        )}
      </motion.div>
    </div>
  );
}
