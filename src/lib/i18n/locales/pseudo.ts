/**
 * Development-only pseudo-localization.
 *
 * Expands English strings so layout overflow and wrapping are visible without
 * shipping another real language. Never imported from production entry paths
 * except through loadLocale, which refuses this id when `import.meta.env.DEV`
 * is false. Vite still tree-shakes the chunk out of prod when unused.
 */
import en from './en';

function expand(value: string): string {
  // Keep placeholders like {count} intact; pad around the rest.
  const parts = value.split(/(\{[^}]+\})/g);
  return parts
    .map((part) => {
      if (/^\{[^}]+\}$/.test(part)) return part;
      if (!part) return part;
      return `⟦${part}··${part}⟧`;
    })
    .join('');
}

const pseudo: Record<string, string> = {};
for (const [key, value] of Object.entries(en)) {
  pseudo[key] = typeof value === 'string' ? expand(value) : String(value);
}

export default pseudo;
