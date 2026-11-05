import React from 'react';
import { safeExternalHref } from '../lib/safeUrl';
import { Facebook, Instagram, MessageCircle, Linkedin, Copy, X, Share2 } from 'lucide-react';
import { motion } from 'motion/react';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { nativeBridge } from '../lib/nativeBridge';

interface ShareMenuProps {
  url: string;
  title: string;
  onClose: () => void;
}

export const ShareMenu: React.FC<ShareMenuProps> = ({ url, title, onClose }) => {
  const { t } = useLanguage();
  const { addToast } = useToast();

  const shareLinks = [
    { 
      name: 'WhatsApp', 
      icon: <MessageCircle size={20} className="text-[#25D366]" />, 
      url: `https://wa.me/?text=${encodeURIComponent(title + ' ' + url)}` 
    },
    { 
      name: 'Facebook', 
      icon: <Facebook size={20} className="text-[#1877F2]" />, 
      url: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}` 
    },
    { 
      name: 'Instagram', 
      icon: <Instagram size={20} className="text-[#E4405F]" />, 
      url: `https://www.instagram.com/` 
    },
    { 
      name: 'TikTok', 
      icon: (
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
          <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.17-2.89-.6-4.13-1.47V18.77a6.738 6.738 0 0 1-5.07 6.53 6.733 6.733 0 0 1-8.12-4.08 6.741 6.741 0 0 1 4.79-8.58c.2-.06.4-.1.6-.13V16.7c-.16.03-.31.07-.46.12a2.806 2.806 0 0 0-1.89 3.09 2.807 2.807 0 0 0 2.81 2.53c1.55-.01 2.81-1.28 2.81-2.83V0l.01.02z" />
        </svg>
      ), 
      url: `https://www.tiktok.com/` 
    },
    { 
      name: 'LinkedIn', 
      icon: <Linkedin size={20} className="text-[#0A66C2]" />, 
      url: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}` 
    },
  ];

  const copyToClipboard = () => {
    navigator.clipboard.writeText(url);
    addToast(t('urlCopied') || 'Link copiado!', 'success');
    onClose();
  };

  const handleNativeShare = async () => {
    // The phone's own share sheet (src/native/links.ts); a dismissed sheet leaves the menu open.
    const bridge = nativeBridge();
    if (bridge) {
      if (await bridge.share({ title, url })) onClose();
      return;
    }
    if (navigator.share) {
      try {
        await navigator.share({
          title,
          url,
        });
        onClose();
      } catch (err) {
        console.error('Error sharing:', err);
      }
    } else {
      copyToClipboard();
    }
  };

  return (
    <div className="fixed inset-0 z-[10500] flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
      />
      <motion.div 
        initial={{ opacity: 0, scale: 0.9, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.9, y: 20 }}
        role="dialog"
        aria-modal="true"
        aria-label={t('sharePost') || 'Partilhar'}
        className="ui-card ui-card--flush ui-liquid-dialog relative w-full max-w-sm"
      >
        {/* The same head as the comment sheet and the post-options sheet — title
            centred, round control right, one hairline under it — instead of a
            left-aligned title of its own. */}
        <div className="ui-sheet-head">
          <h3 className="ui-section-label">{t('sharePost') || 'Partilhar'}</h3>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            aria-label={t('close')}
            className="ui-control"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-[14px]">
        <p className="ui-row-desc mb-4 truncate text-center">{url}</p>

        <div className="grid grid-cols-4 gap-6">
          {shareLinks.map((link) => (
            <a 
              key={link.name}
              href={safeExternalHref(link.url)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex flex-col items-center gap-2 group"
              onClick={(e) => {
                if (link.name === 'Instagram' || link.name === 'TikTok') {
                  // Do nothing special, just open the link
                } else {
                  onClose();
                }
              }}
            >
              <div className="w-14 h-14 rounded-[14px] bg-surface-2 flex items-center justify-center group-hover:scale-110 transition-all duration-300 border border-border group-hover:border-accent/30">
                {link.icon}
              </div>
              <span className="ui-row-desc">{link.name}</span>
            </a>
          ))}
          
          <button 
            onClick={(e) => {
              e.stopPropagation();
              copyToClipboard();
            }}
            className="flex flex-col items-center gap-2 group"
          >
            <div className="w-14 h-14 rounded-[14px] bg-surface-2 flex items-center justify-center group-hover:scale-110 transition-all duration-300 border border-border group-hover:border-accent/30">
              <Copy size={20} className="text-muted-foreground group-hover:text-accent transition-colors" />
            </div>
            <span className="ui-row-desc">{t('copyLink') || 'Copiar'}</span>
          </button>

          <button 
            onClick={(e) => {
              e.stopPropagation();
              handleNativeShare();
            }}
            className="flex flex-col items-center gap-2 group"
          >
            <div className="w-14 h-14 rounded-[14px] bg-surface-2 flex items-center justify-center group-hover:scale-110 transition-all duration-300 border border-border group-hover:border-accent/30">
              <Share2 size={20} className="text-muted-foreground group-hover:text-accent transition-colors" />
            </div>
            <span className="ui-row-desc">{t('more') || 'Mais'}</span>
          </button>
        </div>
        </div>
      </motion.div>
    </div>
  );
};
