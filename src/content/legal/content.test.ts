import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SUPPORTED_LANGUAGES } from '../../lib/i18n/language';
import { COOKIES_UPDATED, LEGAL_UPDATED, PAGE_UPDATED, PRIVACY_UPDATED, TERMS_UPDATED } from './dates';
import { CONTACT_ADDRESSES } from './entity';
import { SITE_PAGES, SITE_PATHS, getSitePage, relatedSlugs, slugForPath, toLang } from './index';
import { findInvalidInline } from './inline';
import { blockTexts, pageTexts, wordCount } from './text';
import { LANGS, SITE_SLUGS } from './types';
import type { Block, SitePage } from './types';

const ALL_PAGES: Array<[string, SitePage]> = SITE_SLUGS.flatMap((slug) => LANGS.map((lang): [string, SitePage] => [`${slug}/${lang}`, SITE_PAGES[slug][lang]]));

/** What makes two pages "the same page": every section, and in it every block, with its size. */
function blockShape(block: Block): string {
  switch (block.type) {
    case 'ul':
    case 'ol':
      return `${block.type}:${block.items.length}`;
    case 'note':
      return `note:${block.tone}:${block.title ? 'titled' : 'plain'}`;
    case 'table':
      return `table:${block.caption ? 'captioned' : 'bare'}:${block.head.length}x${block.rows.length}:${block.rows.every((row) => row.length === block.head.length)}`;
    case 'cards':
    case 'steps':
    case 'faq':
    case 'timeline':
      return `${block.type}:${block.items.length}`;
    case 'person':
      return `person:${block.quote ? 'quoted' : 'plain'}:${block.image.src}`;
    case 'contact':
      return `contact:${block.topic}`;
    default:
      return block.type;
  }
}

function pageShape(page: SitePage): unknown {
  return {
    layout: page.layout,
    updated: page.updated,
    summary: page.summary ? page.summary.points.length : null,
    sections: page.sections.map((section) => ({ id: section.id, blocks: section.blocks.map(blockShape) })),
  };
}

/** The privacy-relevant segments a JPEG carries besides the picture: EXIF (GPS, camera), XMP, Photoshop data, comments. */
function jpegMetadataSegments(file: Buffer): string[] {
  expect(file[0]).toBe(0xff);
  expect(file[1]).toBe(0xd8);
  const found: string[] = [];
  let offset = 2;
  while (offset + 4 <= file.length && file[offset] === 0xff) {
    const marker = file[offset + 1];
    if (marker === 0xda || marker === 0xd9) break;
    const length = file.readUInt16BE(offset + 2);
    const head = file.subarray(offset + 4, offset + 4 + 32).toString('latin1');
    if (marker === 0xe1) found.push(head.startsWith('Exif') ? 'EXIF' : head.startsWith('http://ns.adobe.com/xap') ? 'XMP' : 'APP1');
    if (marker === 0xed) found.push('PHOTOSHOP');
    if (marker === 0xfe) found.push('COMMENT');
    offset += 2 + length;
  }
  return found;
}

/** True when a JPEG's EXIF carries a GPS block (IFD0 tag 0x8825): where the picture was taken. */
function jpegHasGpsLocation(file: Buffer): boolean {
  let offset = 2;
  while (offset + 4 <= file.length && file[offset] === 0xff) {
    const marker = file[offset + 1];
    if (marker === 0xda || marker === 0xd9) break;
    const length = file.readUInt16BE(offset + 2);
    if (marker === 0xe1 && file.toString('latin1', offset + 4, offset + 8) === 'Exif') {
      const tiff = offset + 10;
      const little = file.toString('latin1', tiff, tiff + 2) === 'II';
      const u16 = (at: number): number => (little ? file.readUInt16LE(at) : file.readUInt16BE(at));
      const u32 = (at: number): number => (little ? file.readUInt32LE(at) : file.readUInt32BE(at));
      const ifd = tiff + u32(tiff + 4);
      for (let index = 0, count = u16(ifd); index < count; index += 1) {
        if (u16(ifd + 2 + index * 12) === 0x8825) return true;
      }
    }
    offset += 2 + length;
  }
  return false;
}

function publishedFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    return entry.isDirectory() ? publishedFiles(full) : [full];
  });
}

describe('the institutional pages: coverage', () => {
  it('speak the same four languages as the app', () => {
    expect([...LANGS].sort()).toEqual([...SUPPORTED_LANGUAGES].sort());
  });

  it('exist for every page in every language, and know which they are', () => {
    for (const slug of SITE_SLUGS) {
      for (const lang of LANGS) {
        const page = SITE_PAGES[slug][lang];
        expect(page, `${slug}/${lang}`).toBeDefined();
        expect(page.slug).toBe(slug);
        expect(page.lang).toBe(lang);
        // About, the platform and the investors' page are articles; the rest are legal documents.
        expect(page.layout).toBe(['about', 'platform', 'investors'].includes(slug) ? 'about' : 'legal');
      }
    }
  });

  it('live at distinct root paths', () => {
    expect(Object.values(SITE_PATHS)).toEqual(['/about', '/platform', '/investors', '/terms', '/privacy', '/cookies', '/accessibility']);
    expect(slugForPath('/about')).toBe('about');
    expect(slugForPath('/privacy/')).toBe('privacy');
    expect(slugForPath('/')).toBeNull();
    expect(slugForPath('/jobs/12')).toBeNull();
    expect(relatedSlugs('terms')).toEqual(['about', 'platform', 'investors', 'privacy', 'cookies', 'accessibility']);
  });

  it('fall back to Portuguese for a language the app does not offer', () => {
    expect(toLang('fr')).toBe('fr');
    expect(toLang('de')).toBe('pt');
    expect(toLang(undefined)).toBe('pt');
    expect(getSitePage('about', 'xx').lang).toBe('pt');
  });
});

describe('the institutional pages: the same page in every language', () => {
  for (const slug of SITE_SLUGS) {
    it(`${slug}: same sections, same blocks, same sizes`, () => {
      const reference = pageShape(SITE_PAGES[slug].pt);
      for (const lang of LANGS) {
        expect(pageShape(SITE_PAGES[slug][lang]), `${slug}/${lang}`).toEqual(reference);
      }
    });
  }

  it('dates every page from src/content/legal/dates.ts', () => {
    for (const [name, page] of ALL_PAGES) {
      expect(page.updated, name).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(page.updated, name).toBe(PAGE_UPDATED[page.slug]);
      expect(Number.isNaN(Date.parse(page.updated)), name).toBe(false);
    }
  });
});

describe('the institutional pages: well-formed content', () => {
  it('gives every section a unique, URL-safe id', () => {
    for (const [name, page] of ALL_PAGES) {
      const ids = page.sections.map((section) => section.id);
      expect(new Set(ids).size, name).toBe(ids.length);
      for (const id of ids) expect(id, name).toMatch(/^[a-z0-9-]{1,60}$/);
    }
  });

  it('uses only the two inline marks, and only with targets that become links', () => {
    for (const [name, page] of ALL_PAGES) {
      for (const text of [...pageTexts(page), page.nav, page.navDescription, page.kicker, page.seo.title, page.seo.description]) {
        expect(findInvalidInline(text), `${name}: ${text.slice(0, 60)}`).toEqual([]);
      }
    }
  });

  it('carries no markup, placeholder or template residue in any string', () => {
    for (const [name, page] of ALL_PAGES) {
      for (const text of [...pageTexts(page), page.nav, page.navDescription, page.kicker, page.seo.title, page.seo.description]) {
        expect(text, name).not.toMatch(/[<>]/);
        // "todo" is a Portuguese and Spanish word: only the upper-case marker is residue.
        expect(text, name).not.toMatch(/\b(?:TODO|FIXME|undefined|null)\b/);
        expect(text, name).not.toMatch(/lorem ipsum|\[object |\{\w+\}/i);
        expect(text.trim(), name).toBe(text);
        expect(text, name).not.toMatch(/ {2,}/);
      }
    }
  });

  it('keeps every table rectangular and every list non-empty', () => {
    for (const [name, page] of ALL_PAGES) {
      for (const block of page.sections.flatMap((section) => section.blocks)) {
        if (block.type === 'table') {
          expect(block.head.length, name).toBeGreaterThan(1);
          expect(block.rows.length, name).toBeGreaterThan(0);
          for (const row of block.rows) expect(row.length, `${name}: ${row[0]}`).toBe(block.head.length);
        }
        if (block.type === 'ul' || block.type === 'ol') expect(block.items.length, name).toBeGreaterThan(0);
        if (blockTexts(block).length) for (const text of blockTexts(block)) expect(text.length, name).toBeGreaterThan(0);
      }
    }
  });

  it('gives every page a way to reach the team', () => {
    for (const [name, page] of ALL_PAGES) {
      const topics = page.sections.flatMap((section) => section.blocks).flatMap((block) => (block.type === 'contact' ? [block.topic] : []));
      expect(topics.length, name).toBeGreaterThan(0);
      for (const topic of topics) expect(CONTACT_ADDRESSES[topic], name).toMatch(/^[^@\s]+@[^@\s]+\.[^@\s]+$/);
    }
  });
});

describe('the institutional pages: what search engines read', () => {
  it('has a title that fits a result and a description that fills one', () => {
    for (const [name, page] of ALL_PAGES) {
      expect(page.seo.title.length, name).toBeGreaterThanOrEqual(15);
      expect(page.seo.title.length, name).toBeLessThanOrEqual(65);
      expect(page.seo.title, name).toMatch(/HIMMIH/);
      expect(page.seo.description.length, name).toBeGreaterThanOrEqual(100);
      expect(page.seo.description.length, name).toBeLessThanOrEqual(170);
      expect(page.seo.description, name).not.toBe(page.seo.title);
    }
  });

  it('never gives two pages the same title or description in one language', () => {
    for (const lang of LANGS) {
      const titles = SITE_SLUGS.map((slug) => SITE_PAGES[slug][lang].seo.title);
      const descriptions = SITE_SLUGS.map((slug) => SITE_PAGES[slug][lang].seo.description);
      expect(new Set(titles).size, lang).toBe(titles.length);
      expect(new Set(descriptions).size, lang).toBe(descriptions.length);
    }
  });

  it('writes About as an article, not a stub — in every language', () => {
    for (const lang of LANGS) {
      const about = SITE_PAGES.about[lang];
      expect(wordCount(about), lang).toBeGreaterThanOrEqual(800);
      // The H1 says what the site is, not just "About".
      expect(about.title, lang).toMatch(/HIMMIH/);
      // Entity and intent: what it is, who is behind it, how it works, the questions people ask.
      const text = pageTexts(about).join(' ');
      expect(text, lang).toMatch(/immitrip\.com/);
      expect(text, lang).toMatch(/David Cumbo/);
      expect(about.sections.map((section) => section.id)).toEqual(expect.arrayContaining(['what', 'offer', 'how', 'trust', 'founder', 'faq', 'contact']));
      const faq = about.sections.flatMap((section) => section.blocks).find((block) => block.type === 'faq');
      expect(faq && faq.type === 'faq' ? faq.items.length : 0, lang).toBeGreaterThanOrEqual(6);
    }
  });

  it('writes the legal pages at the length a real policy has', () => {
    const minimum = { terms: 1500, privacy: 1400, cookies: 500, accessibility: 400 } as const;
    for (const lang of LANGS) {
      for (const [slug, words] of Object.entries(minimum)) {
        expect(wordCount(SITE_PAGES[slug as keyof typeof minimum][lang]), `${slug}/${lang}`).toBeGreaterThanOrEqual(words);
      }
    }
  });
});

describe('the institutional pages: honest claims (owner rules and what the code really does)', () => {
  const every = (): string[] => ALL_PAGES.flatMap(([, page]) => pageTexts(page));

  it('names no outside job board: every job is an opening posted by an organization on the platform', () => {
    for (const text of every()) expect(text).not.toMatch(/linkedin|indeed|glassdoor|google (?:for )?jobs/i);
  });

  it('does not promise what the product does not do', () => {
    for (const text of every()) {
      // The old Privacy page promised deletion and export "in Profile Settings"; there is no such button.
      expect(text).not.toMatch(/via Profile Settings|através das Configurações do seu Perfil|dans les Paramètres de votre profil/i);
      // The old About page called the advice "certified"; the platform gives none.
      expect(text).not.toMatch(/certified legal|assessoria jur[ií]dica certificada|conseil juridique certifi/i);
      // No superlatives nobody can verify.
      expect(text).not.toMatch(/\b(?:leading|principal|definitiv[oa]|ultimate|leader)\b.*\bplatform/i);
    }
  });

  it('names the account-deletion control that exists (Settings › Account › Delete account)', () => {
    const namesIt: Record<(typeof LANGS)[number], RegExp> = {
      pt: /Definições › Conta › Eliminar conta/,
      en: /Settings › Account › Delete account/,
      fr: /Réglages › Compte › Supprimer le compte/,
      es: /Ajustes › Cuenta › Eliminar cuenta/,
    };
    for (const lang of LANGS) {
      expect(pageTexts(SITE_PAGES.privacy[lang]).join(' '), lang).toMatch(namesIt[lang]);
    }
  });

  it('says that consultations are agreed with the specialist, not paid through HIMMIH', () => {
    const doesNotProcess: Record<(typeof LANGS)[number], RegExp> = {
      pt: /HIMMIH não processa o pagamento das consultas/,
      en: /HIMMIH does not process payment for consultations/,
      fr: /HIMMIH ne traite pas le paiement des consultations/,
      es: /HIMMIH no procesa el pago de las consultas/,
    };
    for (const lang of LANGS) {
      expect(pageTexts(SITE_PAGES.terms[lang]).join(' '), lang).toMatch(doesNotProcess[lang]);
    }
  });

  it('names HandyPay (with Stripe behind it) as the card processor in the Terms payment paragraph, in every language', () => {
    for (const lang of LANGS) {
      const payments = SITE_PAGES.terms[lang].sections.find((section) => section.id === 'payments');
      const text = payments ? payments.blocks.flatMap(blockTexts).join(' ') : '';
      expect(text, lang).toMatch(/HandyPay/);
      expect(text, lang).toMatch(/Stripe/);
      // Card and bank transfer are both offered; the old "processed by Stripe" claim is gone.
      expect(text, lang).not.toMatch(/(?:processad[oa]s? pel[ao]|processed by|traités par|procesa) Stripe/);
    }
  });

  it('names HandyPay in both Privacy payment rows, and promises nothing about how HIMMIH Ads deposits are paid (L8-2)', () => {
    for (const lang of LANGS) {
      const privacy = pageTexts(SITE_PAGES.privacy[lang]);
      expect(privacy.filter((text) => /HandyPay/.test(text)).length, lang).toBeGreaterThanOrEqual(2);
      // The Ads card path is closed (every Ads account is in EUR) and the Ads bank transfer starts off, so neither
      // page may name a method for Ads deposits: the Terms point at the terms shown before payment.
      const ads = SITE_PAGES.terms[lang].sections.flatMap((section) => section.blocks.flatMap(blockTexts)).filter((text) => /HIMMIH Ads/.test(text) && /\b(?:deposits?|dépôts|depósitos)\b/i.test(text));
      expect(ads.length, lang).toBeGreaterThan(0);
      for (const text of ads) expect(text, lang).not.toMatch(/HandyPay|Stripe|\b(?:card|cartão|carte|tarjeta)\b|(?:bank transfer|transferência bancária|virement|transferencia bancaria)/i);
      const payments = privacy.filter((text) => /HandyPay/.test(text) && /Stripe/.test(text));
      for (const text of payments) expect(text, lang).not.toMatch(/HIMMIH Ads/);
    }
  });

  it('tells, in every language, that the payment page of HandyPay and Stripe may set its own cookies (L8-14)', () => {
    for (const lang of LANGS) {
      expect(pageTexts(SITE_PAGES.cookies[lang]).filter((text) => /HandyPay/.test(text)).length, lang).toBeGreaterThan(0);
    }
  });

  it('dates the Privacy and Cookies pages on their own, so the accessibility page is not re-dated', () => {
    expect(PAGE_UPDATED.privacy).toBe(PRIVACY_UPDATED);
    expect(PAGE_UPDATED.terms).toBe(TERMS_UPDATED);
    expect(PAGE_UPDATED.cookies).toBe(COOKIES_UPDATED);
    expect(PAGE_UPDATED.accessibility).toBe(LEGAL_UPDATED);
    expect(PRIVACY_UPDATED > LEGAL_UPDATED).toBe(true);
    expect(COOKIES_UPDATED > LEGAL_UPDATED).toBe(true);
  });

  it('says that nothing is sold: not the data, not a guarantee of visas or jobs', () => {
    const noSale: Record<(typeof LANGS)[number], RegExp> = {
      pt: /Não vendemos os seus dados pessoais/,
      en: /We do not sell your personal data/,
      fr: /Nous ne vendons pas vos données personnelles/,
      es: /No vendemos sus datos personales/,
    };
    for (const lang of LANGS) {
      expect(pageTexts(SITE_PAGES.privacy[lang]).join(' '), lang).toMatch(noSale[lang]);
    }
  });

  it('states the retention periods the database enforces', () => {
    for (const lang of LANGS) {
      const privacy = pageTexts(SITE_PAGES.privacy[lang]).join(' ');
      expect(privacy, lang).toMatch(/\b90\b/);
      expect(privacy, lang).toMatch(/\b120\b/);
      expect(privacy, lang).toMatch(/\b45\b/);
    }
  });
});

describe('the founder photo', () => {
  const photos = SITE_SLUGS.flatMap((slug) => LANGS.flatMap((lang) => SITE_PAGES[slug][lang].sections.flatMap((section) => section.blocks)))
    .flatMap((block) => (block.type === 'person' ? [block.image] : []));

  it('is a file that exists, with the size and alternative text the page declares', () => {
    expect(photos.length).toBeGreaterThan(0);
    for (const image of photos) {
      expect(image.src).toMatch(/^\/people\/[a-z0-9-]+\.jpg$/);
      expect(fs.existsSync(path.resolve('public', image.src.slice(1))), image.src).toBe(true);
      expect(image.alt.length).toBeGreaterThan(10);
      expect(image.width).toBeGreaterThan(0);
      expect(image.height).toBeGreaterThan(0);
    }
  });

  it('is not the only copy: no JPEG anywhere in public/ — whatever its file name says — tells where it was taken', () => {
    // The photo the About page used to show was a JPEG named .png whose EXIF held a GPS location.
    // Every file in public/ is world-readable, so none may carry one.
    const jpegs = publishedFiles('public').filter((file) => {
      const head = fs.readFileSync(file).subarray(0, 3);
      return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    });
    expect(jpegs.length).toBeGreaterThan(0);
    for (const file of jpegs) expect(jpegHasGpsLocation(fs.readFileSync(file)), file).toBe(false);
  });

  it('carries no EXIF, GPS, XMP or editor metadata — it is a public page', () => {
    for (const image of new Set(photos.map((photo) => photo.src))) {
      const file = fs.readFileSync(path.resolve('public', image.slice(1)));
      expect(jpegMetadataSegments(file), image).toEqual([]);
    }
  });
});
