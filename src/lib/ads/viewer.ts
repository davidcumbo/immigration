/**
 * Who is reading, as far as ad targeting is allowed to know — and nothing more.
 *
 *   country      Cloudflare's country for this connection (/api/social/ad-context). Never the
 *                profile's self-declared country: ingestion checks Cloudflare's, so the client
 *                must use the same value or it would show ads the server then refuses to count.
 *   languages    the app's language first, then the profile's preferred, interface and spoken
 *                languages, as ISO codes.
 *   destination  the journey's destination country — and ONLY that field of the journey. Never
 *                read at all for a known minor.
 *   minor        from the profile's birth date (the reader's own row, profiles_private).
 *
 * The viewer is null until the profile is loaded and the country lookup has settled. Until then no
 * ad is chosen: a slot decided on half the facts (say, before we know the reader is a minor)
 * would show an ad that should not have been shown. Fail closed.
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../supabase';
import { useAuth } from '../AuthContext';
import { useLanguage } from '../LanguageContext';
import { isKnownMinor, viewerLanguages } from './viewerSignals';
import type { AdViewer } from './types';
import { platformUrl } from '../platform';
import { readEngagedPageIds } from './engagementAudience';

async function fetchAdCountry(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return null;
    const response = await fetch(platformUrl('/api/social/ad-context'), {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { country?: unknown };
    return typeof body.country === 'string' && /^[A-Z]{2}$/.test(body.country) ? body.country : null;
  } catch {
    return null;
  }
}

async function fetchJourneyDestination(userId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('journey_profiles')
    .select('destination_country')
    .eq('id', userId)
    .maybeSingle();
  if (error || !data) return null;
  const destination = (data as { destination_country?: unknown }).destination_country;
  if (typeof destination !== 'string' || !destination.trim()) return null;
  // The country-name table is its own chunk (~5 KB gzip), fetched only when there is a
  // destination to read — never on the Feed's critical path.
  const { countryCodeFromText } = await import('./geoNames');
  return countryCodeFromText(destination);
}

/** The query holding the reader's journey destination — refreshed when a chat changes it (panfiloAds.ts). */
export const adViewerDestinationKey = (userId: string | null) => ['ads-viewer-destination', userId] as const;

/** The reader's targeting signals, or null while they are not all known yet. */
export function useAdViewer(enabled: boolean): AdViewer | null {
  const { session, profile } = useAuth();
  const { language } = useLanguage();
  const userId = session?.user?.id ?? null;
  const active = enabled && !!userId && !!profile;
  const minor = active ? isKnownMinor(profile?.birth_date, Date.now()) : false;

  const country = useQuery({
    queryKey: ['ads-viewer-country', userId],
    queryFn: fetchAdCountry,
    enabled: active,
    staleTime: 30 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    retry: false,
  });

  const destination = useQuery({
    queryKey: adViewerDestinationKey(userId),
    queryFn: () => fetchJourneyDestination(userId as string),
    // A minor's journey is never read for advertising — not even fetched.
    enabled: active && !minor,
    staleTime: 10 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    retry: false,
  });

  const countrySettled = country.isSuccess || country.isError;
  const destinationSettled = minor || destination.isSuccess || destination.isError;

  return useMemo(() => {
    if (!active || !userId || !countrySettled || !destinationSettled) return null;
    return {
      userId,
      country: country.data ?? null,
      languages: viewerLanguages(language, profile as Record<string, unknown> | null),
      destination: minor ? null : destination.data ?? null,
      minor,
      accountCreatedAt: session?.user?.created_at ?? null,
      engagedPageIds: readEngagedPageIds(),
    };
  }, [active, userId, countrySettled, destinationSettled, country.data, destination.data, language, profile, minor, session?.user?.created_at]);
}
