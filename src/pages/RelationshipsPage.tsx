import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Heart,
  Users,
  MapPin,
  Sparkles,
  MessageCircle,
  Plus,
  MessageSquare,
  User,
  X,
  Compass,
  Instagram,
  Send,
  Bookmark,
  Pencil,
  LogIn,
  Loader2
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { cn } from '../lib/utils';
import { safeInstagramHref, safeWhatsAppHref } from '../lib/safeUrl';
import { PageHeader } from '../components/ui/PageHeader';
import { PageFilterBar, filterSelectClassName } from '../components/ui/PageFilters';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { setDatingParticipating, useDatingParticipating } from '../hooks/useDatingParticipating';
import { mediaSrc } from '../lib/platform';

function calculateAge(birthDate?: string | null): number | null {
  if (!birthDate) return null;
  const dob = new Date(birthDate);
  if (Number.isNaN(dob.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const monthDiff = today.getMonth() - dob.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) age--;
  return age;
}

const GENDER_DISPLAY: Record<string, string> = { masculino: 'Masculino', feminino: 'Feminino' };

interface Candidate {
  id: string;
  name: string;
  age: number | null;
  gender: string;
  origin: string;
  current_location: string;
  looking_for: 'dating' | 'friendship' | 'both';
  bio: string;
  interests: string[];
  avatar: string;
  whatsapp: string;
  instagram: string;
}

interface ProfileRow {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  gender: string | null;
  birth_date: string | null;
  origin_city: string | null;
  origin_country: string | null;
  current_city: string | null;
  country: string | null;
}

interface DatingRow {
  looking_for?: string | null;
  interests?: string[] | null;
  whatsapp?: string | null;
  instagram?: string | null;
}

/**
 * The dating fields this page edits. Whether the person is discoverable (`participating`) is not
 * one of them: that is Settings' switch, read here through useDatingParticipating, and this page
 * never writes it — a copy of it held here and saved back could make someone discoverable who
 * had just turned it off.
 */
interface DatingSettings {
  looking_for: Candidate['looking_for'];
  interests: string[];
  whatsapp: string;
  instagram: string;
}

const EMPTY_DATING_SETTINGS: DatingSettings = { looking_for: 'both', interests: [], whatsapp: '', instagram: '' };

function toDatingSettings(row: DatingRow): DatingSettings {
  return {
    looking_for: (row.looking_for as Candidate['looking_for']) || 'both',
    interests: row.interests || [],
    whatsapp: row.whatsapp || '',
    instagram: row.instagram || '',
  };
}

// Turns a real profiles row (+ optional dating_profiles row) into the shape the
// discover/connections UI renders. `language` only picks the fallback display name.
function toCandidate(p: ProfileRow, dating: DatingRow | undefined, language: string): Candidate {
  return {
    id: p.id,
    name: p.full_name || (language === 'pt' ? 'Usuário' : 'User'),
    age: calculateAge(p.birth_date),
    gender: GENDER_DISPLAY[p.gender || ''] || '',
    origin: [p.origin_city, p.origin_country].filter(Boolean).join(', '),
    current_location: [p.current_city, p.country].filter(Boolean).join(', '),
    looking_for: (dating?.looking_for as Candidate['looking_for']) || 'both',
    bio: p.bio || '',
    interests: dating?.interests || [],
    avatar: p.avatar_url || '',
    whatsapp: dating?.whatsapp || '',
    instagram: dating?.instagram || ''
  };
}

// What dating_discover() and dating_matches() return for each person. Discovery never
// carries contacts; a connection does, and only while the other person is still taking part
// (supabase/migrations/20261005311000_dating_privacy_a_server_side_discovery.sql).
interface DatingAnswerRow extends DatingRow {
  user_id: string;
  profile: ProfileRow | null;
}

function toCandidates(answer: unknown, language: string): Candidate[] {
  if (!Array.isArray(answer)) return [];
  return (answer as DatingAnswerRow[])
    .map((row) => (row?.profile ? toCandidate(row.profile, row, language) : null))
    .filter((c): c is Candidate => c !== null);
}

export function RelationshipsPage() {
  const { t, language } = useLanguage();
  const { user, profile } = useAuth();
  const { addToast } = useToast();

  // Navigation State: 'discover' | 'my-profile' | 'messages'
  const [activeTab, setActiveTab] = useState<'discover' | 'my-profile' | 'messages'>('discover');

  // Discover Filters
  const [filterType, setFilterType] = useState<'all' | 'dating' | 'friendship'>('all');
  const [filterOrigin, setFilterOrigin] = useState<string>('all');
  const [filterGender, setFilterGender] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const queryClient = useQueryClient();
  // Memoised: the key is a dependency of `loadDatingData` below, which the
  // mount effect depends on. A fresh array per render would re-create that
  // callback per render and re-run the effect on every render.
  const relationshipsKey = React.useMemo(
    () => queryKeys.admin.relationships(user?.id, language),
    [user?.id, language],
  );
  const cachedRelationships = queryClient.getQueryData<any>(relationshipsKey);

  // Real people who opted into discovery (dating_profiles.participating), and the
  // real like/match state derived from dating_likes. No more mock data.
  const [candidates, setCandidates] = useState<Candidate[]>(() => cachedRelationships?.candidates || []);
  const [likedIds, setLikedIds] = useState<string[]>(() => cachedRelationships?.likedIds || []);
  const [matches, setMatches] = useState<Candidate[]>(() => cachedRelationships?.matches || []);
  const [loadingCandidates, setLoadingCandidates] = useState(() => !cachedRelationships);

  // Identity fields (name, age, gender, origin, location, bio, photo) come straight from the
  // user's account profile — no separate dating-profile form to keep in sync with it.
  const accountProfile = React.useMemo(() => {
    const currentLocation = [profile?.current_city, profile?.country].filter(Boolean).join(', ');
    const origin = [profile?.origin_city, profile?.origin_country].filter(Boolean).join(', ');
    return {
      name: profile?.full_name || (language === 'pt' ? 'Seu Nome' : 'Your Name'),
      age: calculateAge(profile?.birth_date),
      gender: GENDER_DISPLAY[profile?.gender || ''] || '',
      origin: origin || (language === 'pt' ? 'Não informado' : 'Not set'),
      current_location: currentLocation || (language === 'pt' ? 'Não informado' : 'Not set'),
      bio: profile?.bio || '',
      avatar: profile?.avatar_url || ''
    };
  }, [profile, language]);

  // Dating-specific fields that have no equivalent on the account profile, backed by
  // dating_profiles.
  const [datingSettings, setDatingSettings] = useState<DatingSettings>(
    () => cachedRelationships?.datingSettings || EMPTY_DATING_SETTINGS,
  );
  // The discoverability switch (dating_profiles.participating) — what makes this user show up in
  // other people's Descobrir tab — as Settings and the menu see it. Asked for only once this
  // page's own read of the row has answered it (or on a warm open, from the entry they share).
  const participating = useDatingParticipating(!!user && !loadingCandidates) === true;

  const myProfile = { ...accountProfile, ...datingSettings };

  const [newInterest, setNewInterest] = useState('');

  // Load real discovery candidates, my own dating settings, and my likes/matches.
  const loadDatingData = useCallback(async () => {
    if (!user) {
      setLoadingCandidates(false);
      return;
    }
    const warm = queryClient.getQueryData<any>(relationshipsKey);
    if (warm) {
      setDatingSettings(warm.datingSettings);
      setCandidates(warm.candidates);
      setLikedIds(warm.likedIds);
      setMatches(warm.matches);
      setLoadingCandidates(false);
      return;
    }
    setLoadingCandidates(true);
    try {
      // Discovery and connections are answered by the database, not read from the tables: it
      // applies blocks and account status, and it hands over another person's contacts only
      // for a mutual interest. The page never holds a contact it must not show.
      const [mineRes, discoverRes, sentRes, matchesRes] = await Promise.all([
        supabase.from('dating_profiles').select('*').eq('user_id', user.id).maybeSingle(),
        supabase.rpc('dating_discover'),
        supabase.from('dating_likes').select('liked_id').eq('liker_id', user.id),
        supabase.rpc('dating_matches')
      ]);

      // The menu and Settings read the same switch: this row answers it for them.
      if (!mineRes.error) setDatingParticipating(queryClient, user.id, mineRes.data?.participating ?? false);
      const resolvedSettings = mineRes.data ? toDatingSettings(mineRes.data) : datingSettings;
      if (mineRes.data) setDatingSettings(resolvedSettings);

      if (discoverRes.error) throw discoverRes.error;
      const discovered = toCandidates(discoverRes.data, language);
      setCandidates(discovered);

      const sentIds = (sentRes.data || []).map((l: any) => l.liked_id as string);
      setLikedIds(sentIds);

      // A connection whose other side has since left discovery is still returned, without
      // the discovery fields and without contacts.
      if (matchesRes.error) console.error('Error loading connections:', matchesRes.error);
      const resolvedMatches = toCandidates(matchesRes.data, language);
      setMatches(resolvedMatches);
      queryClient.setQueryData(relationshipsKey, {
        datingSettings: resolvedSettings,
        candidates: discovered,
        likedIds: sentIds,
        matches: resolvedMatches,
      });
    } catch (err) {
      console.error('Error loading dating data:', err);
      addToast(language === 'pt' ? 'Erro ao carregar perfis.' : 'Error loading profiles.', 'error');
    } finally {
      setLoadingCandidates(false);
    }
  }, [user, language, queryClient, relationshipsKey]);

  useEffect(() => {
    loadDatingData();
  }, [loadDatingData]);

  // Updates the on-screen state immediately (snappy typing); does not hit the network.
  const updateDatingSettings = (updated: DatingSettings) => setDatingSettings(updated);

  // Persists to dating_profiles. Called right away for discrete actions (select,
  // interest add/remove) and on blur for free-text fields, so free typing doesn't
  // fire a request per keystroke. Never `participating` (see DatingSettings): an
  // upsert writes only the columns it names, and a new row starts hidden.
  const persistDatingSettings = async (updated: DatingSettings) => {
    if (!user) return;
    const { error } = await supabase.from('dating_profiles').upsert(
      {
        user_id: user.id,
        looking_for: updated.looking_for,
        interests: updated.interests,
        whatsapp: updated.whatsapp || null,
        instagram: updated.instagram || null
      },
      { onConflict: 'user_id' }
    );
    if (error) {
      console.error('Error saving dating profile:', error);
      addToast(language === 'pt' ? 'Erro ao salvar suas preferências.' : 'Error saving your preferences.', 'error');
      return;
    }
    queryClient.setQueryData(relationshipsKey, (current: any) => ({
      ...current,
      datingSettings: updated,
    }));
  };

  const saveDatingSettings = (updated: DatingSettings) => {
    updateDatingSettings(updated);
    persistDatingSettings(updated);
  };

  // Handle Like Action
  const handleLike = async (candidate: Candidate) => {
    if (!user) return;
    if (likedIds.includes(candidate.id)) {
      addToast(
        language === 'pt' ? `Você já enviou um interesse para ${candidate.name}.` : `You have already sent interest to ${candidate.name}.`,
        'info'
      );
      return;
    }

    // Optimistic update
    setLikedIds((prev) => [...prev, candidate.id]);

    const { error } = await supabase
      .from('dating_likes')
      .upsert({ liker_id: user.id, liked_id: candidate.id }, { onConflict: 'liker_id,liked_id', ignoreDuplicates: true });

    if (error) {
      console.error('Error sending interest:', error);
      setLikedIds((prev) => prev.filter((id) => id !== candidate.id));
      if (error.hint === 'dating_unavailable') {
        // No longer in discovery (or no longer reachable): the database says only "not
        // available", so the card simply leaves the list.
        setCandidates((prev) => prev.filter((c) => c.id !== candidate.id));
        addToast(language === 'pt' ? 'Este perfil já não está disponível.' : 'This profile is no longer available.', 'error');
      } else if (error.hint === 'rate_limited') {
        addToast(language === 'pt' ? 'Enviou demasiados interesses. Tente novamente mais tarde.' : 'You have sent too many interests. Please try again later.', 'error');
      } else {
        addToast(language === 'pt' ? 'Erro ao enviar interesse.' : 'Error sending interest.', 'error');
      }
      return;
    }

    addToast(
      language === 'pt' ? `Seu interesse foi enviado para ${candidate.name}! 💖` : `Your interest was sent to ${candidate.name}! 💖`,
      'success'
    );

    // A match is a mutual like. Only the database can say so (an interest someone sent is
    // not readable until it is mutual) — and only then does it hand over their contacts.
    const { data: matchRows } = await supabase.rpc('dating_matches');
    const connection = toCandidates(matchRows, language).find((match) => match.id === candidate.id) ?? null;

    if (connection) {
      setMatches((prev) => [connection, ...prev.filter((m) => m.id !== connection.id)]);
      addToast(
        language === 'pt' ? `Conexão estabelecida com ${candidate.name}! 🎉❤️` : `Connected with ${candidate.name}! 🎉❤️`,
        'success'
      );
    }
    queryClient.setQueryData(relationshipsKey, (current: any) => ({
      ...current,
      likedIds: Array.from(new Set([...(current?.likedIds || []), candidate.id])),
      matches: connection
        ? [connection, ...(current?.matches || []).filter((match: Candidate) => match.id !== connection.id)]
        : current?.matches || [],
    }));
  };

  // Filter candidates
  const filteredCandidates = candidates.filter(candidate => {
    // Type Filter
    if (filterType === 'dating' && candidate.looking_for === 'friendship') return false;
    if (filterType === 'friendship' && candidate.looking_for === 'dating') return false;

    // Origin Filter
    if (filterOrigin !== 'all' && candidate.origin !== filterOrigin) return false;

    // Gender Filter
    if (filterGender !== 'all' && candidate.gender !== filterGender) return false;

    // Text Search in bio, name, or interests
    if (searchTerm.trim() !== '') {
      const lowerSearch = searchTerm.toLowerCase();
      const matchName = candidate.name.toLowerCase().includes(lowerSearch);
      const matchBio = candidate.bio.toLowerCase().includes(lowerSearch);
      const matchLocation = candidate.current_location.toLowerCase().includes(lowerSearch);
      const matchInterests = candidate.interests.some((tag: string) => tag.toLowerCase().includes(lowerSearch));
      if (!matchName && !matchBio && !matchLocation && !matchInterests) return false;
    }

    return true;
  });

  // Unique list of origins for filtering
  const originCountries = Array.from(new Set(candidates.map(c => c.origin).filter(Boolean)));

  // Calculate profile completeness %
  const calculateCompleteness = () => {
    let score = 0;
    if (profile?.full_name) score += 20;
    if (accountProfile.age) score += 10;
    if (profile?.bio && profile.bio.length > 20) score += 25;
    if (datingSettings.interests && datingSettings.interests.length > 0) score += 15;
    if (datingSettings.whatsapp || datingSettings.instagram) score += 15;
    if (profile?.gender) score += 15;
    return score;
  };

  const handleAddInterest = () => {
    const trimmed = newInterest.trim();
    if (trimmed && !datingSettings.interests.includes(trimmed)) {
      saveDatingSettings({
        ...datingSettings,
        interests: [...datingSettings.interests, trimmed]
      });
      setNewInterest('');
    }
  };

  const handleRemoveInterest = (tag: string) => {
    saveDatingSettings({
      ...datingSettings,
      interests: datingSettings.interests.filter(i => i !== tag)
    });
  };

  return (
    <div className="ui-page min-h-screen bg-background text-foreground pb-32">
      {/* Dynamic Header */}
      <div className="max-w-7xl mx-auto px-1 sm:px-4 relative z-10">
        <PageHeader
          backTo="/"
          icon={<Heart className="text-accent shrink-0 animate-pulse" size={28} />}
          title={language === 'pt' ? 'Amores e Amizades Transfronteiriças' : 'Cross-Border Love & Friendships'}
        />
        {/* The reference bar carries no subtitle; the description is page content instead. */}
        <p className="text-sm font-semibold text-muted-foreground mb-6">
          {language === 'pt'
            ? 'Conecte-se com expatriados, imigrantes e compatriotas. Encontre um amor em terras distantes ou grandes amigos!'
            : 'Connect with expats, immigrants, and compatriots. Find romance abroad or great friends!'}
        </p>
      </div>

      <div className="max-w-7xl mx-auto px-1 sm:px-4">
        {activeTab === 'discover' && (
          <PageFilterBar
            label={language === 'pt' ? 'Filtrar por:' : 'Filters:'}
            searchValue={searchTerm}
            onSearchChange={setSearchTerm}
            searchPlaceholder={language === 'pt' ? 'Pesquisar interesses ou cidades...' : 'Search interests or cities...'}
            className="mb-6"
          >
            <select value={filterType} onChange={(e) => setFilterType(e.target.value as any)} className={filterSelectClassName}>
              <option value="all">{language === 'pt' ? 'Dating & Amizades' : 'Dating & Friendship'}</option>
              <option value="dating">{language === 'pt' ? t('romanceOnly') : 'Romance / Dating Only'}</option>
              <option value="friendship">{language === 'pt' ? t('friendshipsOnly') : 'Friendship Only'}</option>
            </select>
            <select value={filterOrigin} onChange={(e) => setFilterOrigin(e.target.value)} className={filterSelectClassName}>
              <option value="all">{language === 'pt' ? t('anyOriginCountry') : 'Any Origin Country'}</option>
              {originCountries.map(country => (
                <option key={country} value={country}>{country}</option>
              ))}
            </select>
            <select value={filterGender} onChange={(e) => setFilterGender(e.target.value)} className={filterSelectClassName}>
              <option value="all">{language === 'pt' ? t('anyGender') : 'Any Gender'}</option>
              <option value="Feminino">{language === 'pt' ? 'Feminino' : 'Female'}</option>
              <option value="Masculino">{language === 'pt' ? 'Masculino' : 'Male'}</option>
            </select>
          </PageFilterBar>
        )}
        {/* Horizontal tab bar — same underline style used across the platform. */}
        <div className="flex items-center gap-1 overflow-x-auto scrollbar-hide border-b border-border mb-6">
          {([
            { id: 'discover', label: language === 'pt' ? 'Descobrir' : 'Discover', icon: Compass },
            { id: 'messages', label: language === 'pt' ? 'Minhas Conexões' : 'My Connections', icon: MessageSquare, count: matches.length },
            { id: 'my-profile', label: language === 'pt' ? 'Meu Perfil' : 'My Profile', icon: User },
          ] as { id: typeof activeTab; label: string; icon: typeof Compass; count?: number }[]).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "shrink-0 flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 -mb-px transition-colors whitespace-nowrap",
                activeTab === tab.id
                  ? "border-accent text-accent"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              <tab.icon size={14} />
              {tab.label}
              {!!tab.count && (
                <span className={cn(
                  "px-1.5 py-0.5 rounded-sm text-xs font-bold leading-none",
                  activeTab === tab.id ? "bg-accent text-accent-foreground" : "bg-surface-2 text-muted-foreground"
                )}>
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Main Tab Rendering */}
        <AnimatePresence mode="wait">
          {activeTab === 'discover' && (
            <motion.div
              key="discover-tab"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
            transition={{ duration: 0.25 }}
            className="space-y-6"
          >
            {loadingCandidates ? (
              <div className="py-20 flex items-center justify-center">
                <Loader2 size={28} className="animate-spin text-accent" />
              </div>
            ) : (
            /* Profile Feed Cards Grid */
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-1">
              {filteredCandidates.length > 0 ? (
                filteredCandidates.map(cand => {
                  const hasLiked = likedIds.includes(cand.id);
                  const isMatched = matches.some(m => m.id === cand.id);

                  return (
                    <motion.div
                      key={cand.id}
                      layout
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className="group relative flex flex-col justify-between overflow-hidden bg-surface border border-border hover:border-accent/40 rounded-sm transition-all"
                    >
                      {/* Avatar Image container */}
                      <div className="relative aspect-[4/3] overflow-hidden bg-surface-2">
                        {cand.avatar ? (
                          <img
                            src={mediaSrc(cand.avatar)}
                            alt={cand.name}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-gray-600">
                            <User size={40} />
                          </div>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-surface via-transparent to-black/40" />

                        {/* Top corner tags */}
                        <div className="absolute top-3 left-3 flex flex-col gap-1.5 items-start">
                          {cand.origin && (
                            <span className="px-2.5 py-1 rounded-sm text-xs font-semibold bg-black/60 backdrop-blur-md border border-border text-white flex items-center gap-1">
                              <span className="text-xs">🌍</span> {cand.origin}
                            </span>
                          )}
                          {cand.current_location && (
                            <span className="px-2.5 py-1 rounded-sm text-xs font-semibold bg-black/60 backdrop-blur-md border border-border text-accent flex items-center gap-1">
                              <MapPin size={9} /> {cand.current_location}
                            </span>
                          )}
                        </div>

                        {/* Looking for badge */}
                        <div className="absolute bottom-3 right-3">
                          {cand.looking_for === 'dating' && (
                            <span className="px-2.5 py-1 rounded-sm text-xs font-semibold bg-accent text-accent-foreground flex items-center gap-1">
                              <Heart size={9} className="fill-white animate-pulse" />
                              {language === 'pt' ? 'Namoro' : 'Dating'}
                            </span>
                          )}
                          {cand.looking_for === 'friendship' && (
                            <span className="px-2.5 py-1 rounded-sm text-xs font-semibold bg-blue-600 text-black flex items-center gap-1">
                              <Users size={9} />
                              {language === 'pt' ? 'Amizade' : 'Friendship'}
                            </span>
                          )}
                          {cand.looking_for === 'both' && (
                            <span className="px-2.5 py-1 rounded-sm text-xs font-semibold bg-accent text-accent-foreground flex items-center gap-1">
                              <Sparkles size={9} />
                              {language === 'pt' ? 'Amor & Amigos' : 'Love & Friends'}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Content details */}
                      <div className="p-4 flex-grow flex flex-col justify-between">
                        <div className="space-y-2">
                          <div className="flex items-baseline justify-between">
                            <h3 className="text-sm font-semibold tracking-wide text-foreground group-hover:text-accent transition-colors">
                              {cand.name}
                              {cand.age && <span className="text-gray-300 font-medium not-italic">, {cand.age}</span>}
                            </h3>
                            <span className="text-gray-500 text-sm font-bold">{cand.gender}</span>
                          </div>

                          <p className="text-xs text-gray-400 leading-relaxed line-clamp-3">
                            {cand.bio}
                          </p>
                        </div>

                        {/* Interests Tags */}
                        <div className="mt-4 flex flex-wrap gap-1">
                          {cand.interests.slice(0, 4).map((tag: string) => (
                            <span
                              key={tag}
                              className="text-xs bg-surface-2 text-gray-300 px-2 py-0.5 rounded-sm border border-border font-medium"
                            >
                              #{tag}
                            </span>
                          ))}
                          {cand.interests.length > 4 && (
                            <span className="text-xs bg-surface-2 text-gray-500 px-1.5 py-0.5 rounded font-bold">
                              +{cand.interests.length - 4}
                            </span>
                          )}
                        </div>

                        {/* Actions buttons */}
                        <div className="mt-5 pt-3 border-t border-border flex gap-2">
                          {isMatched ? (
                            <Link
                              to={`/messages?type=user&id=${cand.id}`}
                              className="w-full py-2 bg-cta hover:bg-cta-hover text-cta-foreground rounded-sm text-sm font-semibold flex items-center justify-center gap-1.5 transition-all"
                            >
                              <MessageCircle size={12} />
                              {language === 'pt' ? 'Conversar' : 'Chat'}
                            </Link>
                          ) : (
                            <button
                              onClick={() => handleLike(cand)}
                              disabled={hasLiked}
                              className={cn(
                                "w-full py-2.5 rounded-sm text-sm font-semibold flex items-center justify-center gap-1.5 transition-all border",
                                hasLiked
                                  ? "bg-surface-2 text-muted-foreground cursor-not-allowed border-transparent"
                                  : "bg-cta hover:bg-cta-hover text-cta-foreground border-transparent active:scale-95"
                              )}
                            >
                              <Heart size={12} className={cn(hasLiked ? "" : "fill-white animate-pulse")} />
                              {hasLiked
                                ? (language === 'pt' ? 'Interessado(a)' : 'Interested')
                                : (cand.looking_for === 'dating'
                                  ? (language === 'pt' ? 'Dar Match' : 'Match')
                                  : (language === 'pt' ? 'Conectar' : 'Connect'))}
                            </button>
                          )}
                        </div>
                      </div>
                    </motion.div>
                  );
                })
              ) : (
                <div className="col-span-full py-12 text-center bg-surface border border-border rounded-sm">
                  <Heart size={36} className="mx-auto text-gray-600 mb-3" />
                  <p className="text-gray-300 font-bold mb-1 text-xs">
                    {language === 'pt' ? 'Nenhum resultado encontrado' : 'No matches found'}
                  </p>
                  <p className="text-gray-500 text-sm">
                    {language === 'pt'
                      ? 'Ninguém disponível com esses filtros ainda. Ative "Visível" no seu perfil para aparecer para outras pessoas também.'
                      : 'Nobody available with these filters yet. Turn on "Visible" on your profile to show up for others too.'}
                  </p>
                </div>
              )}
            </div>
            )}
          </motion.div>
        )}

        {/* Tab Conexões */}
        {activeTab === 'messages' && (
          <motion.div
            key="messages-tab"
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -15 }}
            transition={{ duration: 0.25 }}
          >
            {loadingCandidates ? (
              <div className="py-20 flex items-center justify-center">
                <Loader2 size={28} className="animate-spin text-accent" />
              </div>
            ) : matches.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {matches.map(cand => (
                  <div key={cand.id} className="bg-surface border border-border rounded-sm p-4 flex flex-col gap-3">
                    <div className="flex items-center gap-3">
                      <div className="relative shrink-0">
                        {cand.avatar ? (
                          <img
                            src={mediaSrc(cand.avatar)}
                            alt={cand.name}
                            className="w-12 h-12 rounded-full object-cover border border-border"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-full bg-surface-2 border border-border flex items-center justify-center text-gray-600">
                            <User size={20} />
                          </div>
                        )}
                        <span className="absolute bottom-0 right-0 w-3 h-3 bg-accent rounded-full border-2 border-surface" />
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-baseline gap-1">
                          <span className="font-semibold text-xs tracking-wide text-foreground truncate">{cand.name}</span>
                          {cand.age && <span className="text-xs text-gray-400 font-medium">, {cand.age}</span>}
                        </div>
                        {(cand.origin || cand.current_location) && (
                          <span className="text-xs text-gray-500 font-bold">
                            🌍 {cand.origin}{cand.origin && cand.current_location ? ' ➔ ' : ''}{cand.current_location}
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="text-xs text-gray-400 leading-relaxed line-clamp-2 min-h-[2rem]">
                      {cand.bio}
                    </p>

                    <div className="flex gap-2 pt-2 border-t border-border">
                      <Link
                        to={`/messages?type=user&id=${cand.id}`}
                        className="flex-1 py-2 bg-cta hover:bg-cta-hover text-cta-foreground rounded-sm text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
                      >
                        <MessageCircle size={12} />
                        {language === 'pt' ? 'Conversar' : 'Chat'}
                      </Link>
                      {cand.whatsapp && (
                        <a
                          href={safeWhatsAppHref(cand.whatsapp)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-2 bg-[#25d366]/10 hover:bg-[#25d366]/20 text-[#25d366] rounded-sm transition-all border border-[#25d366]/20 flex items-center justify-center"
                          title="WhatsApp"
                        >
                          <Send size={14} className="rotate-45" />
                        </a>
                      )}
                      {cand.instagram && (
                        <a
                          href={safeInstagramHref(cand.instagram)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-2 bg-accent/10 hover:bg-accent/20 text-accent rounded-sm transition-all border border-accent/20 flex items-center justify-center"
                          title="Instagram"
                        >
                          <Instagram size={14} />
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-8 text-center text-gray-500 text-xs flex flex-col items-center justify-center h-64 bg-surface border border-border rounded-sm">
                <Heart size={24} className="text-gray-700 mb-2" />
                <p className="font-semibold text-gray-400 mb-1 text-xs">
                  {language === 'pt' ? 'Nenhuma conexão ativa' : 'No connections yet'}
                </p>
                <p className="text-sm max-w-[220px] mx-auto text-gray-500">
                  {language === 'pt'
                    ? 'Explore a aba Descobrir e envie interesse. O amor na diáspora te espera!'
                    : 'Explore the Discover tab and send interest. Connection is just a tap away!'}
                </p>
                <button
                  onClick={() => setActiveTab('discover')}
                  className="mt-4 px-4 py-2 bg-accent/10 hover:bg-accent/20 text-accent border border-accent/20 rounded-sm text-xs font-semibold transition-colors"
                >
                  {language === 'pt' ? 'Buscar Pessoas' : 'Find People'}
                </button>
              </div>
            )}
          </motion.div>
        )}

        {/* Tab Meu Perfil */}
        {activeTab === 'my-profile' && (
          <motion.div
            key="profile-tab"
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -15 }}
            transition={{ duration: 0.25 }}
            className="grid grid-cols-1 lg:grid-cols-12 gap-8"
          >
            {/* Left Col: Setup form */}
            <div className="lg:col-span-7 bg-surface border border-border rounded-sm p-6 space-y-6">
              <div className="flex items-center justify-between border-b border-border pb-4">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    {language === 'pt' ? 'Configuração do Perfil' : 'Profile Settings'}
                  </h2>
                  <p className="text-xs text-gray-400">
                    {language === 'pt' ? 'Defina suas informações para o sistema de namoro e amizades.' : 'Define your details for the dating and friendship system.'}
                  </p>
                </div>

                {/* Discoverability is an account-level privacy preference, so the
                    switch itself lives in Settings → Preferences. This is the
                    read-only status plus a link to it. */}
                <Link
                  to="/settings?section=preferences"
                  className={cn(
                    'flex items-center gap-1.5 px-2 py-1 rounded-sm border text-xs font-bold transition-colors shrink-0',
                    participating
                      ? 'bg-accent/10 text-accent border-accent/20 hover:bg-accent/20'
                      : 'bg-surface-2 text-muted-foreground border-border hover:border-accent/40'
                  )}
                >
                  {participating ? t('relationshipModeVisible') : t('relationshipModeHidden')}
                  <Pencil size={11} />
                </Link>
              </div>

              {!user ? (
                <div className="py-10 text-center">
                  <LogIn size={32} className="mx-auto text-gray-600 mb-3" />
                  <p className="text-gray-300 font-bold mb-1 text-xs">
                    {language === 'pt' ? 'Faça login para configurar seu perfil' : 'Sign in to set up your profile'}
                  </p>
                  <p className="text-gray-500 text-sm mb-4">
                    {language === 'pt' ? 'Seus dados de nome, foto e bio vêm da sua conta.' : 'Your name, photo, and bio come from your account.'}
                  </p>
                  <Link
                    to="/auth"
                    className="inline-flex px-4 py-2 bg-cta hover:bg-cta-hover text-cta-foreground rounded-sm text-xs font-semibold transition-colors"
                  >
                    {language === 'pt' ? 'Entrar' : 'Sign In'}
                  </Link>
                </div>
              ) : (
              <div className="space-y-4">
                {/* Read-only identity block, sourced from the account profile */}
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-gray-400">
                    {language === 'pt' ? 'Dados do seu perfil' : 'Your profile details'}
                  </span>
                  <Link
                    to="/settings"
                    className="flex items-center gap-1.5 text-xs font-semibold text-accent hover:text-accent-hover transition-colors"
                  >
                    <Pencil size={11} />
                    {language === 'pt' ? 'Editar no Perfil' : 'Edit in Profile'}
                  </Link>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-sm font-semibold text-gray-400">{language === 'pt' ? t('displayName') : 'Display Name'}</label>
                    <div className="w-full bg-surface-2 border border-border rounded-sm text-xs px-3.5 py-2.5 text-foreground">
                      {accountProfile.name}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-sm font-semibold text-gray-400">{language === 'pt' ? t('yourAge') : 'Your Age'}</label>
                    <div className="w-full bg-surface-2 border border-border rounded-sm text-xs px-3.5 py-2.5 text-foreground">
                      {accountProfile.age ?? (language === 'pt' ? 'Não informado' : 'Not set')}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-sm font-semibold text-gray-400">{language === 'pt' ? t('gender') : 'Gender'}</label>
                    <div className="w-full bg-surface-2 border border-border rounded-sm text-xs px-3.5 py-2.5 text-foreground">
                      {accountProfile.gender
                        ? (language === 'pt' ? accountProfile.gender : (accountProfile.gender === 'Feminino' ? 'Female' : 'Male'))
                        : (language === 'pt' ? 'Não informado' : 'Not set')}
                    </div>
                  </div>

                  {/* Looking for field — dating-specific, not part of the account profile */}
                  <div className="space-y-1.5">
                    <label className="text-sm font-semibold text-gray-400">{language === 'pt' ? 'O que busca?' : 'Looking For?'}</label>
                    <select
                      value={datingSettings.looking_for}
                      onChange={(e) => saveDatingSettings({ ...datingSettings, looking_for: e.target.value as any })}
                      className="w-full bg-surface border border-border hover:border-gray-500 rounded-sm text-xs px-3.5 py-2.5 text-foreground focus:outline-none focus:ring-1 focus:ring-accent cursor-pointer"
                    >
                      <option value="both">{language === 'pt' ? 'Dating & Amigos' : 'Dating & Friends'}</option>
                      <option value="dating">{language === 'pt' ? t('datingOnly') : 'Romance / Dating Only'}</option>
                      <option value="friendship">{language === 'pt' ? t('newFriendshipsOnly') : 'Friendship Only'}</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-sm font-semibold text-gray-400">{language === 'pt' ? t('originCountryLabel') : 'Country of Origin'}</label>
                    <div className="w-full bg-surface-2 border border-border rounded-sm text-xs px-3.5 py-2.5 text-foreground">
                      {accountProfile.origin}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-sm font-semibold text-gray-400">{language === 'pt' ? t('currentLocationLabel') : 'Current Location'}</label>
                    <div className="w-full bg-surface-2 border border-border rounded-sm text-xs px-3.5 py-2.5 text-foreground">
                      {accountProfile.current_location}
                    </div>
                  </div>
                </div>

                {/* Bio, read-only */}
                <div className="space-y-1.5">
                  <label className="text-sm font-semibold text-gray-400">{language === 'pt' ? t('yourBio') : 'Your Bio / Presentation'}</label>
                  <div className="w-full min-h-[6rem] bg-surface-2 border border-border rounded-sm text-xs px-3.5 py-2.5 text-foreground whitespace-pre-wrap leading-relaxed">
                    {accountProfile.bio || (language === 'pt' ? 'Adicione uma bio no seu Perfil para aparecer aqui.' : 'Add a bio in your Profile to have it show up here.')}
                  </div>
                </div>

                {/* Social media connections — dating-specific contact details */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div className="space-y-1.5">
                    <label className="text-sm font-semibold text-gray-400 flex items-center gap-1.5">
                      <Instagram size={12} className="text-accent" />
                      {t('instagramOptional')}
                    </label>
                    <input
                      type="text"
                      value={datingSettings.instagram}
                      placeholder={t('yourHandlePlaceholder')}
                      onChange={(e) => updateDatingSettings({ ...datingSettings, instagram: e.target.value })}
                      onBlur={() => persistDatingSettings(datingSettings)}
                      className="w-full bg-surface border border-border focus:border-accent focus:outline-none rounded-sm text-xs px-3.5 py-2.5 text-foreground transition-all"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-sm font-semibold text-gray-400 flex items-center gap-1.5">
                      <Send size={12} className="text-accent rotate-45" />
                      {t('whatsappOptional')}
                    </label>
                    <input
                      type="text"
                      value={datingSettings.whatsapp}
                      placeholder="+55 11 99999-9999"
                      onChange={(e) => updateDatingSettings({ ...datingSettings, whatsapp: e.target.value })}
                      onBlur={() => persistDatingSettings(datingSettings)}
                      className="w-full bg-surface border border-border focus:border-accent focus:outline-none rounded-sm text-xs px-3.5 py-2.5 text-foreground transition-all"
                    />
                  </div>
                </div>

                {/* Interests Tag manager */}
                <div className="space-y-2 pt-2">
                  <label className="text-sm font-semibold text-gray-400 block">
                    {language === 'pt' ? 'Interesses & Hobbies' : 'Interests & Hobbies'}
                  </label>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {myProfile.interests.map(tag => (
                      <span
                        key={tag}
                        className="text-xs bg-accent/10 border border-accent/20 text-accent px-3 py-1 rounded-sm flex items-center gap-1 font-semibold"
                      >
                        #{tag}
                        <button type="button" onClick={() => handleRemoveInterest(tag)} className="hover:text-foreground transition-colors">
                          <X size={10} />
                        </button>
                      </span>
                    ))}
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder={language === 'pt' ? 'Adicionar interesse (ex: Futebol, Café, Livros)' : 'Add interest...'}
                      value={newInterest}
                      onChange={(e) => setNewInterest(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddInterest(); } }}
                      className="flex-1 bg-surface border border-border focus:border-accent focus:outline-none rounded-sm text-xs px-3 py-1.5 text-foreground transition-all"
                    />
                    <button
                      type="button"
                      onClick={handleAddInterest}
                      className="px-4 py-1.5 bg-cta hover:bg-cta-hover text-cta-foreground rounded-sm text-sm font-semibold transition-colors flex items-center gap-1"
                    >
                      <Plus size={12} />
                      {language === 'pt' ? 'Adicionar' : 'Add'}
                    </button>
                  </div>
                </div>
              </div>
              )}
            </div>

            {/* Right Col: Interactive Live Preview Card */}
            <div className="lg:col-span-5 space-y-6">
              {/* Profile Card Preview */}
              <div className="bg-surface border border-border rounded-sm p-4 space-y-4">
                <span className="text-xs font-semibold tracking-[0.15em] text-accent bg-accent/10 px-2.5 py-1 rounded-sm border border-accent/20">
                  {language === 'pt' ? 'Visualização em Tempo Real' : 'Live Card Preview'}
                </span>

                <div className="bg-background border border-border rounded-sm overflow-hidden flex flex-col justify-between">
                  <div className="relative aspect-[4/3] bg-surface-2">
                    {myProfile.avatar ? (
                      <img
                        src={mediaSrc(myProfile.avatar)}
                        alt={myProfile.name}
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-gray-600 space-y-2">
                        <User size={48} />
                        <span className="text-xs">{language === 'pt' ? t('noPhotoUploaded') : 'No photo uploaded'}</span>
                      </div>
                    )}

                    <div className="absolute inset-0 bg-gradient-to-t from-[#111111] via-transparent to-black/35" />

                    <div className="absolute top-3 left-3 flex flex-col gap-1.5">
                      <span className="px-2.5 py-0.5 rounded-sm text-xs font-semibold bg-black/60 border border-border text-white flex items-center gap-1">
                        🌍 {myProfile.origin}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-sm text-xs font-semibold bg-black/60 border border-border text-accent flex items-center gap-1">
                        <MapPin size={9} /> {myProfile.current_location}
                      </span>
                    </div>

                    <div className="absolute bottom-3 right-3">
                      {myProfile.looking_for === 'dating' && (
                        <span className="px-2.5 py-0.5 rounded-sm text-xs font-semibold bg-accent text-accent-foreground flex items-center gap-1">
                          <Heart size={9} className="fill-white" />
                          {language === 'pt' ? 'Dating' : 'Dating'}
                        </span>
                      )}
                      {myProfile.looking_for === 'friendship' && (
                        <span className="px-2.5 py-0.5 rounded-sm text-xs font-semibold bg-blue-600 text-black flex items-center gap-1">
                          <Users size={9} />
                          {language === 'pt' ? 'Amizade' : 'Friendship'}
                        </span>
                      )}
                      {myProfile.looking_for === 'both' && (
                        <span className="px-2.5 py-0.5 rounded-sm text-xs font-semibold bg-accent text-accent-foreground flex items-center gap-1">
                          <Sparkles size={9} />
                          {language === 'pt' ? 'Amor & Amigos' : 'Love & Friends'}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="p-4 space-y-2">
                    <div className="flex items-baseline justify-between">
                      <h4 className="font-semibold text-sm tracking-wide text-foreground">
                        {myProfile.name}
                        {myProfile.age && <span className="font-medium text-gray-300 not-italic">, {myProfile.age}</span>}
                      </h4>
                      <span className="text-gray-500 text-sm font-bold">{myProfile.gender}</span>
                    </div>

                    <p className="text-xs text-gray-400 leading-relaxed min-h-[40px]">
                      "{myProfile.bio || (language === 'pt' ? 'Escreva algo cativante...' : 'Write something captivating...')}"
                    </p>

                    <div className="flex flex-wrap gap-1 pt-2">
                      {myProfile.interests.map(tag => (
                        <span key={tag} className="text-xs bg-surface-2 text-gray-300 px-2 py-0.5 rounded-sm border border-border font-medium">
                          #{tag}
                        </span>
                      ))}
                    </div>

                    {/* Social networks check indicators */}
                    <div className="mt-4 pt-3 border-t border-border flex gap-2 justify-end">
                      {myProfile.instagram && (
                        <span className="text-xs text-accent bg-accent/5 px-2 py-1 rounded-sm border border-accent/20 flex items-center gap-1 font-bold">
                          <Instagram size={9} /> {myProfile.instagram}
                        </span>
                      )}
                      {myProfile.whatsapp && (
                        <span className="text-xs text-accent bg-accent/5 px-2 py-1 rounded-sm border border-accent/10 flex items-center gap-1 font-bold">
                          <Send size={9} className="rotate-45" /> WhatsApp
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Completeness index box */}
              <div className="bg-surface border border-border rounded-sm p-4 space-y-4">
                <h3 className="text-sm font-semibold text-gray-400 flex items-center gap-1.5">
                  <Bookmark size={12} className="text-accent" />
                  {language === 'pt' ? 'Completude do Perfil' : 'Profile Completeness'}
                </h3>

                <div className="flex items-center gap-4">
                  <div className="relative w-16 h-16 flex items-center justify-center">
                    {/* SVG Circle progress */}
                    <svg className="w-full h-full -rotate-90">
                      <circle
                        cx="32"
                        cy="32"
                        r="28"
                        className="stroke-white/5 fill-transparent stroke-2"
                      />
                      <circle
                        cx="32"
                        cy="32"
                        r="28"
                        className="stroke-accent fill-transparent stroke-2 transition-all duration-500"
                        strokeDasharray={175.9}
                        strokeDashoffset={175.9 - (175.9 * calculateCompleteness()) / 100}
                      />
                    </svg>
                    <span className="absolute font-semibold text-xs text-foreground">
                      {calculateCompleteness()}%
                    </span>
                  </div>

                  <div className="space-y-1">
                    <h4 className="text-xs font-semibold text-foreground">
                      {calculateCompleteness() === 100
                        ? (language === 'pt' ? 'Perfil 100% Irresistível! ✨' : '100% Irresistible Profile! ✨')
                        : (language === 'pt' ? 'Melhore sua visibilidade!' : 'Increase your visibility!')}
                    </h4>
                    <p className="text-sm text-gray-400 leading-relaxed">
                      {language === 'pt'
                        ? 'Perfis com bio detalhada, foto e pelo menos 3 interesses aumentam as chances de matches em até 300%.'
                        : 'Profiles with a detailed bio, photo, and at least 3 interests boost match chances by up to 300%.'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      </div>
    </div>
  );
}
