import React from 'react';
import { Facebook, Instagram, MessageCircle, Linkedin, Copy, X, Share2 } from 'lucide-react';
import { motion } from 'motion/react';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';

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
    <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4">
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
        className="relative w-full max-w-sm bg-[#1c1c1e] border border-white/10 rounded-3xl p-6 shadow-2xl shadow-black/40 overflow-hidden"
      >
        <div className="flex items-center justify-between mb-6">
          <div className="flex flex-col">
            <h3 className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 mb-1">{t('sharePost') || 'Partilhar'}</h3>
            <p className="text-[10px] text-slate-500 font-medium truncate max-w-[200px]">{url}</p>
          </div>
          <button 
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }} 
            className="p-2 hover:bg-white/5 rounded-full transition-colors text-slate-400 hover:text-white"
          >
            <X size={20} />
          </button>
        </div>

        <div className="grid grid-cols-4 gap-6">
          {shareLinks.map((link) => (
            <a 
              key={link.name}
              href={link.url}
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
              <div className="w-14 h-14 rounded-2xl bg-white/5 flex items-center justify-center group-hover:scale-110 transition-all duration-300 border border-white/10 group-hover:border-blue-500/30 group-hover:shadow-lg group-hover:shadow-blue-500/10">
                {link.icon}
              </div>
              <span className="text-[10px] font-black uppercase tracking-widest text-slate-500 group-hover:text-slate-900 dark:group-hover:text-white transition-colors">{link.name}</span>
            </a>
          ))}
          
          <button 
            onClick={(e) => {
              e.stopPropagation();
              copyToClipboard();
            }}
            className="flex flex-col items-center gap-2 group"
          >
            <div className="w-14 h-14 rounded-2xl bg-white/5 flex items-center justify-center group-hover:scale-110 transition-all duration-300 border border-white/10 group-hover:border-blue-500/30 group-hover:shadow-lg group-hover:shadow-blue-500/10">
              <Copy size={20} className="text-slate-400 group-hover:text-blue-500 transition-colors" />
            </div>
            <span className="text-[10px] font-black uppercase tracking-widest text-slate-500 group-hover:text-slate-900 dark:group-hover:text-white transition-colors">{t('copyLink') || 'Copiar'}</span>
          </button>

          <button 
            onClick={(e) => {
              e.stopPropagation();
              handleNativeShare();
            }}
            className="flex flex-col items-center gap-2 group"
          >
            <div className="w-14 h-14 rounded-2xl bg-white/5 flex items-center justify-center group-hover:scale-110 transition-all duration-300 border border-white/10 group-hover:border-blue-500/30 group-hover:shadow-lg group-hover:shadow-blue-500/10">
              <Share2 size={20} className="text-slate-400 group-hover:text-blue-500 transition-colors" />
            </div>
            <span className="text-[10px] font-black uppercase tracking-widest text-slate-500 group-hover:text-slate-900 dark:group-hover:text-white transition-colors">{t('more') || 'Mais'}</span>
          </button>
        </div>
      </motion.div>
    </div>
  );
};
