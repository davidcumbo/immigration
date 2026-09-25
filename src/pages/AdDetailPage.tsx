import React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Copy, ExternalLink, Megaphone } from 'lucide-react';
import { QUERY_TIMING } from '../lib/queryPolicy';
import { fetchShortAdById, useRelatedAds } from '../lib/shortsAds';
import type { ShortAd } from '../lib/shortsAds';
import { adAdvertiserHost } from '../lib/adsRelevance';
import { safeExternalHref } from '../lib/safeUrl';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { PageHeader } from '../components/ui/PageHeader';
import { Skeleton } from '../components/ui/Skeleton';

/**
 * The page a sponsored card opens.
 *
 * Reached from the Shorts overlay, and deliberately a route rather than a sheet: the
 * viewer asked to leave the video to read the offer, and a real URL is shareable and
 * survives a back gesture.
 */

/** One entry in the related rail. Compact by design — it competes with the ad being read. */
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

export function AdDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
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
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-7xl px-4 pb-20">
        <PageHeader
          icon={<Megaphone className="shrink-0 text-accent" size={28} />}
          title={t('sponsored')}
          onBack={() => navigate(-1)}
          showOnMobile
        />
        <p className="text-sm font-semibold text-muted-foreground mb-6">{t('adDetailSubtitle')}</p>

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
      </div>
    </div>
  );
}

export default AdDetailPage;
