import { supabase } from '../../lib/supabase';
import { publicSiteUrl } from '../../lib/publicSite';
import { formatMoney } from '../../lib/money';
import { rpcRefusal } from '../../lib/rpcFallback';
import {
  CONFIRMATION_LABEL_KEYS, VIDEO_MODE_LABEL_KEYS, formatServicePrice, formatSession,
  type ServiceConfirmation, type ServiceVideoMode,
} from '../../lib/serviceCatalog';
import type { QueueDefinition, QueueItem, QueueStatus } from './ModerationQueue';

/**
 * The four moderation queues that share ModerationQueue: what each reads (the columns its card
 * shows, never more), which moderate_* function decides, and how its card reads. Business pages,
 * services, menus and accommodations are born 'pending' (their triggers force it) and stay out of the
 * public views until a decision here.
 */

const LIMIT = 100;
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null);
const when = (value: string, language: string) => new Date(value).toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short' });

/** A refusal the moderator can act on gets its own sentence; anything else is a failure to retry. */
function plainRefusal(error: unknown): { key: string; reload: boolean } {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null;
  if (code === 'P0002') return { key: 'staffErrNotFound', reload: true };
  if (code === '42501') return { key: 'staffErrNotAllowed', reload: false };
  return { key: 'adminModerationError', reload: false };
}

// ── Business pages ──────────────────────────────────────────────────────────────────────────

interface QueueBusiness extends QueueItem {
  ownerId: string | null;
  name: string | null;
  categories: string[];
  bio: string | null;
  address: string | null;
  logoUrl: string | null;
  owner: string | null;
}

export const BUSINESS_QUEUE: QueueDefinition<QueueBusiness> = {
  key: 'business',
  title: ['adminBusinessQueueTitle', 'Páginas de negócio para aprovação'],
  empty: ['adminNoPendingBusinesses', 'Sem páginas de negócio à espera de aprovação.'],
  approved: ['adminBusinessApproved', 'Página de negócio aprovada e proprietário notificado.'],
  rejected: ['adminBusinessRejected', 'Página de negócio rejeitada e proprietário notificado.'],
  async load(status: QueueStatus) {
    const { data, error } = await supabase
      .from('business_profiles')
      .select('id, owner_id, business_name, category, categories, bio, address, logo_url, status, admin_message, created_at, owner:profiles_private!business_profiles_owner_id_fkey(full_name, email)')
      .eq('status', status)
      .order('created_at', { ascending: status === 'pending' })
      .limit(LIMIT);
    if (error) throw error;
    return (data ?? []).map((row) => ({
      id: row.id,
      status: row.status ?? status,
      adminMessage: text(row.admin_message),
      at: row.created_at,
      ownerId: row.owner_id,
      name: text(row.business_name),
      categories: row.categories?.length ? row.categories : row.category ? [row.category] : [],
      bio: text(row.bio),
      address: text(row.address),
      logoUrl: text(row.logo_url),
      owner: row.owner ? [text(row.owner.full_name), text(row.owner.email)].filter(Boolean).join(' · ') || null : null,
    }));
  },
  async decide(item, status, note) {
    const { error } = await supabase.rpc('moderate_business', { p_business_id: item.id, p_status: status, p_note: note });
    return { error };
  },
  refusal: plainRefusal,
  card: (item, { t, language, translateValue }) => ({
    title: item.name || t('anonymous') || 'Anónimo',
    // A specialist's page is their profile (the specialist = profile merge).
    href: item.ownerId ? publicSiteUrl(`/profile/${item.ownerId}`) : null,
    image: item.logoUrl,
    meta: [item.owner, when(item.at, language), item.address].filter((part): part is string => Boolean(part)),
    chips: item.categories.map((category) => translateValue(category)),
    body: item.bio,
  }),
};

// ── Services ────────────────────────────────────────────────────────────────────────────────

interface QueueService extends QueueItem {
  title: string;
  description: string | null;
  price: number;
  currency: string | null;
  minutes: number;
  confirmation: ServiceConfirmation;
  videoMode: ServiceVideoMode;
  updatedAt: string;
  business: string | null;
}

export const SERVICE_QUEUE: QueueDefinition<QueueService> = {
  key: 'services',
  title: ['adminServiceQueueTitle', 'Serviços para aprovação'],
  empty: ['adminNoPendingServices', 'Sem serviços à espera de aprovação.'],
  approved: ['adminServiceApproved', 'Serviço aprovado e proprietário notificado.'],
  rejected: ['adminServiceRejected', 'Serviço rejeitado e proprietário notificado.'],
  async load(status: QueueStatus) {
    const { data, error } = await supabase
      .from('services')
      .select('id, title, description, price, currency, session_minutes, confirmation, video_mode, status, admin_message, created_at, updated_at, business:business_profiles(business_name)')
      .eq('status', status)
      .is('archived_at', null)
      .order('created_at', { ascending: status === 'pending' })
      .limit(LIMIT);
    if (error) throw error;
    return (data ?? []).map((row) => ({
      id: row.id,
      status: row.status ?? status,
      adminMessage: text(row.admin_message),
      at: row.created_at,
      title: row.title,
      description: text(row.description),
      price: row.price,
      currency: row.currency,
      minutes: row.session_minutes,
      confirmation: row.confirmation as ServiceConfirmation,
      videoMode: row.video_mode as ServiceVideoMode,
      updatedAt: row.updated_at,
      business: text(row.business?.business_name),
    }));
  },
  async decide(item, status, note) {
    // The version the moderator reviewed: an edit made since is refused, never approved unseen.
    const { error } = await supabase.rpc('moderate_service', { p_service_id: item.id, p_status: status, p_note: note, p_seen_updated_at: item.updatedAt });
    return { error };
  },
  refusal(error) {
    if (rpcRefusal(error)?.hint === 'service_changed') return { key: 'adminServiceChanged', reload: true };
    const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null;
    if (code === '42501') return { key: 'adminServiceOwnBusiness', reload: false };
    if (code === 'P0002') return { key: 'adminServiceArchived', reload: true };
    return { key: 'adminModerationError', reload: false };
  },
  card: (item, { t, language }) => ({
    title: item.title,
    meta: [item.business, when(item.at, language)].filter((part): part is string => Boolean(part)),
    chips: [
      formatServicePrice(item.price, item.currency, language, t('serviceFree')),
      formatSession(item.minutes, language),
      t(CONFIRMATION_LABEL_KEYS[item.confirmation]),
      ...(item.videoMode !== 'off' ? [`${t('adminServiceFaceToFace')} · ${t(VIDEO_MODE_LABEL_KEYS[item.videoMode])}`] : []),
    ],
    body: item.description,
  }),
};

// ── Interactive menus ───────────────────────────────────────────────────────────────────────

interface QueueMenu extends QueueItem {
  description: string | null;
  checklist: string[];
  business: string | null;
}

export const MENU_QUEUE: QueueDefinition<QueueMenu> = {
  key: 'menus',
  title: ['adminMenuQueueTitle', 'Menus para aprovação'],
  empty: ['adminNoPendingMenus', 'Sem menus à espera de aprovação.'],
  approved: ['adminMenuApproved', 'Menu aprovado e proprietário notificado.'],
  rejected: ['adminMenuRejected', 'Menu rejeitado e proprietário notificado.'],
  async load(status: QueueStatus) {
    const { data, error } = await supabase
      .from('interactive_menus')
      .select('id, description, checklist, status, admin_message, updated_at, business:business_profiles(business_name)')
      .eq('status', status)
      .order('updated_at', { ascending: status === 'pending' })
      .limit(LIMIT);
    if (error) throw error;
    return (data ?? []).map((row) => ({
      id: row.id,
      status: row.status ?? status,
      adminMessage: text(row.admin_message),
      at: row.updated_at,
      description: text(row.description),
      checklist: Array.isArray(row.checklist) ? row.checklist.filter((entry): entry is string => typeof entry === 'string') : [],
      business: text(row.business?.business_name),
    }));
  },
  async decide(item, status, note) {
    const { error } = await supabase.rpc('moderate_menu', { p_menu_id: item.id, p_status: status, p_note: note });
    return { error };
  },
  refusal: plainRefusal,
  card: (item, { t, language }) => ({
    title: item.business || t('anonymous') || 'Anónimo',
    meta: [when(item.at, language)],
    chips: item.checklist.slice(0, 6),
    body: item.description,
  }),
};

// ── Accommodations ──────────────────────────────────────────────────────────────────────────

interface QueueAccommodation extends QueueItem {
  title: string;
  description: string | null;
  price: number | null;
  currency: string | null;
  place: string | null;
  propertyType: string | null;
  image: string | null;
  owner: string | null;
}

export const ACCOMMODATION_QUEUE: QueueDefinition<QueueAccommodation> = {
  key: 'accommodations',
  title: ['adminAccommodationQueueTitle', 'Alojamentos para aprovação'],
  empty: ['noAccommodationsAwaitingApproval', 'Sem alojamentos à espera de aprovação.'],
  approved: ['adminAccommodationApproved', 'Alojamento aprovado e proprietário notificado.'],
  rejected: ['adminAccommodationRejected', 'Alojamento rejeitado e proprietário notificado.'],
  async load(status: QueueStatus) {
    const { data, error } = await supabase
      .from('accommodations')
      .select('id, title, description, price, currency, location_city, location_country, property_type, images, status, admin_message, created_at, owner:profiles_private!accommodations_owner_id_fkey(full_name, email)')
      .eq('status', status)
      .order('created_at', { ascending: status === 'pending' })
      .limit(LIMIT);
    if (error) throw error;
    return (data ?? []).map((row) => ({
      id: row.id,
      status: row.status ?? status,
      adminMessage: text(row.admin_message),
      at: row.created_at,
      title: row.title,
      description: text(row.description),
      price: row.price,
      currency: row.currency,
      place: [text(row.location_city), text(row.location_country)].filter(Boolean).join(', ') || null,
      propertyType: text(row.property_type),
      image: Array.isArray(row.images) ? text(row.images[0]) : null,
      owner: row.owner ? [text(row.owner.full_name), text(row.owner.email)].filter(Boolean).join(' · ') || null : null,
    }));
  },
  async decide(item, status, note) {
    const { error } = await supabase.rpc('moderate_accommodation', { p_accommodation_id: item.id, p_status: status, p_note: note });
    return { error };
  },
  refusal: plainRefusal,
  card: (item, { t, language }) => ({
    title: item.title,
    image: item.image,
    meta: [item.owner, item.place, when(item.at, language)].filter((part): part is string => Boolean(part)),
    chips: [
      ...(item.propertyType ? [t(item.propertyType) || item.propertyType] : []),
      // Shown in its own currency; a price without one is shown as a number, never assumed euros.
      ...(item.price !== null ? [item.currency ? formatMoney(item.price, item.currency, language) : new Intl.NumberFormat(language).format(item.price)] : []),
    ],
    body: item.description,
  }),
};
