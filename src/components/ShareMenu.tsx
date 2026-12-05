import React, { useEffect, useMemo, useState } from 'react';
import { safeExternalHref } from '../lib/safeUrl';
import { Facebook, Instagram, MessageCircle, Linkedin, Copy, X, Share2 } from 'lucide-react';
import { Search, Check, Loader2, ArrowLeft } from 'lucide-react';
import { motion } from 'motion/react';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { useAuth } from '../lib/AuthContext';
import { nativeBridge } from '../lib/nativeBridge';
import { Avatar } from './Avatar';
import { messageApi, describeSocialError } from '../lib/socialApi';
import {
  type Companion,
  fetchAccompanying,
  fetchCompanions,
  filterShareRecipients,
  mergeShareRecipients,
} from '../lib/recommendations/accompany';
import { cn } from '../lib/utils';

interface ShareMenuProps {
  url: string;
  title: string;
  onClose: () => void;
  /**
   * Body sent to companions. Defaults to `url` (post / page share).
   * Forwarded chat uses `encodeForwardedMessage(...)` here.
   */
  messageBody?: string;
}

const STRIP_LIMIT = 9;
const PICKER_PAGE = 60;

function displayName(row: Companion, fallback: string): string {
  return (row.fullName || row.username || '').trim() || fallback;
}

export const ShareMenu: React.FC<ShareMenuProps> = ({ url, title, onClose, messageBody }) => {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const { user } = useAuth();
  const [panel, setPanel] = useState<'main' | 'more'>('main');
  const [query, setQuery] = useState('');
  const [recipients, setRecipients] = useState<Companion[]>([]);
  const [loadingPeople, setLoadingPeople] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [sentIds, setSentIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!user?.id) {
      setRecipients([]);
      return;
    }
    let cancelled = false;
    setLoadingPeople(true);
    void (async () => {
      try {
        const [companions, accompanying] = await Promise.all([
          fetchCompanions(user.id, PICKER_PAGE, 0),
          fetchAccompanying(user.id, PICKER_PAGE, 0),
        ]);
        if (cancelled) return;
        setRecipients(mergeShareRecipients(companions, accompanying));
      } catch {
        if (!cancelled) setRecipients([]);
      } finally {
        if (!cancelled) setLoadingPeople(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const stripPeople = useMemo(() => recipients.slice(0, STRIP_LIMIT), [recipients]);
  const filtered = useMemo(
    () => filterShareRecipients(recipients, query),
    [recipients, query],
  );

  const shareLinks = [
    {
      name: 'WhatsApp',
      icon: <MessageCircle size={20} className="text-[#25D366]" />,
      url: `https://wa.me/?text=${encodeURIComponent(title + ' ' + url)}`,
    },
    {
      name: 'Facebook',
      icon: <Facebook size={20} className="text-[#1877F2]" />,
      url: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
    },
    {
      name: 'Instagram',
      icon: <Instagram size={20} className="text-[#E4405F]" />,
      url: `https://www.instagram.com/`,
    },
    {
      name: 'TikTok',
      icon: (
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
          <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.17-2.89-.6-4.13-1.47V18.77a6.738 6.738 0 0 1-5.07 6.53 6.733 6.733 0 0 1-8.12-4.08 6.741 6.741 0 0 1 4.79-8.58c.2-.06.4-.1.6-.13V16.7c-.16.03-.31.07-.46.12a2.806 2.806 0 0 0-1.89 3.09 2.807 2.807 0 0 0 2.81 2.53c1.55-.01 2.81-1.28 2.81-2.83V0l.01.02z" />
        </svg>
      ),
      url: `https://www.tiktok.com/`,
    },
    {
      name: 'LinkedIn',
      icon: <Linkedin size={20} className="text-[#0A66C2]" />,
      url: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`,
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

  const sendToPerson = async (person: Companion) => {
    if (!user?.id) {
      addToast(t('needLoginToMessage') || 'Inicie sessão para enviar mensagens.', 'info');
      return;
    }
    if (sendingId || sentIds.has(person.id)) return;
    setSendingId(person.id);
    try {
      await messageApi.sendDirect({
        id: crypto.randomUUID(),
        receiverId: person.id,
        text: (messageBody ?? url).trim() || url,
      });
      setSentIds((prev) => new Set(prev).add(person.id));
      addToast(t('messageSent') || 'Mensagem enviada', 'success');
    } catch (err) {
      addToast(
        describeSocialError(err, t('toastMessageSendFailed'), t('accountLockedApi')),
        'error',
      );
    } finally {
      setSendingId(null);
    }
  };

  const anonymous = t('anonymous') || 'Utilizador';
  const canSend = Boolean(user?.id);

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
        aria-label={t('shareSendTo') || t('sharePost') || 'Partilhar'}
        className="ui-card ui-card--flush ui-liquid-dialog relative w-full max-w-sm max-h-[min(90vh,640px)] flex flex-col"
      >
        {panel === 'main' ? (
          <>
            <div className="ui-sheet-head">
              <h3 className="ui-section-label">{t('shareSendTo') || 'Enviar para'}</h3>
              {canSend && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPanel('more');
                    setQuery('');
                  }}
                  className="absolute top-[9px] right-14 z-10 px-2 py-1.5 text-sm font-bold text-accent hover:underline"
                >
                  {t('more') || 'Mais'}
                </button>
              )}
              <button
                type="button"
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

            <div className="p-[14px] overflow-y-auto">
              {canSend && (
                <div className="mb-4 pb-4 border-b border-border">
                  {loadingPeople && recipients.length === 0 ? (
                    <div className="flex justify-center py-6">
                      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                    </div>
                  ) : stripPeople.length === 0 ? (
                    <p className="py-3 text-center ui-row-desc">
                      {t('shareNoPeople') || 'Ainda sem companheiros ou acompanhados.'}
                    </p>
                  ) : (
                    <div className="grid grid-cols-3 gap-x-2 gap-y-3">
                      {stripPeople.map((person) => {
                        const busy = sendingId === person.id;
                        const sent = sentIds.has(person.id);
                        return (
                          <button
                            key={person.id}
                            type="button"
                            disabled={busy || (Boolean(sendingId) && !sent) || sent}
                            onClick={(e) => {
                              e.stopPropagation();
                              void sendToPerson(person);
                            }}
                            className="flex flex-col items-center gap-1.5 rounded-lg p-1 transition-opacity disabled:opacity-70"
                          >
                            <span className="relative">
                              <Avatar
                                src={person.avatarUrl}
                                alt=""
                                userId={person.id}
                                storyRing="none"
                                className="h-14 w-14 rounded-full"
                              />
                              {busy ? (
                                <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/50">
                                  <Loader2 className="h-5 w-5 animate-spin text-white" />
                                </span>
                              ) : sent ? (
                                <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-accent-text">
                                  <Check className="h-3 w-3" strokeWidth={3} />
                                </span>
                              ) : null}
                            </span>
                            <span className="w-full truncate text-center text-xs font-medium text-foreground leading-tight">
                              {displayName(person, anonymous)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <p className="ui-row-desc mb-4 truncate text-center">{url}</p>

              <div className="grid grid-cols-4 gap-6">
                {shareLinks.map((link) => (
                  <a
                    key={link.name}
                    href={safeExternalHref(link.url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex flex-col items-center gap-2 group"
                    onClick={() => {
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
                  type="button"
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
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleNativeShare();
                  }}
                  className="flex flex-col items-center gap-2 group"
                >
                  <div className="w-14 h-14 rounded-[14px] bg-surface-2 flex items-center justify-center group-hover:scale-110 transition-all duration-300 border border-border group-hover:border-accent/30">
                    <Share2 size={20} className="text-muted-foreground group-hover:text-accent transition-colors" />
                  </div>
                  <span className="ui-row-desc">{t('shareNative') || t('share') || 'Partilhar'}</span>
                </button>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="ui-sheet-head">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setPanel('main');
                  setQuery('');
                }}
                className="ui-control !left-3 !right-auto"
                aria-label={t('back') || 'Voltar'}
              >
                <ArrowLeft size={18} />
              </button>
              <h3 className="ui-section-label">{t('shareSearchPeople') || 'Pesquisar'}</h3>
              <button
                type="button"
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

            <div className="px-[14px] pb-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('shareSearchPlaceholder') || 'Pesquisar'}
                  autoFocus
                  className="w-full rounded-xl border border-border bg-input py-2.5 pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground outline-none focus:border-accent"
                />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {t('sharePeopleHint') || 'Companheiros e acompanhados'}
              </p>
            </div>

            <div className="flex-1 overflow-y-auto px-2 pb-4 min-h-0">
              {loadingPeople && recipients.length === 0 ? (
                <div className="flex justify-center py-10">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : filtered.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  {query.trim()
                    ? t('shareNoSearchResults') || 'Ninguém encontrado.'
                    : t('shareNoPeople') || 'Ainda sem companheiros ou acompanhados.'}
                </p>
              ) : (
                <ul className="space-y-0.5">
                  {filtered.map((person) => {
                    const busy = sendingId === person.id;
                    const sent = sentIds.has(person.id);
                    return (
                      <li key={person.id}>
                        <button
                          type="button"
                          disabled={busy || (Boolean(sendingId) && !sent)}
                          onClick={(e) => {
                            e.stopPropagation();
                            void sendToPerson(person);
                          }}
                          className={cn(
                            'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors',
                            'hover:bg-muted/40 disabled:opacity-60',
                          )}
                        >
                          <Avatar
                            src={person.avatarUrl}
                            alt=""
                            userId={person.id}
                            storyRing="none"
                            className="h-11 w-11 rounded-full shrink-0"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-foreground">
                              {displayName(person, anonymous)}
                            </span>
                            {person.username ? (
                              <span className="block truncate text-xs text-muted-foreground">
                                @{person.username}
                              </span>
                            ) : null}
                          </span>
                          <span className="shrink-0">
                            {busy ? (
                              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                            ) : sent ? (
                              <Check className="h-4 w-4 text-accent" />
                            ) : (
                              <Share2 className="h-4 w-4 text-accent" />
                            )}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </>
        )}
      </motion.div>
    </div>
  );
};
