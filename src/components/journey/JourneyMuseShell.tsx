import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckSquare,
  FileText,
  LayoutGrid,
  Lightbulb,
  LogOut,
  Menu,
  MessageSquare,
  MoreHorizontal,
  Paperclip,
  RotateCcw,
  Settings,
  SquarePen,
  X,
} from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import {
  conversationDisplayTitle,
  groupConversationsByTime,
  type GroupableConversation,
} from '../../lib/journeyConversationGroups';
import { JOURNEY_EXPLORE_LINKS, type JourneyMuseSurface } from '../../lib/journeyExplore';
import './journeyMuse.css';

const SIDEBAR_KEY = 'journey-muse-sidebar-open';

export interface JourneyMuseShellProps {
  userId: string | undefined;
  userName: string;
  avatar: ReactNode;
  planLabel?: string;
  conversationTitle: string;
  processSubtitle: string;
  conversations: GroupableConversation[];
  activeConversationId: string | null;
  surface: JourneyMuseSurface;
  showEmptyHome: boolean;
  children: ReactNode;
  onSurfaceChange: (surface: JourneyMuseSurface) => void;
  onNewChat: () => void;
  onOpenConversation: (id: string) => void;
  onQuickStart: (prompt: string) => void;
  onAttachDocuments: () => void;
  onSignOut: () => void;
  /** Opens the existing journey profile wizard — keeps the overview profile entry reachable from the shell. */
  onOpenProfile?: () => void;
  /** Restart the whole journey process (Library chrome — replaces the old PageHeader control). */
  onRestartProcess?: () => void;
  /** When false, only the in-page tool PageHeader is shown (avoids a stacked double header). */
  showTopBar?: boolean;
  search: string;
  onSearchChange: (value: string) => void;
}

function readSidebarOpen(userId: string | undefined): boolean {
  try {
    const raw = localStorage.getItem(`${SIDEBAR_KEY}:${userId ?? 'anon'}`);
    if (raw === '0') return false;
    if (raw === '1') return true;
  } catch {
    /* private mode */
  }
  return typeof window !== 'undefined' ? window.innerWidth > 900 : true;
}

export function JourneyMuseShell({
  userId,
  userName,
  avatar,
  planLabel,
  conversationTitle,
  processSubtitle,
  conversations,
  activeConversationId,
  surface,
  showEmptyHome,
  children,
  onSurfaceChange,
  onNewChat,
  onOpenConversation,
  onQuickStart,
  onAttachDocuments,
  onSignOut,
  onOpenProfile,
  onRestartProcess,
  showTopBar = true,
  search,
  onSearchChange,
}: JourneyMuseShellProps) {
  const { t } = useLanguage();
  const [sidebarOpen, setSidebarOpen] = useState(() => readSidebarOpen(userId));
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(`${SIDEBAR_KEY}:${userId ?? 'anon'}`, sidebarOpen ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [sidebarOpen, userId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => {
      const title = (c.title || '').toLocaleLowerCase();
      return title.includes(q) || c.id.toLocaleLowerCase().includes(q);
    });
  }, [conversations, search]);

  const groups = useMemo(() => groupConversationsByTime(filtered), [filtered]);

  const bucketLabel = (bucket: string) => {
    switch (bucket) {
      case 'today': return t('journeyMuseToday') || 'Today';
      case 'yesterday': return t('journeyMuseYesterday') || 'Yesterday';
      case 'last7Days': return t('journeyMuseLast7Days') || 'Last 7 days';
      default: return t('journeyMuseOlder') || 'Older';
    }
  };

  const quickCards = [
    { key: 'work', label: t('journeyMuseQuickWork') || 'Work', prompt: t('journeyMuseQuickWork') || 'I want to work abroad' },
    { key: 'study', label: t('journeyMuseQuickStudy') || 'Study', prompt: t('journeyMuseQuickStudy') || 'I want to study abroad' },
    { key: 'tourism', label: t('journeyMuseQuickTourism') || 'Tourism', prompt: t('journeyMuseQuickTourism') || 'I want to travel' },
    { key: 'family', label: t('journeyMuseQuickFamily') || 'Family', prompt: t('journeyMuseQuickFamily') || 'I want family reunification' },
  ] as const;

  const navItems: Array<{ id: JourneyMuseSurface; label: string; icon: typeof MessageSquare }> = [
    { id: 'chat', label: t('journeyMuseMainChat') || 'Chat', icon: MessageSquare },
    { id: 'documents', label: t('documents') || 'Documents', icon: FileText },
    { id: 'ideas', label: t('journeyMuseIdeas') || 'Ideas', icon: Lightbulb },
    { id: 'goals', label: t('journeyMuseGoals') || 'Goals', icon: CheckSquare },
    { id: 'library', label: t('journeyMuseLibrary') || 'Library', icon: LayoutGrid },
  ];

  const shellClass = [
    'journey-muse',
    sidebarOpen ? '' : 'journey-muse--collapsed',
    drawerOpen ? 'journey-muse--drawer-open' : '',
  ].filter(Boolean).join(' ');

  const closeDrawer = () => setDrawerOpen(false);

  return (
    <div className={shellClass}>
      {drawerOpen ? (
        <button type="button" className="journey-muse__backdrop" aria-label={t('journeyMuseCloseMenu') || 'Close menu'} onClick={closeDrawer} />
      ) : null}

      <aside className="journey-muse__sidebar" aria-label={t('myJourney')}>
        <div className="journey-muse__brand">
          <span className="journey-muse__brand-mark" aria-hidden="true">H</span>
          <span>HIMMIH TRIP</span>
        </div>

        <button type="button" className="journey-muse__new" onClick={() => { onNewChat(); closeDrawer(); }}>
          <SquarePen size={16} aria-hidden="true" />
          {t('journeyMuseNewChat') || 'New chat'}
        </button>

        <label className="sr-only" htmlFor="journey-muse-search">{t('journeyMuseSearchChats') || 'Search chats'}</label>
        <input
          id="journey-muse-search"
          className="journey-muse__search"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={t('journeyMuseSearchChats') || 'Search chats'}
        />

        <p className="journey-muse__section-label">{t('journeyMuseConversations') || 'Conversations'}</p>
        <div className="journey-muse__history" role="list">
          {groups.length === 0 ? (
            <p className="ui-card-hint px-2">{t('journeyMuseEmptyHint') || 'No conversations yet.'}</p>
          ) : groups.map((group) => (
            <div key={group.bucket}>
              <div className="journey-muse__bucket">{bucketLabel(group.bucket)}</div>
              {group.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="listitem"
                  className="journey-muse__chat-btn"
                  aria-current={item.id === activeConversationId ? 'true' : undefined}
                  data-archived={item.archived ? 'true' : undefined}
                  onClick={() => { onOpenConversation(item.id); closeDrawer(); onSurfaceChange('chat'); }}
                >
                  {conversationDisplayTitle(item.title, t('journeyMuseMainChat') || 'Chat')}
                </button>
              ))}
            </div>
          ))}
        </div>

        <p className="journey-muse__section-label">{t('journeyMuseExplore') || 'Explore'}</p>
        <nav className="journey-muse__explore" aria-label={t('journeyMuseExplore') || 'Explore'}>
          {JOURNEY_EXPLORE_LINKS.map((link) => (
            <Link key={link.id} to={link.path} className="journey-muse__explore-link" onClick={closeDrawer}>
              {t(link.labelKey) || link.labelKey}
            </Link>
          ))}
        </nav>

        <div className="journey-muse__footer">
          <button
            type="button"
            className="journey-muse__footer-link"
            onClick={() => {
              onOpenProfile?.();
              closeDrawer();
            }}
            aria-label={t('editProfile') || userName}
          >
            <span className="settings-avatar shrink-0">{avatar}</span>
            <span className="min-w-0 flex-1 text-left">
              <span className="ui-list-title truncate block">{userName}</span>
              {planLabel ? <span className="ui-list-desc truncate block">{planLabel}</span> : null}
            </span>
          </button>
          <Link to="/settings" className="journey-muse__footer-link" onClick={closeDrawer}>
            <Settings size={16} aria-hidden="true" />
            {t('settings') || 'Settings'}
          </Link>
          <button type="button" className="journey-muse__footer-link" onClick={onSignOut}>
            <LogOut size={16} aria-hidden="true" />
            {t('signOut') || 'Sign out'}
          </button>
        </div>
      </aside>

      <div className="journey-muse__main">
        {showTopBar ? (
        <header className="journey-muse__top">
          <button
            type="button"
            className="journey-muse__icon-btn"
            aria-label={drawerOpen || sidebarOpen ? (t('journeyMuseCollapseSidebar') || 'Collapse sidebar') : (t('journeyMuseExpandSidebar') || 'Open menu')}
            onClick={() => {
              if (window.innerWidth <= 900) setDrawerOpen((open) => !open);
              else setSidebarOpen((open) => !open);
            }}
          >
            {drawerOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
          <div className="journey-muse__title-wrap">
            <h1 className="journey-muse__title">{conversationTitle}</h1>
            {processSubtitle ? <p className="journey-muse__subtitle">{processSubtitle}</p> : null}
          </div>
          <button
            type="button"
            className="journey-muse__icon-btn"
            aria-label={t('journeyMuseAttachDocs') || 'Attach documents'}
            onClick={onAttachDocuments}
          >
            <Paperclip size={18} />
          </button>
          {surface === 'library' && onRestartProcess ? (
            <button
              type="button"
              className="journey-muse__icon-btn"
              aria-label={t('restartProcess') || 'Restart'}
              title={t('restartProcess') || 'Restart'}
              onClick={onRestartProcess}
            >
              <RotateCcw size={18} />
            </button>
          ) : (
            <button
              type="button"
              className="journey-muse__icon-btn"
              aria-label={t('moreOptions') || 'More'}
              onClick={() => onSurfaceChange('library')}
            >
              <MoreHorizontal size={18} />
            </button>
          )}
        </header>
        ) : null}

        <div className="journey-muse__body">
          {/* Quick chips are additive only — never replace children (entry flow, chat, hub). */}
          {surface === 'chat' && showEmptyHome ? (
            <div className="journey-muse__empty">
              <h2>{t('journeyMuseEmptyTitle') || 'Panfilo.ai'}</h2>
              <p>{t('journeyMuseGreeting') || 'Where do you want to go, and why?'}</p>
              <div className="journey-muse__cards" aria-label={t('journeyMuseIdeas') || 'Ideas'}>
                {quickCards.map((card) => (
                  <button
                    key={card.key}
                    type="button"
                    className="journey-muse__chip"
                    onClick={() => onQuickStart(card.prompt)}
                  >
                    {card.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {children}
        </div>

        <div className="journey-muse__bottom">
          <nav className="journey-muse__bottom-bar" aria-label={t('hubYourTools') || 'Tools'}>
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className="journey-muse__nav-btn"
                  aria-label={item.label}
                  aria-current={surface === item.id ? 'true' : undefined}
                  onClick={() => {
                    onSurfaceChange(item.id);
                    closeDrawer();
                  }}
                >
                  <Icon size={20} aria-hidden="true" />
                </button>
              );
            })}
          </nav>
        </div>
      </div>
    </div>
  );
}
