import React, { useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, Copy, ExternalLink, Megaphone, MoreHorizontal, Volume2, VolumeX } from 'lucide-react';
import { QUERY_TIMING } from '../lib/queryPolicy';
import { fetchShortAdById, useRelatedAds } from '../lib/shortsAds';
import type { ShortAd } from '../lib/shortsAds';
import { adAdvertiserHost } from '../lib/adsRelevance';
import { safeExternalHref } from '../lib/safeUrl';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { useAuth } from '../lib/AuthContext';
import { adEvents } from '../lib/adEvents';
import { useAdInventory } from '../lib/ads/inventory';
import { matchSignals } from '../lib/ads/targeting';
import { trackAdVideoComplete } from '../lib/ads/exposure';
import { AD_PLACEMENTS, type AdMatchReason, type AdPlacement, type AdSlotChoice, type AdUnit } from '../lib/ads/types';
import { AdMenu } from '../components/ads/AdMenu';
import { AD_MARK_STYLE, adCtaLabel, advertiserInitial } from '../components/ads/adCopy';
import { StoryVideo } from '../components/StoryVideo';
import { PageHeader } from '../components/ui/PageHeader';
import { Skeleton } from '../components/ui/Skeleton';

/**
 * The page a sponsored card opens (`/publicidade/:id`).
 *
 * Deliberately a page between the ad and the advertiser's site: on an immigration platform the
 * reader sees who is behind the offer, whether HIMMIH verified them, and the exact domain the link
 * goes to before leaving — and can ask why they saw it, hide it, or report it. A real URL is also
 * shareable and survives a back gesture.
 *
 * HIMMIH Ads units (delivery v2) are resolved from the shared inventory. `?p=` carries the
 * placement the reader came from; only then does leaving for the advertiser's site count as the
 * LINK_CLICK a CPC campaign pays for — a link opened from anywhere else (shared, typed) is never
 * billed. Ads from the legacy system keep their old page until that system is retired.
 */

const REASON_KINDS = new Set(['viewerCountry', 'destination', 'language', 'context', 'search', 'broad']);

/** A public ad clip has no token to renew: a failed load simply retries the same URL. */
const noRetryToken = () => {};

/** The reasons the card passed in router state — checked, since history state is the reader's. */
function reasonsFromState(state: unknown): AdMatchReason[] {
  const raw = (state as { adReasons?: unknown } | null)?.adReasons;
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is AdMatchReason => {
    if (typeof item !== 'object' || item === null) return false;
    const reason = item as Record<string, unknown>;
    if (!REASON_KINDS.has(reason.kind as string)) return false;
    if (reason.kind === 'viewerCountry' || reason.kind === 'destination') return typeof reason.country === 'string' && /^[A-Z]{2}$/.test(reason.country);
    if (reason.kind === 'language') return typeof reason.language === 'string' && /^[a-z]{2,3}$/.test(reason.language);
    if (reason.kind === 'context') return typeof reason.context === 'string' && /^[A-Z_]{2,40}$/.test(reason.context);
    if (reason.kind === 'search') {
      return (reason.context === undefined || (typeof reason.context === 'string' && /^[A-Z_]{2,40}$/.test(reason.context)))
        && (reason.country === undefined || (typeof reason.country === 'string' && /^[A-Z]{2}$/.test(reason.country)));
    }
    return true;
  }).slice(0, 6);
}

/** The placement the reader came from, only if it is one this ad is actually served on. */
function placementFromParam(value: string | null, unit: AdUnit): AdPlacement | null {
  const code = (value ?? '').toUpperCase();
  return (AD_PLACEMENTS as readonly string[]).includes(code) && unit.placements.includes(code as AdPlacement)
    ? (code as AdPlacement)
    : null;
}

function HimmihAdDetail({ unit, preview }: { unit: AdUnit; preview: boolean }) {
  const { t } = useLanguage();
  const { session } = useAuth();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [menuOpen, setMenuOpen] = useState(false);
  // A video ad plays only when tapped, so it starts with sound; the reader can mute it.
  const [muted, setMuted] = useState(false);
  const viewerId = session?.user?.id ?? null;
  const placement = placementFromParam(searchParams.get('p'), unit);
  const choice: AdSlotChoice = {
    unit,
    placement: placement ?? 'FEED',
    reasons: placement ? reasonsFromState(location.state) : [],
    slotKey: `detail#${unit.id}`,
    preview,
  };
  const leave = () => {
    // Only a visit that started from a placement is a link click; the server additionally
    // requires that this reader was shown the ad there, and counts one a day.
    if (!placement || !viewerId) return;
    adEvents.track({
      viewerId,
      unitId: unit.id,
      type: 'LINK_CLICK',
      placement,
      preview,
      signals: matchSignals(choice.reasons),
    });
    adEvents.flushNow();
  };

  return (
    <div className="mx-auto w-full max-w-[560px]">
      <div className="ui-card ui-card--flush overflow-hidden">
        <div className="flex items-center gap-3 px-[14px] py-3">
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center text-sm font-bold text-foreground"
            style={AD_MARK_STYLE}
          >
            {advertiserInitial(unit.advertiser.name)}
          </span>
          {/* Spans, not paragraphs: the base 12px paragraph margin would loosen the two lines. */}
          <div className="min-w-0 flex-1">
            <span className="ui-row-title flex min-w-0 items-center gap-1.5">
              <span className="truncate">{unit.advertiser.name}</span>
              {unit.advertiser.verified && (
                <BadgeCheck size={16} className="shrink-0 text-accent" aria-label={t('adsVerifiedAdvertiser')} />
              )}
            </span>
            <span className="ui-row-desc block">
              {t('sponsored')}
              {preview && ` · ${t('adsPreviewBadge')}`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            className="ui-control shrink-0"
            aria-label={t('adsMenuTitle')}
            title={t('adsMenuTitle')}
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
          >
            <MoreHorizontal size={18} />
          </button>
        </div>

        {unit.video ? (
          // The whole frame, at its own shape, never taller than most of the screen. It plays when
          // the reader taps it, like every video outside Shorts; its end is VIDEO_COMPLETE for the
          // placement the reader came from (a visit with no placement reports nothing).
          <div
            className="relative mx-auto bg-black"
            style={{
              aspectRatio: `${unit.video.width ?? 9} / ${unit.video.height ?? 16}`,
              width: `min(100%, calc(70vh * ${(unit.video.width ?? 9) / (unit.video.height ?? 16)}))`,
            }}
          >
            <StoryVideo
              storyId={`ad-${unit.id}`}
              publicSrc={unit.video.url}
              posterUrl={unit.video.poster}
              token={undefined}
              active
              muted={muted}
              onError={noRetryToken}
              alt={unit.headline}
              playLabel={t('playStoryVideo')}
              onEnded={() => { if (placement) trackAdVideoComplete(choice, viewerId); }}
              failedLabel={t('adsVideoFailed')}
              retryLabel={t('retry')}
            />
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              aria-label={muted ? t('unmute') : t('mute')}
              aria-pressed={!muted}
              className="absolute bottom-3 right-3 z-20 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white transition-colors hover:bg-black/75"
            >
              {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
          </div>
        ) : unit.image && (
          <div>
            <img
              src={unit.image.url}
              alt={unit.headline}
              width={unit.image.width ?? undefined}
              height={unit.image.height ?? undefined}
              className="max-h-[70vh] w-full object-contain"
              decoding="async"
              draggable={false}
            />
          </div>
        )}

        <div className="space-y-2 px-[14px] py-[14px]">
          <h2 className="ui-row-title">{unit.headline}</h2>
          {unit.body && <p className="ui-row-desc whitespace-pre-wrap">{unit.body}</p>}
        </div>

        <div className="border-t border-border px-[14px] py-[14px]">
          {/* Where the reader is about to go, before they go there. */}
          <p className="ui-row-desc mb-3 break-words">
            {t('adsLeavesTo').replace('{host}', unit.destinationHost)}
          </p>
          {/* The URL guard runs again here, at the render boundary; the inventory parser already
              refused anything that is not https (safeHttpsHref in src/lib/ads/inventory.ts). */}
          {safeExternalHref(unit.destinationUrl) ? (
            <a
              href={safeExternalHref(unit.destinationUrl)}
              target="_blank"
              // A paid placement never passes rank on (`nofollow sponsored`), and the advertiser's
              // page gets neither this window nor where the reader came from.
              rel="noopener noreferrer nofollow sponsored"
              onClick={leave}
              className="ui-pill ui-pill--primary ui-pill--keep-label w-full !font-bold !text-black"
            >
              {adCtaLabel(t, unit.cta)}
              <ExternalLink size={14} />
            </a>
          ) : null}
        </div>
      </div>

      <AdMenu choice={choice} viewerId={viewerId} open={menuOpen} onClose={() => setMenuOpen(false)} />
    </div>
  );
}

/** One entry in the legacy related rail. Compact by design — it competes with the ad being read. */
function RelatedAdCard({ ad }: { ad: ShortAd }) {
  const host = adAdvertiserHost(ad);
  const meta = ad.content?.trim() || host || null;

  return (
    <Link
      to={`/publicidade/${ad.id}`}
      className="flex items-center gap-3 rounded-sm border border-border bg-surface p-3 transition-all hover:border-accent/30"
    >
      <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-sm border border-border bg-surface-2">
        {ad.type === 'image' && ad.image_url ? (
          <img
            src={ad.image_url}
            alt=""
            aria-hidden="true"
            className="h-full w-full object-cover"
            referrerPolicy="no-referrer"
          />
        ) : (
          <Megaphone size={18} className="text-accent" />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 block text-sm font-semibold text-foreground">
          {ad.title?.trim() || 'Publicidade'}
        </span>
        {meta && (
          <span className="mt-1 line-clamp-1 block text-xs font-bold text-muted-foreground">
            {meta}
          </span>
        )}
      </span>
    </Link>
  );
}

/** Ads from the legacy `advertisements` system (the Shorts overlay), until it is retired. */
function LegacyAdDetail({ id }: { id: string | undefined }) {
  const { t } = useLanguage();
  const { addToast } = useToast();

  const { data: ad, isLoading, isError } = useQuery({
    queryKey: ['advertisement', id],
    queryFn: () => fetchShortAdById(id as string),
    enabled: !!id,
    staleTime: QUERY_TIMING.standardStaleTime,
  });

  // Ranked against the ad on screen — same advertiser first, then group, geography,
  // placement and shared wording. See adsRelevance.ts.
  const related = useRelatedAds(ad);

  const copyCode = async () => {
    if (!ad?.code_ref) return;
    try {
      await navigator.clipboard.writeText(ad.code_ref);
      addToast(t('urlCopied'), 'success');
    } catch {
      // Clipboard access denied (an insecure context, or the viewer refused). The code is
      // on screen and selectable either way, so this is not worth an error toast.
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="space-y-6 lg:col-span-8">
        {isLoading ? (
          <>
            <Skeleton className="h-56 w-full" />
            <div className="space-y-3 rounded-sm border border-border bg-surface p-8">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-10 w-full" />
            </div>
          </>
        ) : !ad || isError ? (
          <div className="rounded-sm border border-dashed border-border bg-surface/30 py-20 text-center">
            <Megaphone size={28} className="mx-auto mb-4 text-muted-foreground" />
            <p className="text-sm font-semibold text-muted-foreground">{t('adNotAvailable')}</p>
          </div>
        ) : (
          <>
            {ad.type === 'image' && ad.image_url && (
              <div className="overflow-hidden rounded-sm border border-border bg-surface-2">
                <img
                  src={ad.image_url}
                  alt={ad.title || t('sponsored')}
                  className="max-h-[70vh] w-full object-contain"
                  referrerPolicy="no-referrer"
                />
              </div>
            )}

            <div className="rounded-sm border border-border bg-surface p-8">
              <span className="mb-4 flex w-fit items-center gap-1.5 rounded-sm border border-accent/20 bg-accent/10 px-2 py-0.5">
                <Megaphone size={10} className="text-accent" />
                <span className="text-sm font-semibold text-foreground">{t('sponsored')}</span>
              </span>

              <h2 className="text-base font-semibold text-foreground">
                {ad.title || t('sponsored')}
              </h2>

              {ad.content && (
                <p className="mt-2 whitespace-pre-wrap text-sm font-semibold leading-relaxed text-muted-foreground">
                  {ad.content}
                </p>
              )}

              {ad.code_ref && (
                <button
                  type="button"
                  onClick={copyCode}
                  className="mt-6 flex w-full items-center justify-between gap-3 rounded-sm border border-border bg-surface-2 p-4 text-left transition-colors hover:border-accent/30"
                >
                  <span>
                    <span className="block text-xs font-bold text-muted-foreground">
                      {t('promoCode')}
                    </span>
                    <span className="mt-1 block text-sm font-semibold text-foreground">
                      {ad.code_ref}
                    </span>
                  </span>
                  <Copy size={16} className="shrink-0 text-accent" />
                </button>
              )}

              {/* Ad copy is third-party text an admin pasted in: the destination goes
                  through the platform's URL guard rather than straight into an href. */}
              {safeExternalHref(ad.link_url) && (
                <a
                  href={safeExternalHref(ad.link_url)}
                  target="_blank"
                  // `noopener`/`noreferrer` because the destination is third-party ad
                  // copy, and `nofollow` so a paid placement never passes rank on.
                  rel="noopener noreferrer nofollow"
                  className="mt-6 flex w-full items-center justify-center gap-2 rounded-sm border border-cta bg-cta px-4 py-3 text-xs font-semibold text-cta-foreground transition-all hover:opacity-90 active:scale-95"
                >
                  {ad.cta_label?.trim() || t('visitAdvertiser')}
                  <ExternalLink size={14} />
                </a>
              )}
            </div>
          </>
        )}
      </div>

      {/* Related rail. Shown below the ad on mobile rather than hidden: on this page
          the related offers ARE the content, unlike the home feed's sidebar. */}
      {related.length > 0 && (
        <aside className="lg:col-span-4">
          <div className="lg:sticky lg:top-6">
            <h2 className="mb-4 text-sm font-semibold text-foreground">{t('relatedAds')}</h2>
            <div className="space-y-3">
              {related.map((item) => (
                <RelatedAdCard key={item.id} ad={item} />
              ))}
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}

export function AdDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { session } = useAuth();
  const { inventory, loading } = useAdInventory(!!session);
  const unit = id ? inventory?.units.find((candidate) => candidate.id === id) ?? null : null;

  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-7xl px-4 pb-20">
        <PageHeader
          icon={<Megaphone className="shrink-0 text-accent" size={28} />}
          title={t('sponsored')}
          onBack={() => navigate(-1)}
          showOnMobile
        />
        <p className="text-sm font-semibold text-muted-foreground mb-6">{t('adDetailSubtitle')}</p>

        {loading ? (
          <div className="mx-auto w-full max-w-[560px] space-y-3">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-72 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : unit && inventory ? (
          // In the staff preview every event is a non-billable preview, live ad or not.
          <HimmihAdDetail unit={unit} preview={inventory.preview} />
        ) : (
          <LegacyAdDetail id={id} />
        )}
      </div>
    </div>
  );
}

export default AdDetailPage;
