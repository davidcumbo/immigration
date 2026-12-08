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

type RelativeTimeLanguage = 'en' | 'pt' | 'fr' | 'es' | 'sw';

// Compact relative timestamps ("agora mesmo", "há 2min", "há 1 dia", "há 1 sem",
// "há 2 meses", "há 2 anos"), always lowercase. Centralized here because the same logic
// used to be copy-pasted (and buggy) in feed cards.
const relativeTimeUnits: Record<RelativeTimeLanguage, {
  justNow: string;
  minute: (n: number) => string;
  hour: (n: number) => string;
  day: (n: number) => string;
  week: (n: number) => string;
  month: (n: number) => string;
  year: (n: number) => string;
}> = {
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
};

/**
 * Relative timestamps for any UI language. African / Arabic locales map onto the
 * en/pt/fr/es/sw catalogue via the same delivery map notifications and e-mail use.
 */
export function formatRelativeTime(timestamp: string | Date, language: string = 'pt'): string {
  const date = typeof timestamp === 'string' ? new Date(timestamp) : timestamp;
  const now = new Date();
  const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);
  const catalogue = deliveryLanguage(language) as RelativeTimeLanguage;
  const unit = relativeTimeUnits[catalogue] ?? relativeTimeUnits.pt;

  if (diffInSeconds < 60) return unit.justNow;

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
