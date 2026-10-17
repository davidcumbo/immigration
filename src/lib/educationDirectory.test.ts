import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';
import { costTier, loadInstitutions, normalizeInstitutions, officialLink, type Institution } from './educationDirectory';

const base: Institution = {
  id: '1', name: 'Universidade de Coimbra', category: 'superior', description: 'x', country: 'Portugal', city: 'Coimbra',
  price_level: '€€', official_link: 'https://www.uc.pt', amenities: [], admission_requirements: [], application_dates: '',
  contact_email: 'geral@uc.pt', phone: '+351 239 859 900',
};

// The owner, 2026-10-17: "protegido contra ataques para ninguém mudar links ou editar nomes das instituições".
describe('the institutions directory keeps its names and links safe', () => {
  it('draws a link only for a plain web address, and shows where it goes', () => {
    expect(officialLink('https://www.uc.pt')).toEqual({ href: 'https://www.uc.pt/', host: 'uc.pt' });
    expect(officialLink('http://www.boun.edu.tr')).toEqual({ href: 'http://www.boun.edu.tr/', host: 'boun.edu.tr' });
    for (const bad of ['https://www.ecole Moser.nantes.fr', 'javascript:alert(1)', 'data:text/html,x', 'https://user:pw@uc.pt', 'https://uc.pt:8443', '//uc.pt', 'uc.pt', 'https://localhost', 'https://127.0.0.1', '', null, 42]) {
      expect(officialLink(bad), String(bad)).toBeNull();
    }
  });

  it('freezes every institution, its link and its lists: nothing on the page can rename or repoint one', () => {
    const [entry] = normalizeInstitutions([{ ...base, amenities: ['Biblioteca'] }]);
    expect(Object.isFrozen(entry)).toBe(true);
    expect(Object.isFrozen(entry.link)).toBe(true);
    expect(Object.isFrozen(entry.amenities)).toBe(true);
    expect(() => { (entry as { name: string }).name = 'Outra'; }).toThrow();
    expect(() => { (entry.link as { href: string }).href = 'https://evil.example'; }).toThrow();
  });

  it('lists an institution once, and an e-mail or phone that is not one is never a link', () => {
    const entries = normalizeInstitutions([base, { ...base, id: '2' }, { ...base, id: '3', city: 'Lisboa', contact_email: 'not an email', phone: 'javascript:1' }]);
    expect(entries.map((entry) => entry.id)).toEqual(['1', '3']);
    expect(entries[1]).toMatchObject({ email: null, phone: null });
  });

  it('gives every cost, in any currency, one comparable level', () => {
    expect([costTier('Grátis'), costTier('Grátis/€€'), costTier('Gratuito (via SUS/Parceria)')]).toEqual([0, 0, 0]);
    expect([costTier('€'), costTier('R$'), costTier('CVE$'), costTier('Subvencionado'), costTier('Acessível')]).toEqual([1, 1, 1, 1, 1]);
    expect([costTier('€€'), costTier('R$$'), costTier('££'), costTier('₹₹')]).toEqual([2, 2, 2, 2]);
    expect([costTier('€€€'), costTier('$$$'), costTier('¥¥¥')]).toEqual([3, 3, 3]);
    expect([costTier('€€€€'), costTier('C$$$$'), costTier('££££')]).toEqual([4, 4, 4]);
  });

  it('the shipped list: no repeated institution, and every link it keeps is a safe web address', async () => {
    const entries = await loadInstitutions();
    expect(entries.length).toBeGreaterThan(900);
    const keys = entries.map((entry) => `${entry.name.toLocaleLowerCase()}|${entry.city.toLocaleLowerCase()}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(entries.length);
    for (const entry of entries) {
      if (entry.link) expect(officialLink(entry.link.href)?.href).toBe(entry.link.href);
    }
  });
});

// The owner, 2026-10-17: "aumente mais instituições que aceitam muito estrangeiro africanos e que realmente
// existem, seguindo o padrão. Aumente mais de 100, não pode pesar a plataforma".
describe('the institutions that receive many students from Africa', () => {
  it('adds more than 100 new ones, each with its official site and none already listed', async () => {
    const { africanFriendlyInstitutions } = await import('../data/africanFriendlyInstitutions');
    const { mockInstitutions } = await import('../data/mockEducationData');
    expect(africanFriendlyInstitutions.length).toBeGreaterThan(100);
    const host = (href: string) => officialLink(href)?.host;
    const listed = new Set(mockInstitutions.map((entry) => host(entry.official_link)));
    const names = new Set(mockInstitutions.map((entry) => entry.name.toLocaleLowerCase()));
    for (const entry of africanFriendlyInstitutions) {
      expect(officialLink(entry.official_link), entry.name).not.toBeNull();
      expect(listed.has(host(entry.official_link)), entry.name).toBe(false);
      expect(names.has(entry.name.toLocaleLowerCase()), entry.name).toBe(false);
      // Nothing invented: no contact or date it does not know.
      expect([entry.contact_email, entry.phone, entry.application_dates]).toEqual(['', '', '']);
    }
    expect(new Set(africanFriendlyInstitutions.map((entry) => host(entry.official_link))).size).toBe(africanFriendlyInstitutions.length);
    const all = await loadInstitutions();
    expect(all.length).toBeGreaterThan(1100);
  });
});

// The owner, 2026-10-17: "ponha também universidades africanas de renome, ponha mais de 200; só aumenta o
// que ainda não existe aí".
describe('the renowned universities of Africa', () => {
  it('adds more than 200, none already in the other lists, each with its official site', async () => {
    const { africanUniversities } = await import('../data/africanUniversities');
    const { africanFriendlyInstitutions } = await import('../data/africanFriendlyInstitutions');
    const { mockInstitutions } = await import('../data/mockEducationData');
    expect(africanUniversities.length).toBeGreaterThan(200);
    const host = (href: string) => officialLink(href)?.host;
    const earlier = [...mockInstitutions, ...africanFriendlyInstitutions];
    const hosts = new Set(earlier.map((entry) => host(entry.official_link)));
    const names = new Set(earlier.map((entry) => entry.name.toLocaleLowerCase()));
    for (const entry of africanUniversities) {
      expect(officialLink(entry.official_link), entry.name).not.toBeNull();
      expect(hosts.has(host(entry.official_link)), entry.name).toBe(false);
      expect(names.has(entry.name.toLocaleLowerCase()), entry.name).toBe(false);
      expect([entry.contact_email, entry.phone, entry.application_dates]).toEqual(['', '', '']);
    }
    expect(new Set(africanUniversities.map((entry) => host(entry.official_link))).size).toBe(africanUniversities.length);
    expect(new Set(africanUniversities.map((entry) => entry.name)).size).toBe(africanUniversities.length);
    expect((await loadInstitutions()).length).toBeGreaterThan(1350);
  });
});

// The owner, 2026-10-17: the page "está a colar e travar ou fazer navegação intermediária"; "não pode pesar".
describe('/education stays light and leaves in one step', () => {
  const PAGE = readSource('src/pages/EducationPage.tsx');

  it('loads the list in its own chunk, after the page, and draws 30 rows at a time without animation', () => {
    expect(PAGE).not.toMatch(/from '\.\.\/data\//);
    expect(PAGE).toContain('loadInstitutions().then(setEntries');
    expect(readSource('src/lib/educationDirectory.ts')).toContain("import('../data/mockEducationData')");
    expect(PAGE).toContain('const PAGE_SIZE = 30;');
    expect(PAGE).toContain('results.slice(0, shown)');
    expect(PAGE).not.toMatch(/motion\/react/);
  });

  it('a filter replaces the address instead of adding a step to Back', () => {
    expect(PAGE).toContain("setParams(value === 'all' ? {} : { category: value }, { replace: true })");
    const calls = PAGE.split('\n').filter((line) => line.includes('setParams('));
    expect(calls.length).toBeGreaterThan(0);
    for (const line of calls) expect(line).toContain('{ replace: true })');
  });

  it('opens an institution site only as a separate, unreferred, unfollowed tab', () => {
    const links = PAGE.match(/<a href=\{safeExternalHref\(entry\.link\.href\)\}[^>]*>/g) ?? [];
    expect(links.length).toBe(2);
    for (const link of links) expect(link).toContain('rel="noopener noreferrer nofollow" referrerPolicy="no-referrer"');
  });
});
