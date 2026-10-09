import { spawnSync } from 'node:child_process';
import { createHash, createHmac, pbkdf2Sync } from 'node:crypto';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SCRAM_ITERATIONS, SCRAM_SALT_BYTES, alterRoleStatement, checkPassword, deriveScram, formatVerifier,
  generatePassword, main, parseVerifier, saslprep, scramVerifier,
} from './scram-verifier.mjs';

const script = path.resolve('scripts/scram-verifier.mjs');
// Both streams matter here: the password goes to stderr, the verifier to stdout. `--check` takes the
// password from the environment only, so the spawn takes extra variables.
const spawn = (args, extraEnv = {}) => {
  const env = { ...process.env, ...extraEnv };
  delete env.HIMMIH_EDGE_PASSWORD;
  Object.assign(env, extraEnv);
  const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env });
  return { code: result.status, out: result.stdout ?? '', err: result.stderr ?? '' };
};
const xor = (a, b) => Buffer.from(a.map((byte, i) => byte ^ b[i]));

describe('scram-verifier', () => {
  // RFC 7677 section 3: username "user", password "pencil", the published salt and nonces. The
  // client proof and the server signature of that exchange are derived from exactly the keys
  // the verifier stores (StoredKey, ServerKey), so matching them is a known-answer test of the
  // whole derivation — no network, no Postgres needed.
  it('reproduces the RFC 7677 example exchange from its StoredKey and ServerKey', () => {
    const salt = Buffer.from('W22ZaJ0SNY7soEsUEjb6gQ==', 'base64');
    const keys = deriveScram('pencil', salt, 4096);
    const authMessage = [
      'n=user,r=rOprNGfwEbeRWgbNEkqO',
      'r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096',
      'c=biws,r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0',
    ].join(',');
    const clientSignature = createHmac('sha256', keys.storedKey).update(authMessage).digest();
    expect(xor(keys.clientKey, clientSignature).toString('base64')).toBe('dHzbZapWIk4jUhN+Ute9ytag9zjfMHgsqmmiz7AndVQ=');
    expect(createHmac('sha256', keys.serverKey).update(authMessage).digest('base64')).toBe('6rriTRBi23WpRR/wtup+mMhUZUn/dB5nLTJRsjl95G4=');
    expect(formatVerifier(keys)).toMatch(/^SCRAM-SHA-256\$4096:W22ZaJ0SNY7soEsUEjb6gQ==\$[A-Za-z0-9+/]+=*:[A-Za-z0-9+/]+=*$/);
  });

  it('matches an independent node:crypto derivation for a fixed password and salt', () => {
    const password = 'fixed-test-password-0123456789';
    const salt = Buffer.from('000102030405060708090a0b0c0d0e0f', 'hex');
    const salted = pbkdf2Sync(password, salt, 4096, 32, 'sha256');
    const clientKey = createHmac('sha256', salted).update('Client Key').digest();
    const storedKey = createHash('sha256').update(clientKey).digest();
    const serverKey = createHmac('sha256', salted).update('Server Key').digest();
    const verifier = scramVerifier(password, salt, 4096);
    expect(verifier).toBe(`SCRAM-SHA-256$4096:${salt.toString('base64')}$${storedKey.toString('base64')}:${serverKey.toString('base64')}`);
    const parsed = parseVerifier(verifier);
    expect(parsed.iterations).toBe(4096);
    expect(parsed.salt.equals(salt)).toBe(true);
    expect(parsed.storedKey.equals(storedKey)).toBe(true);
    expect(parsed.serverKey.equals(serverKey)).toBe(true);
  });

  it('generates a 32-byte base64url password and a verifier with a 16-byte salt and 4096 iterations', () => {
    const password = generatePassword();
    expect(password).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(password, 'base64url')).toHaveLength(32);
    expect(generatePassword()).not.toBe(password);
    const parsed = parseVerifier(scramVerifier(password));
    expect(SCRAM_ITERATIONS).toBe(4096);
    expect(SCRAM_SALT_BYTES).toBe(16);
    expect(parsed.iterations).toBe(4096);
    expect(parsed.salt).toHaveLength(16);
    expect(parsed.storedKey).toHaveLength(32);
    expect(parsed.serverKey).toHaveLength(32);
    expect(checkPassword(password, scramVerifier(password))).toBe(true);
    expect(checkPassword(`${password}x`, scramVerifier(password))).toBe(false);
  });

  it('refuses what it cannot derive faithfully: non-ASCII, empty, malformed verifiers', () => {
    expect(() => saslprep('pässword')).toThrow(/ASCII/);
    expect(() => scramVerifier('')).toThrow(/non-empty/);
    expect(() => scramVerifier('with space')).toThrow(/ASCII/);
    expect(() => parseVerifier('md5abc')).toThrow(/not a SCRAM-SHA-256 verifier/);
    expect(() => parseVerifier('SCRAM-SHA-256$4096:AAAA$AAAA:AAAA')).toThrow(/32 bytes/);
    expect(() => parseVerifier('SCRAM-SHA-256$0:AAAA$AAAA:AAAA')).toThrow(/iteration/);
    expect(alterRoleStatement('SCRAM-SHA-256$4096:x$y:z')).toBe("alter role himmih_edge password 'SCRAM-SHA-256$4096:x$y:z';");
    expect(() => alterRoleStatement('v', 'bad role')).toThrow(/identifier/);
  });

  it('prints the plaintext once to stderr and the verifier plus ALTER ROLE to stdout, with --check round-tripping', () => {
    const out = [];
    const err = [];
    expect(main([], { stdout: (l) => out.push(l), stderr: (l) => err.push(l) })).toBe(0);
    const password = err.find((l) => /^[A-Za-z0-9_-]{43}$/.test(l));
    expect(password).toBeDefined();
    expect(err.join('\n').split(password)).toHaveLength(2);
    expect(out.join('\n')).not.toContain(password);
    const statement = out.find((l) => l.startsWith('alter role himmih_edge password '));
    const verifier = /password '([^']+)';$/.exec(statement)[1];
    expect(verifier).toMatch(/^SCRAM-SHA-256\$4096:/);
    expect(checkPassword(password, verifier)).toBe(true);

    // The real executable, the way the runbook runs it.
    const generated = spawn([]);
    expect(generated.code).toBe(0);
    expect(generated.out).toMatch(/^# The verifier is what Postgres stores/m);
    expect(generated.out).toMatch(/^alter role himmih_edge password 'SCRAM-SHA-256\$4096:/m);
    const cliPassword = generated.err.split(/\r?\n/).find((l) => /^[A-Za-z0-9_-]{43}$/.test(l));
    const cliVerifier = /password '([^']+)';/.exec(generated.out)[1];
    expect(generated.out).not.toContain(cliPassword);
    expect(generated.out).toContain('HIMMIH_EDGE_PASSWORD=<password> node scripts/scram-verifier.mjs --check <verifier>');
    expect(spawn(['--check', cliVerifier], { HIMMIH_EDGE_PASSWORD: cliPassword }).out).toContain('match');
    const wrong = spawn(['--check', cliVerifier], { HIMMIH_EDGE_PASSWORD: `${cliPassword}1` });
    expect(wrong.code).toBe(1);
    expect(wrong.out).toContain('MISMATCH');
    expect(spawn(['--check', 'x'], { HIMMIH_EDGE_PASSWORD: cliPassword }).code).toBe(2);
    expect(spawn(['--bogus']).code).toBe(2);
    expect(spawn(['--help']).out).toContain('scram-verifier');
  });

  it('takes the password for --check from the environment only, never from the command line', () => {
    const out = [];
    const err = [];
    main([], { stdout: (l) => out.push(l), stderr: (l) => err.push(l) });
    const password = err.find((l) => /^[A-Za-z0-9_-]{43}$/.test(l));
    const verifier = /password '([^']+)';$/.exec(out.find((l) => l.startsWith('alter role')))[1];
    expect(main(['--check', verifier], { env: { HIMMIH_EDGE_PASSWORD: password }, stdout: () => {}, stderr: () => {} })).toBe(0);
    // The old shape — the plaintext as an argument — is refused before anything is derived.
    const refused = [];
    expect(main(['--check', password, verifier], { env: { HIMMIH_EDGE_PASSWORD: password }, stdout: () => {}, stderr: (l) => refused.push(l) })).toBe(2);
    expect(refused.join('\n')).toMatch(/never on the command line/);
    expect(refused.join('\n')).not.toContain(password);
    // No variable: usage, exit 2, nothing derived.
    const usage = [];
    expect(main(['--check', verifier], { env: {}, stdout: () => {}, stderr: (l) => usage.push(l) })).toBe(2);
    expect(usage.join('\n')).toContain('HIMMIH_EDGE_PASSWORD');
    // The real executable: the shell variable is the only way in.
    expect(spawn(['--check', password, verifier], { HIMMIH_EDGE_PASSWORD: password }).code).toBe(2);
    expect(spawn(['--check', verifier]).code).toBe(2);
    expect(spawn(['--check', verifier], { HIMMIH_EDGE_PASSWORD: password }).code).toBe(0);
  });
});
