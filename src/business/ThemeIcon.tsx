import { Contrast, Heart, Moon, Sun } from 'lucide-react';
import type { BusinessTheme } from './theme';

/** The glyph of each look: Escuro, Claro, Pink, Preto e branco. */
const THEME_ICON: Record<BusinessTheme, typeof Sun> = { dark: Moon, light: Sun, pink: Heart, mono: Contrast };

export function ThemeIcon({ theme, className }: { theme: BusinessTheme; className?: string }) {
  const Icon = THEME_ICON[theme];
  return <Icon className={className} aria-hidden="true" />;
}
