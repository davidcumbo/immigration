/**
 * Server messages are translated by their English text (serverErrors.ts). That only stays true if
 * the catalogue knows every sentence the server can send — these tests read the sources of those
 * sentences (the migrations and worker/ads) and fail when one is missing, so a new or reworded
 * server message cannot reach a reader untranslated unnoticed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { formatMoney } from '../format';
import en from './en';
import fr from './fr';
import pt from './pt';
import sw from './sw';
import { setActiveAdsLanguage } from './runtime';
import { SERVER_MESSAGES, serverKey, translateServerError } from './serverErrors';

const ROOT = process.cwd();
const read = (dir: string, pattern: RegExp) => fs.readdirSync(path.join(ROOT, dir))
  .filter((name) => pattern.test(name))
  .map((name) => fs.readFileSync(path.join(ROOT, dir, name), 'utf8'));
const migrations = read('supabase/migrations', /\.sql$/);
const workerAds = read('worker/ads', /\.ts$/).filter((source) => !source.includes('vitest'));

/** How the Worker passes an SQL message on: "ads: " stripped, first letter capitalised. */
const asWorkerSends = (sql: string) => sql.charAt(0).toUpperCase() + sql.slice(1);

describe('server message catalogue', () => {
  beforeEach(() => setActiveAdsLanguage('pt', pt));

  it('knows every message an Ads SQL function raises', () => {
    const raised = new Set(migrations.flatMap((sql) => [...sql.matchAll(/raise exception 'ads: ([^']*)'/g)].map((m) => m[1])));
    expect(raised.size).toBeGreaterThan(100);
    expect([...raised].filter((message) => !SERVER_MESSAGES.includes(message))).toEqual([]);
  });

  it('knows every message the Ads Worker writes itself', () => {
    const written = new Set(workerAds.flatMap((source) => [...source.matchAll(/(?:error: |AdsHttpError\([^,()]+, )"([^"]{4,})"/g)].map((m) => m[1])));
    expect(written.size).toBeGreaterThan(5);
    // Translated means the Portuguese result differs from the English input.
    expect([...written].filter((message) => translateServerError(message) === message)).toEqual([]);
  });

  it('gives every catalogued message a key that every dictionary has', () => {
    const missing = SERVER_MESSAGES.map(serverKey).filter((key) => !(key in en));
    expect(missing).toEqual([]);
  });

  it('translates a message as the Worker sends it, capitalised and without the prefix', () => {
    expect(translateServerError(asWorkerSends('insufficient balance'))).toBe('Saldo insuficiente.');
    expect(translateServerError('Your session has expired. Sign in again.')).toBe('A sua sessão expirou. Inicie sessão novamente.');
  });

  it('re-formats the values the database put in the sentence', () => {
    expect(translateServerError('Deposits must be between 2000 and 1000000 cents'))
      .toBe(`Os depósitos têm de estar entre ${formatMoney(2000)} e ${formatMoney(1000000)}.`);
    setActiveAdsLanguage('fr', fr);
    expect(translateServerError('This content breaks HIMMIH advertising policy (FAKE_DOCUMENTS, PHISHING)'))
      .toBe('Ce contenu enfreint la politique publicitaire de HIMMIH TRIP (faux documents, hameçonnage).');
  });

  it('translates into Kiswahili too, values re-formatted the same way', () => {
    setActiveAdsLanguage('sw', sw);
    expect(translateServerError(asWorkerSends('insufficient balance'))).toBe('Salio halitoshi.');
    expect(translateServerError('Deposits must be between 2000 and 1000000 cents'))
      .toBe(`Amana lazima ziwe kati ya ${formatMoney(2000)} na ${formatMoney(1000000)}.`);
  });

  it('shows a message it does not know exactly as the server wrote it', () => {
    expect(translateServerError('Something brand new happened')).toBe('Something brand new happened');
  });
});

describe('activity log action names', () => {
  it('names every action the Ads SQL writes to the audit log', () => {
    // A complete literal is followed by the next argument; `'moderation.campaign_' || …` is not.
    const literal = migrations.flatMap((sql) => [...sql.matchAll(/ads_audit\(\s*'([a-z_]+\.[a-z_]+)'\s*,/g)].map((m) => m[1]));
    // Built at runtime: 'moderation.campaign_' || lower(p_decision), 'billing.' || lower(p_type).
    const built = ['approved', 'limited', 'rejected'].map((d) => `moderation.campaign_${d}`)
      .concat(['credit', 'adjustment', 'refund'].map((type) => `billing.${type}`));
    const actions = new Set([...literal, ...built]);
    expect(actions.size).toBeGreaterThan(20);
    expect([...actions].filter((action) => !(`audit.${action}` in en))).toEqual([]);
  });
});
