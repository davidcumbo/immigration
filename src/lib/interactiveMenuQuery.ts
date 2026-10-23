import { supabase } from './supabase';
import { queryKeys } from './queryKeys';
import { publicContentQueryOptions } from './queryOptions';
import { toImmigrationFeatures, type InteractiveMenuData } from '../components/InteractiveMenu';

/**
 * The one place a business's interactive menu is read.
 *
 * Dashboard and the specialist profile's Menu tab (ProfilePage) need the same
 * three tables, same filters, same projection, same output type. They used to
 * be two separate fetches — one of them behind its own in-memory cache — that
 * could hold different data for the same business at the same time, and
 * neither could invalidate the other. Both share this query identity, so React
 * Query dedupes and invalidates them together.
 *
 * Scoped by businessId, NOT by viewer: the menu is a business's public
 * offering and is identical for everyone who can see the page. Dashboard reads
 * the viewer's own business, the profile reads whichever page is being
 * viewed — the same resource, correctly keyed by which business it belongs to.
 */
export async function fetchInteractiveMenu(
  businessId: string,
  signal?: AbortSignal,
): Promise<InteractiveMenuData | null> {
  // `.abortSignal()` lives on the filter builder, not on the PostgrestBuilder
  // that `.maybeSingle()` returns — so it has to be applied BEFORE the
  // maybeSingle() call, not after it.
  const baseQuery = supabase
    .from('interactive_menus')
    .select('*')
    .eq('business_id', businessId);

  const { data: menuData, error: menuError } = await (
    signal ? baseQuery.abortSignal(signal) : baseQuery
  ).maybeSingle();

  // PGRST116 is "no rows" from maybeSingle, which is a legitimate "this
  // business has no menu yet", not a failure.
  if (menuError && menuError.code !== 'PGRST116') throw menuError;
  if (!menuData) return null;

  const [servicesRes, packagesRes] = await Promise.all([
    supabase.from('menu_services').select('*').eq('menu_id', menuData.id),
    supabase.from('menu_packages').select('*').eq('menu_id', menuData.id),
  ]);

  if (servicesRes.error) throw servicesRes.error;
  if (packagesRes.error) throw packagesRes.error;

  return {
    id: menuData.id,
    business_id: menuData.business_id,
    description: menuData.description,
    color: menuData.color,
    checklist: menuData.checklist || [],
    immigrationFeatures: toImmigrationFeatures(menuData.immigration_features),
    services: servicesRes.data || [],
    packages: packagesRes.data || [],
  } as InteractiveMenuData;
}

/**
 * Ready-to-spread options for the interactive-menu query.
 *
 * `enabled` is deliberately NOT set here — callers gate it on their own
 * readiness (Dashboard on its businessProfile resolving, the profile on its
 * Menu tab being open), and baking one in would silently override the other.
 */
export function interactiveMenuQueryOptions(businessId: string | undefined) {
  return {
    ...publicContentQueryOptions(),
    queryKey: queryKeys.business.interactiveMenu(businessId ?? ''),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      fetchInteractiveMenu(businessId as string, signal),
  };
}
