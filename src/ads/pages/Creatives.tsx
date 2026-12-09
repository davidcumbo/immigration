import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ImagePlus, LayoutGrid, List, Plus, Search } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb } from '../AdsManagerShell';
import { mediaUrl, rpc, uploadCreativeImage, uploadCreativeVideo, VideoPreparationError, videoUrl } from '../api';
import { CTA_LABELS, formatDate, policyFlagLabel } from '../format';
import { adsDestinationHost } from '../../lib/adsDestination';
import { Card, creativeStillUrl, Dialog, EmptyState, ErrorNote, Field, Notice, PageHeader, Segmented, Spinner, VideoBadge } from '../ui';
import { PlacementPreview } from '../PlacementPreview';
import { useAdsT } from '../i18n';
import type { AdRow, CreativeRow } from '../types';

export type { CreativeRow };


/** "Image", or "Video · 0:15" — the kind of creative, with a video's length. */
export function creativeTypeLabel(creative: { format: string; duration_ms?: number | null }, t: (key: string) => string): string {
  if (creative.format !== 'VIDEO') return t('creatives.imageType');
  const seconds = Math.round((creative.duration_ms ?? 0) / 1000);
  return seconds > 0 ? `${t('creatives.videoType')} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : t('creatives.videoType');
}

export function ratioLabel(width: number | null, height: number | null): string {
  if (!width || !height) return '—';
  const r = width / height;
  const known: Array<[number, string]> = [[1.91, '1.91:1'], [1, '1:1'], [0.8, '4:5'], [0.5625, '9:16'], [1.7778, '16:9']];
  const match = known.find(([value]) => Math.abs(value - r) < 0.03);
  return match ? match[1] : `${width}×${height}`;
}

function ReviewBadge({ status }: { status: string }) {
  const { t } = useAdsT();
  const label = ['PENDING', 'APPROVED', 'REJECTED'].includes(status) ? t(`creatives.review.${status}`) : status;
  const tone = status === 'APPROVED' ? 'border-ads-border-strong text-ads-text' : status === 'REJECTED' ? 'border-ads-text-2 text-ads-text' : 'border-ads-border text-ads-muted';
  return <span className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${tone}`}>{label}</span>;
}

/** Template-based creative: image + plain text + enumerated CTA + one https destination. */
export function CreativeForm({ accountId, advertiser, initial, onSaved, onCancel }: {
  accountId: string; advertiser: string; initial?: CreativeRow | null; onSaved(id: string): void; onCancel?(): void;
}) {
  const { t } = useAdsT();
  const { bootstrap } = useAds();
  // The server's own ceilings (ads_settings), so the video is prepared to what the Worker accepts.
  const videoMaxBytes = Number(bootstrap?.config.settings?.['creative.video_max_bytes'] ?? 31457280);
  const videoMaxSeconds = Number(bootstrap?.config.settings?.['creative.video_max_seconds'] ?? 30);
  const [name, setName] = useState(initial?.name ?? '');
  const [headline, setHeadline] = useState(initial?.headline ?? '');
  const [primaryText, setPrimaryText] = useState(initial?.primary_text ?? '');
  const [cta, setCta] = useState(initial?.cta ?? 'LEARN_MORE');
  const [destination, setDestination] = useState(initial?.destination_url ?? 'https://');
  const [asset, setAsset] = useState<{
    id: string; media_key: string; poster_key?: string | null; duration_ms?: number | null; width?: number | null; height?: number | null;
  } | null>(
    initial?.media_asset_id && initial.media_key
      ? {
          id: initial.media_asset_id, media_key: initial.media_key, poster_key: initial.poster_key ?? null,
          duration_ms: initial.duration_ms ?? null, width: initial.width, height: initial.height,
        }
      : null,
  );
  const [uploading, setUploading] = useState(false);
  /** Percent of the video prepared on this device and sent, while it is. */
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flags, setFlags] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const host = adsDestinationHost(destination);

  async function onFile(file: File | undefined) {
    if (!file) return;
    const isVideo = file.type.startsWith('video/');
    // A camera photo is compressed on this device before it is sent, so only a file no phone
    // produces is refused here; the Worker enforces the real limits on what arrives.
    if (!isVideo && file.size > 40 * 1024 * 1024) {
      setError(t('creatives.fileTooLarge'));
      return;
    }
    setUploading(true);
    setError(null);
    try {
      if (isVideo) {
        setProgress(0);
        const uploaded = await uploadCreativeVideo(accountId, file, {
          maxBytes: videoMaxBytes,
          maxSeconds: videoMaxSeconds,
          onProgress: (fraction) => setProgress(Math.round(fraction * 100)),
        });
        setAsset({
          id: uploaded.id, media_key: uploaded.media_key, poster_key: uploaded.poster.media_key,
          duration_ms: uploaded.duration_ms ?? null, width: uploaded.width, height: uploaded.height,
        });
      } else {
        const uploaded = await uploadCreativeImage(accountId, file);
        setAsset({ id: uploaded.id, media_key: uploaded.media_key, width: uploaded.width, height: uploaded.height });
      }
    } catch (err) {
      setError(err instanceof VideoPreparationError
        ? (err.code === 'tooLong'
          ? t('creatives.videoTooLong', { seconds: videoMaxSeconds })
          : err.code === 'noThumbnail'
            ? t('creatives.videoNoThumbnail')
            : t('creatives.videoNotPrepared'))
        : err instanceof Error ? err.message : t('creatives.uploadFailed'));
    } finally {
      setUploading(false);
      setProgress(null);
      if (fileInput.current) fileInput.current.value = '';
    }
  }
  const assetVideo = videoUrl(asset?.media_key);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!host) { setError(t('creatives.needHttps')); return; }
    if (!asset) { setError(t('creatives.needMedia')); return; }
    setBusy(true);
    setError(null);
    try {
      const saved = await rpc<{ id: string; policy_flags: { review: string[] } }>('ads_save_creative', {
        p_account_id: accountId, p_creative_id: initial?.id ?? null, p_name: name.trim() || headline.trim(), p_media_asset_id: asset.id,
        p_headline: headline.trim(), p_primary_text: primaryText.trim() || null, p_cta: cta, p_destination_url: destination.trim(),
      });
      setFlags(saved.policy_flags?.review ?? []);
      onSaved(saved.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('creatives.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="grid gap-6 lg:grid-cols-[1fr_20rem]" onSubmit={submit}>
      <div className="space-y-4">
        <Field label={t('creatives.media')} hint={t('creatives.mediaHint', { seconds: videoMaxSeconds })}>
          <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,video/mp4,video/quicktime" className="sr-only" id="creative-file" disabled={uploading} onChange={(e) => onFile(e.target.files?.[0])} />
          <label htmlFor="creative-file" className="ads-btn cursor-pointer" aria-disabled={uploading}>
            <ImagePlus className="h-4 w-4" aria-hidden="true" />
            {uploading
              ? (progress !== null ? t('creatives.preparingVideo', { percent: progress }) : t('creatives.uploading'))
              : asset ? t('creatives.replaceMedia') : t('creatives.uploadMedia')}
          </label>
          {assetVideo && !uploading && (
            <video src={assetVideo} poster={mediaUrl(asset?.poster_key) ?? undefined} controls muted playsInline preload="metadata"
              className="mt-3 h-auto w-full max-h-56 rounded-md border border-ads-border bg-black object-contain" />
          )}
        </Field>
        <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('creatives.headline')} htmlFor="cr-headline" hint={`${headline.length}/60`}>
            <input id="cr-headline" className="ads-input" value={headline} maxLength={60} required onChange={(e) => setHeadline(e.target.value)} />
          </Field>
          <Field label={t('creatives.name')} htmlFor="cr-name" hint={t('creatives.nameHint')}>
            <input id="cr-name" className="ads-input" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder={t('creatives.namePlaceholder')} />
          </Field>
        </div>
        <Field label={t('creatives.primaryText')} htmlFor="cr-text" hint={`${primaryText.length}/300 · ${t('creatives.plainTextOnly')}`}>
          <textarea id="cr-text" className="ads-textarea" rows={3} value={primaryText} maxLength={300} onChange={(e) => setPrimaryText(e.target.value)} />
        </Field>
        <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-[12rem_1fr]">
          <Field label={t('creatives.cta')} htmlFor="cr-cta">
            <select id="cr-cta" className="ads-select" value={cta} onChange={(e) => setCta(e.target.value)}>
              {Object.entries(CTA_LABELS).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
          </Field>
          <Field label={t('creatives.destinationUrl')} htmlFor="cr-url" hint={host ? t('creatives.opens', { host }) : t('creatives.mustBeHttps')}>
            <input id="cr-url" className="ads-input" type="url" inputMode="url" value={destination} maxLength={2048} required onChange={(e) => setDestination(e.target.value)} />
          </Field>
        </div>
        <p className="text-xs text-ads-muted">{t('creatives.policyNote')}</p>
        {flags.length > 0 && <Notice tone="info">{t('creatives.seniorReview', { flags: flags.map(policyFlagLabel).join(', ') })}</Notice>}
        <ErrorNote message={error} />
        <div className="flex gap-2">
          <button type="submit" className="ads-btn-primary" disabled={busy || uploading}>{initial ? t('creatives.saveChanges') : t('creatives.save')}</button>
          {onCancel && <button type="button" className="ads-btn" onClick={onCancel}>{t('common.cancel')}</button>}
        </div>
      </div>
      <div>
        <p className="ads-label">{t('preview.byPlacement')}</p>
        <PlacementPreview advertiser={advertiser} creative={{
          headline, primary_text: primaryText, cta, destination_host: host, media_key: asset?.media_key, poster_key: asset?.poster_key,
          format: assetVideo ? 'VIDEO' : 'IMAGE', width: asset?.width, height: asset?.height,
        }} />
      </div>
    </form>
  );
}

export function Creatives() {
  useCrumb(null);
  const { account, can } = useAds();
  const { t, tn } = useAdsT();
  const [params, setParams] = useSearchParams();
  const list = useRpc<CreativeRow[]>('ads_list_creatives', account ? { p_account_id: account.id } : null);
  const ads = useRpc<AdRow[]>('ads_list_ads', account ? { p_account_id: account.id } : null);
  const [editing, setEditing] = useState<CreativeRow | 'new' | null>(params.get('new') ? 'new' : null);
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [query, setQuery] = useState('');
  useEffect(() => { if (params.get('new')) setEditing('new'); }, [params]);
  const usage = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ad of ads.data ?? []) counts.set(ad.creative.id, (counts.get(ad.creative.id) ?? 0) + 1);
    return counts;
  }, [ads.data]);
  if (!account) return null;
  const canWrite = can('creatives.write');
  const q = query.trim().toLowerCase();
  const rows = (list.data ?? []).filter((c) => !q || `${c.name} ${c.headline}`.toLowerCase().includes(q));
  const close = () => { setEditing(null); if (params.get('new')) setParams({}, { replace: true }); };

  return (
    <>
      <PageHeader title={t('nav.creatives')} description={t('creatives.description')}
        actions={canWrite ? <button type="button" className="ads-btn-primary" data-guide="ads-new-creative" onClick={() => setEditing('new')}><Plus className="h-4 w-4" aria-hidden="true" />{t('builder.newCreative')}</button> : undefined} />

      <Card flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-ads-border p-3">
          <label className="relative w-full sm:w-72">
            <span className="sr-only">{t('creatives.search')}</span>
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-ads-muted" aria-hidden="true" />
            <input className="ads-input pl-8" type="search" placeholder={t('creatives.search')} value={query} maxLength={120} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <span className="ml-auto text-sm text-ads-muted">{tn('creatives.count', rows.length)}</span>
          <div className="ads-segmented" role="group" aria-label={t('creatives.view')}>
            <button type="button" aria-pressed={view === 'grid'} onClick={() => setView('grid')} aria-label={t('creatives.gridView')}><LayoutGrid className="h-4 w-4" aria-hidden="true" /></button>
            <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')} aria-label={t('creatives.listView')}><List className="h-4 w-4" aria-hidden="true" /></button>
          </div>
        </div>
        <ErrorNote message={list.error} onRetry={list.reload} />
        {list.loading && !list.data ? <Spinner /> : !rows.length ? (
          <EmptyState title={q ? t('creatives.noMatch') : t('creatives.emptyTitle')} body={t('creatives.emptyBody')}
            action={canWrite && !q ? <button type="button" className="ads-btn-primary" onClick={() => setEditing('new')}>{t('builder.newCreative')}</button> : undefined} />
        ) : view === 'grid' ? (
          <ul className="grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {rows.map((cr) => {
              const src = creativeStillUrl(cr);
              return (
                <li key={cr.id} className="overflow-hidden rounded-lg border border-ads-border bg-ads-surface">
                  <div className="relative aspect-[1.91/1] bg-ads-surface-2">
                    {src && <img src={src} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" />}
                    {cr.format === 'VIDEO' && <VideoBadge className="absolute left-2 top-2" />}
                  </div>
                  <div className="space-y-1 p-3">
                    <p className="truncate text-sm font-semibold text-ads-text">{cr.name}</p>
                    <p className="text-xs text-ads-muted">{creativeTypeLabel(cr, t)} · {ratioLabel(cr.width, cr.height)} · {tn('creatives.usedIn', usage.get(cr.id) ?? 0)}</p>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <ReviewBadge status={cr.review_status} />
                      {canWrite && <button type="button" className="text-xs font-semibold text-ads-accent-text hover:underline" onClick={() => setEditing(cr)}>{t('common.edit')}</button>}
                    </div>
                    {cr.review_note && <p className="text-xs text-ads-text-2">{t('creatives.reviewer', { note: cr.review_note })}</p>}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="overflow-x-auto">
            <table className="ads-table">
              <caption className="sr-only">{t('nav.creatives')}</caption>
              <thead><tr><th>{t('search.creative')}</th><th>{t('col.type')}</th><th>{t('col.review')}</th><th className="num">{t('col.usedIn')}</th><th>{t('col.destination')}</th><th>{t('col.updated')}</th>{canWrite && <th><span className="sr-only">{t('col.actions')}</span></th>}</tr></thead>
              <tbody>
                {rows.map((cr) => {
                  const src = creativeStillUrl(cr);
                  return (
                    <tr key={cr.id}>
                      <td>
                        <span className="flex items-center gap-3">
                          <span className="relative h-9 w-16 shrink-0 overflow-hidden rounded bg-ads-surface-2">
                            {src && <img src={src} alt="" className="h-full w-full object-cover" loading="lazy" />}
                            {cr.format === 'VIDEO' && <VideoBadge small className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" />}
                          </span>
                          <span className="min-w-0"><span className="block truncate font-semibold text-ads-text">{cr.name}</span><span className="block truncate text-xs text-ads-muted">{cr.headline}</span></span>
                        </span>
                      </td>
                      <td className="whitespace-nowrap">{creativeTypeLabel(cr, t)} · {ratioLabel(cr.width, cr.height)}</td>
                      <td><ReviewBadge status={cr.review_status} /></td>
                      <td className="num">{usage.get(cr.id) ?? 0}</td>
                      <td className="max-w-[12rem] truncate">{cr.destination_host}</td>
                      <td className="whitespace-nowrap">{formatDate(cr.updated_at)}</td>
                      {canWrite && <td className="text-right"><button type="button" className="ads-btn h-8" onClick={() => setEditing(cr)}>{t('common.edit')}</button></td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Dialog open={Boolean(editing)} wide title={editing === 'new' ? t('builder.newCreative') : t('creatives.editNamed', { name: editing ? (editing as CreativeRow).name : '' })} onClose={close}>
        {editing && (
          <CreativeForm accountId={account.id} advertiser={account.name} initial={editing === 'new' ? null : editing}
            onSaved={() => { close(); list.reload(); }} onCancel={close} />
        )}
      </Dialog>
    </>
  );
}
