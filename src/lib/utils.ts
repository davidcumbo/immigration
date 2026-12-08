import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { deliveryLanguage } from "./i18n/officialLanguageFallback";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function getExternalVideoId(url: string): string | null {
  if (!url) return null;
  const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=|shorts\/)([^#&?]*).*/;
  const match = url.match(regExp);
  return (match && match[2].length === 11) ? match[2] : null;
}

export function getExternalVideoEmbedUrl(url: string): string | null {
  const id = getExternalVideoId(url);
  return id ? `https://www.youtube.com/embed/${id}` : null;
}

export function extractExternalVideoUrl(text: string): string | null {
  if (!text) return null;
  const externalVideoLinkPattern = /https?:\/\/(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)[A-Za-z0-9_-]{11}/;
  const match = text.match(externalVideoLinkPattern);
  return match ? match[0] : null;
}

type RelativeTimeLanguage = 'en' | 'pt' | 'fr' | 'es' | 'sw' | 'ln' | 'ibinda' | 'umb' | 'zu' | 'am' | 'ha';

type RelativeTimePack = {
  justNow: string;
  /** Optional: ultra-short seconds line for digital African feed chrome. */
  second?: (n: number) => string;
  minute: (n: number) => string;
  hour: (n: number) => string;
  day: (n: number) => string;
  week: (n: number) => string;
  month: (n: number) => string;
  year: (n: number) => string;
};

// Compact relative timestamps ("agora mesmo", "há 2min", "Esali 2 min", "Mavingi 2 min", …).
// Digits always — never spelled-out numbers. Native African packs (ln, ibinda) beat
// the delivery-language fallback so the feed stays in the UI language.
const relativeTimeUnits: Record<RelativeTimeLanguage, RelativeTimePack> = {
  pt: {
    justNow: 'agora mesmo',
    minute: (n) => `há ${n}min`,
    hour: (n) => `há ${n}h`,
    day: (n) => `há ${n} ${n === 1 ? 'dia' : 'dias'}`,
    week: (n) => `há ${n} sem`,
    month: (n) => `há ${n} ${n === 1 ? 'mês' : 'meses'}`,
    year: (n) => `há ${n} ${n === 1 ? 'ano' : 'anos'}`,
  },
  en: {
    justNow: 'just now',
    minute: (n) => `${n}m ago`,
    hour: (n) => `${n}h ago`,
    day: (n) => `${n}d ago`,
    week: (n) => `${n}w ago`,
    month: (n) => `${n}mo ago`,
    year: (n) => `${n}y ago`,
  },
  fr: {
    justNow: "à l'instant",
    minute: (n) => `il y a ${n}min`,
    hour: (n) => `il y a ${n}h`,
    day: (n) => `il y a ${n}j`,
    week: (n) => `il y a ${n}sem`,
    month: (n) => `il y a ${n} mois`,
    year: (n) => `il y a ${n} ${n === 1 ? 'an' : 'ans'}`,
  },
  es: {
    justNow: 'ahora mismo',
    minute: (n) => `hace ${n}min`,
    hour: (n) => `hace ${n}h`,
    day: (n) => `hace ${n}d`,
    week: (n) => `hace ${n}sem`,
    month: (n) => `hace ${n} ${n === 1 ? 'mes' : 'meses'}`,
    year: (n) => `hace ${n} ${n === 1 ? 'año' : 'años'}`,
  },
  sw: {
    justNow: 'sasa hivi',
    minute: (n) => `dk ${n} zilizopita`,
    hour: (n) => `saa ${n} zilizopita`,
    day: (n) => (n === 1 ? 'siku 1 iliyopita' : `siku ${n} zilizopita`),
    week: (n) => (n === 1 ? 'wiki 1 iliyopita' : `wiki ${n} zilizopita`),
    month: (n) => (n === 1 ? 'mwezi 1 uliopita' : `miezi ${n} iliyopita`),
    year: (n) => (n === 1 ? 'mwaka 1 uliopita' : `miaka ${n} iliyopita`),
  },
  // Modern Kinshasa / Brazzaville digital Lingala — short feed chrome.
  ln: {
    justNow: 'Sikawa',
    second: (n) => `Esali ${n} s`,
    minute: (n) => `Esali ${n} min`,
    hour: (n) => `Esali ${n} h`,
    day: (n) => (n === 1 ? 'Lobi' : `Esali ${n} mikolo`),
    week: (n) => (n === 1 ? 'Esali pɔsɔ 1' : `Esali ${n} bapɔsɔ`),
    month: (n) => (n === 1 ? 'Esali sanza 1' : `Esali ${n} basanza`),
    year: (n) => {
      if (n >= 5) return 'Kalakala';
      return n === 1 ? 'Esali mobu 1' : `Esali ${n} mibu`;
    },
  },
  // Fiote / Ibinda (Cabinda) — INL Angola orthography, urban digital.
  ibinda: {
    justNow: 'Bwabu',
    second: (n) => `Mavingi ${n} s`,
    minute: (n) => `Mavingi ${n} min`,
    hour: (n) => `Mavingi ${n} h`,
    day: (n) => (n === 1 ? 'Zono' : `Mavingi ${n} bilumbu`),
    week: (n) => (n === 1 ? 'Mavingi bisabala 1' : `Mavingi ${n} bisabala`),
    month: (n) => (n === 1 ? 'Mavingi bingonde 1' : `Mavingi ${n} bingonde`),
    year: (n) => {
      if (n >= 5) return 'Tama';
      return n === 1 ? 'Mavingi mimvu 1' : `Mavingi ${n} mimvu`;
    },
  },
  // Umbundu (Planalto Central) — INL Angola, Huambo/Benguela digital.
  umb: {
    justNow: 'Cilo',
    second: (n) => `Kwapita ${n} s`,
    minute: (n) => `Kwapita ${n} min`,
    hour: (n) => `Kwapita ${n} h`,
    day: (n) => (n === 1 ? 'Hela' : `Kwapita ${n} oloneke`),
    week: (n) => (n === 1 ? 'Osimãna 1' : `Kwapita ${n} olosimãna`),
    month: (n) => (n === 1 ? 'Osãyi 1' : `Kwapita ${n} olosãyi`),
    year: (n) => {
      if (n >= 5) return 'Kũlu';
      return n === 1 ? 'Ulima 1' : `Kwapita ${n} alima`;
    },
  },
  // isiZulu — PanSALB orthography, urban South African digital.
  zu: {
    justNow: 'Khona manje',
    second: (n) => `${n} s`,
    minute: (n) => `${n} min`,
    hour: (n) => `${n} h`,
    day: (n) => (n === 1 ? 'Izolo' : `${n} izinsuku ezedlule`),
    week: (n) => (n === 1 ? 'Iviki eli-1 eledlule' : `${n} amaviki adlule`),
    month: (n) => (n === 1 ? 'Inyanga eyi-1 edlule' : `${n} izinyanga ezedlule`),
    year: (n) => {
      if (n >= 5) return 'Kudala';
      return n === 1 ? 'Unyaka owu-1 owedlule' : `${n} iminyaka edlule`;
    },
  },
  // Amharic — AELC Ge'ez (Fidel); digits + በፊት for digital feed chrome.
  am: {
    justNow: 'አሁን',
    second: (n) => `ከ${n} ሰከንድ በፊት`,
    minute: (n) => `ከ${n} ደቂቃ በፊት`,
    hour: (n) => `ከ${n} ሰዓት በፊት`,
    day: (n) => (n === 1 ? 'ትላንት' : `ከ${n} ቀን በፊት`),
    week: (n) => `ከ${n} ሳምንት በፊት`,
    month: (n) => `ከ${n} ወር በፊት`,
    year: (n) => {
      if (n >= 5) return 'ከረጅም ጊዜ በፊት';
      return `ከ${n} ዓመት በፊት`;
    },
  },
  // Hausa — NERDC Boko (Nigeria/Niger digital); hooked ɓ/ɗ/ƙ/ƴ; digits; no tone marks.
  ha: {
    justNow: 'Yanzu-yanzu',
    second: (n) => `${n} s`,
    minute: (n) => `${n} min`,
    hour: (n) => `${n} h`,
    day: (n) => (n === 1 ? 'Jiya' : `kwanaki ${n} da suka wuce`),
    week: (n) => (n === 1 ? 'mako 1 da ya wuce' : `makonni ${n} da suka wuce`),
    month: (n) => (n === 1 ? 'wata 1 da ya wuce' : `watanni ${n} da suka wuce`),
    year: (n) => {
      if (n >= 5) return 'Da daɗewa';
      return n === 1 ? 'shekara 1 da ta wuce' : `shekaru ${n} da suka wuce`;
    },
  },
};

/**
 * Relative timestamps for any UI language. Locales with a native pack
 * (ln, ibinda, umb, zu, am, ha) use it; others map onto en/pt/fr/es/sw via delivery.
 */
export function formatRelativeTime(timestamp: string | Date, language: string = 'pt'): string {
  const date = typeof timestamp === 'string' ? new Date(timestamp) : timestamp;
  const now = new Date();
  const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);
  const tag = String(language ?? '').split(/[-_]/)[0]?.toLowerCase() ?? '';
  const catalogue = (
    tag in relativeTimeUnits ? tag : deliveryLanguage(language)
  ) as RelativeTimeLanguage;
  const unit = relativeTimeUnits[catalogue] ?? relativeTimeUnits.pt;

  if (diffInSeconds < 8) return unit.justNow;
  if (diffInSeconds < 60) {
    return unit.second ? unit.second(diffInSeconds) : unit.justNow;
  }

  const diffInMinutes = Math.floor(diffInSeconds / 60);
  if (diffInMinutes < 60) return unit.minute(diffInMinutes);

  const diffInHours = Math.floor(diffInMinutes / 60);
  if (diffInHours < 24) return unit.hour(diffInHours);

  const diffInDays = Math.floor(diffInHours / 24);
  if (diffInDays < 7) return unit.day(diffInDays);

  if (diffInDays < 30) return unit.week(Math.floor(diffInDays / 7));

  if (diffInDays < 365) return unit.month(Math.floor(diffInDays / 30));

  return unit.year(Math.floor(diffInDays / 365));
}
