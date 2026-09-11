import { supabase } from './supabase';
import type { InteractiveMenuData } from '../components/InteractiveMenu';

// Single writer for the interactive menu. Dashboard and BusinessPage each
// carried their own near-identical copy of this; the only behavioural
// difference was that one checked the child-table upsert errors and the other
// swallowed them. This keeps the stricter behaviour.
//
// Writes are authorised by the interactive_menus / menu_services RLS policies,
// which tie the rows to the owning business -- the business id passed here is
// not treated as proof of anything on its own.
export async function saveInteractiveMenu(
  businessId: string,
  menuData: InteractiveMenuData,
): Promise<void> {
  const { data: savedMenu, error: menuError } = await supabase
    .from('interactive_menus')
    .upsert(
      {
        business_id: businessId,
        description: menuData.description,
        color: menuData.color,
        checklist: menuData.checklist,
        immigration_features: menuData.immigrationFeatures,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'business_id' },
    )
    .select()
    .single();

  if (menuError) throw menuError;

  // Rows the editor still holds keep their id; anything else under this menu
  // was removed in the editor and is deleted. A short id means the row was
  // created client-side and has no server id yet.
  const keptServiceIds = menuData.services.map((s) => s.id).filter((id) => id.length > 10);
  if (keptServiceIds.length > 0) {
    await supabase
      .from('menu_services')
      .delete()
      .eq('menu_id', savedMenu.id)
      .not('id', 'in', `(${keptServiceIds.join(',')})`);
  } else {
    await supabase.from('menu_services').delete().eq('menu_id', savedMenu.id);
  }

  const keptPackageIds = menuData.packages.map((p) => p.id).filter((id) => id.length > 10);
  if (keptPackageIds.length > 0) {
    await supabase
      .from('menu_packages')
      .delete()
      .eq('menu_id', savedMenu.id)
      .not('id', 'in', `(${keptPackageIds.join(',')})`);
  } else {
    await supabase.from('menu_packages').delete().eq('menu_id', savedMenu.id);
  }

  const servicesToUpsert = menuData.services.map((s) => ({
    ...(s.id.length > 10 ? { id: s.id } : {}),
    menu_id: savedMenu.id,
    name: s.name,
    price: s.price,
    currency: s.currency,
    description: s.description,
    includes: s.includes,
    steps: s.steps,
    time: s.time,
    requirements: s.requirements,
    urgency_level: s.urgencyLevel || 'standard',
  }));

  const packagesToUpsert = menuData.packages.map((p) => ({
    ...(p.id.length > 10 ? { id: p.id } : {}),
    menu_id: savedMenu.id,
    name: p.name,
    price: p.price,
    currency: p.currency,
    benefits: p.benefits,
    type: p.type,
    description: p.description,
    focus: p.focus,
  }));

  if (servicesToUpsert.length > 0) {
    const { error } = await supabase.from('menu_services').upsert(servicesToUpsert);
    if (error) throw error;
  }

  if (packagesToUpsert.length > 0) {
    const { error } = await supabase.from('menu_packages').upsert(packagesToUpsert);
    if (error) throw error;
  }
}
