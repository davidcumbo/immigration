import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Lock, ArrowRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';

interface LoginRequiredModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const LoginRequiredModal: React.FC<LoginRequiredModalProps> = ({ isOpen, onClose }) => {
  const { t } = useLanguage();
  const navigate = useNavigate();

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
      <motion.div 
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/80 backdrop-blur-sm"
      />
      <motion.div 
        initial={{ y: "100%" }}
        animate={{ y: 0 }}
        exit={{ y: "100%" }}
        transition={{ type: 'spring', damping: 25, stiffness: 300 }}
        className="relative w-full max-w-md bg-surface-2 border border-border rounded-2xl overflow-hidden shadow-2xl"
      >
        <div className="p-6 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2 text-amber-500">
            <Lock size={20} />
            <h2 className="text-lg font-bold">{t('loginRequired')}</h2>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-foreground/5 rounded-full transition-colors">
            <X size={20} />
          </button>
        </div>
        
        <div className="p-8 text-center">
          <Lock size={48} className="text-amber-500 mx-auto mb-6" />
          <p className="text-foreground/80 mb-8 leading-relaxed">
            {t('loginRequiredDesc')}
          </p>
          
          <div className="flex flex-col gap-3">
            <button 
              onClick={() => {
                onClose();
                navigate('/auth');
              }}
              className="w-full py-4 bg-accent text-accent-foreground font-bold rounded-xl hover:bg-emerald-700 transition-all flex items-center justify-center gap-2 group"
            >
              {t('goToLogin')}
              <ArrowRight size={18} className="group-hover:translate-x-1 transition-transform" />
            </button>
            <button 
              onClick={onClose}
              className="w-full py-4 bg-white/5 text-foreground font-bold rounded-xl hover:bg-foreground/10 transition-all"
            >
              {t('cancel')}
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
