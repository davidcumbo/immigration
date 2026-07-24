import React, { useState, useEffect } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Navbar, BottomNav, Sidebar } from './components/Navigation';
import { cn } from './lib/utils';
import { Feed } from './components/Feed';
import { SpecialistsPage } from './pages/SpecialistsPage';
import { RegisterBusinessPage } from './pages/RegisterBusinessPage';
import { TurismoPage } from './pages/TurismoPage';
import { BusinessPage } from './components/BusinessPage';
import { CountriesPage } from './pages/CountriesPage';
import { CommunityGroupsPage } from './pages/CommunityGroupsPage';
import { ScholarshipsPage } from './pages/ScholarshipsPage';
import { Dashboard } from './pages/Dashboard';
import { AdminPage } from './pages/AdminPage';
import { SearchPage } from './pages/SearchPage';
import { PostPage } from './pages/PostPage';
import { ProfilePage } from './pages/ProfilePage';
import { SettingsPage } from './pages/SettingsPage';
import { SpecialistSettingsPage } from './pages/SpecialistSettingsPage';
import { JobsPage } from './pages/JobsPage';
import { QuizzesPage } from './pages/QuizzesPage';
import { ServicesPage } from './pages/ServicesPage';
import { CommunityPage } from './pages/CommunityPage';
import { EmigrationProcessPage } from './pages/EmigrationProcessPage';
import { EmigrationQuizzesPage } from './pages/EmigrationQuizzesPage';
import { MyJourneyPage } from './pages/MyJourneyPage';
import { ChatGroupPage } from './pages/ChatGroupPage';
import { MessagesPage } from './pages/MessagesPage';
import { AuthPage } from './pages/AuthPage';
import { ResetPassword } from './pages/ResetPassword';
import { TermsPage } from './pages/TermsPage';
import { PrivacyPage } from './pages/PrivacyPage';
import { CookiePage } from './pages/CookiePage';
import { AboutPage } from './pages/AboutPage';
import { AccessibilityPage } from './pages/AccessibilityPage';
import { DeactivatedPage } from './pages/DeactivatedPage';
import { MyReservationsPage } from './pages/MyReservationsPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { AccommodationsPage } from './pages/AccommodationsPage';
import { EducationPage } from './pages/EducationPage';
import MyGroups from './pages/MyGroups';
import { BlogPage } from './pages/BlogPage';
import { OptimizedUsersPage } from './pages/OptimizedDemo';
import { MarketPage } from './pages/MarketPage';
import { RelationshipsPage } from './pages/RelationshipsPage';
import { supabase } from './lib/supabase';
import { Skeleton, ProfileSkeleton, PostSkeleton } from './components/ui/Skeleton';
import { Session } from '@supabase/supabase-js';
import { LanguageProvider, useLanguage } from './lib/LanguageContext';
import { AuthProvider, useAuth } from './lib/AuthContext';
import { BookingProvider } from './lib/BookingContext';
import { ToastProvider } from './lib/ToastContext';
import { BookingModal } from './components/BookingModal';
import { RedditNavigationManager } from './components/RedditNavigation';

import logoImg from './assets/images/regenerated_image_1778660882384.png';
import { QueryProvider } from './components/QueryProvider';

// Wrapper for BusinessPage to provide real data from Supabase
function BusinessPageWrapper() {
  const { id } = useParams();
  const { t } = useLanguage();
  const { user } = useAuth();
  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (id) {
      fetchBusinessProfile();
    }
  }, [id, user]);

  const fetchBusinessProfile = async () => {
    try {
      setLoading(true);
      // Fetch business profile
      const { data: businessData, error: businessError } = await supabase
        .from('business_profiles')
        .select('*')
        .eq('id', id)
        .single();

      if (businessError) throw businessError;

      // Check if profile is pending and user is not owner/admin
      const isOwner = user?.id === businessData.owner_id;
      
      let isAdmin = false;
      if (user) {
        const { data: profileData } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', user.id)
          .single();
        isAdmin = profileData?.role === 'admin';
      }

      if (businessData.status === 'pending' && !isOwner && !isAdmin) {
        setProfile(null);
        setLoading(false);
        return;
      }

      // Fetch services for this business
      const { data: servicesData, error: servicesError } = await supabase
        .from('services')
        .select('*')
        .eq('business_id', id);

      if (servicesError) throw servicesError;

      setProfile({
        id: businessData.id,
        ownerId: businessData.owner_id,
        name: businessData.business_name,
        categories: businessData.categories || (businessData.category ? [businessData.category] : []),
        email: businessData.email,
        phone: businessData.phone,
        avatar: businessData.logo_url,
        cover: businessData.cover_url,
        bio: businessData.bio || t('mockBusinessBio'),
        location: businessData.address || t('portugal'),
        continent: businessData.continent,
        country: businessData.country,
        continent_id: businessData.continent_id,
        country_id: businessData.country_id,
        experience: '10+ Years',
        rating: 4.9,
        reviewsCount: 128,
        isVerified: businessData.is_verified,
        status: businessData.status,
        public_id: businessData.public_id,
        services: servicesData.map((s: any) => ({
          id: s.id,
          title: s.title || s.name,
          price: s.price,
          currency: s.currency,
          duration: s.duration || '45 mins',
          description: s.description,
          available_days: s.available_days,
          available_hours: s.available_hours
        }))
      });
    } catch (err) {
      console.error('Error fetching business profile:', err);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#030303] text-white p-4">
        <div className="max-w-5xl mx-auto space-y-8">
          <ProfileSkeleton />
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center text-white">
        <p>{t('profileNotFound')}</p>
      </div>
    );
  }

  return <BusinessPage profile={profile} />;
}

function PublicProfileRedirect() {
  const { publicId } = useParams();
  const navigate = useNavigate();

  useEffect(() => {
    const fetchId = async () => {
      if (!publicId) return;

      // 1. Try Business Profiles
      const { data: businessData } = await supabase
        .from('business_profiles')
        .select('id')
        .eq('public_id', publicId)
        .maybeSingle();
      
      if (businessData) {
        navigate(`/specialists/${businessData.id}`, { replace: true });
        return;
      }

      // 2. Try User Profiles (if format is EDX-USR-XXXXXX)
      if (publicId.startsWith('EDX-USR-')) {
        const prefix = publicId.replace('EDX-USR-', '').toLowerCase();
        // Since we only have the first 6 chars of UUID, we find profiles starting with it
        // This might not be 100% unique but it's the current implementation logic
        const { data: userData } = await supabase
          .from('profiles')
          .select('id')
          .ilike('id', `${prefix}%`)
          .maybeSingle();

        if (userData) {
          navigate(`/profile/${userData.id}`, { replace: true });
          return;
        }
      }

      // Fallback
      navigate('/', { replace: true });
    };
    fetchId();
  }, [publicId, navigate]);

  return (
    <div className="min-h-screen bg-black flex items-center justify-center">
      <Skeleton className="w-10 h-10 rounded-full" />
    </div>
  );
}

// Placeholder pages (we will implement these next)
const HomePage = () => <Feed />;

function Layout({ children }: { children: React.ReactNode }) {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  useEffect(() => {
    document.documentElement.classList.add('dark');
    document.body.classList.add('dark');
  }, []);
  const location = useLocation();
  const isAuthPage = ['/auth', '/reset-password'].includes(location.pathname);
  const hideNavbar = isAuthPage || location.pathname === '/admin';
  const isFeed = location.pathname === '/';

  const searchParams = new URLSearchParams(location.search);
  const isChatOpenOnMobile = (location.pathname === '/messages' && searchParams.has('id')) || 
                           location.pathname.startsWith('/chat-group');

  return (
    <div className="min-h-screen bg-[#0a0a0b] relative dark">
      <div className="relative z-10 flex flex-col min-h-screen">
        {!hideNavbar && (
          <div className={cn(isChatOpenOnMobile ? "hidden md:block" : "block")}>
            <Navbar onMenuClick={() => setIsSidebarOpen(!isSidebarOpen)} />
          </div>
        )}
        {!isAuthPage && location.pathname !== '/admin' && <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />}
        <main className={cn(
          (!isAuthPage && location.pathname !== '/admin') && "md:pl-56 lg:pl-64",
          location.pathname !== '/admin' && "pb-20 md:pb-0",
          "flex-grow relative transition-all duration-300",
          !isChatOpenOnMobile && !hideNavbar && "pt-[48px]",
          (isChatOpenOnMobile || hideNavbar) && "pt-0"
        )}>
          <div className={cn(location.pathname !== '/admin' && "max-w-screen-2xl mx-auto w-full")}>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={location.pathname}
                initial={{ opacity: 0, scale: 0.97, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.97, y: -10 }}
                transition={{ 
                  type: "spring", 
                  stiffness: 260, 
                  damping: 20,
                  mass: 0.5
                }}
              >
                {children}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
        {!isAuthPage && location.pathname !== '/admin' && (
          <div className={cn(isChatOpenOnMobile ? "hidden md:block" : "block")}>
            <BottomNav onMenuClick={() => setIsSidebarOpen(!isSidebarOpen)} />
          </div>
        )}
      </div>
    </div>
  );
}

function AppContent() {
  const { session, profile, loading, refreshProfile } = useAuth();
  const { t } = useLanguage();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0a0a0b] p-4 md:p-8">
        <div className="max-w-7xl mx-auto space-y-8 animate-pulse">
          <div className="flex items-center gap-4 mb-8">
            <Skeleton className="h-10 w-48" />
            <Skeleton className="h-10 w-10 rounded-full ml-auto" />
            <Skeleton className="h-10 w-10 rounded-full" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
            <div className="space-y-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full rounded-lg" />
              ))}
            </div>
            <div className="md:col-span-2 space-y-6">
              <PostSkeleton />
              <PostSkeleton />
            </div>
            <div className="space-y-6">
              <Skeleton className="h-64 w-full rounded-xl" />
              <Skeleton className="h-64 w-full rounded-xl" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Redirect to auth if not logged in
  if (!session && !['/auth', '/reset-password', '/terms', '/privacy', '/cookies', '/about', '/accessibility'].includes(location.pathname)) {
    return <Navigate to="/auth" replace state={{ from: location }} />;
  }

  if (session && profile?.is_active === false) {
    return (
      <DeactivatedPage profile={profile} onActivateRequest={() => refreshProfile()} />
    );
  }

  return (
    <ToastProvider>
        <BookingProvider>
          <Layout>
            <RedditNavigationManager>
              <Route path="/" element={<HomePage />} />
              <Route path="/post/:id" element={<PostPage />} />
              <Route path="/auth" element={session ? <Navigate to="/" replace /> : <AuthPage />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/community-groups" element={<CommunityGroupsPage />} />
              <Route path="/countries" element={<CountriesPage />} />
              <Route path="/specialists" element={<SpecialistsPage />} />
              <Route path="/register-business" element={<RegisterBusinessPage />} />
              <Route path="/turismo" element={<TurismoPage />} />
              <Route path="/chat-group/:id" element={session ? <ChatGroupPage /> : <Navigate to="/auth" replace />} />
              <Route path="/messages" element={session ? <MessagesPage /> : <Navigate to="/auth" replace />} />
              <Route path="/specialists/:id" element={<BusinessPageWrapper />} />
              <Route path="/services" element={<ServicesPage />} />
              <Route path="/quizzes" element={<QuizzesPage />} />
              <Route path="/process" element={<EmigrationProcessPage />} />
              <Route path="/emigration-quizzes" element={<EmigrationQuizzesPage />} />
              <Route path="/my-journey" element={session ? <MyJourneyPage /> : <Navigate to="/auth" replace />} />
              <Route path="/reservations" element={session ? <MyReservationsPage /> : <Navigate to="/auth" replace />} />
              <Route path="/notifications" element={session ? <NotificationsPage /> : <Navigate to="/auth" replace />} />
              <Route path="/my-groups" element={session ? <MyGroups /> : <Navigate to="/auth" replace />} />
              <Route path="/accommodations" element={<AccommodationsPage />} />
              <Route path="/accommodations/:id" element={<AccommodationsPage />} />
              <Route path="/education" element={<EducationPage />} />
              <Route path="/blog" element={<BlogPage />} />
              <Route path="/jobs" element={<JobsPage />} />
              <Route path="/jobs/:id" element={<JobsPage />} />
              <Route path="/market" element={<MarketPage />} />
              <Route path="/relationships" element={<RelationshipsPage />} />
              
              {/* Protected Routes */}
              <Route path="/dashboard" element={session ? <Dashboard /> : <Navigate to="/auth" replace />} />
              <Route path="/community" element={<CommunityPage />} />
              <Route path="/search" element={<SearchPage />} />
              <Route path="/statistics" element={<ScholarshipsPage />} />
              <Route path="/statistics/:id" element={<ScholarshipsPage />} />
              <Route path="/countries" element={<CountriesPage />} />
              <Route path="/countries/:id" element={<CountriesPage />} />
              <Route path="/profile" element={session ? <ProfilePage /> : <Navigate to="/auth" replace />} />
              <Route path="/profile/:id" element={<ProfilePage />} />
              <Route path="/settings" element={session ? <SettingsPage /> : <Navigate to="/auth" replace />} />
              <Route path="/specialist-settings" element={session ? <SpecialistSettingsPage /> : <Navigate to="/auth" replace />} />
              <Route path="/profile-redirect/:publicId" element={<PublicProfileRedirect />} />
              <Route path="/admin" element={session ? <AdminPage /> : <Navigate to="/auth" replace />} />
              <Route path="/terms" element={<TermsPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/cookies" element={<CookiePage />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/accessibility" element={<AccessibilityPage />} />
              <Route path="/optimized-demo" element={<OptimizedUsersPage />} />
              
              <Route path="*" element={<Navigate to="/" replace />} />
            </RedditNavigationManager>
          </Layout>
        <BookingModal />
      </BookingProvider>
    </ToastProvider>
  );
}

export default function App() {
  return (
    <QueryProvider>
      <LanguageProvider>
        <AuthProvider>
          <AppContent />
        </AuthProvider>
      </LanguageProvider>
    </QueryProvider>
  );
}

