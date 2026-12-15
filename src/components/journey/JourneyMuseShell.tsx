import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckSquare,
  FileText,
  LayoutGrid,
  Lightbulb,
  LogOut,
  MessageSquare,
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

export type JourneyMuseHeaderApi = {
  openMenu: () => void;
  closeDrawer: () => void;
};

export interface JourneyMuseShellProps {
  userId: string | undefined;
  userName: string;
  avatar: ReactNode;
  planLabel?: string;
  conversations: GroupableConversation[];
  activeConversationId: string | null;
  surface: JourneyMuseSurface;
  showEmptyHome: boolean;
  /** When the Panfilo chat fills the Painel, hide the Muse tool strip so the composer sits at the bottom. */
  hideBottomNav?: boolean;
  /** Platform PageHeader (or tool header) — never a second Muse chrome bar. */
  header?: ReactNode | ((api: JourneyMuseHeaderApi) => ReactNode);
  children: ReactNode;
  onSurfaceChange: (surface: JourneyMuseSurface) => void;
  onNewChat: () => void;
  onOpenConversation: (id: string) => void;
  onQuickStart: (prompt: string) => void;
  onSignOut: () => void;
  /** Opens the existing journey profile wizard — keeps the overview profile entry reachable from the shell. */
  onOpenProfile?: () => void;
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
  conversations,
  activeConversationId,
  surface,
  showEmptyHome,
  hideBottomNav = false,
  header,
  children,
  onSurfaceChange,
  onNewChat,
  onOpenConversation,
  onQuickStart,
  onSignOut,
  onOpenProfile,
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
    hideBottomNav ? 'journey-muse--chat-focus' : '',
  ].filter(Boolean).join(' ');

  const closeDrawer = () => setDrawerOpen(false);
  const openMenu = () => {
    // Always open: phone uses the drawer; desktop expands the sidebar if it was collapsed.
    setSidebarOpen(true);
    if (typeof window !== 'undefined' && window.innerWidth <= 900) setDrawerOpen(true);
  };
  const headerApi: JourneyMuseHeaderApi = { openMenu, closeDrawer };
  const headerNode = typeof header === 'function' ? header(headerApi) : header;

  return (
    <div className={shellClass}>
      {drawerOpen ? (
        <button type="button" className="journey-muse__backdrop" aria-label={t('journeyMuseCloseMenu') || 'Close menu'} onClick={closeDrawer} />
      ) : null}

      <aside className="journey-muse__sidebar" aria-label={t('myJourney')}>
        <div className="journey-muse__brand">
          <span className="journey-muse__brand-mark" aria-hidden="true">H</span>
          <span>HIMMIH TRIP</span>
          {drawerOpen ? (
            <button
              type="button"
              className="journey-muse__icon-btn ml-auto"
              aria-label={t('journeyMuseCloseMenu') || 'Close menu'}
              onClick={closeDrawer}
            >
              <X size={18} />
            </button>
          ) : null}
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
        {headerNode}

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

        {hideBottomNav ? null : (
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
        )}
      </div>
    </div>
  );
}
