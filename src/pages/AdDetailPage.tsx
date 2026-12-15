import React, { useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { BadgeCheck, ExternalLink, Megaphone, MessageCircle, MoreHorizontal, Volume2, VolumeX } from 'lucide-react';
import { safeExternalHref } from '../lib/safeUrl';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { adEvents } from '../lib/adEvents';
import { useAdInventory } from '../lib/ads/inventory';
import { matchSignals } from '../lib/ads/targeting';
import { trackAdVideoComplete } from '../lib/ads/exposure';
import { AD_PLACEMENTS, type AdMatchReason, type AdPlacement, type AdSlotChoice, type AdUnit } from '../lib/ads/types';
import { AdMenu } from '../components/ads/AdMenu';
import { AdShareButton } from '../components/ads/AdShareButton';
import { AD_MARK_STYLE, adCtaLabel, advertiserInitial } from '../components/ads/adCopy';
import { StoryVideo } from '../components/StoryVideo';
import { PageHeader } from '../components/ui/PageHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { mediaSrc } from '../lib/platform';
import { openMessages } from '../lib/desktopMessages';
import { LeadAdForm } from '../components/ads/LeadAdForm';
import { mintClickId, withHimmihClickParam } from '../lib/ads/clickId';
import { unitFromAdDetailState } from '../lib/ads/adDetailNav';
import { shouldShowInitialSkeleton } from '../lib/initialLoading';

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
 * billed. An id the inventory does not hold reads as no longer available.
 */

const REASON_KINDS = new Set(['viewerCountry', 'destination', 'language', 'context', 'search', 'broad', 'engagedPage']);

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
    if (reason.kind === 'engagedPage') return typeof reason.pageId === 'string' && /^[0-9a-f-]{36}$/i.test(reason.pageId);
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
  const navigate = useNavigate();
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
  const messageUserId = unit.cta === 'SEND_MESSAGE' ? unit.advertiser.messageUserId : null;
  const websiteHref = safeExternalHref(unit.destinationUrl);
  const trackLeave = (clickId?: string) => {
    // Only a visit that started from a placement is a link click; the server additionally
    // requires that this reader was shown the ad there, and counts one a day.
    if (!placement || !viewerId) return;
    const signals: Record<string, unknown> = matchSignals(choice.reasons);
    if (clickId) signals.click_id = clickId;
    adEvents.track({
      viewerId,
      unitId: unit.id,
      type: 'LINK_CLICK',
      placement,
      preview,
      signals,
    });
    adEvents.flushNow();
  };
  const trackConversion = (kind: string) => {
    if (!placement || !viewerId) return;
    adEvents.track({
      viewerId,
      unitId: unit.id,
      type: 'CONVERSION',
      placement,
      preview,
      signals: { kind, ...matchSignals(choice.reasons) },
    });
    adEvents.flushNow();
  };
  const openPageInbox = () => {
    if (!messageUserId) return;
    trackConversion('message');
    openMessages(navigate, `/messages?type=user&id=${messageUserId}`);
  };
  const onWebsiteClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!websiteHref) return;
    const clickId = mintClickId();
    trackLeave(clickId);
    event.currentTarget.href = withHimmihClickParam(websiteHref, clickId);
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
          <AdShareButton
            unitId={unit.id}
            title={unit.headline}
            placement={placement}
            className="ui-control shrink-0 text-foreground hover:bg-surface-2"
            iconSize={18}
          />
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
              src={mediaSrc(unit.image.url)}
              alt={unit.headline}
              width={unit.image.width ?? undefined}
              height={unit.image.height ?? undefined}
              className="h-auto max-h-[70vh] w-full object-contain"
              decoding="async"
              draggable={false}
            />
          </div>
        )}

        <div className="space-y-2 px-[14px] py-[14px]">
          <h2 className="ui-row-title">{unit.headline}</h2>
          {unit.body && <p className="ui-row-desc whitespace-pre-wrap">{unit.body}</p>}
        </div>

        <div className="border-t border-border px-[14px] py-[14px] space-y-3">
          {/* LEADS → native HIMMIH form (same ui-input / ui-pill language as the rest of social). */}
          {unit.objective === 'LEADS' && placement ? (
            <LeadAdForm unitId={unit.id} placement={placement} />
          ) : null}
          {/* SEND_MESSAGE → linked HIMMIH page inbox. Website destination stays available on every ad. */}
          {messageUserId ? (
            <button
              type="button"
              onClick={openPageInbox}
              className="ui-pill ui-pill--primary ui-pill--keep-label w-full"
            >
              <MessageCircle size={14} />
              {adCtaLabel(t, unit.cta)}
            </button>
          ) : null}
          {websiteHref ? (
            <>
              <p className="ui-row-desc break-words">
                {t('adsLeavesTo').replace('{host}', unit.destinationHost)}
              </p>
              <a
                href={safeExternalHref(unit.destinationUrl)}
                target="_blank"
                rel="noopener noreferrer nofollow sponsored"
                onClick={onWebsiteClick}
                className={(messageUserId || unit.objective === 'LEADS')
                  ? 'ui-pill ui-pill--keep-label w-full'
                  : 'ui-pill ui-pill--primary ui-pill--keep-label w-full'}
              >
                {(messageUserId || unit.objective === 'LEADS') ? t('adsVisitWebsite') : adCtaLabel(t, unit.cta)}
                <ExternalLink size={14} />
              </a>
            </>
          ) : null}
        </div>
      </div>

      <AdMenu choice={choice} viewerId={viewerId} open={menuOpen} onClose={() => setMenuOpen(false)} />
    </div>
  );
}

/** An id the inventory does not hold: ended, never live, or not served to this reader. */
function AdNotAvailable() {
  const { t } = useLanguage();
  return (
    <div className="mx-auto w-full max-w-[560px] rounded-sm border border-dashed border-border bg-surface/30 py-20 text-center">
      <Megaphone size={28} className="mx-auto mb-4 text-muted-foreground" />
      <p className="text-sm font-semibold text-muted-foreground">{t('adNotAvailable')}</p>
    </div>
  );
}

export function AdDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useLanguage();
  const { session } = useAuth();
  const location = useLocation();
  const { inventory, loading } = useAdInventory(!!session);
  // From the card/slide that opened this page — draw immediately, no wait skeleton.
  const seeded = unitFromAdDetailState(location.state, id);
  const fromInventory = id ? inventory?.units.find((candidate) => candidate.id === id) ?? null : null;
  const unit = fromInventory ?? seeded;
  const preview = inventory?.preview ?? false;

  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-7xl px-4 pb-20">
        <PageHeader
          icon={<Megaphone className="shrink-0 text-accent" size={28} />}
          title={t('sponsored')}
          backTo="/"
          showOnMobile
        />
        <p className="ui-page-lead mb-4 text-sm font-semibold text-muted-foreground">{t('adDetailSubtitle')}</p>

        {shouldShowInitialSkeleton(unit, loading) ? (
          <div className="mx-auto w-full max-w-[560px] space-y-3">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-72 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : unit ? (
          // In the staff preview every event is a non-billable preview, live ad or not.
          <HimmihAdDetail unit={unit} preview={preview} />
        ) : (
          <AdNotAvailable />
        )}
      </div>
    </div>
  );
}

export default AdDetailPage;
