/**
 * The words around the content — breadcrumb, dates, buttons, contact cards — in every
 * language. Kept here, not in the app dictionaries, so the build-time prerender (Node) can use
 * them without loading the app, and so a legal page never shows a raw key when a dictionary
 * is late.
 */

import type { ContactTopic, Lang } from './types';

export interface LegalUi {
  home: string;
  legal: string;
  /** "Last updated". */
  updated: string;
  /** `{n}` minutes. */
  readingTime: string;
  onThisPage: string;
  print: string;
  copyLink: string;
  linkCopied: string;
  related: string;
  contactTitle: string;
  contactLine: Record<ContactTopic, string>;
  writeTo: string;
  createAccount: string;
  signIn: string;
  /** `{year}`. */
  copyright: string;
  /** Months for the long date. */
  locale: string;
  /** The label of the table-of-contents navigation. */
  tocLabel: string;
  breadcrumbLabel: string;
  /** Alternative text of the social card (the logo on black). */
  socialImageAlt: string;
  /** Section index label (Tema / Theme / …) — same chrome as formação. */
  sectionLabel: string;
  searchPlaceholder: string;
  filterSections: string;
  filterAll: string;
  emptySearch: string;
}

export const LEGAL_UI: Record<Lang, LegalUi> = {
  pt: {
    home: 'HIMMIH TRIP',
    legal: 'Legal',
    updated: 'Última atualização',
    readingTime: '{n} min de leitura',
    onThisPage: 'Nesta página',
    print: 'Imprimir',
    copyLink: 'Copiar ligação',
    linkCopied: 'Ligação copiada',
    related: 'Outros documentos',
    contactTitle: 'Fale connosco',
    contactLine: {
      legal: 'Questões legais sobre estes Termos.',
      privacy: 'Pedidos e questões sobre privacidade e dados pessoais.',
      accessibility: 'Barreiras de acessibilidade e pedidos de ajuda.',
      support: 'Apoio geral e questões sobre a sua conta.',
    },
    writeTo: 'Escrever para',
    createAccount: 'Criar conta',
    signIn: 'Entrar',
    copyright: '© {year} HIMMIH TRIP. Todos os direitos reservados.',
    locale: 'pt-PT',
    tocLabel: 'Índice do documento',
    breadcrumbLabel: 'Localização',
    socialImageAlt: 'Logótipo da HIMMIH TRIP: um avião sobre o nome HIMMIH TRIP',
    sectionLabel: 'Secção',
    searchPlaceholder: 'Pesquisar neste documento…',
    filterSections: 'Secções do documento',
    filterAll: 'Todas as secções',
    emptySearch: 'Nenhuma secção corresponde à pesquisa. Tenta outras palavras ou limpa o filtro.',
  },
  en: {
    home: 'HIMMIH TRIP',
    legal: 'Legal',
    updated: 'Last updated',
    readingTime: '{n} min read',
    onThisPage: 'On this page',
    print: 'Print',
    copyLink: 'Copy link',
    linkCopied: 'Link copied',
    related: 'Other documents',
    contactTitle: 'Contact us',
    contactLine: {
      legal: 'Legal questions about these Terms.',
      privacy: 'Requests and questions about privacy and personal data.',
      accessibility: 'Accessibility barriers and requests for help.',
      support: 'General help and questions about your account.',
    },
    writeTo: 'Write to',
    createAccount: 'Create account',
    signIn: 'Sign in',
    copyright: '© {year} HIMMIH TRIP. All rights reserved.',
    locale: 'en-GB',
    tocLabel: 'Document contents',
    breadcrumbLabel: 'Breadcrumb',
    socialImageAlt: 'HIMMIH TRIP logo: an airplane above the name HIMMIH TRIP',
    sectionLabel: 'Section',
    searchPlaceholder: 'Search this document…',
    filterSections: 'Document sections',
    filterAll: 'All sections',
    emptySearch: 'No section matches your search. Try other words or clear the filter.',
  },
  fr: {
    home: 'HIMMIH TRIP',
    legal: 'Mentions légales',
    updated: 'Dernière mise à jour',
    readingTime: '{n} min de lecture',
    onThisPage: 'Sur cette page',
    print: 'Imprimer',
    copyLink: 'Copier le lien',
    linkCopied: 'Lien copié',
    related: 'Autres documents',
    contactTitle: 'Nous contacter',
    contactLine: {
      legal: 'Questions juridiques sur ces Conditions.',
      privacy: 'Demandes et questions sur la confidentialité et les données personnelles.',
      accessibility: "Obstacles d'accessibilité et demandes d'aide.",
      support: 'Aide générale et questions sur votre compte.',
    },
    writeTo: 'Écrire à',
    createAccount: 'Créer un compte',
    signIn: 'Se connecter',
    copyright: '© {year} HIMMIH TRIP. Tous droits réservés.',
    locale: 'fr-FR',
    tocLabel: 'Sommaire du document',
    breadcrumbLabel: "Fil d'Ariane",
    socialImageAlt: 'Logo HIMMIH TRIP : un avion au-dessus du nom HIMMIH TRIP',
    sectionLabel: 'Section',
    searchPlaceholder: 'Rechercher dans ce document…',
    filterSections: 'Sections du document',
    filterAll: 'Toutes les sections',
    emptySearch: 'Aucune section ne correspond à la recherche. Essaie d’autres mots ou efface le filtre.',
  },
  es: {
    home: 'HIMMIH TRIP',
    legal: 'Legal',
    updated: 'Última actualización',
    readingTime: '{n} min de lectura',
    onThisPage: 'En esta página',
    print: 'Imprimir',
    copyLink: 'Copiar enlace',
    linkCopied: 'Enlace copiado',
    related: 'Otros documentos',
    contactTitle: 'Contáctenos',
    contactLine: {
      legal: 'Cuestiones legales sobre estos Términos.',
      privacy: 'Solicitudes y preguntas sobre privacidad y datos personales.',
      accessibility: 'Barreras de accesibilidad y peticiones de ayuda.',
      support: 'Ayuda general y preguntas sobre su cuenta.',
    },
    writeTo: 'Escribir a',
    createAccount: 'Crear cuenta',
    signIn: 'Iniciar sesión',
    copyright: '© {year} HIMMIH TRIP. Todos los derechos reservados.',
    locale: 'es-ES',
    tocLabel: 'Índice del documento',
    breadcrumbLabel: 'Ruta de navegación',
    socialImageAlt: 'Logotipo de HIMMIH TRIP: un avión sobre el nombre HIMMIH TRIP',
    sectionLabel: 'Sección',
    searchPlaceholder: 'Buscar en este documento…',
    filterSections: 'Secciones del documento',
    filterAll: 'Todas las secciones',
    emptySearch: 'Ninguna sección coincide con la búsqueda. Prueba otras palabras o limpia el filtro.',
  },
  sw: {
    home: 'HIMMIH TRIP',
    legal: 'Kisheria',
    updated: 'Ilisasishwa mwisho',
    readingTime: 'Dakika {n} za kusoma',
    onThisPage: 'Kwenye ukurasa huu',
    print: 'Chapisha',
    copyLink: 'Nakili kiungo',
    linkCopied: 'Kiungo kimenakiliwa',
    related: 'Nyaraka nyingine',
    contactTitle: 'Wasiliana nasi',
    contactLine: {
      legal: 'Maswali ya kisheria kuhusu Masharti haya.',
      privacy: 'Maombi na maswali kuhusu faragha na data binafsi.',
      accessibility: 'Vizuizi vya ufikivu na maombi ya msaada.',
      support: 'Msaada wa jumla na maswali kuhusu akaunti yako.',
    },
    writeTo: 'Andika kwa',
    createAccount: 'Fungua akaunti',
    signIn: 'Ingia',
    copyright: '© {year} HIMMIH TRIP. Haki zote zimehifadhiwa.',
    locale: 'sw',
    tocLabel: 'Yaliyomo kwenye hati',
    breadcrumbLabel: 'Mahali ulipo',
    socialImageAlt: 'Nembo ya HIMMIH TRIP: ndege juu ya jina HIMMIH TRIP',
    sectionLabel: 'Sehemu',
    searchPlaceholder: 'Tafuta katika hati hii…',
    filterSections: 'Sehemu za hati',
    filterAll: 'Sehemu zote',
    emptySearch: 'Hakuna sehemu inayolingana na utafutaji. Jaribu maneno mengine au futa kichujio.',
  },
};

/** "23 de outubro de 2026" in the page's language, from an ISO date; the ISO date itself when it cannot be read. */
export function formatPageDate(iso: string, lang: Lang): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(LEGAL_UI[lang].locale, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(date);
  } catch {
    return iso;
  }
}

export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));
}
