import { supabase } from './supabase';
import { safeExternalHref } from './safeUrl';

/** The HIMMIH Ads host next to the social app (immitrip.com → ads.immitrip.com). */
export function adsOriginFromSocial(): string {
  const { protocol, host } = window.location;
  if (host.startsWith('business.')) return `${protocol}//ads.${host.slice('business.'.length)}`;
  if (host.startsWith('ads.')) return `${protocol}//${host}`;
  const base = host.replace(/^www\./, '');
  return `${protocol}//ads.${base}`;
}

/** Opens Ads Manager to promote a social post on an advertiser account the author may write campaigns on. */
export function adsPromotePostUrl(accountId: string, postId: string): string {
  const base = adsOriginFromSocial();
  return `${base}/campaigns/new?account=${encodeURIComponent(accountId)}&post=${encodeURIComponent(postId)}`;
}

export type PromotePostAccount = { id: string; name: string };

/** Advertiser accounts the signed-in author may use to boost this post (database-enforced). */
export async function fetchPromotePostTargets(postId: string): Promise<PromotePostAccount[]> {
  const { data, error } = await supabase.rpc('ads_promote_post_targets', { p_post_id: postId });
  if (error) throw error;
  if (!Array.isArray(data)) return [];
  return data.flatMap((row) => {
    if (typeof row !== 'object' || row === null) return [];
    const id = typeof (row as { id?: unknown }).id === 'string' ? (row as { id: string }).id : null;
    const name = typeof (row as { name?: unknown }).name === 'string' ? (row as { name: string }).name : '';
    return id ? [{ id, name: name || id }] : [];
  });
}

export function openPromotePost(accountId: string, postId: string): void {
  const href = safeExternalHref(adsPromotePostUrl(accountId, postId));
  if (href) window.open(href, '_blank', 'noopener,noreferrer');
}
