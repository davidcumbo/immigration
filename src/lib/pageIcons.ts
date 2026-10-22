import type { LucideIcon } from 'lucide-react';
import {
  Users, Bell, Calendar, Globe, Star, Briefcase, BookOpen, Plane, MapPinned,
  GraduationCap, Zap, Heart, ShoppingBag, Home, User, Clapperboard, Compass, ClipboardCheck,
} from 'lucide-react';

// Route path → icon component, mirroring the accent topic icon each page's own
// PageHeader already shows on desktop. Used by the mobile "← Page Name" bar
// (Navbar) so phones get the same icon, not just the title.
//
// Checked longest-prefix-first, same convention as pageTitles.ts.
export const PAGE_ICON_ROUTES: [string, LucideIcon][] = [
  ['/profile/community', Users],
  ['/profile', User],
  // /videos is the Shorts grid: the Shorts icon, never another platform's logo.
  ['/videos', Clapperboard],
  ['/pins', MapPinned],
  ['/credits', Zap],
  ['/specialist-settings', Briefcase],
  ['/notifications', Bell],
  ['/community-management', Users],
  ['/my-groups', Users],
  ['/community', Users],
  ['/countries', Globe],
  ['/specialists', Star],
  ['/turismo', Globe],
  ['/process', Plane],
  ['/relocation', Compass],
  ['/assessment', ClipboardCheck],
  ['/services', Briefcase],
  ['/reservations', Calendar],
  ['/accommodations', Home],
  ['/education', GraduationCap],
  ['/blog', BookOpen],
  ['/jobs', Briefcase],
  ['/market', ShoppingBag],
  ['/relationships', Heart],
  ['/eventos', Calendar],
  ['/statistics', GraduationCap],
];

export function getPageIcon(pathname: string): LucideIcon | undefined {
  const match = PAGE_ICON_ROUTES
    .filter(([prefix]) => pathname.startsWith(prefix))
    .sort((a, b) => b[0].length - a[0].length)[0];

  return match?.[1];
}
