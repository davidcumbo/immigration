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

    if (password.length < 6) {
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
    <div className="min-h-screen bg-[#0a0a0b] flex items-center justify-center p-4 font-sans text-[#D7DADC] relative">
      {/* Language Switcher */}
      <div className="absolute top-6 right-6 z-50">
        <div className="relative">
          <button
            onClick={() => setShowLangMenu(!showLangMenu)}
            className="flex items-center gap-2 px-3 py-2 bg-[#272729] hover:bg-[#333335] rounded-full border border-white/10 transition-colors text-xs font-bold text-white uppercase tracking-widest shadow-lg"
          >
            <Globe size={14} className="text-[#D93A00]" />
            <span>{languages.find(l => l.code === language)?.label}</span>
          </button>

          <AnimatePresence>
            {showLangMenu && (
              <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.95 }}
                className="absolute right-0 mt-2 w-40 bg-[#1A1A1B] border border-white/10 rounded-xl shadow-2xl overflow-hidden z-50"
              >
                {languages.map((lang) => (
                  <button
                    key={lang.code}
                    onClick={() => {
                      setLanguage(lang.code);
                      setShowLangMenu(false);
                    }}
                    className={cn(
                      "w-full flex items-center gap-3 px-4 py-3 text-xs font-medium transition-colors hover:bg-white/5 text-left",
                      language === lang.code ? "text-[#D93A00] bg-white/5" : "text-[#818384]"
                    )}
                  >
                    <span className="text-base">{lang.flag}</span>
                    <span className="font-bold tracking-tight uppercase tracking-widest">{lang.label}</span>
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
        className="w-full max-w-[400px] bg-[#1A1A1B] p-6 md:p-10 relative z-10 rounded-xl"
      >
        <div className="text-center mb-8 flex flex-col items-center">
          <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center overflow-hidden border border-white/10 mb-6 mx-auto">
            <img 
              src={logoImg} 
              alt={t('edxLogoAlt')} 
              className="w-full h-full object-contain p-2"
            />
          </div>
          <h1 className="text-2xl font-bold tracking-tight mb-2 text-white">
            {t('resetPassword')}
          </h1>
          <p className="text-[#818384] text-sm leading-relaxed mb-6">
            {t('enterNewPasswordDesc')}
          </p>
        </div>

        {success ? (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-center"
          >
            <CheckCircle2 size={40} className="text-[#D93A00] mx-auto mb-6" />
            <p className="text-white font-bold mb-4">{t('passwordUpdatedSuccess')}</p>
            <p className="text-[#818384] text-sm">
              {t('redirectingToLogin')}
            </p>
          </motion.div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="p-3 bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 rounded-lg text-[#1d9bf0] text-xs flex items-center gap-2">
                <Info size={14} className="shrink-0" />
                {error}
              </div>
            )}

            <div className="relative">
              <input 
                type="password" 
                required
                placeholder={t('newPassword')}
                className="w-full px-5 py-3.5 bg-[#272729] border border-transparent rounded-full focus:outline-none focus:border-[#D93A00] focus:bg-[#1A1A1B] transition-all text-sm text-white placeholder-[#818384]"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            <div className="relative">
              <input 
                type="password" 
                required
                placeholder={t('confirmNewPassword')}
                className="w-full px-5 py-3.5 bg-[#272729] border border-transparent rounded-full focus:outline-none focus:border-[#D93A00] focus:bg-[#1A1A1B] transition-all text-sm text-white placeholder-[#818384]"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>

            <button 
              disabled={loading}
              className="w-full py-4 bg-[#D93A00] text-white font-bold rounded-full hover:bg-[#FF4500] transition-colors flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed mt-4 shadow-lg active:scale-[0.98] uppercase text-xs tracking-widest"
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
