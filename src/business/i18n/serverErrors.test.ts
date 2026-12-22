import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import en from './en';
import pt from './pt';
import sw from './sw';
import { SERVER_MESSAGES, serverKey, translateServerError } from './serverErrors';
import { setActiveBusinessLanguage } from './runtime';

const ROOT = process.cwd();

describe('Business server messages', () => {
  it('catalogues every message the Business SQL and Worker can show', () => {
    const sql = [
      ...fs.readdirSync(path.join(ROOT, 'supabase/migrations')).filter((name) => name.includes('_himmih_business_')),
      '20261222210000_trust_business_gates.sql',
    ].map((name) => fs.readFileSync(path.join(ROOT, 'supabase/migrations', name), 'utf8')).join('\n');
    const fromSql = [...sql.matchAll(/raise exception 'business: ([^']+)'/g)].map((m) => m[1]);
    const worker = fs.readFileSync(path.join(ROOT, 'worker/business/api.ts'), 'utf8');
    const fromWorker = [
      ...[...worker.matchAll(/BusinessHttpError\(\d+, "([^"]+)"/g)].map((m) => m[1]),
      ...[...worker.matchAll(/error: "([^"]+)"/g)].map((m) => m[1]),
    ];
    // "not found" (SQL) and "Not found." (Worker) are one message and one key.
    const known = new Set(SERVER_MESSAGES.map(serverKey));
    expect([...new Set([...fromSql, ...fromWorker])].filter((message) => !known.has(serverKey(message))).sort()).toEqual([]);
  });

  it('has a translation for every catalogued message', () => {
    expect(SERVER_MESSAGES.map(serverKey).filter((key) => !(key in en))).toEqual([]);
  });

  describe('translation', () => {
    beforeAll(() => setActiveBusinessLanguage('pt', pt));

    it('translates the capitalised sentence the Worker forwards', () => {
      expect(translateServerError('Enter a valid tax ID for the selected country')).toBe('Indique um NIF válido para o país escolhido.');
      expect(translateServerError('Not found.')).toBe('Não encontrado.');
    });

    it('translates into Kiswahili too', () => {
      setActiveBusinessLanguage('sw', sw);
      expect(translateServerError('Enter a valid tax ID for the selected country')).toBe('Weka namba sahihi ya mlipakodi kwa nchi iliyochaguliwa.');
      expect(translateServerError('Not found.')).toBe('Haikupatikana.');
      setActiveBusinessLanguage('pt', pt);
    });

    it('shows an unknown message unchanged rather than hiding it', () => {
      expect(translateServerError('A brand new server message')).toBe('A brand new server message');
    });
  });
});
