import { supabase } from './supabase';
import { normalizeUserText } from './textSecurity';
import type { MapBounds, PinAvatarIcon, PinMapAvatar } from '../types/pinMapAvatar';
import { PIN_AVATAR_COLORS, PIN_AVATAR_ICONS } from '../types/pinMapAvatar';

async function requireUserId(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user?.id;
  if (!userId) throw new Error('Precisas de iniciar sessão.');
  return userId;
}

export function pinMapAvatarsQueryKey(bounds: MapBounds) {
  // Coarse key so tiny pan jitter does not thrash React Query.
  const round = (n: number) => Math.round(n * 100) / 100;
  return [
    'pin-map-avatars',
    round(bounds.west),
    round(bounds.south),
    round(bounds.east),
    round(bounds.north),
  ] as const;
}

/** Avatars in the visible map rectangle — polled, not realtime. */
export async function getPinMapAvatars(bounds: MapBounds): Promise<PinMapAvatar[]> {
  const { data, error } = await supabase.rpc('get_pin_map_avatars', {
    p_west: bounds.west,
    p_south: bounds.south,
    p_east: bounds.east,
    p_north: bounds.north,
  });
  if (error) throw new Error(error.message);
  return (data as PinMapAvatar[]) ?? [];
}

export async function ensureOwnPinMapAvatar(): Promise<void> {
  const userId = await requireUserId();
  const { error } = await supabase
    .from('pin_map_avatars')
    .upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true });
  if (error) throw new Error(error.message);
}

/** Place or move the member's avatar — drag/tap only, never continuous GPS. */
export async function upsertOwnAvatarPosition(latitude: number, longitude: number): Promise<void> {
  const userId = await requireUserId();
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new Error('Posição inválida.');
  }
  const { error } = await supabase
    .from('pin_map_avatars')
    .upsert({
      user_id: userId,
      latitude,
      longitude,
      placed: true,
    }, { onConflict: 'user_id' });
  if (error) throw new Error(error.message);
}

export async function updateOwnAvatarStyle(input: {
  color: string;
  icon: PinAvatarIcon;
}): Promise<void> {
  const userId = await requireUserId();
  const color = PIN_AVATAR_COLORS.includes(input.color as typeof PIN_AVATAR_COLORS[number])
    ? input.color
    : '#1d9bf0';
  const icon = PIN_AVATAR_ICONS.includes(input.icon) ? input.icon : 'user';
  const { error } = await supabase
    .from('pin_map_avatars')
    .upsert({ user_id: userId, color, icon }, { onConflict: 'user_id' });
  if (error) throw new Error(error.message);
}

export async function getOwnPinMapAvatar(): Promise<PinMapAvatar | null> {
  const userId = await requireUserId();
  const { data, error } = await supabase
    .from('pin_map_avatars')
    .select('user_id,latitude,longitude,color,icon,placed,updated_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return {
    ...data,
    icon: data.icon as PinAvatarIcon,
    author_name: null,
    author_username: null,
    author_avatar_url: null,
    bubble_text: null,
    bubble_pin_id: null,
  };
}

export async function postGeoPinComment(pinId: string, body: string): Promise<void> {
  const userId = await requireUserId();
  const clean = normalizeUserText(body, 280).trim();
  if (!clean) throw new Error('Escreve uma mensagem.');
  const { error } = await supabase.from('geo_pin_comments').insert({
    pin_id: pinId,
    user_id: userId,
    body: clean,
  });
  if (error) throw new Error(error.message);
}

export async function listGeoPinComments(pinId: string): Promise<import('../types/pinMapAvatar').GeoPinComment[]> {
  const { data, error } = await supabase.rpc('list_geo_pin_comments', {
    p_pin_id: pinId,
    p_limit: 40,
  });
  if (error) throw new Error(error.message);
  return (data as import('../types/pinMapAvatar').GeoPinComment[]) ?? [];
}
