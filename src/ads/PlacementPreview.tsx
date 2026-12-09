import { useState } from 'react';
import { MoreHorizontal, MoreVertical, VolumeX, X } from 'lucide-react';
import { CTA_LABELS } from './format';
import { useAdsT } from './i18n';
import { shortFitMediaClass, shortFitMode } from '../lib/shortsConfig';
import { ReflectiveMediaWash } from '../components/media/ReflectiveMediaWash';
import { creativeStillUrl, VideoBadge, type PreviewCreative } from './ui';

/** Every placement a creative can be previewed on, in the Manager's order. */
export const PREVIEW_PLACEMENTS = ['FEED', 'STORIES', 'SHORTS', 'EXPLORE', 'SEARCH', 'PANFILO_SPONSORED', 'NOTIFICATIONS'] as const;
export type PreviewPlacement = (typeof PREVIEW_PLACEMENTS)[number];

/**
 * The placements each format can run on — the `ad_placements.formats` column, which the database
 * enforces when a campaign is submitted and again at delivery: Shorts takes image or video (a still
 * fills the reel like a paused Short), and the compact cards of Search and Panfilo are image only.
 */
const FORMAT_PLACEMENTS: Record<'IMAGE' | 'VIDEO', readonly PreviewPlacement[]> = {
  IMAGE: ['FEED', 'STORIES', 'SHORTS', 'EXPLORE', 'SEARCH', 'PANFILO_SPONSORED', 'NOTIFICATIONS'],
  VIDEO: ['FEED', 'STORIES', 'SHORTS', 'EXPLORE'],
};

export function previewPlacementsFor(format: string | null | undefined): readonly PreviewPlacement[] {
  return FORMAT_PLACEMENTS[format === 'VIDEO' ? 'VIDEO' : 'IMAGE'];
}

const initialOf = (name: string) => (name.trim().charAt(0) || '·').toLocaleUpperCase();

/**
 * What the ad looks like on each HIMMIH placement, drawn to the app's real anatomy — the Feed
 * card's 4:5 frame, the Story's 9:16 screen, the full-screen Short, the Explore tile's 3:4 cell,
 * the compact card of Search and of Panfilo — so the advertiser sees the crop and the words a
 * reader will see, and when each one appears. A video is shown by its poster with the video mark.
 * Mock-ups in the Manager's own styles: the Manager never loads the social app's code
 * (shellIsolation.test.ts).
 */
export function PlacementPreview({ creative, advertiser, placements = PREVIEW_PLACEMENTS }: {
  creative: PreviewCreative;
  advertiser: string;
  placements?: readonly PreviewPlacement[];
}) {
  const { t } = useAdsT();
  // Only where this format can actually run: an image never previews as a Short.
  const runnable = previewPlacementsFor(creative.format);
  const shown = placements.filter((code) => runnable.includes(code));
  const [picked, setPicked] = useState<PreviewPlacement | undefined>(shown[0]);
  // The campaign's placements and this ad do not meet (the database refuses to submit that) — a
  // warning, so red like every warning (AGENTS.md: errors and warnings are always red).
  if (shown.length === 0) return <p role="alert" className="text-sm font-semibold text-ads-danger">{t('preview.noPlacementForFormat')}</p>;
  const active = picked && shown.includes(picked) ? picked : shown[0];
  const video = creative.format === 'VIDEO';
  const view: View = {
    image: creativeStillUrl(creative),
    video,
    fit: shortFitMode(creative.width ?? null, creative.height ?? null),
    advertiser: advertiser || '—',
    headline: creative.headline || t('preview.headlinePlaceholder'),
    body: creative.primary_text?.trim() || '',
    cta: CTA_LABELS[creative.cta] ?? t('cta.LEARN_MORE'),
    host: creative.destination_host ?? '',
    sponsored: t('preview.sponsored'),
  };

  return (
    <div className="space-y-3" aria-label={t('preview.aria')}>
      {shown.length > 1 && (
        // Chips that wrap, not a segmented control: "Parceiros patrocinados Panfilo" and its
        // translations do not fit five-across in a dialog column.
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('preview.byPlacement')}>
          {shown.map((code) => (
            <button key={code} type="button" className="ads-chip" aria-pressed={active === code} onClick={() => setPicked(code)}>
              {t(`placement.${code}`)}
            </button>
          ))}
        </div>
      )}
      <div className="flex justify-center rounded-lg border border-ads-border bg-ads-surface-2 px-3 py-4">
        {active === 'FEED' && <FeedPreview {...view} />}
        {active === 'STORIES' && <StoriesPreview {...view} />}
        {active === 'SHORTS' && <ShortsPreview {...view} />}
        {active === 'EXPLORE' && <ExplorePreview {...view} />}
        {active === 'SEARCH' && <CompactPreview {...view} label={view.sponsored} />}
        {active === 'PANFILO_SPONSORED' && <PanfiloPreview {...view} label={t('preview.sponsoredPartner')} />}
        {active === 'NOTIFICATIONS' && <CompactPreview {...view} label={view.sponsored} />}
      </div>
      <p className="text-xs text-ads-muted">{video && active !== 'SHORTS' ? t(`preview.whereVideo.${active}`) : t(`preview.where.${active}`)}</p>
    </div>
  );
}

interface View {
  image?: string;
  /** The creative is a video: `image` is its poster. */
  video: boolean;
  /** How the Shorts player fits this picture (src/lib/shortsConfig.ts `shortFitMode`). */
  fit: 'cover' | 'contain';
  advertiser: string;
  headline: string;
  body: string;
  cta: string;
  host: string;
  sponsored: string;
}

const Mark = ({ name, size = 'h-6 w-6 fs-11' }: { name: string; size?: string }) => (
  <span aria-hidden="true" className={`flex ${size} shrink-0 items-center justify-center rounded-full border border-ads-border bg-ads-surface-2 font-bold text-ads-text`}>
    {initialOf(name)}
  </span>
);

const CtaPill = ({ label, wide = false }: { label: string; wide?: boolean }) => (
  <span className={`${wide ? 'block w-full text-center' : 'shrink-0'} rounded-full bg-ads-accent px-3.5 py-1.5 text-xs font-extrabold text-black`}>{label}</span>
);

/** Home's sponsored card: identity row above, a 4:5 card, the text, the image cropped to fill, the CTA strip. */
function FeedPreview({ image, video, advertiser, headline, body, cta, host, sponsored }: View) {
  return (
    <div className="w-full max-w-[300px]">
      <div className="mx-auto mb-1 flex w-fit max-w-full items-center gap-2 px-2">
        <Mark name={advertiser} />
        <span className="truncate text-sm font-semibold text-ads-text">{advertiser}</span>
        <span className="shrink-0 text-xs text-ads-muted">• {sponsored}</span>
        <MoreHorizontal className="h-4 w-4 shrink-0 text-ads-muted" aria-hidden="true" />
      </div>
      <div className="flex aspect-[4/5] flex-col overflow-hidden rounded-[14px] border border-ads-border bg-ads-surface">
        {body && <p className="line-clamp-3 whitespace-pre-line px-3 pb-2 pt-3 text-xs text-ads-text-2">{body}</p>}
        <div className="relative min-h-0 flex-1 bg-ads-surface-2">
          {image && <img src={image} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" />}
          {/* The app's play control sits in the middle of the poster (StoryVideo). */}
          {video && <VideoBadge className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" />}
        </div>
        <div className="flex items-center gap-3 border-t border-ads-border px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-sm font-bold text-ads-text">{headline}</p>
            {host && <p className="truncate fs-11 text-ads-muted">{host}</p>}
          </div>
          <CtaPill label={cta} />
        </div>
      </div>
    </div>
  );
}

/** The sponsored Story: full screen on black, the whole image shown, header and CTA over it. */
function StoriesPreview({ image, video, advertiser, headline, body, cta, host, sponsored }: View) {
  return (
    <div className="relative aspect-[9/16] w-full max-w-[220px] overflow-hidden rounded-[18px] bg-black">
      {image && (
        <>
          <img src={image} alt="" aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full scale-[1.35] object-cover blur-2xl brightness-[0.72] saturate-150" loading="lazy" decoding="async" />
          <div className="pointer-events-none absolute inset-0 bg-black/30" aria-hidden="true" />
          <img src={image} alt="" className="absolute inset-0 z-[1] h-full w-full object-contain" loading="lazy" decoding="async" />
        </>
      )}
      {/* The same black scrim the app's story viewer lays over every story, for legible text. */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/50 via-transparent to-black/60" />
      <div className="absolute inset-x-2 top-2 h-0.5 overflow-hidden rounded-full bg-white/30"><div className="h-full w-2/5 bg-white" /></div>
      <div className="absolute inset-x-2.5 top-4 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Mark name={advertiser} size="h-6 w-6 fs-10" />
          <div className="min-w-0 leading-tight">
            <p className="truncate fs-11 font-bold text-white">{advertiser}</p>
            <p className="fs-10 font-semibold text-white/70">{sponsored}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 text-white">
          <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          <X className="h-4 w-4" aria-hidden="true" />
        </div>
      </div>
      {video && <VideoBadge className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" />}
      <div className="absolute inset-x-2.5 bottom-3 flex flex-col gap-1.5">
        <p className="text-xs font-bold leading-tight text-white">{headline}</p>
        {body && <p className="line-clamp-2 fs-10 font-semibold text-white/80">{body}</p>}
        <CtaPill label={cta} wide />
        {host && <p className="truncate text-center fs-10 font-semibold text-white/60">{host}</p>}
      </div>
    </div>
  );
}

/**
 * The sponsored Short (the app's ShortAdSlide): one full screen among the Shorts — video or still —
 * the advertiser avatar on the right rail (same place as an organic Short), name + "Sponsored" and
 * the words at the bottom left, the CTA where a Short has its comment bar. No likes, saves or
 * comments: those belong to people's posts.
 */
function ShortsPreview({ image, fit, advertiser, headline, body, cta, sponsored, video }: View) {
  return (
    <div className="relative aspect-[9/16] w-full max-w-[220px] overflow-hidden rounded-[18px] bg-black">
      {image && (
        <>
          {fit === 'contain' ? <ReflectiveMediaWash src={image} /> : null}
          {/* Only shortFitMediaClass — do not stack inset-0 h-full with width-first h-auto.
              No `cn` from src/lib/utils (Ads shell isolation). */}
          <img src={image} alt="" className={`${shortFitMediaClass(fit)} z-[1]`} loading="lazy" decoding="async" />
        </>
      )}
      {video && <VideoBadge className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" />}
      <div aria-hidden="true" className="absolute bottom-16 right-1.5 flex flex-col items-center gap-2.5 text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.55)]">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-white bg-ads-surface-2 fs-11 font-bold text-ads-text">
          {initialOf(advertiser)}
        </span>
        {video && <VolumeX className="h-5 w-5" />}
        <MoreVertical className="h-5 w-5" />
      </div>
      <div className="absolute inset-x-2.5 bottom-12 flex flex-col gap-1 pr-8 [text-shadow:0_1px_2px_rgba(0,0,0,0.95)]">
        <div className="flex min-w-0 items-center gap-1.5">
          <p className="min-w-0 truncate fs-11 font-bold text-white">{advertiser}</p>
          <span className="shrink-0 rounded-full border border-white/30 px-1.5 py-px fs-9 font-bold text-white/85">{sponsored}</span>
        </div>
        <p className="line-clamp-2 text-xs font-bold leading-tight text-white">{headline}</p>
        {body && <p className="line-clamp-2 fs-10 font-semibold text-white/85">{body}</p>}
      </div>
      <div className="absolute inset-x-2 bottom-2"><CtaPill label={cta} wide /></div>
    </div>
  );
}

/** A 3:4 tile among the Explore grid's Shorts, the image cropped to fill, the chips over it. */
function ExplorePreview({ image, video, advertiser, sponsored }: View) {
  return (
    <div className="grid w-full max-w-[300px] grid-cols-3 gap-[2px]">
      {Array.from({ length: 6 }, (_, cell) => (cell === 4 ? (
        <div key={cell} className="relative aspect-[3/4] overflow-hidden bg-ads-surface">
          {image && <img src={image} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" />}
          <span className="absolute left-1 top-1 max-w-[calc(100%-2rem)] truncate rounded-md bg-black/55 px-1 py-0.5 fs-9 font-bold text-white">{sponsored}</span>
          <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-black/55 text-white"><MoreHorizontal className="h-3 w-3" aria-hidden="true" /></span>
          {video && <VideoBadge className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" />}
          <span className="absolute bottom-1 left-1 max-w-[calc(100%-0.5rem)] truncate rounded-md bg-black/55 px-1 py-0.5 fs-9 font-bold text-white">{advertiser}</span>
        </div>
      ) : (
        <div key={cell} aria-hidden="true" className="aspect-[3/4] bg-ads-surface" />
      )))}
    </div>
  );
}

/** Search's compact card (and Panfilo's): thumbnail, the label chip, the advertiser, the words, the CTA. */
function CompactPreview({ image, advertiser, headline, body, cta, host, label }: View & { label: string }) {
  return (
    <div className="relative w-full max-w-[340px] rounded-[14px] border border-ads-border bg-ads-surface p-3">
      <div className="flex items-start gap-3">
        <div className="h-14 w-14 shrink-0 overflow-hidden rounded-[10px] border border-ads-border bg-ads-surface-2">
          {image && <img src={image} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex min-w-0 items-center gap-1.5 pr-6">
            <span className="shrink-0 rounded-md bg-ads-accent-soft px-1.5 py-0.5 fs-11 font-bold text-ads-accent-text">{label}</span>
            <span className="truncate fs-11 font-bold text-ads-muted">{advertiser}</span>
          </div>
          <p className="line-clamp-2 text-sm font-semibold text-ads-text">{headline}</p>
          {body && <p className="mt-0.5 line-clamp-2 text-xs text-ads-muted">{body}</p>}
          <div className="mt-2 flex min-w-0 items-center gap-2">
            <CtaPill label={cta} />
            {host && <span className="min-w-0 truncate fs-11 font-bold text-ads-muted">{host}</span>}
          </div>
        </div>
      </div>
      <MoreHorizontal className="absolute right-3 top-3 h-4 w-4 text-ads-muted" aria-hidden="true" />
    </div>
  );
}

/** After a completed Panfilo answer: the answer (shown as lines), then the partner card. */
function PanfiloPreview(props: View & { label: string }) {
  return (
    <div className="w-full max-w-[340px] space-y-3">
      <div aria-hidden="true">
        <div className="mb-2 flex items-center gap-2">
          <span className="h-5 w-5 rounded-full border border-ads-border bg-ads-surface" />
          <span className="fs-11 font-bold text-ads-text">Panfilo.ai</span>
        </div>
        <div className="space-y-1.5">
          <div className="h-2 w-full rounded-full bg-ads-border" />
          <div className="h-2 w-11/12 rounded-full bg-ads-border" />
          <div className="h-2 w-3/5 rounded-full bg-ads-border" />
        </div>
      </div>
      <CompactPreview {...props} />
    </div>
  );
}
