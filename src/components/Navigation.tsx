import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { openSafeExternalUrl } from '../lib/safeUrl';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Home, Search, Bell, User, Menu, MessageSquare, Users, LayoutDashboard, LogIn, ArrowLeft, GraduationCap, MapPin, MapPinned, X, Plane, Calendar, Building2, Pin, Briefcase, Send, Wrench, Award, Info, TrendingUp, ShoppingBag, Loader2, MoreHorizontal, Zap, Edit3, Clapperboard } from 'lucide-react';
import { Avatar } from './Avatar';
import { cn } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { Session } from '@supabase/supabase-js';
import { useLanguage, Language, SUPPORTED_LANGUAGES } from '../lib/LanguageContext';
import { useTheme } from '../lib/ThemeContext';
import { ControlCenter } from './menu/ControlCenter';
import { buildMenuPages } from './menu/menuModel';
import { useIsPhone } from './menu/useIsPhone';
import { useAuth } from '../lib/AuthContext';
import { useToast } from '../lib/ToastContext';
import { useUnreadCounts } from '../hooks/useUnreadCounts';
import { useHeaderScrollVisibility } from '../hooks/useHeaderScrollVisibility';
import { AnimatePresence, animate as animateValue, motion, useMotionValue } from 'motion/react';
import { emitFooterSwipe, hasFooterSwipeHandlers } from '../lib/footerSwipe';
import himmihIcon from '../assets/images/himmih-icon.png';
import { getPageTitleKey } from '../lib/pageTitles';
import { getPageIcon } from '../lib/pageIcons';
import { prefetchRoute, prefetchOnIdle, prefetchHomeOnIdle } from '../lib/routePrefetch';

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
  //
  // Shorts draws no bar at all: the player is a full-bleed video canvas, and a header
  // over it is chrome the viewer did not ask for. ShortsPage supplies its own floating
  // back control instead, so hiding this (and the BottomNav below) does not strand
  // anyone. A render guard, not an early return above the hooks — everything above
  // still runs, exactly as in BottomNav.
  if (location.pathname.startsWith('/shorts')) return null;

  return (
    <nav className={cn(
      // h-8 is the actual content band (unchanged); pt-[env(...)] grows the bar
      // by the safe-area inset ON TOP of that, so the bar draws edge-to-edge under
      // an iOS notch/Dynamic Island in standalone mode while items-center still
      // vertically centers the content within the original 32px. env() resolves to
      // 0 in ordinary browser tabs and on non-notched devices, so this is a no-op
      // there — see index.html's viewport-fit=cover, which is what makes env()
      // resolve to anything but 0 in the first place.
      "site-navbar fixed top-0 left-0 right-0 h-[calc(2rem+env(safe-area-inset-top))] pt-[env(safe-area-inset-top)] bg-surface dark:bg-background border-b border-border dark:border-transparent z-50 flex items-center px-4 gap-4 transition-transform duration-300",
      // `max-md:` scopes the hide/show to mobile only — at `md` and up this class
      // never applies, so isNavVisible has no visual effect there and the header
      // stays put like before.
      !isNavVisible && "max-md:-translate-y-full"
    )}>
      {/* Left: Logo — visible on mobile only for Home; on internal routes it's
          desktop-only (mobile shows the back+title header below instead) */}
      <div className={cn("items-center gap-2", isHome ? "flex" : "hidden md:flex")}>
        <Link to="/" className="flex items-center gap-3 pr-2" aria-label={isHome ? (t('home') || 'Início') : undefined}>
          <img src={himmihIcon} alt="" className="h-7 w-auto shrink-0 object-contain" />
          {/* On Home the name sits in the bar's right corner instead (the owner's call,
              2026-10-06); other routes keep it beside the icon from `lg`, unchanged. */}
          {!isHome && <span className="hidden lg:block font-bold text-foreground text-base">HIMMIH</span>}
        </Link>
      </div>

      {/* Mobile-only internal-page header: back arrow + current page name.
          Replaces the Home logo/icons bar on every route except "/". */}
      {/* `mobile-page-header`: surface.css hides this strip on a page that draws the
          shared bar itself, so a phone never shows two headers or a header that
          differs from /profile/edit's. */}
      {!isHome && (
        <div className="mobile-page-header flex md:hidden items-center gap-3 flex-1 min-w-0">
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
              className="w-full bg-input dark:bg-background border border-border dark:border-transparent hover:border-muted-foreground focus:border-accent rounded-[var(--ui-radius)] py-1 pl-10 pr-4 text-base font-medium text-foreground placeholder:text-muted-foreground outline-none transition-all"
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
                  className="hidden md:inline-flex ui-chip ui-chip--sm"
                  title={t('createPost') || 'Criar Publicação'}
                >
                  {t('createPost') || 'Criar'}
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
              className={cn("px-6 py-1.5 bg-cta text-cta-foreground rounded-full hover:bg-cta-hover transition-colors text-sm font-black", !isHome && "max-md:hidden")}
            >
              {t('logIn') || 'Log In'}
            </Link>
          )}
        </div>
        {/* Home's name, in the right-hand corner of the bar at every width (the owner's
            call, 2026-10-06). The icon on the left is still the link home. */}
        {isHome && <span className="font-bold text-foreground text-base">HIMMIH</span>}
      </div>

    </nav>
  );
}

export function BottomNav({ onMenuClick, profile }: { onMenuClick?: () => void; profile?: any }) {
  const location = useLocation();
  // App renders this without a `profile` prop, so the avatar at the end of the bar
  // reads the signed-in one from context; the prop still wins where it is passed.
  const { session, profile: authProfile } = useAuth();
  const navProfile = profile ?? authProfile;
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
    // Straight into playback, not a wall of thumbnails: this goes to /shorts — the
    // full-screen ranked feed (shorts_for_you_feed), the way every vertical-video app
    // opens — rather than to /videos, the recency-ordered browse grid it used to point
    // at. The grid is still a destination of its own, reached from the menu's "Vídeos"
    // tile; what changed is only which of the two the footer's primary tap lands on.
    { icon: Clapperboard, label: t('shorts') || 'Shorts', path: '/shorts' },
    { icon: Users, label: t('community'), path: '/my-groups' },
    { icon: Menu, label: t('menu'), onClick: onMenuClick },
  ];

  // Shorts is a full-screen video surface, so the bar does not draw over it — it would
  // float on top of someone's video and of the card's own action rail. Deliberately a
  // RENDER guard rather than an early return above the hooks: every hook in this component
  // still runs, so the rules of hooks hold and the scroll/pointer effects simply find no
  // node. Leaving Shorts is the back arrow its own header draws over the video.
  if (location.pathname.startsWith('/shorts')) return null;

  return (
    <div className="fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom))] left-0 right-0 z-50 flex justify-center px-3 md:hidden pointer-events-none">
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
          // The Shorts comment bar is the reference (ShortCard.tsx): same material, same
          // shape, same height. 34px is what that bar measures — `px-4 py-2.5` on a
          // <button>, whose vertical padding index.css rewrites to 6px, around a 20px line
          // box. Stated as a height here because this is a <nav>, so that rewrite would not
          // apply and `py-2.5` would render 42px. Full width less the wrapper's 12px, like
          // the bar's `mx-3`, so no `max-w-*` pulls it in.
          "ui-glass-float ui-glass-float--liquid h-[34px] w-full border rounded-full flex items-center justify-around px-4 select-none transition-colors",
          swipeArmed ? "border-accent" : "border-border",
          isVisible ? "pointer-events-auto" : "pointer-events-none"
        )}
      >
        {navItems.map((item) => {
          // A nested route is still its parent's destination — a shared Short opened at
          // /shorts/:id is the Shorts tab, so the icon stays filled instead of leaving the
          // bar looking like nowhere is selected. "/" is exempt by construction: nothing
          // starts with "//".
          const isActive = item.path
            ? location.pathname === item.path || location.pathname.startsWith(`${item.path}/`)
            : false;
          const isHeart = item.path === '/relationships';

          if (item.onClick) {
            return (
              <button
                key={item.label}
                onClick={item.onClick}
                aria-label={item.label}
                className="grid h-8 w-9 place-items-center rounded-full transition-all active:scale-90 text-muted-foreground hover:bg-foreground/5"
              >
                <item.icon size={18} />
              </button>
            );
          }

          return (
            <Link
              key={item.label}
              to={item.path!}
              aria-label={item.label}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                // Taller than the 20px the bar's padding leaves, so the touch target is
                // the whole 34px pill rather than just the glyph. The bar's own explicit
                // height keeps it from growing.
                "grid h-8 w-9 place-items-center rounded-full transition-all active:scale-90 relative",
                isActive ? "text-foreground" : "text-muted-foreground hover:bg-foreground/5"
              )}
            >
              <item.icon
                size={18}
                className={cn(
                  // The current destination is filled, the rest are outlines —
                  // the same way the reference marks it.
                  isActive && (isHeart ? "fill-current" : "fill-current"),
                  !isActive && isHeart && "animate-pulse text-accent"
                )}
              />
            </Link>
          );
        })}

        {/* The image ends the bar with the reader's own face, and it is the one
            destination the icons above cannot stand in for. */}
        <Link
          to="/profile"
          aria-label={t('profile') || 'Perfil'}
          aria-current={location.pathname === '/profile' ? 'page' : undefined}
          className="grid h-8 w-9 shrink-0 place-items-center rounded-full transition-all active:scale-90"
        >
          <span className={cn(
            "block size-[18px] overflow-hidden rounded-full border",
            location.pathname === '/profile' ? "border-foreground" : "border-border"
          )}>
            <Avatar src={navProfile?.avatar_url} className="h-full w-full" />
          </span>
        </Link>
      </motion.nav>
    </div>
  );
}

export function Sidebar({ isOpen, onClose, profile }: { isOpen?: boolean; onClose?: () => void; profile?: any }) {
  const location = useLocation();
  const { session, profile: authProfile, worker, signOut } = useAuth();
  const { hasNewMessages, hasNewNotifications } = useUnreadCounts();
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
  const [datingParticipating, setDatingParticipating] = useState<boolean | null>(null);
  const { t, language, setLanguage } = useLanguage();
  const { theme, setTheme } = useTheme();
  const isPhone = useIsPhone();
  const { addToast } = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    if (typeof document === 'undefined') return;

    document.body.toggleAttribute('data-mobile-menu-open', Boolean(isOpen));

    return () => {
      document.body.removeAttribute('data-mobile-menu-open');
    };
  }, [isOpen]);

  useEffect(() => {
    if (session) {
      fetchPinnedTopics();
    } else {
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

  useEffect(() => {
    if (onClose) onClose();
  }, [location.pathname]);

  // What the menu contains is data (menu/menuModel.ts), drawn by <ControlCenter> — one component,
  // two shells: a full-screen overlay on a phone, a floating panel beside the desktop rail.
  const langs = SUPPORTED_LANGUAGES as readonly string[];
  const menuPages = buildMenuPages({
    t,
    language,
    signedIn: Boolean(session),
    isAdmin: authProfile?.role === 'admin' || profile?.role === 'admin',
    isWorker: Boolean(worker),
    datingParticipating: Boolean(datingParticipating),
    hasNewMessages,
    hasNewNotifications,
    handle: authProfile?.username || profile?.username,
    theme,
    languageCode: language.toUpperCase(),
    languageIndex: Math.max(0, langs.indexOf(language)),
    languageCount: langs.length,
    eduExpanded: eduSectionExpanded,
    onSupport: () => setShowSupportModal(true),
    onSignOut: () => { signOut(); },
    onToggleTheme: () => setTheme(theme === 'dark' ? 'light' : 'dark'),
    onCycleLanguage: () => setLanguage(langs[(langs.indexOf(language) + 1) % langs.length] as Language),
    onToggleEducation: () => setEduSectionExpanded((open) => !open),
  });

  // The menu's "+" is the same create action as the Feed bar's own "+": go Home and open it there.
  // The flag covers the Feed not being mounted yet when the event fires.
  const openCreate = () => {
    sessionStorage.setItem('open_create_menu', '1');
    if (location.pathname !== '/') navigate('/');
    window.dispatchEvent(new Event('open_create_menu'));
  };

  const controlCenterProps = {
    pages: menuPages,
    user: session
      ? { name: profile?.display_name || authProfile?.username || profile?.username || 'User', avatarUrl: profile?.avatar_url }
      : null,
    onCreate: session ? openCreate : undefined,
    onPower: () => { if (session) signOut(); else navigate('/auth'); },
    signedIn: Boolean(session),
    languageCode: language.toUpperCase(),
    labels: {
      menu: t('menu') || 'Menu',
      create: t('createMenuBtn') || 'Criar',
      signOut: t('logOut') || 'Sair',
      signIn: t('signIn') || 'Entrar',
      brand: 'HIMMIH',
      pages: t('menu') || 'Menu',
    },
    onPrefetch: prefetchRoute,
  };

  return (
    <>
      <aside className={cn(
        "fixed z-[70] p-0 overflow-y-auto sidebar-scrollbar transition-all duration-300",
        // The phone has no rail: its menu is the full-screen <ControlCenter> below.
        "max-md:hidden",
        // Desktop-only styles. `left` lines the rail up with the navbar's search
        // input rather than the viewport edge: navbar px-4 + the logo block
        // (avatar 32px, and from lg up the "HIMMIH" wordmark) + its gap-4.
        "md:translate-x-0 md:left-[72px] lg:left-[136px] md:bottom-0 md:w-56 lg:w-64 md:z-30 md:bg-transparent md:border-none",
        // Home shows the trimmed header too now, so every route docks the same way.
        // 32px, matching the header's own new h-8.
        "md:top-8 md:h-[calc(100vh-32px)]"
      )}>
        <div className="flex flex-col h-full justify-between py-2 md:py-4">
          {/* The desktop rail: one column of rows. The phone has no rail; its menu is <ControlCenter>. */}
          <div className="flex flex-col space-y-1.5 px-2">
            {[
              { icon: MapPin, label: t('turismo') || 'Turismo', path: '/turismo' },
              // Same destination as the phone's footer row: the Clapperboard opens playback
              // (/shorts), so one icon does not mean two different screens depending on the
              // width. Relabelled with it — this row shows its label, and calling the player
              // "Vídeos" while the menu's "Vídeos" tile opens the grid would name two
              // screens the same thing.
              { icon: Clapperboard, label: t('shorts') || 'Shorts', path: '/shorts' },
              { icon: Users, label: t('myGroups') || 'Meus Grupos', path: '/my-groups' },
              { icon: Calendar, label: t('events') || 'Eventos', path: '/eventos' },
              { icon: Wrench, label: t('specialists') || 'Especialistas', path: '/specialists' },
              { icon: Award, label: t('services') || 'Serviços', path: '/services' },
              { icon: Building2, label: t('accommodations') || 'Alojamentos', path: '/accommodations' },
              { icon: GraduationCap, label: t('education') || 'Educação', path: '/education' },
              { icon: Briefcase, label: t('jobs') || 'Empregos', path: '/jobs' },
              { icon: ShoppingBag, label: t('marketCentral') || 'Mercado', path: '/market' },
              { icon: Pin, label: t('himmihPins') || 'HIMMIH Pins', path: '/pins' },
              {
                icon: MoreHorizontal,
                label: t('more') || 'Mais',
                onClick: () => setIsMoreOpen(!isMoreOpen),
                count: hasNewMessages || hasNewNotifications,
                isActive: isMoreOpen
              }
            ].map((item) => {
              // Nested routes highlight their parent row, same rule as the phone's bar: a
              // Short opened at /shorts/:id, a destination under /turismo, keeps the row it
              // belongs to marked. No path here is a prefix of another, so nothing
              // double-highlights.
              const isActive = item.path
                ? location.pathname === item.path || location.pathname.startsWith(`${item.path}/`)
                : (item.isActive || false);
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
                    "tracking-wide truncate text-lg font-medium",
                    isActive ? "font-bold text-accent" : "text-foreground group-hover:text-foreground"
                  )}>
                    {item.label}
                  </span>
                </>
              );

              const itemClass = cn(
                // no-underline: overrides the global `a { hover:underline }` base style (index.css) —
                // this Link is a nav row, not an inline text link, so it shouldn't underline on hover.
                "group relative flex flex-row items-center gap-4 px-4 py-2.5 rounded-full text-left transition-all hover:no-underline",
                isActive ? "bg-surface-2/40" : "hover:bg-surface-2/60"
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

        </div>
      </aside>

      {/* The platform menu. A phone opens it from the Navbar / BottomNav menu button; the desktop rail's
          "Mais" opens the same drawing as a floating panel. */}
      <ControlCenter open={Boolean(isOpen) && isPhone} variant="phone" onClose={() => onClose?.()} {...controlCenterProps} />
      <ControlCenter open={isMoreOpen && !isPhone} variant="panel" onClose={() => setIsMoreOpen(false)} {...controlCenterProps} />

      {/* Support. A dialog card in the reference's language: one head, one row per field (label left,
          control right, a hairline between), one action. Portaled to <body>: rendered in place it sat
          inside #root, where `#root button { font-size … }` outranks the pill's own size. */}
      {createPortal(
        <AnimatePresence>
          {showSupportModal && (
            <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowSupportModal(false)}
                className="absolute inset-0 bg-black/70 backdrop-blur-sm"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 20 }}
                role="dialog"
                aria-modal="true"
                aria-label={t('support')}
                className="ui-card ui-card--flush ui-liquid-dialog relative flex max-h-[90vh] w-full max-w-md flex-col text-left"
              >
                <div className="ui-sheet-head">
                  <h3 className="ui-section-label">{t('support')}</h3>
                  <button
                    type="button"
                    onClick={() => setShowSupportModal(false)}
                    aria-label={t('close') || 'Fechar'}
                    className="ui-control"
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto scrollbar-hide">
                  <div className="pt-[13px]">
                    <p className="ui-card-hint text-center">{t('supportDesc')}</p>
                  </div>

                  <div className="divide-y divide-border border-t border-border">
                    <div className="ui-field">
                      <label className="ui-field-label" htmlFor="support-full-name">{t('fullName')}</label>
                      <input
                        id="support-full-name"
                        type="text"
                        value={supportFullName}
                        onChange={(e) => setSupportFullName(e.target.value)}
                        placeholder={t('fullNamePlaceholder')}
                      />
                    </div>
                    <div className="ui-field">
                      <label className="ui-field-label" htmlFor="support-business">{t('businessNameField')}</label>
                      <input
                        id="support-business"
                        type="text"
                        value={supportBusinessName}
                        onChange={(e) => setSupportBusinessName(e.target.value)}
                        placeholder={t('businessNamePlaceholder')}
                      />
                    </div>
                    <div className="ui-field">
                      <label className="ui-field-label" htmlFor="support-email">{t('supportEmail')}</label>
                      <input
                        id="support-email"
                        type="email"
                        value={supportEmail}
                        onChange={(e) => setSupportEmail(e.target.value)}
                        placeholder={t('emailExamplePlaceholder')}
                      />
                    </div>
                    <div className="ui-field">
                      <label className="ui-field-label" htmlFor="support-whatsapp">{t('supportWhatsApp')}</label>
                      <input
                        id="support-whatsapp"
                        type="text"
                        value={supportWhatsApp}
                        onChange={(e) => setSupportWhatsApp(e.target.value)}
                        placeholder="+244..."
                      />
                    </div>
                    <div className="ui-field">
                      <label className="ui-field-label" htmlFor="support-message">{t('supportMessage')}</label>
                      <textarea
                        id="support-message"
                        rows={4}
                        value={supportMessage}
                        onChange={(e) => setSupportMessage(e.target.value)}
                        placeholder={t('supportMessagePlaceholder')}
                      />
                    </div>
                  </div>
                </div>

                <div className="shrink-0 border-t border-border p-[14px]">
                  <button
                    type="button"
                    onClick={handleSendSupport}
                    disabled={sendingSupport || !supportMessage || !supportEmail || !supportFullName}
                    className="ui-pill ui-pill--primary ui-pill--keep-label w-full disabled:opacity-50"
                  >
                    {sendingSupport ? <Loader2 size={16} className="animate-spin" /> : t('sendSupport')}
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}
      {/* Education Institutions Modal Removed - Navigating to EducationPage instead */}
    </>
  );
}
