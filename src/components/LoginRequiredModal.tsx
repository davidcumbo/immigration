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
          <button type="button" onClick={onClose} className="ui-pill ui-pill--keep-label flex-1">
            {t('cancel')}
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              navigate('/auth');
            }}
            className="ui-pill ui-pill--primary ui-pill--keep-label flex-1"
          >
            {t('goToLogin')}
            <ArrowRight size={16} className="shrink-0" />
          </button>
        </>
      }
    >
      {/* The reference's empty/status voice: an icon in a round disc, one line of text. */}
      <div className="flex flex-col items-center py-4 text-center">
        <div className="mb-[14px] flex h-14 w-14 items-center justify-center rounded-full bg-surface-2 text-muted-foreground">
          <Lock size={24} />
        </div>
        <p className="ui-row-desc max-w-[320px] text-sm">{t('loginRequiredDesc')}</p>
      </div>
    </Modal>
  );
};
