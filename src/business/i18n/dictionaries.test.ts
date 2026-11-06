/**
 * The Business dictionaries must stay interchangeable, and every key the code asks for must
 * exist — `t()` returns the raw key for anything missing, which would ship "members.title" on screen.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import en from './en';
import es from './es';
import fr from './fr';
import pt from './pt';
import sw from './sw';
import { BUSINESS_LANGUAGES } from './language';
import { BUSINESS_NAV } from '../nav';
import { INVITABLE_ROLES, ORG_ROLES, ORG_TYPES } from '../types';
import {
  MARKET_CATEGORIES, MARKET_CONDITIONS, MARKET_CURRENCIES, MARKET_DELIVERY_METHODS, MARKET_LISTING_STATUSES, MARKET_ORDER_STATUSES,
  MARKET_PRESET_IMAGES,
} from '../../market/vocabulary';

const DICTIONARIES = { en, pt, es, fr, sw } as const;
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const ROOT = path.join(process.cwd(), 'src/business');

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'i18n' ? [] : sources(full);
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.test.ts') ? [full] : [];
  });
}

describe('Business dictionaries', () => {
  const reference = Object.keys(en).sort();

  it('has one dictionary for every language the switcher offers', () => {
    expect(Object.keys(DICTIONARIES).sort()).toEqual([...BUSINESS_LANGUAGES].sort());
  });

  it.each(Object.entries(DICTIONARIES))('%s holds exactly the English keys', (_, dictionary) => {
    expect(Object.keys(dictionary).sort()).toEqual(reference);
  });

  it.each(Object.entries(DICTIONARIES))('%s has no empty strings', (_, dictionary) => {
    expect(Object.entries(dictionary).filter(([, value]) => !value.trim()).map(([key]) => key)).toEqual([]);
  });

  it.each(Object.entries(DICTIONARIES))('%s keeps every {placeholder} of the English string', (_, dictionary) => {
    expect(reference.filter((key) => placeholders(dictionary[key]).join() !== placeholders(en[key]).join())).toEqual([]);
  });

  it('defines every literal key used in the code', () => {
    const used = new Set<string>();
    for (const file of sources(ROOT)) {
      const code = fs.readFileSync(file, 'utf8');
      for (const match of code.matchAll(/\bt\(\s*'([^']+)'/g)) used.add(match[1]);
      for (const match of code.matchAll(/'(form\.error\.[A-Za-z]+)'/g)) used.add(match[1]);
    }
    for (const item of BUSINESS_NAV) used.add(item.label);
    expect([...used].filter((key) => !(key in en)).sort()).toEqual([]);
  });

  it('defines every key built from a value', () => {
    const built = [
      ...ORG_ROLES.map((r) => `role.${r}`), ...ORG_ROLES.map((r) => `roleHint.${r}`), ...INVITABLE_ROLES.map((r) => `roleHint.${r}`),
      ...ORG_TYPES.map((type) => `orgType.${type}`),
      ...['UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED'].map((s) => `verification.${s}`),
      'orgStatus.suspended', 'orgStatus.closed',
      ...['organizations', 'team', 'talent', 'market', 'partners'].flatMap((k) => [`landing.feature.${k}.title`, `landing.feature.${k}.body`]),
      ...['identity', 'verified', 'private'].flatMap((k) => [`landing.principle.${k}.title`, `landing.principle.${k}.body`]),
      ...['verify', 'invite', 'page'].flatMap((k) => [`overview.step.${k}.title`, `overview.step.${k}.body`]),
      ...['talent', 'market', 'partners', 'ads', 'relocation'].flatMap((k) => [`product.${k}.title`, `product.${k}.body`, `product.${k}.soon`]),
      // HIMMIH BUY (src/business/market/*): statuses, categories and the words built from a value.
      ...MARKET_LISTING_STATUSES.map((s) => `market.status.${s}`),
      ...MARKET_LISTING_STATUSES.filter((s) => s !== 'draft' && s !== 'sold_out').map((s) => `market.action.${s}`),
      ...MARKET_ORDER_STATUSES.map((s) => `market.orderStatus.${s}`),
      ...MARKET_ORDER_STATUSES.filter((s) => s !== 'paid').map((s) => `market.orderAction.${s}`),
      ...MARKET_CATEGORIES.map((c) => `market.category.${c.id}`),
      ...MARKET_CONDITIONS.map((c) => `market.condition.${c}`),
      // The listing form (ListingEditor): the currency list and the preset covers' names.
      ...MARKET_CURRENCIES.map((c) => `market.currency.${c.id}`),
      ...MARKET_PRESET_IMAGES.map((p) => `market.preset.${p.category}`),
      ...MARKET_DELIVERY_METHODS.map((m) => `market.deliveryMethod.${m}`),
      ...['shippingMax', 'errShippingInvalid', 'errShippingDuplicate'].map((k) => `market.sell.${k}`),
      'settings.business.market.enabled',
      // Relocation (HIMMIH Business product) cases (src/business/relocation/*): the words built from a value.
      'settings.business.relocation.enabled',
      ...['intake', 'assessment', 'visa', 'relocation', 'arrived'].map((s) => `relocation.stage.${s}`),
      ...['open', 'on_hold', 'closed'].map((s) => `relocation.status.${s}`),
      ...['none', 'invited', 'linked', 'declined', 'revoked'].map((s) => `relocation.link.${s}`),
      ...['todo', 'in_progress', 'done'].map((s) => `relocation.taskStatus.${s}`),
      ...['created', 'updated', 'stage_changed', 'status_changed', 'task_added', 'task_updated', 'note', 'invited', 'linked', 'declined', 'unlinked'].map((k) => `relocation.event.${k}`),
      ...['planning', 'passport', 'gather_documents', 'apply_visa', 'interview_biometrics', 'consular_review', 'receive_visa', 'prepare_trip', 'checkin_boarding', 'immigration_destination', 'country_entry'].map((s) => `relocation.journeyStage.${s}`),
      ...['APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER', 'HIRED', 'REJECTED', 'WITHDRAWN'].map((s) => `talent.stage.${s}`),
      ...['APPLIED', 'STAGE_CHANGED', 'NOTE_ADDED', 'INTERVIEW_SCHEDULED', 'INTERVIEW_CANCELLED', 'CV_VIEWED', 'WITHDRAWN'].map((k) => `talent.event.${k}`),
      ...['DRAFT', 'OPEN', 'PAUSED', 'CLOSED'].map((s) => `talent.status.${s}`),
      ...['publish', 'OPEN', 'PAUSED', 'CLOSED'].map((a) => `talent.action.${a}`),
      ...['FULL_TIME', 'PART_TIME', 'CONTRACT', 'TEMPORARY', 'INTERNSHIP', 'VOLUNTEER'].map((v) => `talent.type.${v}`),
      ...['ONSITE', 'HYBRID', 'REMOTE'].map((v) => `talent.workplace.${v}`),
      ...['HOUR', 'MONTH', 'YEAR'].map((v) => `talent.period.${v}`),
      ...['VIDEO', 'PHONE', 'ONSITE'].map((v) => `talent.mode.${v}`),
      // Plans (src/business/plans/*): the switches, the gated features and how a payment was made.
      'settings.business.plans.enabled', 'settings.business.plans.cardPayments.enabled',
      ...['members', 'jobs', 'talents', 'panfilo'].map((f) => `plan.feature.${f}`),
      ...['card', 'transfer', 'staff'].map((s) => `plan.source.${s}`),
      'admin.plans.approveBody', 'admin.plans.rejectBody', 'admin.tab.plans',
      // Panfilo.ai for business (src/business/panfilo/*): its switch, the suggestions, the errors a turn
      // can end in, the salary period on a job card and the Administration tab.
      'settings.business.panfilo.enabled', 'admin.tab.panfilo',
      ...['sales', 'audience', 'marketing', 'job', 'offer', 'report'].map((k) => `panfilo.suggest.${k}`),
      ...['busy', 'limit', 'compliance', 'session', 'refused', 'invalid', 'unavailable', 'upstream', 'timeout', 'interrupted', 'empty', 'network', 'suspended']
        .map((k) => `panfilo.error.${k}`),
      ...['HOUR', 'MONTH', 'YEAR'].map((v) => `panfilo.card.period.${v}`),
    ];
    expect(built.filter((key) => !(key in en))).toEqual([]);
  });

  it('labels every audit action the database writes', () => {
    const sql = fs.readdirSync(path.join(process.cwd(), 'supabase/migrations'))
      .filter((name) => name.includes('_himmih_business_'))
      .map((name) => fs.readFileSync(path.join(process.cwd(), 'supabase/migrations', name), 'utf8')).join('\n');
    // The action argument of every business_audit(...) call: the text up to its organization id.
    const actions = new Set<string>();
    for (const call of sql.matchAll(/business_audit\(([\s\S]*?),\s*(?:p_|v_|null)/g)) {
      for (const code of call[1].matchAll(/'([a-z_]+\.[a-z_.]+)'/g)) actions.add(code[1]);
    }
    expect(actions.size).toBeGreaterThan(10);
    for (const staffOnly of ['staff.queue_viewed', 'setting.updated']) actions.delete(staffOnly);
    expect([...actions].filter((code) => !(`audit.action.${code}` in en)).sort()).toEqual([]);
  });
});
