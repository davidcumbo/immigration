/** Visual style a member may edit for their Pins-map avatar. */
export const PIN_AVATAR_COLORS = [
  '#1d9bf0',
  '#ffffff',
  '#818384',
  '#d7dadc',
  '#34353A',
  '#0A0A0B',
] as const;

export const PIN_AVATAR_ICONS = ['user', 'plane', 'bag', 'home', 'star', 'heart'] as const;

export type PinAvatarColor = (typeof PIN_AVATAR_COLORS)[number];
export type PinAvatarIcon = (typeof PIN_AVATAR_ICONS)[number];

export interface PinMapAvatar {
  user_id: string;
  latitude: number;
  longitude: number;
  color: string;
  icon: PinAvatarIcon;
  placed: boolean;
  updated_at: string;
  author_name: string | null;
  author_username: string | null;
  author_avatar_url: string | null;
  /** Latest public speech (pin comment or pin message) for the bubble. */
  bubble_text: string | null;
  bubble_pin_id: string | null;
}

export interface GeoPinComment {
  id: string;
  pin_id: string;
  user_id: string;
  body: string;
  created_at: string;
  author_name: string | null;
  author_username: string | null;
  author_avatar_url: string | null;
}

export interface MapBounds {
  west: number;
  south: number;
  east: number;
  north: number;
}
