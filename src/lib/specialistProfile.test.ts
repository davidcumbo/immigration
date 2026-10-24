import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('./supabase', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }));

import {
  PROFILE_BASE_TABS,
  SPECIALIST_REFUSAL_KEYS,
  SPECIALIST_SUMMARY_COLUMNS,
  SPECIALIST_TABS,
  describeSpecialistError,
  isActiveSpecialist,
  PROFILE_ROW_SIZE,
  isProfileTabId,
  profileRow,
  registerSpecialist,
  specialistTabs,
  updateSpecialist,
  type SpecialistRegistration,
  type SpecialistSummary,
} from './specialistProfile';

const NOW = Date.parse('2026-10-22T12:00:00.000Z');
const PAST = '2026-10-01T00:00:00.000Z';
const FUTURE = '2027-01-01T00:00:00.000Z';

const summary = (over: Partial<SpecialistSummary> = {}): SpecialistSummary => ({
  id: 'b1', owner_id: 'u1', public_id: 'ana', status: 'active', categories: ['lawyer'], category: null,
  address: 'Lisboa', email: 'ana@example.com', phone: '+351 910 000 000', continent_id: 'c-eu', country_id: 'c-pt',
  is_verified: false, admin_message: null, deactivated_until: null, ...over,
});

const registration = (): SpecialistRegistration => ({
  categories: ['lawyer', 'visaSpecialist'], continentId: 'c-eu', countryId: 'c-pt', address: 'Lisboa', email: null, phone: null,
});

beforeEach(() => rpc.mockReset());

describe('what every read of a specialist shares', () => {
  it('names the professional facts only — never the identity, which is the profile’s', () => {
    expect(SPECIALIST_SUMMARY_COLUMNS.split(', ')).toEqual([
      'id', 'owner_id', 'public_id', 'status', 'categories', 'category', 'address', 'email', 'phone',
      'continent_id', 'country_id', 'is_verified', 'admin_message', 'deactivated_until',
    ]);
    for (const identity of ['name', 'business_name', 'logo_url', 'cover_url', 'cover_background_id', 'bio']) {
      expect(SPECIALIST_SUMMARY_COLUMNS.split(', '), identity).not.toContain(identity);
    }
  });
});

describe('isActiveSpecialist — business_is_listed in the browser', () => {
  it('is listed when approved and not deactivated for the time being', () => {
    expect(isActiveSpecialist(summary(), NOW)).toBe(true);
    expect(isActiveSpecialist(summary({ deactivated_until: PAST }), NOW)).toBe(true);
    // The two views hand over listed pages without the deadline column.
    expect(isActiveSpecialist({ status: 'active' }, NOW)).toBe(true);
  });

  it('is not listed while pending, refused, deactivated or absent — nor under a deadline it cannot read', () => {
    expect(isActiveSpecialist(null, NOW)).toBe(false);
    expect(isActiveSpecialist(undefined, NOW)).toBe(false);
    expect(isActiveSpecialist(summary({ status: 'pending' }), NOW)).toBe(false);
    expect(isActiveSpecialist(summary({ status: 'rejected' }), NOW)).toBe(false);
    expect(isActiveSpecialist(summary({ status: 'deactivated', deactivated_until: FUTURE }), NOW)).toBe(false);
    expect(isActiveSpecialist(summary({ deactivated_until: FUTURE }), NOW)).toBe(false);
    expect(isActiveSpecialist(summary({ deactivated_until: 'not a date' }), NOW)).toBe(false);
  });
});

describe('specialistTabs', () => {
  const base = [...PROFILE_BASE_TABS];

  it('a plain profile, a pending page and a deactivated page show the base four — to the owner too', () => {
    expect(specialistTabs(null, { isOwner: false }, NOW)).toEqual(base);
    expect(specialistTabs(undefined, { isOwner: true }, NOW)).toEqual(base);
    expect(specialistTabs(summary({ status: 'pending' }), { isOwner: true }, NOW)).toEqual(base);
    expect(specialistTabs(summary({ status: 'rejected' }), { isOwner: true }, NOW)).toEqual(base);
    expect(specialistTabs(summary({ deactivated_until: FUTURE }), { isOwner: true }, NOW)).toEqual(base);
  });

  it('a listed specialist adds services, Shorts and reviews, in the order the header draws them', () => {
    expect(specialistTabs({ ...summary(), has_menu: false }, { isOwner: false }, NOW))
      .toEqual([...base, 'services', 'shorts', 'reviews']);
    expect(SPECIALIST_TABS).toEqual(['services', 'shorts', 'reviews', 'menu']);
  });

  it('the menu tab appears when the page has a menu, and always for the owner, who makes it', () => {
    expect(specialistTabs({ ...summary(), has_menu: true }, { isOwner: false }, NOW)).toEqual([...base, ...SPECIALIST_TABS]);
    // The owner's own row (useHubBusinessProfile) carries no has_menu at all.
    expect(specialistTabs(summary(), { isOwner: true }, NOW)).toEqual([...base, ...SPECIALIST_TABS]);
    expect(specialistTabs(summary(), { isOwner: false }, NOW)).not.toContain('menu');
  });

  it('hands over a fresh list each time, never the shared constant', () => {
    const first = specialistTabs(null, { isOwner: false }, NOW);
    first.push('menu');
    expect(specialistTabs(null, { isOwner: false }, NOW)).toEqual(base);
    expect(PROFILE_BASE_TABS).toEqual(['posts', 'about', 'reposts', 'journey']);
  });
});

describe('registerSpecialist', () => {
  it('sends the six arguments — null contacts included, since the function declares no defaults', async () => {
    rpc.mockResolvedValue({ data: { id: 'b1', status: 'pending' }, error: null });
    await expect(registerSpecialist(registration())).resolves.toEqual({ id: 'b1', status: 'pending' });
    expect(rpc).toHaveBeenCalledWith('specialist_register', {
      p_categories: ['lawyer', 'visaSpecialist'], p_continent_id: 'c-eu', p_country_id: 'c-pt', p_address: 'Lisboa', p_email: null, p_phone: null,
    });
  });

  it('throws the database refusal as it came, hint and all', async () => {
    const refusal = { code: '22023', message: 'specialist_register', hint: 'profile_incomplete' };
    rpc.mockResolvedValue({ data: null, error: refusal });
    await expect(registerSpecialist(registration())).rejects.toBe(refusal);
  });

  it('refuses an answer the contract does not describe', async () => {
    rpc.mockResolvedValue({ data: { id: 'b1' }, error: null });
    await expect(registerSpecialist(registration())).rejects.toThrow('registerSpecialist: unexpected row');
  });
});

describe('updateSpecialist', () => {
  it('sends the patch as given and returns the row as saved, checked key by key', async () => {
    rpc.mockResolvedValue({ data: summary({ address: 'Porto' }), error: null });
    await expect(updateSpecialist({ address: 'Porto' })).resolves.toEqual(summary({ address: 'Porto' }));
    expect(rpc).toHaveBeenCalledWith('specialist_update', { p_patch: { address: 'Porto' } });
  });

  it('refuses a row with a key of the wrong shape rather than showing half of it', async () => {
    rpc.mockResolvedValue({ data: { ...summary(), is_verified: 'yes' }, error: null });
    await expect(updateSpecialist({})).rejects.toThrow('parseSpecialistSummary: unexpected is_verified');
    rpc.mockResolvedValue({ data: { ...summary(), categories: ['lawyer', 3] }, error: null });
    await expect(updateSpecialist({})).rejects.toThrow('parseSpecialistSummary: unexpected categories');
    rpc.mockResolvedValue({ data: { ...summary(), email: undefined }, error: null });
    await expect(updateSpecialist({})).rejects.toThrow('parseSpecialistSummary: unexpected email');
  });
});

describe('profileRow — five circles at most, the rest in the "…" menu', () => {
  const specialistTabsAll = ['posts', 'about', 'reposts', 'journey', 'services', 'shorts', 'reviews', 'menu'] as const;
  const onComputer = specialistTabsAll.filter((id) => id !== 'about');
  const memberTabs = ['posts', 'about', 'reposts', 'journey'] as const;
  const circles = (actions: number, split: { row: string[] }) => actions + split.row.length;

  // The owner, 2026-10-24: "Editar" and the Hub live in the "…" menu; Shorts and Reposts are circles.
  it('the owner of a page: five tabs — journey, posts, services, Shorts and reposts', () => {
    const split = profileRow(onComputer, { actions: 0, isOwner: true, isSpecialist: true, open: 'journey' });
    expect(split.row).toEqual(['posts', 'reposts', 'journey', 'services', 'shorts']);
    expect(split.menu).toEqual(['reviews', 'menu']);
    expect(circles(0, split)).toBe(5);
    // On a phone "Sobre" waits in the menu too.
    expect(profileRow(specialistTabsAll, { actions: 0, isOwner: true, isSpecialist: true, open: 'journey' }).menu)
      .toEqual(['about', 'reviews', 'menu']);
  });

  // "Mensagem" is the round control under the "…" button, not a circle of the row (the owner,
  // 2026-10-24), and every visitor gets the reposts in the row.
  it('a signed-in visitor to a specialist: Acompanhar, Marcar, then services, posts and reposts', () => {
    const split = profileRow(specialistTabsAll, { actions: 2, isOwner: false, isSpecialist: true, open: 'posts' });
    expect(split.row).toEqual(['posts', 'reposts', 'services']);
    expect(split.menu).toEqual(['about', 'journey', 'shorts', 'reviews', 'menu']);
  });

  it('a visitor with no session (no Acompanhar) gets the reviews as a fourth tab', () => {
    const split = profileRow(specialistTabsAll, { actions: 1, isOwner: false, isSpecialist: true, open: 'posts' });
    expect(split.row).toEqual(['posts', 'reposts', 'services', 'reviews']);
  });

  it('a member’s profile: their own shows every tab; a visitor sees every tab beside Acompanhar', () => {
    expect(profileRow(memberTabs, { actions: 0, isOwner: true, isSpecialist: false, open: 'journey' }).row).toEqual([...memberTabs]);
    expect(profileRow(memberTabs, { actions: 1, isOwner: false, isSpecialist: false, open: 'posts' }))
      .toEqual({ row: [...memberTabs], menu: [] });
    expect(profileRow(memberTabs.filter((id) => id !== 'about'), { actions: 1, isOwner: false, isSpecialist: false, open: 'posts' }))
      .toEqual({ row: ['posts', 'reposts', 'journey'], menu: [] });
  });

  it('the open tab is always a circle: chosen from the menu, it takes the place of the lowest-priority one', () => {
    const split = profileRow(specialistTabsAll, { actions: 2, isOwner: false, isSpecialist: true, open: 'reviews' });
    expect(split.row).toEqual(['posts', 'services', 'reviews']);
    expect(split.menu).toContain('reposts');
    expect(split.menu).not.toContain('reviews');
  });

  it('never draws more than five circles, and a tab is in the row or the menu, never both', () => {
    for (const actions of [0, 1, 2, 3]) {
      for (const open of specialistTabsAll) {
        for (const [isOwner, isSpecialist] of [[true, true], [false, true], [true, false], [false, false]] as const) {
          const tabs = isSpecialist ? specialistTabsAll : memberTabs;
          const split = profileRow(tabs, { actions, isOwner, isSpecialist, open });
          expect(actions + split.row.length).toBeLessThanOrEqual(PROFILE_ROW_SIZE);
          expect([...split.row, ...split.menu].sort()).toEqual([...tabs].sort());
        }
      }
    }
  });
});

describe('isProfileTabId', () => {
  it('knows every tab a profile can have, and nothing else — a remembered "saved" falls back', () => {
    for (const id of [...PROFILE_BASE_TABS, ...SPECIALIST_TABS]) expect(isProfileTabId(id)).toBe(true);
    for (const other of ['saved', '', 'Posts', null, undefined, 3]) expect(isProfileTabId(other)).toBe(false);
  });
});

describe('refusals', () => {
  it('maps every hint the two functions and the identity trigger can give to a message of its own', () => {
    expect(Object.keys(SPECIALIST_REFUSAL_KEYS).sort()).toEqual([
      'already_registered', 'invalid_categories', 'invalid_contact', 'invalid_location', 'invalid_patch',
      'profile_incomplete', 'rate_limited', 'specialist_identity_required',
    ]);
    for (const key of Object.values(SPECIALIST_REFUSAL_KEYS)) expect(key).toMatch(/^specialistErr/);
  });

  it('names the refusal by its hint, and gives the general message otherwise', () => {
    expect(describeSpecialistError({ code: '22023', hint: 'profile_incomplete' })).toBe('specialistErrProfileIncomplete');
    expect(describeSpecialistError({ code: '42501', hint: 'specialist_identity_required' })).toBe('specialistErrIdentityRequired');
    expect(describeSpecialistError({ code: '22023', hint: 'something_new' })).toBe('specialistErrGeneric');
    expect(describeSpecialistError({ code: 'PGRST301', hint: null })).toBe('specialistErrGeneric');
    expect(describeSpecialistError(new Error('offline'))).toBe('specialistErrGeneric');
    expect(describeSpecialistError(undefined)).toBe('specialistErrGeneric');
  });
});
