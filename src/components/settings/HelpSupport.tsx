import React, { useState } from 'react';
import { AlertTriangle, ChevronRight, CreditCard, HeartHandshake, LifeBuoy, Mail, MessageCircle, Search, ShieldCheck, Sparkles, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../../lib/LanguageContext';
import { safeContactHref } from '../../lib/safeUrl';
import { CONTACT_ADDRESSES } from '../../content/legal/entity';
import { UiCard, UiSectionLabel } from '../ui/Surface';
import './settings.css';

/**
 * Settings › Ajuda e apoio, after Instagram's own: a search box, the ways to get help that already
 * exist — reporting a problem to the team, the account's standing, the plan, the community's help
 * requests, the support conversation in Messages, the support mailbox — then "your support
 * activity", and Panfilo.ai as the one wide action. Nothing here is a new channel; this is the one
 * screen that lists them.
 */

type Icon = typeof Mail;

function Row({ icon: IconComponent, label, desc, onClick }: { icon: Icon; label: string; desc?: string; onClick: () => void }) {
  return (
    <button type="button" className="ui-list-row" onClick={onClick}>
      <IconComponent className="ui-list-icon" aria-hidden />
      <span className="ui-list-main">
        <span className="ui-list-title">{label}</span>
        {desc && <span className="ui-list-desc">{desc}</span>}
      </span>
      <ChevronRight className="ui-list-chevron" aria-hidden="true" />
    </button>
  );
}

export function HelpSupport() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');

  const search = (event: React.FormEvent) => {
    event.preventDefault();
    const q = query.trim().slice(0, 120);
    if (q) navigate(`/search?q=${encodeURIComponent(q)}`);
  };

  return (
    <>
      <form className="settings-search" role="search" onSubmit={search}>
        <Search aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('helpSearchPlaceholder')}
          aria-label={t('helpSearchPlaceholder')}
          maxLength={120}
          enterKeyHint="search"
        />
      </form>

      <div className="settings-hero">
        <span className="settings-hero-mark" aria-hidden="true"><LifeBuoy size={44} /></span>
        <h2 className="settings-hero-title">{t('settingsHelpTitle')}</h2>
      </div>

      <UiCard>
        <Row icon={AlertTriangle} label={t('helpReportProblem')} desc={t('helpReportProblemDesc')} onClick={() => navigate('/settings?section=report')} />
        <Row icon={ShieldCheck} label={t('settingsAccountStatus')} desc={t('helpAccountStatusDesc')} onClick={() => navigate('/settings?section=status')} />
        <Row icon={CreditCard} label={t('helpPlan')} desc={t('helpPlanDesc')} onClick={() => navigate('/credits')} />
        <Row icon={HeartHandshake} label={t('helpCommunity')} desc={t('helpCommunityDesc')} onClick={() => navigate('/community')} />
        <Row icon={MessageCircle} label={t('helpSupportChat')} desc={t('helpSupportChatDesc')} onClick={() => navigate('/messages')} />
        <a className="ui-list-row" href={safeContactHref(`mailto:${CONTACT_ADDRESSES.support}`)}>
          <Mail className="ui-list-icon" aria-hidden />
          <span className="ui-list-main">
            <span className="ui-list-title">{t('helpSupportEmail')}</span>
            <span className="ui-list-desc">{CONTACT_ADDRESSES.support}</span>
          </span>
          <ChevronRight className="ui-list-chevron" aria-hidden="true" />
        </a>
      </UiCard>

      <UiSectionLabel>{t('helpActivityTitle')}</UiSectionLabel>
      <UiCard>
        <Row icon={Trash2} label={t('helpRemovals')} desc={t('helpRemovalsDesc')} onClick={() => navigate('/settings?section=status')} />
      </UiCard>

      <button type="button" className="settings-cta" onClick={() => navigate('/my-journey')}>
        <Sparkles size={18} aria-hidden />
        {t('helpAskPanfilo')}
      </button>
    </>
  );
}
