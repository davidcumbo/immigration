import React, { useState, useEffect, useCallback } from 'react';
import {
  ChevronRight,
  Compass,
  Heart,
  MessageSquare,
  User,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { socialHandleHref, messagingNumberHref } from '../lib/safeUrl';
import { Avatar } from '../components/Avatar';
import { PageHeader } from '../components/ui/PageHeader';
import { PageFilterBar, filterSelectClassName } from '../components/ui/PageFilters';
import { Skeleton } from '../components/ui/Skeleton';
import { UiEmptyState } from '../components/ui/Surface';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { setDatingParticipating, useDatingParticipating } from '../hooks/useDatingParticipating';
import { useSectionScreen } from '../hooks/useSectionScreen';
import { useScreenBack } from '../hooks/useGoBack';
import { useCountryOptions } from '../components/talentProfile/fields';
import {
  SOLO_TRAVEL_MIN_COUNTRIES,
  normalizeCountryCodes,
  soloTravelPrefsReady,
  toInterestedIn,
  toLookingFor,
  type SoloInterestedIn,
  type SoloLookingFor,
} from '../lib/datingSoloTravel';
import '../components/ui/listRows.css';
import './screenLists.css';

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

/** What profiles.gender holds, and the dictionary key that names each value. */
type Gender = 'masculino' | 'feminino' | '';
const GENDER_LABEL_KEYS = { masculino: 'male', feminino: 'female' } as const;

function toGender(value?: string | null): Gender {
  return value === 'masculino' || value === 'feminino' ? value : '';
}

type LookingFor = SoloLookingFor;
type InterestedIn = SoloInterestedIn;

/** The short tag a person shows for what they are looking for. */
const LOOKING_TAG_KEYS: Record<LookingFor, string> = {
  dating: 'relTagDating',
  friendship: 'relTagFriendship',
  both: 'relTagBoth',
  solo_travel: 'relTagSolo',
};

/** The same choice as a setting: a value on the list row and an option of the preferences select. */
const LOOKING_SETTING_KEYS: Record<LookingFor, string> = {
  dating: 'relDatingOnly',
  friendship: 'relFriendshipOnly',
  both: 'relBoth',
  solo_travel: 'relSoloTraveler',
};

interface Candidate {
  id: string;
  /** Empty when the account has no name: the fallback is the reader's language, so it is applied on screen. */
  name: string;
  age: number | null;
  gender: Gender;
  origin: string;
  current_location: string;
  looking_for: LookingFor;
  bio: string;
  interests: string[];
  countries_to_visit: string[];
  interested_in: InterestedIn;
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
  countries_to_visit?: string[] | null;
  interested_in?: string | null;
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
  looking_for: LookingFor;
  interests: string[];
  countries_to_visit: string[];
  interested_in: InterestedIn;
  whatsapp: string;
  instagram: string;
}

const EMPTY_DATING_SETTINGS: DatingSettings = {
  looking_for: 'both',
  interests: [],
  countries_to_visit: [],
  interested_in: '',
  whatsapp: '',
  instagram: '',
};

function toDatingSettings(row: DatingRow): DatingSettings {
  return {
    looking_for: toLookingFor(row.looking_for),
    interests: row.interests || [],
    countries_to_visit: normalizeCountryCodes(row.countries_to_visit),
    interested_in: toInterestedIn(row.interested_in),
    whatsapp: row.whatsapp || '',
    instagram: row.instagram || '',
  };
}

// Turns a real profiles row (+ optional dating_profiles row) into the shape the
// discover/connections UI renders.
function toCandidate(p: ProfileRow, dating: DatingRow | undefined): Candidate {
  return {
    id: p.id,
    name: p.full_name || '',
    age: calculateAge(p.birth_date),
    gender: toGender(p.gender),
    origin: [p.origin_city, p.origin_country].filter(Boolean).join(', '),
    current_location: [p.current_city, p.country].filter(Boolean).join(', '),
    looking_for: toLookingFor(dating?.looking_for),
    bio: p.bio || '',
    interests: dating?.interests || [],
    countries_to_visit: normalizeCountryCodes(dating?.countries_to_visit),
    interested_in: toInterestedIn(dating?.interested_in),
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

function toCandidates(answer: unknown): Candidate[] {
  if (!Array.isArray(answer)) return [];
  return (answer as DatingAnswerRow[])
    .map((row) => (row?.profile ? toCandidate(row.profile, row) : null))
    .filter((c): c is Candidate => c !== null);
}

/** The name a person goes by on screen: their own, or the word for "user" in the reader's language. */
const displayName = (person: Candidate, t: (key: string) => string) => person.name || t('unknownUser');

/** The screens of the page, addressed by ?section= (the Settings pattern: a list, a screen per row). */
const SCREENS = ['discover', 'connections', 'details', 'preferences', 'interests', 'preview'] as const;
type Screen = typeof SCREENS[number];

const SCREEN_LABEL_KEYS: Record<Screen, string> = {
  discover: 'relDiscover',
  connections: 'relConnections',
  details: 'relProfileData',
  preferences: 'preferences',
  interests: 'relInterests',
  preview: 'relPreview',
};

/** One row of a list that opens a screen — the Settings row (icon, label, quiet value, chevron). */
function ScreenRow({ icon: Icon, label, value, onClick, guide }: {
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  label: string;
  value?: React.ReactNode;
  onClick: () => void;
  /** A first-visit guide marker (src/guide/chapters.ts). */
  guide?: string;
}) {
  return (
    <button type="button" className="ui-list-row" onClick={onClick} data-guide={guide}>
      <Icon className="ui-list-icon" aria-hidden />
      <span className="ui-list-main ui-list-title">{label}</span>
      {value !== undefined && value !== '' && <span className="ui-list-value ui-list-value--quiet">{value}</span>}
      <ChevronRight className="ui-list-chevron" aria-hidden="true" />
    </button>
  );
}

/** A person in a list: picture, name and age, where from and where now, what they look for, bio, interests. */
function PersonRow({ person, action, contacts }: { person: Candidate; action?: React.ReactNode; contacts?: React.ReactNode }) {
  const { t } = useLanguage();
  const name = displayName(person, t);
  const lookingFor = t(LOOKING_TAG_KEYS[person.looking_for]);
  const place = [person.origin, person.current_location].filter(Boolean).join(' → ');
  const gender = person.gender ? t(GENDER_LABEL_KEYS[person.gender]) : '';
  const interests = person.interests.slice(0, 4).map((tag) => `#${tag}`).join(' ') + (person.interests.length > 4 ? ` +${person.interests.length - 4}` : '');
  const visitCount = person.looking_for === 'solo_travel' ? person.countries_to_visit.length : 0;
  return (
    <div className="ui-list-row ui-list-row--top">
      <span className="settings-avatar"><Avatar src={person.avatar} alt={name} userId={person.id} className="w-full h-full" /></span>
      <span className="ui-list-main">
        <span className="ui-list-title">{name}{person.age ? `, ${person.age}` : ''}</span>
        {place && <span className="ui-list-desc">{place}</span>}
        <span className="ui-list-desc">{[lookingFor, gender].filter(Boolean).join(' · ')}</span>
        {visitCount > 0 && (
          <span className="ui-list-desc">{t('relVisitCountriesCount').replace('{count}', String(visitCount))}</span>
        )}
        {person.bio && <span className="ui-list-desc line-clamp-2">{person.bio}</span>}
        {interests && <span className="ui-list-desc">{interests}</span>}
        {contacts}
      </span>
      {action}
    </div>
  );
}

/** The list before its people arrive: rows of the same shape. */
function PeopleSkeleton() {
  return (
    <div className="ui-card" aria-busy="true">
      {[1, 2, 3, 4].map((row) => (
        <div key={row} className="ui-list-row">
          <Skeleton className="size-12 shrink-0 rounded-full" />
          <span className="ui-list-main">
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="h-3 w-4/5" />
            <Skeleton className="h-3 w-2/5" />
          </span>
          <Skeleton className="h-9 w-24 shrink-0 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function RelationshipsPage() {
  const { t, language } = useLanguage();
  const { user, profile } = useAuth();
  const { addToast } = useToast();

  const [screen, openScreen] = useSectionScreen(SCREENS);
  const screenBack = useScreenBack();

  // Discover Filters
  const [filterType, setFilterType] = useState<'all' | 'dating' | 'friendship' | 'solo_travel'>('all');
  const [filterOrigin, setFilterOrigin] = useState<string>('all');
  const [filterGender, setFilterGender] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const countryOptions = useCountryOptions();
  const countryNameByCode = React.useMemo(
    () => new Map(countryOptions.map((option) => [option.code, option.name])),
    [countryOptions],
  );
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
  const [loadFailed, setLoadFailed] = useState(false);

  // Identity fields (name, age, gender, origin, location, bio, photo) come straight from the
  // user's account profile — no separate dating-profile form to keep in sync with it.
  const accountProfile = React.useMemo(() => {
    const currentLocation = [profile?.current_city, profile?.country].filter(Boolean).join(', ');
    const origin = [profile?.origin_city, profile?.origin_country].filter(Boolean).join(', ');
    return {
      id: profile?.id,
      name: profile?.full_name || t('relYourName'),
      age: calculateAge(profile?.birth_date),
      gender: toGender(profile?.gender),
      origin: origin || t('relNotSet'),
      current_location: currentLocation || t('relNotSet'),
      bio: profile?.bio || '',
      avatar: profile?.avatar_url || ''
    };
  }, [profile, t]);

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
  const loadDatingData = useCallback(async (force = false) => {
    if (!user) {
      setLoadingCandidates(false);
      return;
    }
    const warm = force ? undefined : queryClient.getQueryData<any>(relationshipsKey);
    if (warm) {
      setDatingSettings(warm.datingSettings);
      setCandidates(warm.candidates);
      setLikedIds(warm.likedIds);
      setMatches(warm.matches);
      setLoadingCandidates(false);
      return;
    }
    setLoadingCandidates(true);
    setLoadFailed(false);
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
      const discovered = toCandidates(discoverRes.data);
      setCandidates(discovered);

      const sentIds = (sentRes.data || []).map((l: any) => l.liked_id as string);
      setLikedIds(sentIds);

      // A connection whose other side has since left discovery is still returned, without
      // the discovery fields and without contacts.
      if (matchesRes.error) console.error('Error loading connections:', matchesRes.error);
      const resolvedMatches = toCandidates(matchesRes.data);
      setMatches(resolvedMatches);
      queryClient.setQueryData(relationshipsKey, {
        datingSettings: resolvedSettings,
        candidates: discovered,
        likedIds: sentIds,
        matches: resolvedMatches,
      });
    } catch (err) {
      console.error('Error loading dating data:', err);
      setLoadFailed(true);
      addToast(t('relLoadError'), 'error');
    } finally {
      setLoadingCandidates(false);
    }
  }, [user, t, queryClient, relationshipsKey]);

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
    const next: DatingSettings = {
      ...updated,
      countries_to_visit: normalizeCountryCodes(updated.countries_to_visit),
      interested_in: toInterestedIn(updated.interested_in),
    };
    // Incomplete Solo traveler drafts stay on screen only until countries + interested-in are set.
    if (!soloTravelPrefsReady(next)) return;
    const { error } = await supabase.from('dating_profiles').upsert(
      {
        user_id: user.id,
        looking_for: next.looking_for,
        interests: next.interests,
        countries_to_visit: next.countries_to_visit,
        interested_in: next.looking_for === 'solo_travel' ? next.interested_in || null : null,
        whatsapp: next.whatsapp || null,
        instagram: next.instagram || null
      },
      { onConflict: 'user_id' }
    );
    if (error) {
      console.error('Error saving dating profile:', error);
      const hint = typeof (error as { hint?: string }).hint === 'string' ? (error as { hint?: string }).hint : '';
      if (hint === 'dating_solo_need_countries') addToast(t('relVisitCountriesNeed'), 'error');
      else if (hint === 'dating_solo_need_interested') addToast(t('relInterestedInNeed'), 'error');
      else addToast(t('relSaveError'), 'error');
      return;
    }
    queryClient.setQueryData(relationshipsKey, (current: any) => ({
      ...current,
      datingSettings: next,
    }));
  };

  const saveDatingSettings = (updated: DatingSettings) => {
    const next: DatingSettings = {
      ...updated,
      countries_to_visit: normalizeCountryCodes(updated.countries_to_visit),
      interested_in: toInterestedIn(updated.interested_in),
    };
    updateDatingSettings(next);
    // Choosing Solo traveler before countries/interest are set only updates the screen —
    // the database rejects incomplete solo rows.
    if (next.looking_for === 'solo_travel' && !soloTravelPrefsReady(next)) return;
    persistDatingSettings(next);
  };

  // Handle Like Action
  const handleLike = async (candidate: Candidate) => {
    if (!user) return;
    const name = displayName(candidate, t);
    if (likedIds.includes(candidate.id)) {
      addToast(t('relAlreadySent').replace('{name}', name), 'info');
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
        addToast(t('relUnavailable'), 'error');
      } else if (error.hint === 'rate_limited') {
        addToast(t('relTooMany'), 'error');
      } else {
        addToast(t('relSendError'), 'error');
      }
      return;
    }

    addToast(t('relInterestSent').replace('{name}', name), 'success');

    // A match is a mutual like. Only the database can say so (an interest someone sent is
    // not readable until it is mutual) — and only then does it hand over their contacts.
    const { data: matchRows } = await supabase.rpc('dating_matches');
    const connection = toCandidates(matchRows).find((match) => match.id === candidate.id) ?? null;

    if (connection) {
      setMatches((prev) => [connection, ...prev.filter((m) => m.id !== connection.id)]);
      addToast(t('relConnectedWith').replace('{name}', name), 'success');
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
    if (filterType === 'dating' && (candidate.looking_for === 'friendship' || candidate.looking_for === 'solo_travel')) return false;
    if (filterType === 'friendship' && (candidate.looking_for === 'dating' || candidate.looking_for === 'solo_travel')) return false;
    if (filterType === 'solo_travel' && candidate.looking_for !== 'solo_travel') return false;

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
  const completeness = calculateCompleteness();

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

  /** Back to the list. An interest typed but not added is a draft: leaving asks first. */
  const leaveScreen = () => {
    if (newInterest.trim() && !window.confirm(t('discardChanges'))) return;
    setNewInterest('');
    // Back to where the screen was opened from: this list, or Settings › Modo Relacionamento.
    screenBack(() => openScreen(null));
  };

  const visibilityLabel = participating ? t('relationshipModeVisible') : t('relationshipModeHidden');
  const notAvailable = t('relNotSet');

  /** What a read-only field of the account shows: the label, and its value on the right. */
  const factRow = (label: string, value: React.ReactNode) => (
    <div className="ui-list-row">
      <span className="ui-list-main ui-list-title">{label}</span>
      <span className="ui-list-value ui-list-value--quiet">{value}</span>
    </div>
  );

  const signInPrompt = (
    <UiEmptyState
      icon={<User size={26} />}
      title={t('relSignInTitle')}
      desc={t('relSignInDesc')}
      action={<Link to="/auth" className="ui-pill ui-pill--primary">{t('signInTitle')}</Link>}
    />
  );

  const loadFailure = (
    <section className="ui-card ui-card--padded" role="alert">
      <p className="text-sm font-semibold text-error">{t('relLoadError')}</p>
      <button type="button" className="ui-pill mt-3" onClick={() => void loadDatingData(true)}>{t('retry')}</button>
    </section>
  );

  return (
    <div className="ui-page min-h-screen bg-background text-foreground pb-32">
      <div className="ui-shell settings-shell screen-list">
        {screen === null
          ? <PageHeader showOnMobile backTo="/" title={t('relationships')} />
          : <PageHeader showOnMobile onBack={leaveScreen} title={t(SCREEN_LABEL_KEYS[screen])} />}

        {screen === null && (
          <div className="ui-list-page">
            {/* The reference bar carries no subtitle; the description is page content instead. */}
            <p className="text-sm font-semibold text-muted-foreground">{t('relSubtitle')}</p>

            <section className="ui-card">
              <button type="button" className="ui-list-row" onClick={() => openScreen('details')}>
                <span className="settings-avatar"><Avatar src={accountProfile.avatar} alt={accountProfile.name} userId={accountProfile.id} className="w-full h-full" /></span>
                <span className="ui-list-main">
                  <span className="ui-list-title settings-name">{accountProfile.name}</span>
                  <span className="ui-list-desc">{visibilityLabel}</span>
                </span>
                <ChevronRight className="ui-list-chevron" aria-hidden="true" />
              </button>
            </section>

            <section>
              <h2 className="ui-list-heading">{t('people')}</h2>
              <nav className="ui-card" aria-label={t('relationships')}>
                <ScreenRow icon={Compass} label={t('relDiscover')} value={loadingCandidates ? '' : candidates.length} onClick={() => openScreen('discover')} guide="relationships-discover" />
                <ScreenRow icon={MessageSquare} label={t('relConnections')} value={loadingCandidates ? '' : matches.length} onClick={() => openScreen('connections')} />
              </nav>
            </section>

          </div>
        )}

        {screen === 'discover' && (
          <>
            <PageFilterBar
              label={t('relFilterBy')}
              searchValue={searchTerm}
              onSearchChange={setSearchTerm}
              searchPlaceholder={t('relSearchPlaceholder')}
              className="mb-6"
            >
              <select value={filterType} onChange={(e) => setFilterType(e.target.value as any)} className={filterSelectClassName}>
                <option value="all">{t('relBoth')}</option>
                <option value="dating">{t('romanceOnly')}</option>
                <option value="friendship">{t('friendshipsOnly')}</option>
                <option value="solo_travel">{t('relSoloTraveler')}</option>
              </select>
              <select value={filterOrigin} onChange={(e) => setFilterOrigin(e.target.value)} className={filterSelectClassName}>
                <option value="all">{t('anyOriginCountry')}</option>
                {originCountries.map(country => (
                  <option key={country} value={country}>{country}</option>
                ))}
              </select>
              <select value={filterGender} onChange={(e) => setFilterGender(e.target.value)} className={filterSelectClassName}>
                <option value="all">{t('anyGender')}</option>
                <option value="feminino">{t('female')}</option>
                <option value="masculino">{t('male')}</option>
              </select>
            </PageFilterBar>

            {loadingCandidates ? <PeopleSkeleton />
              : loadFailed ? loadFailure
              : filteredCandidates.length > 0 ? (
                <div className="ui-card">
                  {filteredCandidates.map((cand) => {
                    const hasLiked = likedIds.includes(cand.id);
                    const isMatched = matches.some((m) => m.id === cand.id);
                    return (
                      <PersonRow
                        key={cand.id}
                        person={cand}
                        action={isMatched ? (
                          <Link to={`/messages?type=user&id=${cand.id}`} className="ui-pill ui-pill--primary">
                            {t('relChat')}
                          </Link>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleLike(cand)}
                            disabled={hasLiked}
                            className={hasLiked ? 'ui-pill disabled:opacity-60' : 'ui-pill ui-pill--primary'}
                          >
                            {hasLiked
                              ? t('relInterested')
                              : cand.looking_for === 'dating' ? t('relMatch') : t('relConnect')}
                          </button>
                        )}
                      />
                    );
                  })}
                </div>
              ) : (
                <UiEmptyState
                  icon={<Heart size={26} />}
                  title={t('relNoResults')}
                  desc={t('relNoResultsDesc')}
                />
              )}
          </>
        )}

        {screen === 'connections' && (
          loadingCandidates ? <PeopleSkeleton />
            : matches.length > 0 ? (
              <div className="ui-card">
                {matches.map((cand) => (
                  <PersonRow
                    key={cand.id}
                    person={cand}
                    contacts={(cand.whatsapp || cand.instagram) && (
                      <span className="mt-1 flex flex-wrap gap-2">
                        {cand.whatsapp && (
                          <a href={messagingNumberHref(cand.whatsapp)} target="_blank" rel="noopener noreferrer" className="ui-chip" title="WhatsApp">WhatsApp</a>
                        )}
                        {cand.instagram && (
                          <a href={socialHandleHref(cand.instagram)} target="_blank" rel="noopener noreferrer" className="ui-chip" title="Instagram">Instagram</a>
                        )}
                      </span>
                    )}
                    action={(
                      <Link to={`/messages?type=user&id=${cand.id}`} className="ui-pill ui-pill--primary">
                        {t('relChat')}
                      </Link>
                    )}
                  />
                ))}
              </div>
            ) : (
              <UiEmptyState
                icon={<Heart size={26} />}
                title={t('relNoConnections')}
                desc={t('relNoConnectionsDesc')}
                action={<button type="button" className="ui-pill" onClick={() => openScreen('discover')}>{t('relFindPeople')}</button>}
              />
            )
        )}

        {screen === 'details' && (!user ? signInPrompt : (
          <>
            <div className="ui-card">
              {factRow(t('displayName'), accountProfile.name)}
              {factRow(t('yourAge'), accountProfile.age ?? notAvailable)}
              {factRow(t('gender'), accountProfile.gender ? t(GENDER_LABEL_KEYS[accountProfile.gender]) : notAvailable)}
              {factRow(t('originCountryLabel'), accountProfile.origin)}
              {factRow(t('currentLocationLabel'), accountProfile.current_location)}
              <div className="ui-list-row">
                <span className="ui-list-main">
                  <span className="ui-list-title">{t('yourBio')}</span>
                  <span className="ui-list-desc whitespace-pre-wrap">
                    {accountProfile.bio || t('relBioHint')}
                  </span>
                </span>
              </div>
            </div>
            <nav className="ui-card" aria-label={t('editProfile')}>
              <Link to="/settings" className="ui-list-row">
                <span className="ui-list-main ui-list-title">{t('relEditInProfile')}</span>
                <ChevronRight className="ui-list-chevron" aria-hidden="true" />
              </Link>
            </nav>
          </>
        ))}

        {screen === 'preferences' && (!user ? signInPrompt : (
          <>
            <div className="ui-card">
              {/* Looking for — dating-specific, not part of the account profile */}
              <label className="ui-field">
                <span className="ui-field-label">{t('relLookingFor')}</span>
                <select
                  value={datingSettings.looking_for}
                  onChange={(e) => saveDatingSettings({ ...datingSettings, looking_for: toLookingFor(e.target.value) })}
                >
                  <option value="both">{t(LOOKING_SETTING_KEYS.both)}</option>
                  <option value="dating">{t(LOOKING_SETTING_KEYS.dating)}</option>
                  <option value="friendship">{t(LOOKING_SETTING_KEYS.friendship)}</option>
                  <option value="solo_travel">{t(LOOKING_SETTING_KEYS.solo_travel)}</option>
                </select>
              </label>
              {datingSettings.looking_for === 'solo_travel' && (
                <>
                  <label className="ui-field">
                    <span className="ui-field-label">{t('relInterestedIn')}</span>
                    <select
                      value={datingSettings.interested_in}
                      onChange={(e) => saveDatingSettings({ ...datingSettings, interested_in: toInterestedIn(e.target.value) })}
                    >
                      <option value="">{t('relInterestedInChoose')}</option>
                      <option value="feminino">{t('relTravelWithWoman')}</option>
                      <option value="masculino">{t('relTravelWithMan')}</option>
                    </select>
                  </label>
                  <div className="ui-field">
                    <span className="ui-field-label">{t('relVisitCountries')}</span>
                    <p className="ui-card-hint mb-2">{t('relVisitCountriesHint').replace('{min}', String(SOLO_TRAVEL_MIN_COUNTRIES))}</p>
                    {datingSettings.countries_to_visit.length > 0 && (
                      <div className="ui-chips mb-2">
                        {datingSettings.countries_to_visit.map((code) => (
                          <button
                            key={code}
                            type="button"
                            className="ui-chip"
                            aria-label={`${t('remove')}: ${countryNameByCode.get(code) ?? code}`}
                            onClick={() => saveDatingSettings({
                              ...datingSettings,
                              countries_to_visit: datingSettings.countries_to_visit.filter((c) => c !== code),
                            })}
                          >
                            {countryNameByCode.get(code) ?? code}
                            <X size={13} aria-hidden="true" />
                          </button>
                        ))}
                      </div>
                    )}
                    {datingSettings.countries_to_visit.length < 40 && (
                      <select
                        value=""
                        aria-label={t('relVisitCountries')}
                        onChange={(e) => {
                          const code = e.target.value;
                          if (!code) return;
                          saveDatingSettings({
                            ...datingSettings,
                            countries_to_visit: normalizeCountryCodes([...datingSettings.countries_to_visit, code]),
                          });
                        }}
                      >
                        <option value="">{t('relAddVisitCountry')}</option>
                        {countryOptions
                          .filter((option) => !datingSettings.countries_to_visit.includes(option.code))
                          .map((option) => (
                            <option key={option.code} value={option.code}>{option.name}</option>
                          ))}
                      </select>
                    )}
                    <p className={`ui-card-hint mt-2 ${datingSettings.countries_to_visit.length >= SOLO_TRAVEL_MIN_COUNTRIES ? '' : 'text-error'}`}>
                      {t('relVisitCountriesCount').replace('{count}', String(datingSettings.countries_to_visit.length))}
                      {datingSettings.countries_to_visit.length < SOLO_TRAVEL_MIN_COUNTRIES
                        ? ` — ${t('relVisitCountriesNeed').replace('{min}', String(SOLO_TRAVEL_MIN_COUNTRIES))}`
                        : ''}
                    </p>
                  </div>
                </>
              )}
              {/* Social media connections — dating-specific contact details */}
              <label className="ui-field">
                <span className="ui-field-label">{t('socialHandleOptional')}</span>
                <input
                  type="text"
                  value={datingSettings.instagram}
                  placeholder={t('yourHandlePlaceholder')}
                  onChange={(e) => updateDatingSettings({ ...datingSettings, instagram: e.target.value })}
                  onBlur={() => persistDatingSettings(datingSettings)}
                />
              </label>
              <label className="ui-field">
                <span className="ui-field-label">{t('messagingNumberOptional')}</span>
                <input
                  type="text"
                  value={datingSettings.whatsapp}
                  placeholder="+55 11 99999-9999"
                  onChange={(e) => updateDatingSettings({ ...datingSettings, whatsapp: e.target.value })}
                  onBlur={() => persistDatingSettings(datingSettings)}
                />
              </label>
            </div>
            {/* Discoverability is an account-level privacy preference, so the switch itself lives in
                Settings → Preferences. This is the read-only status plus a link to it. */}
            <nav className="ui-card" aria-label={t('relationshipMode')}>
              <Link to="/settings?section=preferences" className="ui-list-row">
                <Heart className="ui-list-icon" aria-hidden />
                <span className="ui-list-main ui-list-title">{t('relationshipMode')}</span>
                <span className="ui-list-value ui-list-value--quiet">{visibilityLabel}</span>
                <ChevronRight className="ui-list-chevron" aria-hidden="true" />
              </Link>
            </nav>
            <p className="ui-card-hint">{t('relPrefsHint')}</p>
          </>
        ))}

        {screen === 'interests' && (!user ? signInPrompt : (
          <>
            {datingSettings.interests.length > 0 && (
              <div className="ui-card ui-card--padded">
                <div className="ui-chips">
                  {datingSettings.interests.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      className="ui-chip"
                      aria-label={`${t('remove')}: ${tag}`}
                      onClick={() => handleRemoveInterest(tag)}
                    >
                      #{tag}
                      <X size={13} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="ui-card">
              <label className="ui-field">
                <span className="ui-field-label">{t('add')}</span>
                <input
                  type="text"
                  placeholder={t('relAddInterestPlaceholder')}
                  value={newInterest}
                  onChange={(e) => setNewInterest(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddInterest(); } }}
                />
              </label>
              <div className="ui-row ui-row--actions">
                <button type="button" onClick={handleAddInterest} disabled={!newInterest.trim()} className="ui-pill ui-pill--primary disabled:opacity-60">
                  {t('add')}
                </button>
              </div>
            </div>
          </>
        ))}

        {screen === 'preview' && (!user ? signInPrompt : (
          <>
            <div className="ui-card">
              <PersonRow
                person={{
                  id: 'me',
                  name: myProfile.name,
                  age: myProfile.age,
                  gender: myProfile.gender,
                  origin: myProfile.origin,
                  current_location: myProfile.current_location,
                  looking_for: myProfile.looking_for,
                  bio: myProfile.bio,
                  interests: myProfile.interests,
                  countries_to_visit: myProfile.countries_to_visit,
                  interested_in: myProfile.interested_in,
                  avatar: myProfile.avatar,
                  whatsapp: myProfile.whatsapp,
                  instagram: myProfile.instagram,
                }}
              />
            </div>
            <h2 className="ui-list-heading">{t('relCompleteness')}</h2>
            <div className="ui-card">
              <div className="ui-list-row">
                <span className="relative flex size-12 shrink-0 items-center justify-center" aria-hidden="true">
                  <svg viewBox="0 0 64 64" className="size-full -rotate-90">
                    <circle cx="32" cy="32" r="28" className="fill-transparent stroke-border stroke-[4]" />
                    <circle
                      cx="32"
                      cy="32"
                      r="28"
                      className="fill-transparent stroke-accent stroke-[4]"
                      strokeDasharray={175.9}
                      strokeDashoffset={175.9 - (175.9 * completeness) / 100}
                    />
                  </svg>
                </span>
                <span className="ui-list-main">
                  <span className="ui-list-title">
                    {completeness === 100 ? t('relProfileFull') : t('relProfileBoost')}
                  </span>
                  <span className="ui-list-desc">{t('relProfileTip')}</span>
                </span>
                <span className="ui-list-value">{completeness}%</span>
              </div>
            </div>
          </>
        ))}
      </div>
    </div>
  );
}
