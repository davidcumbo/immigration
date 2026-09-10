import React from 'react';
import { Lock, ArrowRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { Modal } from './ui/Modal';

interface LoginRequiredModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const LoginRequiredModal: React.FC<LoginRequiredModalProps> = ({ isOpen, onClose }) => {
  const { t } = useLanguage();
  const navigate = useNavigate();

  if (!isOpen) return null;

  return (
    <Modal
      title={t('loginRequired')}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 bg-surface-2 border border-border text-foreground rounded-sm text-xs font-semibold transition-all active:scale-95 hover:bg-foreground/5"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              navigate('/auth');
            }}
            className="flex-1 flex items-center justify-center gap-2 py-3 bg-cta text-cta-foreground border border-cta font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90"
          >
            {t('goToLogin')}
            <ArrowRight size={14} className="shrink-0" />
          </button>
        </>
      }
    >
      <div className="flex flex-col items-center py-4 text-center">
        <div className="w-16 h-16 bg-accent/10 border border-accent/20 rounded-sm flex items-center justify-center mb-6">
          <Lock size={32} className="text-accent" />
        </div>
        <p className="text-sm font-semibold text-muted-foreground leading-relaxed">
          {t('loginRequiredDesc')}
        </p>
      </div>
    </Modal>
  );
};
