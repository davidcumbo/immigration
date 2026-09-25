import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3, Calendar, CalendarCheck, CheckCircle2, Coins,
  QrCode, Shield, UserRoundCheck, Users,
} from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { queryKeys } from '../lib/queryKeys';
import { PageHeader } from '../components/ui/PageHeader';
import { Badge, EmptyState, SectionCard } from '../components/community/CommunityShared';
import { CommunityHelpMemberSection } from '../components/community/CommunityHelpMemberSection';
import { Skeleton } from '../components/ui/Skeleton';

type Registration = {
  id: string;
  event_id: string;
  status: string;
  registered_at: string;
  checkin_at: string | null;
  event: {
    id: string;
    title: string;
    city: string;
    event_date: string;
    start_time: string;
    countries: { name: string } | null;
  } | null;
};

type Contribution = {
  event_id: string;
  amount: number;
  currency: string;
  confirmed_at: string | null;
  event: { title: string; city: string; countries: { name: string } | null } | null;
};

const formatDate = (value?: string | null) => value
  ? new Date(value).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })
  : '—';

function participationByMonth(registrations: Registration[]) {
  const months = Array.from({ length: 6 }, (_, index) => {
    const date = new Date();
    date.setDate(1);
    date.setMonth(date.getMonth() - (5 - index));
    return {
      key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`,
      month: date.toLocaleDateString(undefined, { month: 'short' }).replace('.', ''),
      presencas: 0,
      inscricoes: 0,
      faltas: 0,
    };
  });

  const indexed = new Map(months.map((month) => [month.key, month]));
  registrations.forEach((registration) => {
    const value = registration.event?.event_date || registration.registered_at;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return;
    const month = indexed.get(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`);
    if (!month) return;
    month.inscricoes += 1;
    if (registration.status === 'presente') month.presencas += 1;
    if (registration.status === 'nao_compareceu') month.faltas += 1;
  });

  return months;
}

export function InPersonCommunityPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [selectedCommunity, setSelectedCommunity] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    ...sensitiveQueryOptions(),
    // Was ['my-in-person-community'] — no viewer identity in the key at all,
    // despite the response being entirely this user's own data. Nothing has
    // ever leaked from it in practice (the sign-out/account-switch purge in
    // AuthContext clears the whole query cache regardless), but that made the
    // guarantee depend entirely on the purge running, rather than on the key
    // itself. queryKeys.community.myInPerson moves it into the key, per the
    // Phase 3 viewer-scoping requirement.
    queryKey: queryKeys.community.myInPerson(user?.id),
    queryFn: async () => {
      // Reads the id AuthContext already resolved, instead of a second
      // supabase.auth.getSession() call this queryFn used to make on its own.
      const userId = user?.id;
      if (!userId) throw new Error('AUTH_REQUIRED');

      const [profileResult, registrationsResult, contributionsResult] = await Promise.all([
        supabase
          .from('profiles')
          .select('id, full_name, country, current_city, created_at, community_visas, platform_role, leadership_city')
          .eq('id', userId)
          .single(),
        supabase
          .from('event_participants')
          .select('id, event_id, status, registered_at, checkin_at, event:events(id, title, city, event_date, start_time, countries(name))')
          .eq('user_id', userId)
          .order('registered_at', { ascending: false }),
        supabase
          .from('community_contributions')
          .select('event_id, amount, currency, confirmed_at, event:events(title, city, countries(name))')
          .eq('user_id', userId)
          .eq('status', 'confirmed')
          // community_contributions now also carries Community Help donations
          // (event_id null, help_request_id set instead) — this section stays
          // event-only, exactly as before; Community Help gets its own section.
          .not('event_id', 'is', null)
          .order('confirmed_at', { ascending: false }),
      ]);

      if (profileResult.error) throw profileResult.error;
      if (registrationsResult.error) throw registrationsResult.error;

      const registrations = (registrationsResult.data || []) as unknown as Registration[];
      // Contributions were introduced after the events module. Keep the rest of
      // the page useful on an environment where that migration is not deployed yet.
      const contributions = contributionsResult.error
        ? []
        : (contributionsResult.data || []) as unknown as Contribution[];

      const lastActivity = registrations.reduce<string | null>((latest, item) => {
        const candidate = item.checkin_at || item.registered_at;
        return !latest || new Date(candidate) > new Date(latest) ? candidate : latest;
      }, null);

      return { profile: profileResult.data, registrations, contributions, lastActivity };
    },
    enabled: !!user?.id,
    retry: false,
  });

  if (isLoading) {
    return (
      <div className="mx-auto min-h-screen max-w-5xl px-4 pb-24 sm:px-6 lg:px-8">
        <PageHeader onBack={() => navigate(-1)} icon={<Users size={28} className="text-accent" />} title={t('inPersonCommunity')} />
        <div className="space-y-4">
          <Skeleton className="h-36 rounded-sm" />
          <Skeleton className="h-80 rounded-sm" />
          <Skeleton className="h-64 rounded-sm" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return <EmptyState message={t('errorLoadingData') || 'Não foi possível carregar os dados da comunidade.'} />;
  }

  const { profile, registrations, contributions } = data;
  const participatingCommunities = Array.from(new Set([
    ...registrations.map((item) => item.event?.countries?.name),
    ...contributions.map((item) => item.event?.countries?.name),
  ].filter((name): name is string => !!name)));
  // Preserve the query's newest-first order so the community where the member
  // was most recently active opens first. Location is only a fallback for a new
  // member who has not joined an event yet.
  const communities = participatingCommunities.length > 0
    ? participatingCommunities
    : [profile.country].filter((name): name is string => !!name);
  const activeCommunity = selectedCommunity && communities.includes(selectedCommunity)
    ? selectedCommunity
    : communities[0] || profile.country || t('community');
  const communityRegistrations = registrations.filter((item) =>
    item.event?.countries?.name === activeCommunity
    || (!item.event?.countries?.name && activeCommunity === profile.country)
  );
  const communityContributions = contributions.filter((item) =>
    item.event?.countries?.name === activeCommunity
    || (!item.event?.countries?.name && activeCommunity === profile.country)
  );
  const communityCities = Array.from(new Set(communityRegistrations.map((item) => item.event?.city).filter(Boolean))).join(', ');
  const lastActivity = communityRegistrations.reduce<string | null>((latest, item) => {
    const candidate = item.checkin_at || item.registered_at;
    return !latest || new Date(candidate) > new Date(latest) ? candidate : latest;
  }, null);
  const attended = communityRegistrations.filter((item) => item.status === 'presente').length;
  const confirmed = communityRegistrations.filter((item) => ['inscrito', 'presente', 'nao_compareceu'].includes(item.status)).length;
  const noShows = communityRegistrations.filter((item) => item.status === 'nao_compareceu').length;
  const role = profile.platform_role === 'leader'
    ? t('cmRoleCountryLeader')
    : profile.platform_role === 'coordinator'
      ? t('cmRoleCityLeader')
      : t('cmRoleMember');

  const chartData = participationByMonth(communityRegistrations);
  const attendanceRate = confirmed > 0 ? Math.round((attended / confirmed) * 100) : 0;
  const overview = [
    { label: t('cmEventsJoined'), value: communityRegistrations.length, icon: CalendarCheck },
    { label: t('cmQrAttendances'), value: attended, icon: QrCode },
    { label: t('cmCommunityVisas'), value: attended, icon: Shield },
    { label: t('cmAttendanceRate'), value: `${attendanceRate}%`, icon: CheckCircle2 },
  ];
  const memberDetails = [
    { label: t('country'), value: activeCommunity },
    { label: t('city'), value: communityCities || (activeCommunity === profile.country ? profile.current_city || profile.leadership_city : null) || '—' },
    { label: t('cmMemberSince'), value: formatDate(profile.created_at) },
    { label: t('cmCommunityRole'), value: role },
    { label: t('cmConfirmedParticipants'), value: confirmed },
    { label: t('cmNoShows'), value: noShows },
    { label: t('cmContributions'), value: communityContributions.length },
    { label: t('cmLastActivity'), value: formatDate(lastActivity) },
    { label: t('cmCommunityStatus'), value: t('cmStatusActive') },
  ];

  return (
    <div className="mx-auto min-h-screen max-w-5xl bg-background px-4 pb-24 text-foreground sm:px-6 lg:px-8">
      <PageHeader
        onBack={() => navigate(-1)}
        icon={<Users size={28} className="text-accent shrink-0" />}
        title={t('inPersonCommunity')}
      />
      <p className="text-sm font-semibold text-muted-foreground mb-6">{t('communityPresenceSummary')}</p>

      <nav className="mb-6 overflow-hidden rounded-sm border border-border bg-surface" aria-label={t('communityList')}>
        <div className="border-b border-border px-4 py-3 sm:px-5">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">{t('communityList')}</p>
        </div>
        <div className="flex overflow-x-auto scrollbar-hide">
          {communities.map((community) => {
            const eventCount = registrations.filter((item) => item.event?.countries?.name === community).length;
            const active = community === activeCommunity;
            return (
              <button
                key={community}
                type="button"
                onClick={() => setSelectedCommunity(community)}
                className={`relative shrink-0 px-5 py-4 text-left transition-colors sm:min-w-44 ${active ? 'bg-surface-2 text-foreground' : 'text-muted-foreground hover:bg-surface-2/60 hover:text-foreground'}`}
              >
                <span className="block text-xs font-black uppercase tracking-[0.12em]">{community}</span>
                <span className="mt-1 block text-[10px] font-semibold">{eventCount} {t('events').toLowerCase()}</span>
                {active && <span className="absolute inset-x-0 bottom-0 h-1 bg-accent" />}
              </button>
            );
          })}
        </div>
      </nav>

      <section className="mb-6 overflow-hidden rounded-sm border border-border bg-surface">
        <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6 border-b border-border">
          <div className="flex items-center gap-4 min-w-0">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-sm border border-accent/20 bg-accent/10">
            <Users size={22} className="text-accent" />
          </span>
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-accent">{t('community')} · {activeCommunity}</p>
            <h1 className="mt-1 truncate text-base font-bold text-foreground">{profile.full_name}</h1>
            <p className="mt-1 text-xs font-semibold text-muted-foreground">{role}</p>
          </div>
          </div>
          <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
            <span className="h-2 w-2 rounded-full bg-accent" />
            {t('cmStatusActive')}
          </div>
        </div>
        <div className="grid grid-cols-2 divide-x divide-y divide-border lg:grid-cols-4 lg:divide-y-0">
          {overview.map(({ label, value, icon: Icon }) => (
            <div key={label} className="px-4 py-5 sm:px-6">
              <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
                <Icon size={15} className="text-accent" /> {label}
              </div>
              <p className="mt-2 text-2xl font-black text-foreground">{value}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="mb-6 grid gap-6 lg:grid-cols-[minmax(0,1.65fr)_minmax(280px,0.85fr)]">
        <section className="min-w-0 rounded-sm border border-border bg-surface">
          <header className="flex flex-col gap-2 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="flex items-center gap-2">
              <BarChart3 size={17} className="text-accent" />
              <h2 className="text-sm font-bold text-foreground">{t('communityParticipationChart')}</h2>
            </div>
            <span className="text-[11px] font-bold text-muted-foreground">{t('lastSixMonths')}</span>
          </header>
          <div className="h-[310px] w-full px-1 pb-4 pt-6 sm:px-4">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={chartData} barGap={3} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="rgba(129,131,132,0.18)" strokeDasharray="3 3" />
                <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: '#818384', fontSize: 12, fontWeight: 700 }} />
                <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#818384', fontSize: 12, fontWeight: 700 }} />
                <Tooltip
                  cursor={{ fill: 'rgba(129,131,132,0.08)' }}
                  contentStyle={{ background: '#1a1a1b', border: '1px solid #343536', borderRadius: 2, fontSize: 12 }}
                  labelStyle={{ color: '#ffffff', fontWeight: 800 }}
                  itemStyle={{ fontWeight: 700 }}
                />
                <Legend iconType="square" iconSize={8} wrapperStyle={{ color: '#818384', fontSize: 12, fontWeight: 700, paddingTop: 12 }} />
                <Bar name={t('cmEventsJoined')} dataKey="inscricoes" fill="#818384" radius={[2, 2, 0, 0]} maxBarSize={24} />
                <Bar name={t('cmQrAttendances')} dataKey="presencas" fill="#1d9bf0" radius={[2, 2, 0, 0]} maxBarSize={24} />
                <Bar name={t('cmNoShows')} dataKey="faltas" fill="#d7dadc" radius={[2, 2, 0, 0]} maxBarSize={24} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-sm border border-border bg-surface">
          <header className="flex items-center gap-2 border-b border-border p-4 sm:p-5">
            <UserRoundCheck size={17} className="text-accent" />
            <h2 className="text-sm font-bold text-foreground">{t('communityMemberSummary')}</h2>
          </header>
          <dl className="divide-y divide-border px-4 sm:px-5">
            {memberDetails.map((item) => (
              <div key={item.label} className="flex items-start justify-between gap-4 py-3.5">
                <dt className="text-xs font-semibold text-muted-foreground">{item.label}</dt>
                <dd className="max-w-[55%] text-right text-xs font-bold text-foreground">{item.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      <div className="space-y-6">
        <SectionCard title={t('cmContributionHistory')} icon={<Coins size={16} className="text-accent" />}>
          {communityContributions.length === 0 ? (
            <EmptyState message={t('cmNoContributions')} />
          ) : (
            <div className="divide-y divide-border">
              {communityContributions.map((item, index) => (
                <button key={`${item.event_id}-${index}`} onClick={() => navigate(`/eventos/${item.event_id}`)} className="w-full p-4 sm:p-5 flex items-center justify-between gap-4 text-left hover:bg-surface-2 transition-colors">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-foreground">{item.event?.title || t('events')}</p>
                    <p className="mt-1 text-xs font-semibold text-muted-foreground">{formatDate(item.confirmed_at)}</p>
                  </div>
                  <span className="shrink-0 text-sm font-black text-accent">{Number(item.amount).toFixed(2)} {item.currency}</span>
                </button>
              ))}
            </div>
          )}
        </SectionCard>

        <CommunityHelpMemberSection />

        <SectionCard title={t('cmRecentEvents')} icon={<Calendar size={16} className="text-accent" />}>
          {communityRegistrations.length === 0 ? (
            <EmptyState message={t('noEventsFound') || 'Nenhum evento encontrado.'} />
          ) : (
            <div className="divide-y divide-border">
              {communityRegistrations.map((item) => (
                <button key={item.id} onClick={() => navigate(`/eventos/${item.event_id}`)} className="w-full p-4 sm:p-5 flex items-center justify-between gap-4 text-left hover:bg-surface-2 transition-colors">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-foreground">{item.event?.title || t('events')}</p>
                    <p className="mt-1 text-xs font-semibold text-muted-foreground">
                      {item.event?.city || '—'}{item.event?.countries?.name ? `, ${item.event.countries.name}` : ''} · {formatDate(item.event?.event_date)}
                    </p>
                  </div>
                  <Badge tone={item.status === 'presente' ? 'accent' : 'muted'}>
                    {item.status === 'presente' && <QrCode size={11} />}
                    {t(`status${item.status.charAt(0).toUpperCase()}${item.status.slice(1)}`) || item.status}
                  </Badge>
                </button>
              ))}
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
