import React from 'react';
import { motion } from 'motion/react';
import { X } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';

export default function UserDetailsModal({ userId, onClose }: { userId: string, onClose: () => void }) {
  const { t } = useLanguage();
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <motion.div 
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/80 backdrop-blur-sm"
      />
      <motion.div 
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="relative bg-surface border border-white/10 w-full max-w-lg rounded-2xl p-8 shadow-2xl"
      >
        <button 
          onClick={onClose}
          className="absolute right-6 top-6 p-2 text-muted-foreground hover:text-foreground"
        >
          <X size={20} />
        </button>
        <h2 className="text-xl font-semibold text-foreground tracking-tighter">{t('memberLabel')} <span className="text-accent">{t('profileLabel')}</span></h2>
        <div className="mt-6 space-y-4">
          <p className="text-muted-foreground text-sm">{t('loadingMemberData')} <span className="text-foreground font-mono">{userId}</span></p>
          <div className="h-40 bg-surface-2 rounded-xl animate-pulse" />
        </div>
      </motion.div>
    </div>
  );
}
