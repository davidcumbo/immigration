/**
 * Display labels for Canvas categories.
 *
 * Categories are discovered dynamically from CANVAS/<category>/ folder names at build
 * time (see scripts/canvas-build.mjs) — a new folder becomes a new category with no
 * code change. That means labels can't route through the app's static 4-locale
 * `t()` dictionary the way most UI copy does (that would require a translation-key
 * addition per folder, defeating the "just drop a folder in" workflow). Instead: a
 * small override map for the categories we know about today, falling back to a
 * prettified version of the folder slug for anything new.
 */
const KNOWN_LABELS: Record<string, string> = {
  portugal: 'Portugal',
  europe: 'Europa',
  africa: 'África',
  nigeria: 'Nigéria',
  asia: 'Ásia',
  americas: 'Américas',
  brazil: 'Brasil',
  'united-states': 'Estados Unidos',
  canada: 'Canadá',
  france: 'França',
  'united-kingdom': 'Reino Unido',
  'travel-airports': 'Viagens',
  cities: 'Cidades',
  nature: 'Natureza',
  work: 'Trabalho',
  study: 'Estudos',
  housing: 'Habitação',
  community: 'Comunidade',
  motivation: 'Motivação',
  food: 'Gastronomia',
  'documents-planning': 'Planeamento',
  lifestyle: 'Estilo de Vida',
  objects: 'Objetos',
  vehicles: 'Veículos',
  abstract: 'Abstracto',
};

function prettify(slug: string): string {
  return slug
    .split('-')
    .map((word) => (word.length ? word[0].toUpperCase() + word.slice(1) : word))
    .join(' ');
}

export function canvasCategoryLabel(category: string): string {
  return KNOWN_LABELS[category] ?? prettify(category);
}
