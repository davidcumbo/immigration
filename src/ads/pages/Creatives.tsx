import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ImagePlus, LayoutGrid, List, Plus, Search } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb } from '../AdsManagerShell';
import { mediaUrl, rpc, uploadCreativeImage } from '../api';
import { CTA_LABELS, formatDate } from '../format';
import { adsDestinationHost } from '../../lib/adsDestination';
import { AdPreview, Card, Dialog, EmptyState, ErrorNote, Field, Notice, PageHeader, Segmented, Spinner } from '../ui';
import type { AdRow, CreativeRow } from '../types';

export type { CreativeRow };

const REVIEW_LABELS: Record<string, string> = { PENDING: 'Not yet reviewed', APPROVED: 'Approved', REJECTED: 'Not approved' };

export function ratioLabel(width: number | null, height: number | null): string {
  if (!width || !height) return '—';
  const r = width / height;
  const known: Array<[number, string]> = [[1.91, '1.91:1'], [1, '1:1'], [0.8, '4:5'], [0.5625, '9:16'], [1.7778, '16:9']];
  const match = known.find(([value]) => Math.abs(value - r) < 0.03);
  return match ? match[1] : `${width}×${height}`;
}

function ReviewBadge({ status }: { status: string }) {
  const tone = status === 'APPROVED' ? 'border-ads-border-strong text-ads-text' : status === 'REJECTED' ? 'border-ads-text-2 text-ads-text' : 'border-ads-border text-ads-muted';
  return <span className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${tone}`}>{REVIEW_LABELS[status] ?? status}</span>;
}

/** Template-based creative: image + plain text + enumerated CTA + one https destination. */
export function CreativeForm({ accountId, advertiser, initial, onSaved, onCancel }: {
  accountId: string; advertiser: string; initial?: CreativeRow | null; onSaved(id: string): void; onCancel?(): void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [headline, setHeadline] = useState(initial?.headline ?? '');
  const [primaryText, setPrimaryText] = useState(initial?.primary_text ?? '');
  const [cta, setCta] = useState(initial?.cta ?? 'LEARN_MORE');
  const [destination, setDestination] = useState(initial?.destination_url ?? 'https://');
  const [asset, setAsset] = useState<{ id: string; media_key: string } | null>(
    initial?.media_asset_id && initial.media_key ? { id: initial.media_asset_id, media_key: initial.media_key } : null,
  );
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flags, setFlags] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const host = adsDestinationHost(destination);

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError('Images must be 5 MB or smaller.');
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const uploaded = await uploadCreativeImage(accountId, file);
      setAsset({ id: uploaded.id, media_key: uploaded.media_key });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!host) { setError('Use a public https:// address for the destination.'); return; }
    if (!asset) { setError('Upload an image for this ad.'); return; }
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
      setError(err instanceof Error ? err.message : 'Could not save the creative.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="grid gap-6 lg:grid-cols-[1fr_20rem]" onSubmit={submit}>
      <div className="space-y-4">
        <Field label="Image" hint="JPEG, PNG or WebP · up to 5 MB · 1.91:1, 1:1, 4:5 or 9:16. Location and camera data are removed on upload.">
          <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" id="creative-file" onChange={(e) => onFile(e.target.files?.[0])} />
          <label htmlFor="creative-file" className="ads-btn cursor-pointer">
            <ImagePlus className="h-4 w-4" aria-hidden="true" />{uploading ? 'Uploading…' : asset ? 'Replace image' : 'Upload image'}
          </label>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Headline" htmlFor="cr-headline" hint={`${headline.length}/60`}>
            <input id="cr-headline" className="ads-input" value={headline} maxLength={60} required onChange={(e) => setHeadline(e.target.value)} />
          </Field>
          <Field label="Creative name" htmlFor="cr-name" hint="Internal; not shown to people.">
            <input id="cr-name" className="ads-input" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="e.g. Lisbon campus 01" />
          </Field>
        </div>
        <Field label="Primary text (optional)" htmlFor="cr-text" hint={`${primaryText.length}/300 · Plain text only.`}>
          <textarea id="cr-text" className="ads-textarea" rows={3} value={primaryText} maxLength={300} onChange={(e) => setPrimaryText(e.target.value)} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
          <Field label="Call to action" htmlFor="cr-cta">
            <select id="cr-cta" className="ads-select" value={cta} onChange={(e) => setCta(e.target.value)}>
              {Object.entries(CTA_LABELS).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
          </Field>
          <Field label="Destination URL" htmlFor="cr-url" hint={host ? `Opens ${host}` : 'Must be a public https:// address.'}>
            <input id="cr-url" className="ads-input" type="url" inputMode="url" value={destination} maxLength={2048} required onChange={(e) => setDestination(e.target.value)} />
          </Field>
        </div>
        <p className="text-xs text-ads-muted">
          Ads may not promise guaranteed visas, jobs or approvals, impersonate authorities or offer documents. Such claims are held for senior review or refused.
        </p>
        {flags.length > 0 && <Notice tone="info">Saved. This creative needs a senior review because of: {flags.join(', ').replace(/_/g, ' ').toLowerCase()}.</Notice>}
        <ErrorNote message={error} />
        <div className="flex gap-2">
          <button type="submit" className="ads-btn-primary" disabled={busy || uploading}>{initial ? 'Save changes' : 'Save creative'}</button>
          {onCancel && <button type="button" className="ads-btn" onClick={onCancel}>Cancel</button>}
        </div>
      </div>
      <div>
        <p className="ads-label">Feed preview</p>
        <AdPreview advertiser={advertiser} creative={{ headline, primary_text: primaryText, cta, destination_host: host, media_key: asset?.media_key }} />
      </div>
    </form>
  );
}

export function Creatives() {
  useCrumb(null);
  const { account, can } = useAds();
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
      <PageHeader title="Creatives" description="Your asset library. Creatives are HIMMIH templates — never HTML, scripts or tracking tags."
        actions={canWrite ? <button type="button" className="ads-btn-primary" onClick={() => setEditing('new')}><Plus className="h-4 w-4" aria-hidden="true" />New creative</button> : undefined} />

      <Card flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-ads-border p-3">
          <label className="relative w-full sm:w-72">
            <span className="sr-only">Search creatives</span>
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-ads-muted" aria-hidden="true" />
            <input className="ads-input pl-8" type="search" placeholder="Search creatives" value={query} maxLength={120} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <span className="ml-auto text-sm text-ads-muted">{rows.length} creative{rows.length === 1 ? '' : 's'}</span>
          <div className="ads-segmented" role="group" aria-label="View">
            <button type="button" aria-pressed={view === 'grid'} onClick={() => setView('grid')} aria-label="Grid view"><LayoutGrid className="h-4 w-4" aria-hidden="true" /></button>
            <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')} aria-label="List view"><List className="h-4 w-4" aria-hidden="true" /></button>
          </div>
        </div>
        <ErrorNote message={list.error} onRetry={list.reload} />
        {list.loading && !list.data ? <Spinner /> : !rows.length ? (
          <EmptyState title={q ? 'No creatives match' : 'No creatives yet'} body="Upload an image, write a headline and choose a destination."
            action={canWrite && !q ? <button type="button" className="ads-btn-primary" onClick={() => setEditing('new')}>New creative</button> : undefined} />
        ) : view === 'grid' ? (
          <ul className="grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {rows.map((cr) => {
              const src = mediaUrl(cr.media_key);
              return (
                <li key={cr.id} className="overflow-hidden rounded-lg border border-ads-border bg-ads-surface">
                  <div className="aspect-[1.91/1] bg-ads-surface-2">{src && <img src={src} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" />}</div>
                  <div className="space-y-1 p-3">
                    <p className="truncate text-sm font-semibold text-ads-text">{cr.name}</p>
                    <p className="text-xs text-ads-muted">Image · {ratioLabel(cr.width, cr.height)} · used in {usage.get(cr.id) ?? 0} ad{(usage.get(cr.id) ?? 0) === 1 ? '' : 's'}</p>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <ReviewBadge status={cr.review_status} />
                      {canWrite && <button type="button" className="text-xs font-semibold text-ads-accent-text hover:underline" onClick={() => setEditing(cr)}>Edit</button>}
                    </div>
                    {cr.review_note && <p className="text-xs text-ads-text-2">Reviewer: {cr.review_note}</p>}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="overflow-x-auto">
            <table className="ads-table">
              <caption className="sr-only">Creatives</caption>
              <thead><tr><th>Creative</th><th>Type</th><th>Review</th><th className="num">Used in</th><th>Destination</th><th>Updated</th>{canWrite && <th><span className="sr-only">Actions</span></th>}</tr></thead>
              <tbody>
                {rows.map((cr) => {
                  const src = mediaUrl(cr.media_key);
                  return (
                    <tr key={cr.id}>
                      <td>
                        <span className="flex items-center gap-3">
                          <span className="h-9 w-16 shrink-0 overflow-hidden rounded bg-ads-surface-2">{src && <img src={src} alt="" className="h-full w-full object-cover" loading="lazy" />}</span>
                          <span className="min-w-0"><span className="block truncate font-semibold text-ads-text">{cr.name}</span><span className="block truncate text-xs text-ads-muted">{cr.headline}</span></span>
                        </span>
                      </td>
                      <td className="whitespace-nowrap">Image · {ratioLabel(cr.width, cr.height)}</td>
                      <td><ReviewBadge status={cr.review_status} /></td>
                      <td className="num">{usage.get(cr.id) ?? 0}</td>
                      <td className="max-w-[12rem] truncate">{cr.destination_host}</td>
                      <td className="whitespace-nowrap">{formatDate(cr.updated_at)}</td>
                      {canWrite && <td className="text-right"><button type="button" className="ads-btn h-8" onClick={() => setEditing(cr)}>Edit</button></td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Dialog open={Boolean(editing)} wide title={editing === 'new' ? 'New creative' : `Edit ${editing ? (editing as CreativeRow).name : ''}`} onClose={close}>
        {editing && (
          <CreativeForm accountId={account.id} advertiser={account.name} initial={editing === 'new' ? null : editing}
            onSaved={() => { close(); list.reload(); }} onCancel={close} />
        )}
      </Dialog>
    </>
  );
}
