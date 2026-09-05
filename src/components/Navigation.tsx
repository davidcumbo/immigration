import React, { useState, useEffect, useRef } from 'react';
import { openSafeExternalUrl } from '../lib/safeUrl';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Camera, Home, Search, Bell, User, Menu, PlusCircle, MessageSquare, Globe, Users, BookOpen, LayoutDashboard, BarChart3, HelpCircle, LogIn, LogOut, ArrowRight, ArrowLeft, GraduationCap, Languages, MapPin, MapPinned, X, Plane, Shield, Calendar, Clock, ExternalLink, MessageCircle, Trash2 as CancelIcon, Building2, Pin, Briefcase, AlertCircle, Send, Baby, Book, Wrench, Award, Heart, Info, Settings, TrendingUp, TrendingDown, ShoppingBag, Loader2, FileText, Ban, AlertTriangle, MoreHorizontal, Sparkles, QrCode, UserCog, Star, Zap, Edit3, Clapperboard } from 'lucide-react';
import { Avatar } from './Avatar';
import { cn } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { Session } from '@supabase/supabase-js';
import { useLanguage, Language } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { useToast } from '../lib/ToastContext';
import { useUnreadCounts } from '../hooks/useUnreadCounts';
import { useHeaderScrollVisibility } from '../hooks/useHeaderScrollVisibility';
import { AnimatePresence, animate as animateValue, motion, useMotionValue } from 'motion/react';
import { emitFooterSwipe, hasFooterSwipeHandlers } from '../lib/footerSwipe';
import logoImg from '../assets/images/regenerated_image_1778660882384.png';
import { getPageTitleKey } from '../lib/pageTitles';
import { getPageIcon } from '../lib/pageIcons';
import { AddToCalendarButton } from './AddToCalendarButton';
import { toCalendarEvent, toBookingCalendarEvent, CalendarError, type CalendarEvent } from '../lib/calendar';
import { prefetchRoute, prefetchOnIdle, prefetchHomeOnIdle } from '../lib/routePrefetch';

// Best-effort normalizers for the "Minhas Reservas" list: a malformed or
// incomplete row (missing date, no service/business name) must not crash the
// drawer — it just means no calendar button renders for that one row.
function safeEventCalendarEvent(row: any): CalendarEvent | null {
  try {
    return toCalendarEvent(row);
  } catch (err) {
    if (!(err instanceof CalendarError)) console.error('Calendar normalization failed:', err);
    return null;
  }
}

function safeBookingCalendarEvent(row: any): CalendarEvent | null {
  try {
    return toBookingCalendarEvent(row);
  } catch (err) {
    if (!(err instanceof CalendarError)) console.error('Calendar normalization failed:', err);
    return null;
  }
}

export function Navbar({ onMenuClick, profile }: { onMenuClick?: () => void; profile?: any }) {
  const { session, signOut } = useAuth();
  const { hasNewMessages, hasNewNotifications } = useUnreadCounts();
  const { language, setLanguage, t } = useLanguage();
  const { addToast } = useToast();
  const [showLangMenu, setShowLangMenu] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const navigate = useNavigate();
  const location = useLocation();

  // Mobile-only hide-on-scroll-down / show-on-scroll-up, at the owner's request.
  // Shared with Feed's sticky mode bar (see useHeaderScrollVisibility) so it can
  // reclaim this header's 32px the moment the header hides — the `max-md:` on the
  // className below is what actually scopes the hiding to mobile; desktop reads
  // this same value too but it has no visual effect there.
  const isNavVisible = useHeaderScrollVisibility();

  // Home keeps the full logo/search/icons bar on mobile. Every other route gets
  // a minimal "← Page Name" header on mobile instead — see the mobile-only block
  // below. Desktop is unaffected either way (its own "hidden md:flex" blocks).
  const isHome = location.pathname === '/';
  const pageTitleKey = getPageTitleKey(location.pathname);
  const mobilePageTitle = (pageTitleKey && t(pageTitleKey)) || location.pathname.split('/').filter(Boolean)[0] || '';
  const MobilePageIcon = getPageIcon(location.pathname);

  // Same corner slot in the mobile header serves two different actions
  // depending on whose profile is open: editing your own, or messaging
  // someone else's. "/profile/:id" that matches the signed-in user's own id
  // counts as "own" too (ProfilePage.tsx's isOwnProfile does the same check).
  const viewedProfileId = location.pathname.match(/^\/profile\/([^/]+)$/)?.[1] || null;
  const isOwnProfileRoute = location.pathname === '/profile' || (!!viewedProfileId && viewedProfileId === session?.user?.id);
  const otherProfileId = viewedProfileId && viewedProfileId !== session?.user?.id ? viewedProfileId : null;
  const viewedSpecialistId = location.pathname.match(/^\/specialists\/([^/]+)$/)?.[1] || null;
  const [specialistRouteOwnerId, setSpecialistRouteOwnerId] = useState<string | null>(null);
  const isOwnSpecialistRoute = Boolean(specialistRouteOwnerId && specialistRouteOwnerId === session?.user?.id);

  useEffect(() => {
    let active = true;
    setSpecialistRouteOwnerId(null);
    if (!viewedSpecialistId) return () => { active = false; };

    supabase
      .from('business_profiles')
      .select('owner_id')
      .eq('id', viewedSpecialistId)
      .maybeSingle()
      .then(({ data }) => {
        if (active) setSpecialistRouteOwnerId(data?.owner_id || null);
      });

    return () => { active = false; };
  }, [viewedSpecialistId]);

  // React Router marks the very first history entry of a session with key
  // "default" — i.e. this page was opened directly (deep link/refresh), so
  // there's no in-app history to pop. Fall back to the parent route (one path
  // segment up) instead of navigate(-1), which would otherwise leave the app.
  const handleBack = () => {
    if (location.key !== 'default') {
      navigate(-1);
      return;
    }
    if (location.pathname.startsWith('/turismo/jornada/')) {
      navigate('/turismo');
      return;
    }
    const segments = location.pathname.split('/').filter(Boolean);
    navigate(segments.length > 1 ? `/${segments.slice(0, -1).join('/')}` : '/');
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = searchQuery.trim();
    if (!query) return;

    // Check for direct public_id match
    if (query.toUpperCase().startsWith('EDXIMMIG-USR-')) {
      const { data } = await supabase
        .from('business_profiles')
        .select('id')
        .eq('public_id', query.toUpperCase())
        .maybeSingle();
      
      if (data) {
        navigate(`/specialists/${data.id}`);
        setSearchQuery('');
        return;
      }
    }

    navigate(`/search?q=${encodeURIComponent(query)}`);
  };

  const languages: { code: Language; label: string; flag: string }[] = [
    { code: 'en', label: 'English', flag: '🇺🇸' },
    { code: 'pt', label: 'Português', flag: '🇵🇹' },
    { code: 'fr', label: 'Français', flag: '🇫🇷' },
  ];

  // `dark:bg-background` (pure black) instead of the surface grey: in dark mode the
  // header reads as part of the same black canvas as the page, like the Shorts player.
  // `dark:border-transparent`: with the header and the page both pure black, the
  // border-border divider no longer separates two surfaces — it just reads as a
  // stray light line, so it's dropped in dark mode only (light mode keeps it).
  // h-8 (32px, was h-11/44px) at the owner's request — sized to the logo icon
  // (w-8 h-8, kept full-size), not the "HIMMIH" text next to it, which is
  // actually shorter (this platform's own text-base is 20px, not Tailwind's
  // default 24px — see index.css's utilities override). Everything else in the
  // bar (search input, the messages/notifications icon buttons, Create Post)
  // had its own vertical padding trimmed to fit under 32px; the mobile back
  // button, the right-side avatar and the logged-out "Log In" pill already fit
  // exactly.
  return (
    <nav className={cn(
      "fixed top-0 left-0 right-0 h-8 bg-surface dark:bg-background border-b border-border dark:border-transparent z-50 flex items-center px-4 gap-4 transition-transform duration-300",
      // `max-md:` scopes the hide/show to mobile only — at `md` and up this class
      // never applies, so isNavVisible has no visual effect there and the header
      // stays put like before.
      !isNavVisible && "max-md:-translate-y-full"
    )}>
      {/* Left: Logo — visible on mobile only for Home; on internal routes it's
          desktop-only (mobile shows the back+title header below instead) */}
      <div className={cn("items-center gap-2", isHome ? "flex" : "hidden md:flex")}>
        <Link to="/" className="flex items-center gap-3 pr-2">
          <div className="w-8 h-8 rounded-full bg-accent flex items-center justify-center overflow-hidden shrink-0 border border-accent-hover">
            <span className="font-black text-black text-sm">I</span>
          </div>
          {/* Visible at every width on Home (mobile included, at the owner's request);
              other routes keep it icon-only until `lg`, unchanged. */}
          <span className={cn("font-bold text-foreground text-base", isHome ? "block" : "hidden lg:block")}>HIMMIH</span>
        </Link>
      </div>

      {/* Mobile-only internal-page header: back arrow + current page name.
          Replaces the Home logo/icons bar on every route except "/". */}
      {!isHome && (
        <div className="flex md:hidden items-center gap-3 flex-1 min-w-0">
          <button
            type="button"
            onClick={handleBack}
            aria-label={t('back') || 'Voltar'}
            className="p-1.5 -ml-1.5 text-foreground hover:bg-surface-2 rounded transition-all shrink-0"
          >
            <ArrowLeft size={20} />
          </button>
          {MobilePageIcon && !location.pathname.startsWith('/specialists') && <MobilePageIcon size={18} className="text-accent shrink-0" />}
          {/* `leading-none` so the title's line box hugs its glyphs: with the header
              down to 32px, the default 20px line-height left the serif face sitting
              visibly off the back arrow's optical centre. Now both centre on the same
              line. */}
          <span className="font-bold text-foreground text-base leading-none truncate">{mobilePageTitle}</span>

          {/* Same corner slot, two different actions: editing your own
              profile, or messaging someone else's. Lives here instead of
              floating over the cover photo like the desktop version, since
              on mobile the cover is short and often busy. */}
          {isOwnProfileRoute && session && (
            <Link
              to="/settings"
              aria-label={t('editProfile') || 'Editar Perfil'}
              className="ml-auto p-1.5 -mr-1.5 text-foreground hover:bg-surface-2 rounded transition-all shrink-0"
            >
              <Edit3 size={20} />
            </Link>
          )}
          {otherProfileId && session && (
            <Link
              to={`/messages?type=user&id=${otherProfileId}`}
              aria-label={t('message') || 'Mensagem'}
              className="ml-auto p-1.5 -mr-1.5 text-foreground hover:bg-surface-2 rounded transition-all shrink-0"
            >
              <Send size={20} />
            </Link>
          )}
          {isOwnSpecialistRoute && session && (
            <Link
              to="/specialist-settings"
              aria-label={t('editProfile') || 'Editar Perfil'}
              className="ml-auto p-1.5 -mr-1.5 text-foreground hover:bg-surface-2 rounded transition-all shrink-0"
            >
              <Edit3 size={20} />
            </Link>
          )}
          {viewedSpecialistId && specialistRouteOwnerId && !isOwnSpecialistRoute && session && (
            <Link
              to={`/messages?type=user&id=${specialistRouteOwnerId}&businessId=${viewedSpecialistId}`}
              aria-label={t('message') || 'Mensagem'}
              className="ml-auto p-1.5 -mr-1.5 text-foreground hover:bg-surface-2 rounded transition-all shrink-0"
            >
              <Send size={20} />
            </Link>
          )}        </div>
      )}

      {/* Search Bar (Reddit Style). Narrower than before (max-w-[690px] -> 420px) —
          the owner's call, a compact search box rather than one stretching most of
          the header. */}
      <div className="flex-1 hidden md:flex justify-center max-w-[420px]">
        <form onSubmit={handleSearch} className="w-full">
          <div className="relative group">
            <div className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground group-focus-within:text-foreground">
              <Search size={18} />
            </div>
            {/* dark:bg-background (pure black, matching the header behind it) and
                dark:border-transparent on the resting state only — hover/focus keep
                their own bg/border, since those are real interaction feedback. Same
                reasoning as the other header chrome: against solid black, the
                idle `bg-input`/`border-border` combo read as a lighter box. */}
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('searchPlaceholder') || 'Pesquisar no HIMMIH...'}
              className="w-full bg-input dark:bg-background border border-border dark:border-transparent hover:border-muted-foreground focus:border-accent rounded-md py-1 pl-10 pr-4 text-base text-foreground placeholder:text-muted-foreground outline-none transition-all"
            />
          </div>
        </form>
      </div>

      {/* Right: User Stats & Actions */}
      <div className="flex items-center gap-4 ml-auto">
        <div className="flex items-center gap-2">
          {/* This used to be a mobile-only Search button, shown on Home alone (internal
              pages use the back+title header instead, which has no room for it). Home's
              own Feed now carries a search icon in its mode bar instead — mobile AND
              desktop — so this button has no route left to render on and was removed. */}

          {session ? (
            <>
              {/* Create Post Button. Home-only route used to also get a mobile icon
                  version of this right here — removed along with this desktop one: on
                  Home the header is trimmed to just the logo/name and search, since
                  Feed's own mode bar already carries Create Post (and messages,
                  notifications, avatar) at every width. */}
              {!isHome && (
                <Link
                  to="/profile?create=true"
                  className="hidden md:flex items-center gap-1.5 px-3 py-1 bg-surface-2 hover:bg-background text-foreground border border-border rounded-full transition-all text-xs font-bold"
                  title={t('createPost') || 'Criar Publicação'}
                >
                  <PlusCircle size={14} className="text-accent" />
                  <span className="text-sm">{t('createPost') || 'Criar'}</span>
                </Link>
              )}

              {/* Messages/Notifications/Avatar: on every OTHER route, mobile-hidden
                  (back+title header covers mobile there instead) and always visible on
                  desktop — unchanged. On Home they used to always show (both mobile and
                  desktop); now Home's own Feed carries all three in its mode bar instead,
                  at every width, so none of the three render here for Home at all. */}
              {!isHome && (
                <>
                  <Link
                    to="/messages"
                    className="p-1.5 text-foreground hover:bg-surface-2 rounded transition-all relative max-md:hidden"
                    title={t('messages') || 'Mensagens'}
                  >
                    <MessageSquare size={20} className={cn(hasNewMessages && "text-accent")} />
                    {hasNewMessages && (
                      <span className="absolute top-2 right-2 w-2 h-2 bg-accent rounded-full border border-surface" />
                    )}
                  </Link>

                  <Link
                    to="/notifications"
                    className="p-1.5 text-foreground hover:bg-surface-2 rounded transition-all relative max-md:hidden"
                    title={t('notifications') || 'Notificações'}
                  >
                    <Bell size={20} className={cn(hasNewNotifications && "fill-foreground")} />
                    {hasNewNotifications && (
                      <span className="absolute top-2 right-2 w-2 h-2 bg-accent rounded-full border border-surface" />
                    )}
                  </Link>

                  <Link to="/profile" className="w-8 h-8 rounded-full overflow-hidden border border-border hover:brightness-110 transition-all max-md:hidden">
                    <Avatar src={profile?.avatar_url} className="w-full h-full" />
                  </Link>
                </>
              )}
            </>
          ) : (
            <Link
              to="/auth"
              className={cn("px-6 py-1.5 bg-accent text-black rounded-full hover:bg-accent-hover transition-colors text-sm font-black", !isHome && "max-md:hidden")}
            >
              {t('logIn') || 'Log In'}
            </Link>
          )}
        </div>
      </div>

    </nav>
  );
}

export function BottomNav({ onMenuClick, profile }: { onMenuClick?: () => void; profile?: any }) {
  const location = useLocation();
  const { session } = useAuth();
  const { t } = useLanguage();
  const { addToast } = useToast();

  // Floating, but out of the way while reading — hides the instant the user
  // scrolls down (into content), reappears immediately on any upward scroll,
  // and always stays visible near the top so it's not hidden on first load.
  // Direction-based rather than an idle timer: instant response either way,
  // no waiting for scrolling to "stop" before it reacts.
  const [isVisible, setIsVisible] = useState(true);
  const lastScrollYRef = useRef(0);

  useEffect(() => {
    const handleScroll = () => {
      const currentY = window.scrollY;
      const lastY = lastScrollYRef.current;
      if (currentY < 80) {
        setIsVisible(true);
      } else if (currentY > lastY + 4) {
        setIsVisible(false);
      } else if (currentY < lastY - 4) {
        setIsVisible(true);
      }
      lastScrollYRef.current = currentY;
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // No unread badge is rendered in this bar (see navItems below), so BottomNav
  // deliberately holds no unread state or subscription. It used to open its own
  // admin_user_messages channel and feed a state variable nothing read.

  // --- Deslizar sobre o rodapé para trocar de aba -------------------------------
  // O gesto existe SÓ aqui: é a barra que escuta o arrasto, nunca a página. Uma
  // página com abas regista-se via useFooterSwipeTabs e recebe só a direção.
  // Quando ninguém está registado (páginas sem abas) nada é armado e o toque
  // continua a comportar-se como antes — scroll vertical e cliques nos ícones.
  //
  // Pointer Events, e não touch: num portátil/tablet com ecrã tátil (Windows)
  // o toque É pointer — os touchevents ali são sintetizados por cima e podem
  // nunca chegar. O rato é ignorado de propósito: isto é um gesto digital.
  const navRef = useRef<HTMLElement>(null);
  // Passou do limiar: a barra ganha a cor de destaque para dizer "larga agora
  // e a aba muda". Estado (e não só motion value) porque muda de classe.
  const [swipeArmed, setSwipeArmed] = useState(false);
  const swipeArmedRef = useRef(false);
  // A barra segue o dedo com resistência. Motion value em vez de state: isto
  // atualiza a cada frame do arrasto e não pode custar um render por frame.
  const dragX = useMotionValue(0);
  // Instante do último deslize confirmado — usado para engolir o clique
  // sintético que o browser dispara no ícone onde o dedo acabou por parar.
  const swipedAtRef = useRef(0);

  useEffect(() => {
    const el = navRef.current;
    if (!el) return;

    // Distância real do dedo que confirma a troca, e a folga antes de decidir
    // se o gesto é horizontal ou vertical (abaixo dela não se mexe).
    const COMMIT_PX = 44;
    const AXIS_LOCK_PX = 8;
    const MAX_OFFSET_PX = 40;

    let pointerId: number | null = null;
    let startX = 0;
    let startY = 0;
    let axis: 'undecided' | 'x' | 'y' = 'undecided';

    const haptic = (ms: number) => {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(ms);
      }
    };

    const setArmed = (armed: boolean) => {
      if (armed === swipeArmedRef.current) return;
      swipeArmedRef.current = armed;
      setSwipeArmed(armed);
      if (armed) haptic(8);
    };

    const reset = () => {
      if (pointerId !== null && el.hasPointerCapture?.(pointerId)) {
        el.releasePointerCapture(pointerId);
      }
      pointerId = null;
      axis = 'undecided';
      setArmed(false);
      animateValue(dragX, 0, { type: 'spring', stiffness: 420, damping: 34 });
    };

    const handleDown = (e: PointerEvent) => {
      // Gesto digital: só dedo e caneta. Com rato, a barra continua a ser
      // apenas botões — arrastar não faz nada.
      if (e.pointerType === 'mouse') return;
      // Um segundo dedo não começa um gesto novo por cima do primeiro.
      if (pointerId !== null) return;
      // Página sem abas: não há nada para alternar, o toque segue normal.
      if (!hasFooterSwipeHandlers()) return;
      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      axis = 'undecided';
      if (import.meta.env.DEV) {
        console.debug(`[footer-swipe] gesto iniciado (${e.pointerType})`);
      }
    };

    const handleMove = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (axis === 'undecided') {
        if (Math.abs(dx) < AXIS_LOCK_PX && Math.abs(dy) < AXIS_LOCK_PX) return;
        axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
        // A partir daqui o ponteiro é nosso mesmo que saia da barra a meio do
        // arrasto — sem isto um gesto rápido perde os eventos e morre a meio.
        if (axis === 'x') el.setPointerCapture?.(e.pointerId);
      }
      // Um gesto vertical iniciado sobre a barra continua a ser scroll da página.
      if (axis !== 'x') return;

      dragX.set(Math.sign(dx) * Math.min(Math.abs(dx) * 0.5, MAX_OFFSET_PX));
      setArmed(Math.abs(dx) >= COMMIT_PX);
    };

    const handleUp = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      if (axis === 'x') {
        const dx = e.clientX - startX;
        if (import.meta.env.DEV) {
          console.debug(`[footer-swipe] fim do gesto: ${Math.round(dx)}px (confirma a ${COMMIT_PX}px)`);
        }
        if (Math.abs(dx) >= COMMIT_PX) {
          swipedAtRef.current = Date.now();
          haptic(15);
          // Esquerda = aba seguinte, direita = anterior (sentido de carrossel).
          emitFooterSwipe(dx < 0 ? 'left' : 'right');
        }
      }
      reset();
    };

    const handleCancel = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      reset();
    };

    el.addEventListener('pointerdown', handleDown);
    el.addEventListener('pointermove', handleMove);
    el.addEventListener('pointerup', handleUp);
    el.addEventListener('pointercancel', handleCancel);

    return () => {
      el.removeEventListener('pointerdown', handleDown);
      el.removeEventListener('pointermove', handleMove);
      el.removeEventListener('pointerup', handleUp);
      el.removeEventListener('pointercancel', handleCancel);
      dragX.set(0);
      swipeArmedRef.current = false;
    };
  }, [dragX]);

  // A barra é toda feita de <Link>: sem isto, largar o dedo sobre um ícone no
  // fim do deslize navegava para essa página.
  const swallowClickAfterSwipe = (e: React.MouseEvent) => {
    if (Date.now() - swipedAtRef.current < 400) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const navItems = [
    { icon: Home, label: t('feed'), path: '/' },
    { icon: MapPin, label: t('turismo'), path: '/turismo' },
    { icon: Camera, label: t('himmihPins') || 'HIMMIH Pins', path: '/pins/camera' },
    { icon: Users, label: t('community'), path: '/my-groups' },
    { icon: Menu, label: t('menu'), onClick: onMenuClick },
  ];

  return (
    <div className="fixed bottom-5 left-0 right-0 z-50 flex justify-center px-4 md:hidden pointer-events-none">
      <motion.nav
        ref={navRef}
        animate={{ y: isVisible ? 0 : 24, opacity: isVisible ? 1 : 0 }}
        transition={{ type: "spring", damping: 28, stiffness: 300 }}
        onClickCapture={swallowClickAfterSwipe}
        onDragStart={(e) => e.preventDefault()}
        // pan-y: o browser fica com o scroll vertical e devolve-nos o
        // horizontal. Sem isto o gesto lateral vira scroll da página e os
        // pointermove nunca chegam. A barra não rola na horizontal de qualquer
        // forma, por isso é seguro deixar sempre posto.
        style={{ x: dragX, touchAction: 'pan-y' }}
        className={cn(
          // h-10 (was h-14, then h-12) at the owner's request for an even more
          // compact bar — the icon buttons below dropped their padding to match
          // (p-2.5 -> p-1.5, 22px icon + padding = 34px), so they still clear it.
          "h-10 w-full max-w-sm bg-surface/95 dark:bg-surface/50 backdrop-blur-xl border rounded-sm flex items-center justify-around px-2 select-none transition-colors",
          swipeArmed ? "border-accent" : "border-border",
          isVisible ? "pointer-events-auto" : "pointer-events-none"
        )}
      >
        {navItems.map((item) => {
          const isActive = item.path ? location.pathname === item.path : false;
          const isHeart = item.path === '/relationships';

          if (item.onClick) {
            return (
              <button
                key={item.label}
                onClick={item.onClick}
                className="flex flex-col items-center justify-center p-1.5 rounded-sm transition-all active:scale-90 text-muted-foreground hover:bg-foreground/5"
              >
                <item.icon size={22} />
              </button>
            );
          }

          return (
            <Link
              key={item.label}
              to={item.path!}
              className={cn(
                "flex flex-col items-center justify-center transition-all p-1.5 rounded-sm active:scale-90 relative",
                isActive
                  ? "text-accent bg-accent/10"
                  : "text-muted-foreground hover:bg-foreground/5"
              )}
            >
              <item.icon
                size={22}
                className={cn(
                  isActive && (isHeart ? "fill-red-500/20" : "fill-accent/20"),
                  !isActive && isHeart && "animate-pulse text-accent"
                )}
              />
            </Link>
          );
        })}
      </motion.nav>
    </div>
  );
}

export function Sidebar({ isOpen, onClose, profile }: { isOpen?: boolean; onClose?: () => void; profile?: any }) {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { session, profile: authProfile, worker, signOut } = useAuth();
  const { hasNewMessages, hasNewNotifications } = useUnreadCounts();
  const [userBookings, setUserBookings] = useState<any[]>([]);
  const [loadingBookings, setLoadingBookings] = useState(false);
  const [eventRegistrations, setEventRegistrations] = useState<any[]>([]);
  const [showReservationsModal, setShowReservationsModal] = useState(false);
  const [pinnedTopics, setPinnedTopics] = useState<any[]>([]);
  const [pinnedSearch, setPinnedSearch] = useState('');

  // Warms the Shorts/Specialists/Blog/Events chunks once the browser is idle — a background
  // guess at Home's likeliest next navigations, not a blanket preload of every lazy route.
  // Feed's own chunk is warmed the same way, but ONLY for a signed-in visitor — an anonymous
  // visitor has no strong reason to end up on Home (see prefetchHomeOnIdle's docstring).
  useEffect(() => {
    prefetchOnIdle();
    prefetchHomeOnIdle(Boolean(session));
  }, [session]);
  const [supportMessage, setSupportMessage] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [supportWhatsApp, setSupportWhatsApp] = useState('');
  const [supportFullName, setSupportFullName] = useState('');
  const [supportBusinessName, setSupportBusinessName] = useState('');
  const [sendingSupport, setSendingSupport] = useState(false);
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [eduSectionExpanded, setEduSectionExpanded] = useState(false);
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [selectedBookingForDetail, setSelectedBookingForDetail] = useState<any>(null);
  const [datingParticipating, setDatingParticipating] = useState<boolean | null>(null);
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    if (typeof document === 'undefined') return;

    document.body.toggleAttribute('data-mobile-menu-open', Boolean(isOpen));

    return () => {
      document.body.removeAttribute('data-mobile-menu-open');
    };
  }, [isOpen]);

  const eduCategories = [
    { id: 'infantil', label: t('eduInfantil'), icon: Baby },
    { id: 'primaria', label: t('eduPrimaria'), icon: Book },
    { id: 'secundaria', label: t('eduSecundaria'), icon: BookOpen },
    { id: 'tecnico', label: t('eduTecnico'), icon: Wrench },
    { id: 'superior', label: t('eduSuperior'), icon: GraduationCap },
    { id: 'linguas', label: t('eduLinguas'), icon: Languages },
    { id: 'especializada', label: t('eduEspecializada'), icon: Award },
    { id: 'especial', label: t('eduEspecial'), icon: Heart },
    { id: 'adultos', label: t('eduAdultos'), icon: Users },
  ];

  useEffect(() => {
    if (session) {
      fetchUserBookings(session.user.id);
      fetchEventRegistrations(session.user.id);
      fetchPinnedTopics();
    } else {
      setUserBookings([]);
      setPinnedTopics([]);
    }
  }, [session]);

  useEffect(() => {
    const handleStorageChange = () => fetchPinnedTopics();
    window.addEventListener('storage', handleStorageChange);
    window.addEventListener('pinned_topics_updated', handleStorageChange);
    return () => {
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('pinned_topics_updated', handleStorageChange);
    };
  }, []);

  // "Namoro & Amizade" only belongs in the menu once the user has actually
  // opted into being discoverable there (see SettingsPage's Relationship Mode
  // toggle and RelationshipsPage's own "Visível" switch — both write the same
  // dating_profiles.participating row and dispatch this event on success).
  useEffect(() => {
    const fetchDatingParticipating = async () => {
      if (!session) {
        setDatingParticipating(null);
        return;
      }
      const { data } = await supabase
        .from('dating_profiles')
        .select('participating')
        .eq('user_id', session.user.id)
        .maybeSingle();
      setDatingParticipating(data?.participating ?? false);
    };
    fetchDatingParticipating();
    window.addEventListener('dating_participating_updated', fetchDatingParticipating);
    return () => window.removeEventListener('dating_participating_updated', fetchDatingParticipating);
  }, [session]);

  const handleSendSupport = () => {
    if (!supportMessage || !supportEmail || !supportFullName) return;
    
    const subject = encodeURIComponent(`Suporte EDX: ${supportFullName}${supportBusinessName ? ` - ${supportBusinessName}` : ''}`);
    const body = encodeURIComponent(
      `Nome Completo: ${supportFullName}\n` +
      `Email: ${supportEmail}\n` +
      `WhatsApp/Telefone: ${supportWhatsApp}\n` +
      `Página de Negócio: ${supportBusinessName || 'N/A'}\n\n` +
      `Mensagem:\n${supportMessage}`
    );
    
    const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=edximmigration7@gmail.com&su=${subject}&body=${body}`;
    openSafeExternalUrl(gmailUrl);
    
    setSupportMessage('');
    setSupportEmail('');
    setSupportWhatsApp('');
    setSupportFullName('');
    setSupportBusinessName('');
    setShowSupportModal(false);
    addToast(t('supportSuccess'), 'success');
  };

  const getPinnedTopicsKey = () => session?.user?.id ? `pinned_topics_${session.user.id}` : 'pinned_topics';

  const fetchPinnedTopics = async () => {
    const key = getPinnedTopicsKey();
    const pinnedIds = JSON.parse(localStorage.getItem(key) || '[]') as string[];
    if (pinnedIds.length === 0) {
      setPinnedTopics([]);
      return;
    }

    try {
      const { data, error } = await supabase
        .from('group_topics')
        .select('*')
        .in('id', pinnedIds)
        .is('deleted_at', null);

      if (error) throw error;
      setPinnedTopics(data || []);
    } catch (err) {
      console.error('Error fetching pinned topics:', err);
    }
  };

  const handleUnpin = (topicId: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const key = getPinnedTopicsKey();
    const pinned = JSON.parse(localStorage.getItem(key) || '[]') as string[];
    const newPinned = pinned.filter(id => id !== topicId);
    localStorage.setItem(key, JSON.stringify(newPinned));
    window.dispatchEvent(new CustomEvent('pinned_topics_updated'));
    fetchPinnedTopics();
  };

  const fetchUserBookings = async (userId: string) => {
    try {
      setLoadingBookings(true);
      const { data, error } = await supabase
        .from('bookings')
        .select(`
          *,
          business:business_profiles(id, business_name, logo_url, owner_id, address),
          service:services(title)
        `)
        .eq('user_id', userId)
        .order('booking_date', { ascending: false })
        .order('booking_time', { ascending: false });

      if (error) throw error;
      setUserBookings(data || []);
    } catch (err) {
      console.error('Error fetching user bookings:', err);
    } finally {
      setLoadingBookings(false);
    }
  };

  const fetchEventRegistrations = async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from('event_participants')
        .select('id, status, event_id, events(id, title, description, city, venue_name, address, event_date, start_time, end_time, timezone, category)')
        .eq('user_id', userId)
        .neq('status', 'cancelou')
        .order('registered_at', { ascending: false });

      if (error) throw error;
      setEventRegistrations(data || []);
    } catch (err) {
      console.error('Error fetching event registrations:', err);
    }
  };

  // `bookings` is not in the supabase_realtime publication, so the channel this
  // used to open could never fire — it only cost a subscription. Bookings are
  // low-frequency and every mutation path here already refetches explicitly.

  const handleCancelBooking = async (bookingId: string) => {
    if (!confirm(t('confirmCancel'))) return;

    try {
      const { error } = await supabase
        .from('bookings')
        .delete()
        .eq('id', bookingId);

      if (error) throw error;
      addToast(t('bookingCancelled'), 'success');
      if (session) fetchUserBookings(session.user.id);
    } catch (err) {
      console.error('Error cancelling booking:', err);
    }
  };

  useEffect(() => {
    if (onClose) onClose();
  }, [location.pathname]);

  // Shared item data for the "More" sections. Mobile renders these inline in the
  // drawer (one single menu); desktop renders them in the side flyout. Keeping
  // the data in one place is what stops the two surfaces from drifting apart.
  type MoreItem = { icon: any; label: string; path?: string; onClick?: () => void; isNew?: boolean; color: string; count?: boolean };

  const connectionItems: MoreItem[] = [
    ...(datingParticipating
      ? [{ icon: Heart, label: t('relationships') || 'Namoro & Amizade', path: '/relationships', isNew: true, color: 'text-accent group-hover:text-foreground' }]
      : []),
    { icon: MessageSquare, label: t('messages') || 'Mensagens', path: '/messages', count: hasNewMessages, color: 'text-accent group-hover:text-foreground' },
    { icon: Bell, label: t('notifications') || 'Notificações', path: '/notifications', count: hasNewNotifications, color: 'text-accent group-hover:text-foreground' },
  ];

  const shortcutItems: MoreItem[] = [
    { icon: Home, label: t('inicio') || 'Página Inicial', path: '/', color: 'text-accent group-hover:text-foreground' },
    { icon: Users, label: t('community') || 'Comunidades', path: '/community', color: 'text-accent group-hover:text-foreground' },
    { icon: Search, label: t('popular') || 'Explorar', path: '/popular', color: 'text-accent group-hover:text-foreground' },
    { icon: Clapperboard, label: t('shorts') || 'Shorts', path: '/shorts', color: 'text-accent group-hover:text-foreground' },
    { icon: Globe, label: t('destinations') || 'Destinos', path: '/countries', color: 'text-accent group-hover:text-foreground' },
    { icon: BookOpen, label: t('blog') || 'Blog', path: '/blog', color: 'text-accent group-hover:text-foreground' },
    { icon: Star, label: t('scholarships') || 'Bolsas de Estudo', path: '/statistics', color: 'text-accent group-hover:text-foreground' },
    { icon: Calendar, label: t('myReservations') || 'Minhas Reservas', onClick: () => setShowReservationsModal(true), color: 'text-accent group-hover:text-foreground' },
  ];

  const utilityItems: MoreItem[] = [
    { icon: User, label: t('profile') || 'Perfil', path: '/profile', color: 'text-muted-foreground group-hover:text-foreground' },
    { icon: Sparkles, label: t('aiCredits'), path: '/credits', color: 'text-muted-foreground group-hover:text-foreground' },
    { icon: Settings, label: t('accountSettings') || 'Configurações', path: '/settings', color: 'text-muted-foreground group-hover:text-foreground' },
    { icon: HelpCircle, label: t('support') || 'Suporte', onClick: () => setShowSupportModal(true), color: 'text-muted-foreground group-hover:text-foreground' },
  ];

  const closeAll = () => {
    setIsMoreOpen(false);
    if (onClose) onClose();
  };

  /** One tile in the mobile menu grid — same shape as the main nav tiles. */
  const MobileTile = ({ item }: { item: MoreItem }) => {
    const isActive = item.path ? location.pathname === item.path : false;
    const Icon = item.icon;
    const cls = cn(
      "group relative flex flex-col items-center justify-center text-center gap-2 p-4 min-h-[104px] rounded-sm border bg-surface transition-all",
      isActive ? "border-accent bg-accent/10" : "border-border hover:bg-surface-2"
    );
    const inner = (
      <>
        <div className="relative">
          <Icon size={24} className={cn("shrink-0", item.color)} />
          {item.count && (
            <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-accent rounded-full animate-pulse border border-surface" />
          )}
        </div>
        <span className="text-sm font-semibold text-foreground truncate max-w-full">{item.label}</span>
        {item.isNew && (
          <span className="text-xs font-semibold px-1.5 py-0.5 bg-accent text-accent-foreground rounded-sm">
            {language === 'pt' ? 'NOVO' : 'NEW'}
          </span>
        )}
      </>
    );
    return item.path ? (
      <Link to={item.path} onClick={closeAll} className={cls}>{inner}</Link>
    ) : (
      <button onClick={() => { item.onClick?.(); closeAll(); }} className={cn(cls, "w-full")}>{inner}</button>
    );
  };

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[60] md:hidden"
          onClick={onClose}
        />
      )}

      <aside className={cn(
        "fixed z-[70] p-0 overflow-y-auto sidebar-scrollbar transition-all duration-300",
        // Mobile: a full-screen Menu page (native-app style), not a narrow
        // slide-in drawer — it takes the whole viewport and sits on the page
        // background so the tiles below read as cards.
        "max-md:inset-0 max-md:w-full max-md:bg-background",
        isOpen ? "max-md:translate-x-0" : "max-md:-translate-x-full",
        // Desktop-only styles. `left` lines the rail up with the navbar's search
        // input rather than the viewport edge: navbar px-4 + the logo block
        // (avatar 32px, and from lg up the "HIMMIH" wordmark) + its gap-4.
        "md:translate-x-0 md:left-[72px] lg:left-[136px] md:bottom-0 md:w-56 lg:w-64 md:z-30 md:bg-transparent md:border-none",
        // Home shows the trimmed header too now, so every route docks the same way.
        // 32px, matching the header's own new h-8.
        "md:top-8 md:h-[calc(100vh-32px)]"
      )}>
        <div className="md:hidden">
          <div className="flex items-center justify-between px-4 pt-4 pb-3">
            <h2 className="text-xl font-bold tracking-tight text-foreground">
              {t('menu') || 'Menu'}
            </h2>
            <button
              onClick={onClose}
              aria-label={t('close') || 'Fechar'}
              className="w-9 h-9 flex items-center justify-center rounded-sm bg-surface border border-border text-muted-foreground hover:text-foreground transition-colors"
            >
              <X size={18} />
            </button>
          </div>

          {/* Own profile, up top — the first thing a Menu screen should offer. */}
          {session && (
            <Link
              to="/profile"
              onClick={onClose}
              className="mx-4 mb-3 flex items-center gap-3 p-3 bg-surface border border-border rounded-sm hover:bg-surface-2 transition-colors"
            >
              <div className="w-11 h-11 rounded-full overflow-hidden border border-border shrink-0">
                <Avatar src={profile?.avatar_url} className="w-full h-full" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-foreground truncate leading-tight">
                  {profile?.display_name || authProfile?.username || profile?.username || 'User'}
                </p>
                <p className="text-xs font-semibold text-muted-foreground truncate leading-tight mt-0.5">
                  {t('viewProfile') || 'Ver Perfil'}
                </p>
              </div>
            </Link>
          )}
        </div>

        {location.pathname === '/admin' ? (
          <div className="py-4 space-y-4">
            <div className="px-4 pb-2 border-b border-border">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-blue-600/20 flex items-center justify-center font-semibold text-blue-500 text-sm">
                  <Shield size={16} />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-foreground">{t('adminDashboard') || 'Painel Admin'}</h3>
                  <p className="text-xs font-semibold text-slate-500">{t('managementPanel')}</p>
                </div>
              </div>
            </div>

            <div className="space-y-0.5 px-2">
              {[
                { id: 'geral', label: t('tabAnalyticsGeral') || 'Geral', icon: BarChart3 },
                { id: 'verifications', label: t('tabVerifications') || 'Verificações', icon: Shield },
                { id: 'users', label: t('tabUsers') || t('usersPlural'), icon: Users },
                { id: 'businesses', label: t('tabBusinesses') || t('catBusiness'), icon: Building2 },
                { id: 'activations', label: t('tabActivations') || 'Ativações', icon: Globe },
                { id: 'deactivated', label: t('tabDeactivated') || 'Desativados', icon: Ban },
                { id: 'publicity', label: t('tabPublicity') || 'Histórias', icon: FileText },
                { id: 'publicity_cover_chat', label: t('tabPublicityCoverChat') || 'Capa & Chat', icon: FileText },
                { id: 'scholarships', label: t('tabScholarships') || 'Bolsas', icon: GraduationCap },
                { id: 'blog', label: t('tabBlog'), icon: BookOpen },
                { id: 'messages', label: t('tabMessages') || 'Mensagens', icon: MessageSquare },
                { id: 'accommodations', label: t('tabAccommodations') || 'Alojamentos', icon: Home },
                { id: 'reports', label: t('tabReports') || 'Denúncias', icon: AlertTriangle },
                { id: 'panfiloai', label: 'Panfilo.ai Brain', icon: HelpCircle },
              ].map((tab) => {
                const isActive = (searchParams.get('tab') || 'geral') === tab.id;
                return (
                  <Link
                    key={tab.id}
                    to={`/admin?tab=${tab.id}`}
                    onClick={onClose}
                    className={cn(
                      "w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-all text-left",
                      isActive 
                        ? "bg-blue-600/10 text-blue-400 font-bold border-l-2 border-blue-500" 
                        : "text-foreground hover:bg-surface-2 hover:text-foreground"
                    )}
                  >
                    <tab.icon size={18} className={isActive ? "text-blue-400" : "text-muted-foreground"} />
                    <span className="text-sm">{tab.label}</span>
                  </Link>
                );
              })}
            </div>

            <div className="h-[1px] bg-border my-1 mx-4" />

            <div className="px-2">
              <Link
                to="/"
                onClick={onClose}
                className="flex items-center gap-3 px-3 py-2 text-foreground hover:bg-surface-2 rounded-lg transition-all"
              >
                <Home size={18} className="text-muted-foreground" />
                <span className="text-sm font-bold">{t('backToHome')}</span>
              </Link>
            </div>
          </div>
        ) : (
          <div className="flex flex-col h-full justify-between py-2 md:py-4">
            {/* Mobile: 2-column tile grid (icon over label), like a native app's
                Menu screen. Desktop keeps the original single-column nav rail —
                md: resets every grid/tile class back to the row layout. */}
            <div className="grid grid-cols-2 gap-2 px-4 pb-6 md:flex md:flex-col md:space-y-1.5 md:gap-0 md:px-2 md:pb-0">
              {[
                { icon: MapPin, label: t('turismo') || 'Turismo', path: '/turismo' },
                { icon: Users, label: t('myGroups') || 'Meus Grupos', path: '/my-groups' },
                { icon: Calendar, label: t('events') || 'Eventos', path: '/eventos' },
                { icon: Wrench, label: t('specialists') || 'Especialistas', path: '/specialists' },
                { icon: Award, label: t('services') || 'Serviços', path: '/services' },
                { icon: Building2, label: t('accommodations') || 'Alojamentos', path: '/accommodations' },
                { icon: GraduationCap, label: t('education') || 'Educação', path: '/education' },
                { icon: Briefcase, label: t('jobs') || 'Empregos', path: '/jobs' },
                { icon: ShoppingBag, label: t('marketCentral') || 'Mercado', path: '/market' },
                { icon: Pin, label: t('himmihPins') || '📍 HIMMIH Pins', path: '/pins' },
                {
                  icon: MoreHorizontal,
                  label: t('more') || 'Mais',
                  onClick: () => setIsMoreOpen(!isMoreOpen),
                  count: hasNewMessages || hasNewNotifications,
                  isActive: isMoreOpen,
                  // Desktop only: on mobile every "More" section is rendered
                  // inline below, so a second menu would be redundant.
                  desktopOnly: true
                }
              ].map((item) => {
                const isActive = item.path ? location.pathname === item.path : (item.isActive || false);
                const Icon = item.icon;

                const content = (
                  <>
                    <div className="relative">
                      <Icon
                        size={24}
                        className={cn(
                          "transition-transform group-hover:scale-105 duration-200 shrink-0",
                          isActive ? "text-accent" : "text-foreground group-hover:text-foreground"
                        )}
                      />
                      {item.count && (
                        <span className="absolute -top-1 -right-1 w-2 h-2 bg-accent rounded-full border border-surface" />
                      )}
                    </div>
                    <span className={cn(
                      "tracking-wide truncate max-md:text-sm max-md:font-semibold md:text-lg md:font-medium",
                      isActive ? "font-bold text-accent" : "text-foreground group-hover:text-foreground"
                    )}>
                      {item.label}
                    </span>
                  </>
                );

                // Tile on mobile (stacked, bordered card); the original pill row
                // on desktop. Every mobile-shape class is undone at md:.
                const itemClass = cn(
                  // no-underline: overrides the global `a { hover:underline }`
                  // base style (index.css) — this Link is a nav pill, not an
                  // inline text link, so it shouldn't underline on hover.
                  "group relative transition-all hover:no-underline",
                  "max-md:flex max-md:flex-col max-md:items-center max-md:justify-center max-md:text-center max-md:gap-2 max-md:p-4 max-md:min-h-[104px] max-md:rounded-sm max-md:border max-md:bg-surface",
                  "md:flex md:flex-row md:items-center md:gap-4 md:px-4 md:py-2.5 md:rounded-full md:border-0 md:bg-transparent md:text-left",
                  (item as any).desktopOnly && "max-md:hidden",
                  isActive
                    ? "max-md:border-accent max-md:bg-accent/10 md:bg-surface-2/40"
                    : "max-md:border-border max-md:hover:bg-surface-2 md:hover:bg-surface-2/60"
                );

                if (item.onClick) {
                  return (
                    <button
                      key={item.label}
                      onClick={() => {
                        item.onClick();
                        if (item.label !== 'Mais' && onClose) onClose();
                      }}
                      className={cn(itemClass, "w-full")}
                    >
                      {content}
                    </button>
                  );
                }

                return (
                  <Link
                    key={item.label}
                    to={item.path!}
                    onClick={onClose}
                    onMouseEnter={() => prefetchRoute(item.path)}
                    onFocus={() => prefetchRoute(item.path)}
                    className={itemClass}
                  >
                    {content}
                  </Link>
                );
              })}

            </div>

            {/* Mobile only: everything that lives in the desktop "More" flyout is
                rendered inline here instead, so the phone has exactly one menu. */}
            <div className="md:hidden px-4 pb-8 space-y-6">
              <div>
                <div className="text-sm font-semibold text-accent mb-2">
                  {t('connectionsAndMessages') || 'Conexões & Mensagens'}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {connectionItems.map((item) => <MobileTile key={item.label} item={item} />)}
                </div>
              </div>

              <div>
                <div className="text-sm font-semibold text-accent mb-2">
                  {t('generalShortcuts') || 'Atalhos Gerais'}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {shortcutItems.map((item) => <MobileTile key={item.label} item={item} />)}
                </div>
              </div>

              <div>
                <div className="text-sm font-semibold text-accent mb-2">
                  {t('accountSettings') || 'Conta'}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {utilityItems.map((item) => <MobileTile key={item.label} item={item} />)}
                </div>
              </div>

              {/* Education categories — a list, not a tile: it expands in place. */}
              <div className="border border-border rounded-sm overflow-hidden bg-surface">
                <button
                  onClick={() => setEduSectionExpanded(!eduSectionExpanded)}
                  className="w-full flex items-center justify-between p-3 text-foreground hover:bg-surface-2 transition-all text-left"
                >
                  <div className="flex items-center gap-3">
                    <GraduationCap size={18} className="text-accent shrink-0" />
                    {/* Distinct from the "Education" tile above, which opens the
                        page itself — this one deep-links into each category. */}
                    <span className="text-sm font-semibold">
                      {`${t('education') || 'Educação'} — ${t('categories') || 'Categorias'}`}
                    </span>
                  </div>
                  <motion.div animate={{ rotate: eduSectionExpanded ? 180 : 0 }} className="text-muted-foreground shrink-0">
                    <TrendingDown size={14} />
                  </motion.div>
                </button>
                <AnimatePresence>
                  {eduSectionExpanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="overflow-hidden border-t border-border"
                    >
                      <div className="p-2 grid grid-cols-1 gap-1">
                        {eduCategories.map((cat) => (
                          <Link
                            key={cat.id}
                            to={`/education?category=${cat.id}`}
                            onClick={closeAll}
                            className="flex items-center gap-2.5 px-3 py-2 rounded-sm text-sm font-semibold text-muted-foreground hover:text-foreground hover:bg-surface-2 transition-all"
                          >
                            <cat.icon size={14} className="text-accent/80 shrink-0" />
                            <span className="truncate">{cat.label}</span>
                          </Link>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {(authProfile?.role === 'admin' || profile?.role === 'admin') && (
                <Link
                  to="/admin"
                  onClick={closeAll}
                  className="flex items-center gap-2.5 p-3 rounded-sm bg-accent/10 border border-accent/40 hover:bg-accent/20 text-sm font-semibold text-accent transition-all"
                >
                  <Shield size={15} className="shrink-0" />
                  <span>{t('adminPanel') || 'Painel de Administração'}</span>
                </Link>
              )}

              {worker && (
                <Link
                  to="/admin"
                  onClick={closeAll}
                  className="flex items-center gap-2.5 p-3 rounded-sm bg-accent/10 border border-accent/40 hover:bg-accent/20 text-sm font-semibold text-accent transition-all"
                >
                  <UserCog size={15} className="shrink-0" />
                  <span>{t('workerPanelTitle') || 'Painel de Funcionário'}</span>
                </Link>
              )}

              {session && (
                <button
                  onClick={() => { signOut(); closeAll(); }}
                  className="w-full flex items-center justify-center gap-2.5 p-3 rounded-sm bg-accent text-accent-foreground text-sm font-semibold hover:opacity-95 transition-all"
                >
                  <LogOut size={15} className="shrink-0" />
                  <span>{t('logOut') || 'Sair'}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </aside>

      {/* Side flyout panel next to the sidebar */}
      <AnimatePresence>
        {isMoreOpen && (
          <>
            {/* Desktop click outside backdrop */}
            <div 
              className="fixed inset-0 z-[75] hidden md:block" 
              onClick={() => setIsMoreOpen(false)} 
            />
            
            <motion.div
              initial={{ opacity: 0, x: -30 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -30 }}
              transition={{ type: "spring", stiffness: 300, damping: 30 }}
              className={cn(
                // Desktop only: the phone renders all of these sections inline in
                // the drawer instead, so there is exactly one menu on mobile.
                "hidden md:flex",
                "fixed z-[80] bg-surface p-6 overflow-y-auto custom-scrollbar flex-col gap-5 text-left",
                "md:border md:border-border md:rounded-sm md:top-[64px] md:left-[244px] lg:left-[276px] md:w-[340px] md:h-[calc(100vh-96px)]"
              )}
            >
              {/* Flyout Header */}
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <div>
                  <h2 className="text-sm font-semibold text-foreground mb-0.5">
                    {t('moreResources') || 'Mais Recursos'}
                  </h2>
                  <p className="text-sm text-muted-foreground font-semibold opacity-85 mt-1">
                    {t('accessAllSections') || 'Aceda a todas as secções sem scroll'}
                  </p>
                </div>
                <button
                  onClick={() => setIsMoreOpen(false)}
                  className="p-2.5 bg-surface border border-border hover:bg-surface-2 rounded-sm text-muted-foreground hover:text-foreground transition-colors shrink-0"
                >
                  <X size={14} />
                </button>
              </div>

              {/* Vertical Layout */}
              <div className="flex flex-col gap-5">

                {/* Column 1: Conexões & Mensagens */}
                <div className="space-y-3">
                  <div className="text-sm font-semibold text-accent pl-1 mb-2">
                    {t('connectionsAndMessages') || 'Conexões & Mensagens'}
                  </div>
                  {/* 2-column tile grid on mobile (icon over label, like a native
                      app's full-screen Menu); the original single-column row
                      list is unchanged on desktop. */}
                  <div className="grid grid-cols-2 gap-2 md:flex md:flex-col md:gap-3">
                  {connectionItems.map((item) => {
                    const isActive = item.path ? location.pathname === item.path : false;
                    const Icon = item.icon;

                    const innerContent = (
                      <>
                        <div className="relative flex items-center shrink-0">
                          <Icon size={22} className={cn("transition-transform group-hover:scale-105 duration-200 shrink-0 md:size-[18px]", item.color)} />
                          {item.count && (
                            <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-accent rounded-full animate-pulse border border-surface" />
                          )}
                        </div>
                        <span className="text-sm font-semibold text-foreground group-hover:text-foreground truncate">
                          {item.label}
                        </span>
                        {item.isNew && (
                          <span className="text-xs font-semibold px-1.5 py-0.5 bg-accent text-accent-foreground rounded-sm shrink-0">
                            {language === 'pt' ? 'NOVO' : 'NEW'}
                          </span>
                        )}
                      </>
                    );

                    const itemClass = "flex flex-col items-center text-center gap-2 p-3 md:flex-row md:text-left md:gap-3 md:px-3 md:py-2.5 rounded-sm border transition-all group";

                    if (item.onClick) {
                      return (
                        <button
                          key={item.label}
                          onClick={() => {
                            item.onClick();
                            if (onClose) onClose();
                          }}
                          className={cn(itemClass, "w-full border-border/20 bg-surface hover:bg-surface-2 hover:border-border text-left")}
                        >
                          {innerContent}
                        </button>
                      );
                    }

                    return (
                      <Link
                        key={item.label}
                        to={item.path!}
                        onClick={() => {
                          setIsMoreOpen(false);
                          if (onClose) onClose();
                        }}
                        className={cn(
                          itemClass,
                          isActive
                            ? "bg-accent/10 border-accent/30 text-accent"
                            : "bg-surface border-border/20 hover:bg-surface-2 hover:border-border"
                        )}
                      >
                        {innerContent}
                      </Link>
                    );
                  })}
                  </div>
                </div>

                {/* Column 2: Atalhos Gerais */}
                <div className="space-y-3">
                  <div className="text-sm font-semibold text-accent pl-1 mb-2">
                    {t('generalShortcuts') || 'Atalhos Gerais'}
                  </div>
                  <div className="grid grid-cols-2 gap-2 md:flex md:flex-col md:gap-3">
                  {shortcutItems.map((item) => {
                    const isActive = item.path ? location.pathname === item.path : false;
                    const Icon = item.icon;

                    const innerContent = (
                      <>
                        <Icon size={22} className={cn("transition-transform group-hover:scale-105 duration-200 shrink-0 md:size-[18px]", item.color)} />
                        <span className="text-sm font-semibold text-foreground group-hover:text-foreground truncate">
                          {item.label}
                        </span>
                      </>
                    );

                    const itemClass = cn(
                      "flex flex-col items-center text-center gap-2 p-3 md:flex-row md:text-left md:gap-3 md:px-3 md:py-2.5 rounded-sm border transition-all group",
                      isActive
                        ? "bg-accent/10 border-accent/30 text-accent"
                        : "bg-surface border-border/20 hover:bg-surface-2 hover:border-border"
                    );

                    if (item.onClick) {
                      return (
                        <button
                          key={item.label}
                          onClick={() => {
                            item.onClick();
                            setIsMoreOpen(false);
                            if (onClose) onClose();
                          }}
                          className={cn(itemClass, "w-full text-left")}
                        >
                          {innerContent}
                        </button>
                      );
                    }

                    return (
                      <Link
                        key={item.label}
                        to={item.path!}
                        onClick={() => {
                          setIsMoreOpen(false);
                          if (onClose) onClose();
                        }}
                        className={itemClass}
                      >
                        {innerContent}
                      </Link>
                    );
                  })}
                  </div>

                  {/* Education Accordion — spans both mobile grid columns, its
                      expanding content doesn't fit a single tile. */}
                  <div className="border border-border rounded-sm overflow-hidden bg-surface-2/10">
                    <button
                      onClick={() => setEduSectionExpanded(!eduSectionExpanded)}
                      className="w-full flex items-center justify-between p-2.5 text-foreground hover:bg-surface-2/40 transition-all text-left group"
                    >
                      <div className="flex items-center gap-3">
                        <GraduationCap size={18} className="text-accent group-hover:text-foreground shrink-0" />
                        <span className="text-sm font-semibold text-foreground group-hover:text-foreground">
                          {t('education') || 'Categorias de Ensino'}
                        </span>
                      </div>
                      <motion.div animate={{ rotate: eduSectionExpanded ? 180 : 0 }} className="text-muted-foreground group-hover:text-foreground shrink-0">
                        <TrendingDown size={14} />
                      </motion.div>
                    </button>
                    <AnimatePresence>
                      {eduSectionExpanded && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="overflow-hidden bg-surface/60 border-t border-border"
                        >
                          <div className="p-2 grid grid-cols-1 gap-1">
                            {eduCategories.map((cat) => (
                              <Link
                                key={cat.id}
                                to={`/education?category=${cat.id}`}
                                onClick={() => {
                                  setIsMoreOpen(false);
                                  if (onClose) onClose();
                                }}
                                className="flex items-center gap-2.5 px-3 py-2 rounded-sm text-sm font-semibold text-muted-foreground hover:text-foreground hover:bg-surface-2/40 transition-all"
                              >
                                <cat.icon size={14} className="text-accent/80 shrink-0" />
                                <span className="truncate">{cat.label}</span>
                              </Link>
                            ))}
                            <Link
                              to="/education"
                              onClick={() => {
                                setIsMoreOpen(false);
                                if (onClose) onClose();
                              }}
                              className="flex items-center gap-2.5 px-3 py-2 rounded-sm text-sm font-semibold text-accent hover:bg-surface-2/40 transition-all"
                            >
                              <BookOpen size={14} className="shrink-0" />
                              <span>{t('viewAll') || 'Ver Tudo'}</span>
                            </Link>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                </div>
              </div>

              {/* Footer divider */}
              <div className="h-[1px] bg-border my-2" />

              {/* Utility / Session control Footer */}
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-2 gap-3">
                  {(authProfile?.role === 'admin' || profile?.role === 'admin') && (
                    <Link
                      to="/admin"
                      onClick={() => {
                        setIsMoreOpen(false);
                        if (onClose) onClose();
                      }}
                      className="col-span-2 flex items-center gap-2.5 p-3 rounded-sm bg-accent/10 border border-accent/40 hover:bg-accent/20 text-sm font-semibold text-accent transition-all group"
                    >
                      <Shield size={15} className="text-accent shrink-0" />
                      <span>{t('adminPanel') || 'Painel de Administração'}</span>
                    </Link>
                  )}
                  {worker && (
                    <Link
                      to="/admin"
                      onClick={() => {
                        setIsMoreOpen(false);
                        if (onClose) onClose();
                      }}
                      className="col-span-2 flex items-center gap-2.5 p-3 rounded-sm bg-accent/10 border border-accent/40 hover:bg-accent/20 text-sm font-semibold text-accent transition-all group"
                    >
                      <UserCog size={15} className="text-accent shrink-0" />
                      <span>{t('workerPanelTitle') || 'Painel de Funcionário'}</span>
                    </Link>
                  )}
                  <Link
                    to="/profile"
                    onClick={() => {
                      setIsMoreOpen(false);
                      if (onClose) onClose();
                    }}
                    className="flex items-center gap-2.5 p-3 rounded-sm bg-surface border border-border hover:bg-surface-2 text-sm font-semibold text-foreground hover:text-foreground transition-all group"
                  >
                    <User size={15} className="text-muted-foreground group-hover:text-foreground shrink-0" />
                    <span>{t('profile') || 'Perfil'}</span>
                  </Link>

                  <Link
                    to="/credits"
                    onClick={() => {
                      setIsMoreOpen(false);
                      if (onClose) onClose();
                    }}
                    className="flex items-center gap-2.5 p-3 rounded-sm bg-surface border border-border hover:bg-surface-2 text-sm font-semibold text-foreground hover:text-foreground transition-all group"
                  >
                    <Sparkles size={15} className="text-muted-foreground group-hover:text-foreground shrink-0" />
                    <span>{t('aiCredits')}</span>
                  </Link>

                  <Link
                    to="/settings"
                    onClick={() => {
                      setIsMoreOpen(false);
                      if (onClose) onClose();
                    }}
                    className="flex items-center gap-2.5 p-3 rounded-sm bg-surface border border-border hover:bg-surface-2 text-sm font-semibold text-foreground hover:text-foreground transition-all group"
                  >
                    <Settings size={15} className="text-muted-foreground group-hover:text-foreground shrink-0" />
                    <span>{t('accountSettings') || 'Configurações'}</span>
                  </Link>

                  <button
                    onClick={() => {
                      setShowSupportModal(true);
                      setIsMoreOpen(false);
                    }}
                    className="flex items-center gap-2.5 p-3 rounded-sm bg-surface border border-border hover:bg-surface-2 text-sm font-semibold text-foreground hover:text-foreground transition-all text-left group"
                  >
                    <HelpCircle size={15} className="text-muted-foreground group-hover:text-foreground shrink-0" />
                    <span>{t('support') || 'Suporte'}</span>
                  </button>

                  {session && (
                    <button
                      onClick={() => {
                        signOut();
                        setIsMoreOpen(false);
                        if (onClose) onClose();
                      }}
                      className="flex items-center gap-2.5 p-3 rounded-sm bg-accent hover:opacity-95 text-accent-foreground text-sm font-semibold transition-all text-left group"
                    >
                      <LogOut size={15} className="text-black group-hover:translate-x-0.5 transition-transform shrink-0" />
                      <span>{t('logOut') || 'Sair'}</span>
                    </button>
                  )}
                </div>

                {/* Logged in User Profile Badge — desktop only, mobile shows it up top */}
                {session && profile && (
                  <div className="hidden md:flex items-center gap-3 p-3 bg-background border border-border rounded-sm mt-1">
                    <div className="w-8 h-8 rounded-sm overflow-hidden border border-border shrink-0">
                      <Avatar src={profile?.avatar_url} className="w-full h-full" />
                    </div>
                    <div className="min-w-0 flex-1 text-left">
                      <p className="text-sm font-semibold text-foreground truncate leading-tight">
                        {profile?.display_name || authProfile?.username || profile?.username || 'User'}
                      </p>
                      <p className="text-xs font-medium tracking-wide text-muted-foreground truncate leading-tight mt-1">
                        @{authProfile?.username || profile?.username || 'user'}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>


      {/* Reservations Modal */}
      <AnimatePresence>
        {showReservationsModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowReservationsModal(false)}
              className="absolute inset-0 bg-black/85 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-2xl bg-surface border border-border rounded-sm overflow-hidden max-h-[80vh] flex flex-col text-left"
            >
              <div className="p-6 border-b border-border flex items-center justify-between bg-surface">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-sm bg-accent/10 border border-accent/20 flex items-center justify-center">
                    <Calendar className="text-accent" size={18} />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-foreground mb-0.5">{t('myReservations')}</h2>
                    <p className="text-sm text-muted-foreground font-semibold opacity-85">{t('manageYourBookings')}</p>
                  </div>
                </div>
                <button 
                  onClick={() => setShowReservationsModal(false)}
                  className="p-3 bg-surface border border-border hover:bg-surface-2 rounded-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                  <X size={14} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6 custom-scrollbar bg-background text-foreground">
                {loadingBookings ? (
                  <div className="flex flex-col items-center justify-center py-16">
                    <Loader2 className="animate-spin text-accent mb-4" size={28} />
                    <p className="text-sm text-muted-foreground font-semibold opacity-85">{t('loadingBookings')}</p>
                  </div>
                ) : userBookings.length === 0 && eventRegistrations.length === 0 ? (
                  <div className="text-center py-16">
                    <div className="w-16 h-16 bg-accent/10 border border-accent/20 rounded-sm flex items-center justify-center mx-auto mb-6">
                      <Calendar size={28} className="text-accent" />
                    </div>
                    <h3 className="text-sm font-semibold text-foreground mb-2">{t('noReservations')}</h3>
                    <p className="text-sm text-muted-foreground max-w-xs mx-auto font-semibold opacity-80 leading-relaxed">
                      {t('noBookingsExploreSpecialists')}
                    </p>
                    <Link
                      to="/specialists"
                      onClick={() => setShowReservationsModal(false)}
                      className="inline-block mt-8 px-6 py-4 bg-accent text-accent-foreground border border-accent/20 font-semibold rounded-sm text-sm hover:opacity-90 transition-all"
                    >
                      {t('findSpecialists')}
                    </Link>
                  </div>
                ) : (
                  <div className="space-y-8">
                    {eventRegistrations.length > 0 && (
                      <div>
                        <h3 className="text-sm font-semibold text-foreground mb-4 flex items-center gap-2">
                          <QrCode size={16} className="text-accent" /> {t('events')}
                        </h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {eventRegistrations.map((reg) => {
                            const isConfirmed = reg.status === 'inscrito' || reg.status === 'presente';
                            const calendarEvent = isConfirmed && reg.events ? safeEventCalendarEvent(reg.events) : null;
                            return (
                            <Link
                              key={reg.id}
                              to={`/eventos/${reg.event_id}`}
                              onClick={() => setShowReservationsModal(false)}
                              className="p-5 bg-surface border border-border rounded-sm space-y-3 hover:border-accent/30 transition-all group block"
                            >
                              <div className="flex items-start justify-between gap-3">
                                <h4 className="text-sm font-semibold text-foreground group-hover:text-accent transition-colors truncate">{reg.events?.title}</h4>
                                <span className="text-xs px-2.5 py-1 rounded-sm font-semibold border shrink-0 bg-accent/10 text-accent border-accent/20">
                                  {reg.status === 'presente' ? t('statusPresente')
                                    : reg.status === 'nao_compareceu' ? t('statusNaoCompareceu')
                                    : reg.status === 'pendente' ? t('statusPendente')
                                    : reg.status === 'rejeitado' ? t('statusRejeitado')
                                    : t('statusInscrito')}
                                </span>
                              </div>
                              <div className="flex items-center gap-4 text-sm font-semibold text-foreground bg-surface-2/30 p-2.5 rounded-sm border border-border">
                                <div className="flex items-center gap-2">
                                  <Calendar size={13} className="text-accent" />
                                  <span>{reg.events?.event_date ? new Date(reg.events.event_date).toLocaleDateString() : ''}</span>
                                </div>
                                <div className="flex items-center gap-2 min-w-0">
                                  <MapPin size={13} className="text-accent shrink-0" />
                                  <span className="truncate">{reg.events?.city}</span>
                                </div>
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-2 text-sm font-semibold text-accent">
                                  <QrCode size={14} /> {isConfirmed ? t('yourQrCode') : t('viewDetails')}
                                </span>
                                {/* Only for an accepted registration — never for a pending
                                    request, and never marks anyone as attending. */}
                                {calendarEvent && <AddToCalendarButton event={calendarEvent} compact />}
                              </div>
                            </Link>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {userBookings.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {userBookings.map((booking) => (
                      <div 
                        key={booking.id}
                        onClick={() => setSelectedBookingForDetail(booking)}
                        className="p-5 bg-surface border border-border rounded-sm space-y-4 hover:border-accent/30 transition-all group cursor-pointer"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-sm bg-surface-2 border border-border overflow-hidden shrink-0">
                              <Avatar src={booking.business?.logo_url} className="w-full h-full" />
                            </div>
                            <div className="min-w-0">
                              <h4 className="text-sm font-semibold text-foreground group-hover:text-accent transition-colors truncate">{booking.business?.business_name}</h4>
                              <p className="text-sm text-muted-foreground font-semibold truncate mt-0.5">{booking.service?.title}</p>
                            </div>
                          </div>
                          <div className={cn(
                            "text-xs px-2.5 py-1 rounded-sm font-semibold border shrink-0",
                            booking.status === 'approved' && "bg-accent/10 text-accent border-accent/20",
                            booking.status === 'pending' && "bg-accent/10 text-accent border-accent/20",
                            booking.status === 'rejected' && "bg-accent/10 text-accent border-accent/20"
                          )}>
                            {booking.status === 'approved' ? t('confirmed') : 
                             booking.status === 'rejected' ? t('rejected') : t('pending')}
                          </div>
                        </div>

                        <div className="flex items-center gap-4 text-sm font-semibold text-foreground bg-surface-2/30 p-2.5 rounded-sm border border-border">
                          <div className="flex items-center gap-2">
                            <Calendar size={13} className="text-accent" />
                            <span>{booking.booking_date}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <Clock size={13} className="text-accent" />
                            <span>{booking.booking_time}</span>
                          </div>
                        </div>

                        <div className="space-y-3" onClick={(e) => e.stopPropagation()}>
                          <div className="grid grid-cols-2 gap-2 pt-1">
                            <Link 
                              to={`/specialists/${booking.business?.id}`}
                              onClick={() => setShowReservationsModal(false)}
                              className="flex items-center justify-center gap-2 py-3 bg-surface hover:bg-surface-2 border border-border rounded-sm text-sm font-semibold transition-colors text-foreground"
                            >
                              <ExternalLink size={12} />
                              {t('viewBusiness')}
                            </Link>

                            {booking.status === 'approved' ? (
                              <Link 
                                to={`/messages?type=user&id=${booking.business?.owner_id}`}
                                onClick={() => setShowReservationsModal(false)}
                                className="flex items-center justify-center gap-2 py-3 bg-accent hover:opacity-95 text-accent-foreground rounded-sm text-sm font-semibold transition-all"
                              >
                                <MessageCircle size={12} />
                                {t('messageBusiness')}
                              </Link>
                            ) : booking.status === 'pending' ? (
                              <button 
                                onClick={() => handleCancelBooking(booking.id)}
                                className="flex items-center justify-center gap-2 py-3 bg-accent/10 hover:bg-accent/20 border border-accent/20 text-accent rounded-sm text-sm font-semibold transition-colors"
                              >
                                <CancelIcon size={12} />
                                {t('cancelBooking')}
                              </button>
                            ) : null}
                          </div>

                          {/* Only for an approved booking — never marks anyone as
                              attending, and using it never changes the booking status. */}
                          {booking.status === 'approved' && (
                            <AddToCalendarButton event={safeBookingCalendarEvent(booking)} compact />
                          )}

                          {booking.status === 'rejected' && (
                            <div className="space-y-2 pt-2 border-t border-border">
                              <div className="flex items-start gap-2.5 text-xs text-accent font-semibold bg-accent/5 p-3 rounded-sm border border-accent/10 leading-relaxed">
                                <AlertCircle size={12} className="shrink-0 mt-0.5" />
                                <span>{t('specialistUnavailableMsg')} <Link to="/specialists" onClick={() => setShowReservationsModal(false)} className="text-foreground hover:text-accent underline">{t('viewOtherSpecialistsBtn')}</Link></span>
                              </div>
                              <button 
                                onClick={() => handleCancelBooking(booking.id)}
                                className="w-full flex items-center justify-center gap-2 py-3 bg-accent/10 hover:bg-accent/20 border border-accent/20 text-accent rounded-sm text-sm font-semibold transition-colors"
                              >
                                <CancelIcon size={12} />
                                {t('deleteBooking')}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                    )}
                  </div>
                )}
              </div>

              <div className="p-4 border-t border-border bg-surface flex justify-end">
                <Link 
                  to="/reservations"
                  onClick={() => setShowReservationsModal(false)}
                  className="text-sm font-semibold text-accent hover:text-accent/80 flex items-center gap-1.5 transition-colors"
                >
                  {t('viewFullHistory')}
                  <ArrowRight size={12} />
                </Link>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {/* Booking Detail Modal */}
      <AnimatePresence>
        {selectedBookingForDetail && (
          <div className="fixed inset-0 z-[999] flex items-center justify-center p-4 md:p-6 bg-black/85 backdrop-blur-md">
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="bg-surface w-full max-w-2xl max-h-[90vh] rounded-sm border border-border overflow-hidden flex flex-col relative z-[1000] text-left"
            >
              <div className="p-4 border-b border-border flex items-center justify-between bg-surface shrink-0">
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 rounded-sm bg-surface border border-border flex items-center justify-center">
                    <Calendar size={18} className="text-accent" />
                  </div>
                  <h3 className="text-sm font-semibold text-foreground">
                    {t('bookingDetails') || 'Detalhes da Reserva'}
                  </h3>
                </div>
                <button 
                  onClick={() => setSelectedBookingForDetail(null)}
                  className="p-3 bg-surface border border-border hover:bg-surface-2 rounded-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                  <X size={14} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto custom-scrollbar p-6 md:p-8 space-y-8 bg-background text-foreground">
                {/* Header Info */}
                <div className="flex items-center gap-6">
                  <div className="w-20 h-20 rounded-sm bg-surface-2 border border-border overflow-hidden shrink-0">
                    <Avatar src={selectedBookingForDetail.business?.logo_url} className="w-full h-full rounded-sm" />
                  </div>
                  <div>
                    <h2 className="text-xl font-semibold text-foreground mb-2">
                      {selectedBookingForDetail.business?.business_name}
                    </h2>
                    <div className="flex items-center gap-3">
                      <span className={cn(
                        "text-xs px-2.5 py-1 rounded-sm font-semibold border",
                        selectedBookingForDetail.status === 'approved' && "bg-accent/10 text-accent border-accent/20",
                        selectedBookingForDetail.status === 'pending' && "bg-accent/10 text-accent border-accent/20",
                        selectedBookingForDetail.status === 'rejected' && "bg-accent/10 text-accent border-accent/20"
                      )}>
                        {selectedBookingForDetail.status === 'approved' ? t('confirmed') : 
                         selectedBookingForDetail.status === 'rejected' ? t('rejected') : t('pending')}
                      </span>
                      <span className="text-sm text-muted-foreground font-semibold opacity-75">
                        ID: #{selectedBookingForDetail.id.slice(0, 8).toUpperCase()}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Service Details */}
                <div className="bg-surface-2/30 border border-border rounded-sm p-6 relative overflow-hidden">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-1 h-3.5 bg-accent rounded-sm" />
                    <h4 className="text-sm font-semibold text-muted-foreground">{t('serviceScheduled')}</h4>
                  </div>
                  <div className="flex flex-col md:flex-row md:justify-between md:items-center gap-4">
                    <p className="text-md font-semibold text-foreground">{selectedBookingForDetail.service?.title}</p>
                    <div className="flex items-center gap-4">
                      <div className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
                        <Calendar size={14} className="text-accent" />
                        <span>{selectedBookingForDetail.booking_date}</span>
                      </div>
                      <div className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
                        <Clock size={14} className="text-accent" />
                        <span>{selectedBookingForDetail.booking_time}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="grid grid-cols-2 gap-4">
                  <Link 
                    to={`/specialists/${selectedBookingForDetail.business?.id}`}
                    onClick={() => setSelectedBookingForDetail(null)}
                    className="flex items-center justify-center gap-3 py-4 bg-surface hover:bg-surface-2 border border-border rounded-sm text-sm font-semibold text-foreground transition-all active:scale-95"
                  >
                    <ExternalLink size={16} />
                    {t('viewBusiness')}
                  </Link>

                  {selectedBookingForDetail.status === 'approved' ? (
                    <Link 
                      to={`/messages?type=user&id=${selectedBookingForDetail.business?.owner_id}`}
                      onClick={() => setSelectedBookingForDetail(null)}
                      className="flex items-center justify-center gap-3 py-4 bg-accent hover:opacity-95 text-accent-foreground rounded-sm text-sm font-semibold transition-all"
                    >
                      <MessageCircle size={16} />
                      {t('messageBusiness')}
                    </Link>
                  ) : selectedBookingForDetail.status === 'pending' ? (
                    <button 
                      onClick={() => {
                        handleCancelBooking(selectedBookingForDetail.id);
                        setSelectedBookingForDetail(null);
                      }}
                      className="flex items-center justify-center gap-3 py-4 bg-accent/10 hover:bg-accent/20 border border-accent/20 text-accent rounded-sm text-sm font-semibold transition-all active:scale-95"
                    >
                      <CancelIcon size={16} />
                      {t('cancelBooking')}
                    </button>
                  ) : (
                    <button 
                      onClick={() => {
                        handleCancelBooking(selectedBookingForDetail.id);
                        setSelectedBookingForDetail(null);
                      }}
                      className="flex items-center justify-center gap-3 py-4 bg-accent/10 hover:bg-accent/20 border border-accent/20 text-accent rounded-sm text-sm font-semibold transition-all active:scale-95"
                    >
                      <CancelIcon size={16} />
                      {t('deleteRecord')}
                    </button>
                  )}
                </div>

                {selectedBookingForDetail.status === 'rejected' && (
                  <div className="p-4 bg-accent/5 border border-accent/10 rounded-sm flex items-start gap-4">
                    <AlertCircle size={18} className="text-accent shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-accent">{t('importantInformation')}</p>
                      <p className="text-sm text-muted-foreground font-semibold opacity-85 leading-relaxed">
                        {t('specialistCouldNotConfirm')}
                      </p>
                      <Link 
                        to="/specialists" 
                        onClick={() => setSelectedBookingForDetail(null)}
                        className="inline-block text-accent hover:text-foreground font-semibold text-xs hover:underline mt-2"
                      >
                        {t('discoverOtherSpecialists')}
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {/* Support Modal */}
      <AnimatePresence>
        {showSupportModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowSupportModal(false)}
              className="absolute inset-0 bg-black/85 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-md bg-surface border border-border rounded-sm overflow-hidden flex flex-col text-left"
            >
              <div className="p-6 border-b border-border flex items-center justify-between bg-surface">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-sm bg-accent/10 border border-accent/20 flex items-center justify-center">
                    <HelpCircle className="text-accent" size={18} />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-foreground mb-0.5">{t('support')}</h2>
                    <p className="text-sm text-muted-foreground font-semibold opacity-85">{t('supportDesc')}</p>
                  </div>
                </div>
                <button 
                  onClick={() => setShowSupportModal(false)}
                  className="p-3 bg-surface border border-border hover:bg-surface-2 rounded-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                  <X size={14} />
                </button>
              </div>

              <div className="p-6 space-y-4 overflow-y-auto max-h-[70vh] custom-scrollbar bg-background text-foreground">
                <div className="space-y-1.5">
                  <label className="text-sm font-semibold text-muted-foreground ml-1">{t('fullName')}</label>
                  <input 
                    type="text"
                    value={supportFullName}
                    onChange={(e) => setSupportFullName(e.target.value)}
                    placeholder={t('fullNamePlaceholder')}
                    className="w-full bg-surface border border-border rounded-sm p-3.5 text-xs text-foreground placeholder-muted-foreground/50 outline-none focus:border-accent/50 transition-all font-semibold"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-semibold text-muted-foreground ml-1">{t('businessNameField')}</label>
                  <input 
                    type="text"
                    value={supportBusinessName}
                    onChange={(e) => setSupportBusinessName(e.target.value)}
                    placeholder={t('businessNamePlaceholder')}
                    className="w-full bg-surface border border-border rounded-sm p-3.5 text-xs text-foreground placeholder-muted-foreground/50 outline-none focus:border-accent/50 transition-all font-semibold"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-semibold text-muted-foreground ml-1">{t('supportEmail')}</label>
                  <input 
                    type="email"
                    value={supportEmail}
                    onChange={(e) => setSupportEmail(e.target.value)}
                    placeholder={t('emailExamplePlaceholder')}
                    className="w-full bg-surface border border-border rounded-sm p-3.5 text-xs text-foreground placeholder-muted-foreground/50 outline-none focus:border-accent/50 transition-all font-semibold"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-semibold text-muted-foreground ml-1">{t('supportWhatsApp')}</label>
                  <input 
                    type="text"
                    value={supportWhatsApp}
                    onChange={(e) => setSupportWhatsApp(e.target.value)}
                    placeholder="+244..."
                    className="w-full bg-surface border border-border rounded-sm p-3.5 text-xs text-foreground placeholder-muted-foreground/50 outline-none focus:border-accent/50 transition-all font-semibold"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-semibold text-muted-foreground ml-1">{t('supportMessage')}</label>
                  <textarea 
                    value={supportMessage}
                    onChange={(e) => setSupportMessage(e.target.value)}
                    placeholder={t('supportMessagePlaceholder')}
                    className="w-full bg-surface border border-border rounded-sm p-3.5 text-xs text-foreground placeholder-muted-foreground/50 outline-none focus:border-accent/50 transition-all min-h-[120px] resize-none font-semibold"
                  />
                </div>

                <button 
                  onClick={handleSendSupport}
                  disabled={sendingSupport || !supportMessage || !supportEmail || !supportFullName}
                  className="w-full py-4 bg-accent text-accent-foreground border border-accent/20 rounded-sm text-sm font-semibold hover:opacity-90 transition-all flex items-center justify-center gap-2 disabled:opacity-50 active:scale-95 mt-6"
                >
                  {sendingSupport ? <Loader2 className="w-4 h-4 animate-spin text-foreground" /> : <Send size={12} />}
                  {t('sendSupport')}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {/* Education Institutions Modal Removed - Navigating to EducationPage instead */}
    </>
  );
}
