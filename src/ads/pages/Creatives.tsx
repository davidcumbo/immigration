import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ImagePlus, Plus } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { mediaUrl, rpc, uploadCreativeImage } from '../api';
import { CTA_LABELS } from '../format';
import { adsDestinationHost } from '../../lib/adsDestination';
import { AdPreview, Card, EmptyState, ErrorNote, Field, Notice, PageHeader, Spinner } from '../ui';
import type { AccountSummary } from './Overview';

export interface CreativeRow {
  id: string; name: string; format: string; headline: string; primary_text: string | null; cta: string;
  destination_url: string; destination_host: string; review_status: 'PENDING' | 'APPROVED' | 'REJECTED'; review_note: string | null;
  policy_review: string[] | null; media_asset_id: string | null; media_key: string | null; width: number | null; height: number | null;
}

const REVIEW_LABELS: Record<string, string> = { PENDING: 'Not yet reviewed', APPROVED: 'Approved', REJECTED: 'Not approved' };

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
    if (!host) {
      setError('Use a public https:// address for the destination.');
      return;
    }
    if (!asset) {
      setError('Upload an image for this ad.');
      return;
    }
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
      setError(err instanceof Error ? err.message : 'Could not save the ad.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="grid gap-6 lg:grid-cols-2" onSubmit={submit}>
      <div className="space-y-4">
        <Field label="Image" hint="JPEG, PNG or WebP · up to 5 MB · 1.91:1, 1:1, 4:5 or 9:16. Location and camera data are removed.">
          <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" id="creative-file"
            onChange={(e) => onFile(e.target.files?.[0])} />
          <label htmlFor="creative-file" className="ads-btn cursor-pointer">
            <ImagePlus className="h-4 w-4" aria-hidden="true" />{uploading ? 'Uploading…' : asset ? 'Replace image' : 'Upload image'}
          </label>
        </Field>
        <Field label="Headline" htmlFor="cr-headline" hint={`${headline.length}/60`}>
          <input id="cr-headline" className="ads-input" value={headline} maxLength={60} required onChange={(e) => setHeadline(e.target.value)} />
        </Field>
        <Field label="Primary text (optional)" htmlFor="cr-text" hint={`${primaryText.length}/300 · Plain text only.`}>
          <textarea id="cr-text" className="ads-textarea" rows={3} value={primaryText} maxLength={300} onChange={(e) => setPrimaryText(e.target.value)} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Call to action" htmlFor="cr-cta">
            <select id="cr-cta" className="ads-select" value={cta} onChange={(e) => setCta(e.target.value)}>
              {Object.entries(CTA_LABELS).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
          </Field>
          <Field label="Internal name" htmlFor="cr-name">
            <input id="cr-name" className="ads-input" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Optional" />
          </Field>
        </div>
        <Field label="Destination URL" htmlFor="cr-url" hint={host ? `Opens ${host}` : 'Must be a public https:// address.'}>
          <input id="cr-url" className="ads-input" type="url" inputMode="url" value={destination} maxLength={2048} required onChange={(e) => setDestination(e.target.value)} />
        </Field>
        <p className="text-xs text-[#818384]">
          Ads must not promise guaranteed visas, jobs or approvals, impersonate authorities or offer documents. Claims like these are held for senior review or refused.
        </p>
        {flags.length > 0 && <Notice tone="info">Saved. This ad will need a senior review because of: {flags.join(', ').replace(/_/g, ' ').toLowerCase()}.</Notice>}
        <ErrorNote message={error} />
        <div className="flex gap-2">
          <button type="submit" className="ads-btn-primary" disabled={busy || uploading}>{initial ? 'Save changes' : 'Save ad'}</button>
          {onCancel && <button type="button" className="ads-btn" onClick={onCancel}>Cancel</button>}
        </div>
      </div>
      <div>
        <p className="ads-label">Preview</p>
        <AdPreview advertiser={advertiser} creative={{ headline, primary_text: primaryText, cta, destination_host: host, media_key: asset?.media_key }} />
      </div>
    </form>
  );
}

export function Creatives() {
  const { account } = useAds();
  const summary = useRpc<AccountSummary>('ads_account_summary', account ? { p_account_id: account.id } : null);
  const list = useRpc<CreativeRow[]>('ads_list_creatives', account ? { p_account_id: account.id } : null);
  const [editing, setEditing] = useState<CreativeRow | 'new' | null>(null);
  useEffect(() => { setEditing(null); }, [account?.id]);
  if (!account) return null;
  const canWrite = Boolean(summary.data?.permissions['creatives.write']);

  return (
    <>
      <PageHeader title="Ads & creatives" description="Reusable ads built from HIMMIH templates. Advertisers never upload HTML, scripts or tracking tags."
        actions={canWrite && !editing ? <button type="button" className="ads-btn-primary" onClick={() => setEditing('new')}><Plus className="h-4 w-4" aria-hidden="true" />New ad</button> : undefined} />
      {editing && (
        <Card title={editing === 'new' ? 'New ad' : `Edit ${editing.name}`} className="mb-6">
          <CreativeForm accountId={account.id} advertiser={account.name} initial={editing === 'new' ? null : editing}
            onSaved={() => { setEditing(null); list.reload(); }} onCancel={() => setEditing(null)} />
        </Card>
      )}
      <ErrorNote message={list.error} onRetry={list.reload} />
      {list.loading && !list.data ? <Spinner /> : !list.data?.length ? (
        <Card><EmptyState title="No ads yet" body="Create an ad with an image, a headline and a destination." /></Card>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.data.map((cr) => (
            <li key={cr.id} className="ads-card flex flex-col gap-3 p-4">
              <AdPreview creative={cr} advertiser={account.name} />
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="truncate text-[#d7dadc]">{cr.name}</span>
                <span className="shrink-0 text-xs font-bold text-[#818384]">{REVIEW_LABELS[cr.review_status]}</span>
              </div>
              {cr.review_note && <p className="text-xs text-[#d7dadc]">Reviewer: {cr.review_note}</p>}
              {canWrite && mediaUrl(cr.media_key) && <button type="button" className="ads-btn self-start" onClick={() => setEditing(cr)}>Edit</button>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
