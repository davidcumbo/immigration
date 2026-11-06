import React from 'react';
import { ChevronRight, HeartHandshake, Mail, MessageCircle, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../../lib/LanguageContext';
import { safeContactHref } from '../../lib/safeUrl';
import { CONTACT_ADDRESSES } from '../../content/legal/entity';
import { UiCard } from '../ui/Surface';
import './settings.css';

/**
 * Settings › Ajuda e apoio: the four ways to get help, each one that already exists — the
 * community's help requests, the support conversation in Messages, the support mailbox and
 * Panfilo.ai. Nothing here is a new channel; this is the one screen that lists them.
 */
export function HelpSupport() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const rows: Array<{ icon: typeof Mail; label: string; desc: string; go: () => void }> = [
    { icon: HeartHandshake, label: t('helpCommunity'), desc: t('helpCommunityDesc'), go: () => navigate('/community') },
    { icon: MessageCircle, label: t('helpSupportChat'), desc: t('helpSupportChatDesc'), go: () => navigate('/messages') },
    { icon: Sparkles, label: t('helpPanfilo'), desc: t('helpPanfiloDesc'), go: () => navigate('/my-journey') },
  ];
  return (
    <UiCard>
      {rows.map(({ icon: Icon, label, desc, go }) => (
        <button key={label} type="button" className="ui-list-row" onClick={go}>
          <Icon className="ui-list-icon" aria-hidden />
          <span className="ui-list-main">
            <span className="ui-list-title">{label}</span>
            <span className="ui-list-desc">{desc}</span>
          </span>
          <ChevronRight className="ui-list-chevron" aria-hidden="true" />
        </button>
      ))}
      <a className="ui-list-row" href={safeContactHref(`mailto:${CONTACT_ADDRESSES.support}`)}>
        <Mail className="ui-list-icon" aria-hidden />
        <span className="ui-list-main">
          <span className="ui-list-title">{t('helpSupportEmail')}</span>
          <span className="ui-list-desc">{CONTACT_ADDRESSES.support}</span>
        </span>
        <ChevronRight className="ui-list-chevron" aria-hidden="true" />
      </a>
    </UiCard>
  );
}
