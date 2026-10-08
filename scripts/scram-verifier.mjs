#!/usr/bin/env node
// The edge database role's password and the SCRAM-SHA-256 verifier Postgres stores for it
// (supabase/migrations/20261008160000_edge_db_role.sql, PASSWORD HANDLING; docs/runbooks/edge-db.md).
//
// WHY a verifier and not `alter role … password '<plaintext>'`: production logs DDL
// (log_statement = ddl), so a plaintext password inside ALTER ROLE would be written to the
// Postgres logs. A pre-computed verifier is exactly what Postgres would have stored anyway
// (RFC 5802 / RFC 7677; src/backend/libpq/auth-scram.c); ALTER ROLE accepts it verbatim, the
// plaintext never crosses the wire, and it leaves this terminal only for the
// `wrangler hyperdrive create … --password` step.
//
//   node scripts/scram-verifier.mjs                                generate: plaintext → stderr (once),
//                                                                  verifier + the ALTER ROLE → stdout
//   HIMMIH_EDGE_PASSWORD=… node scripts/scram-verifier.mjs --check <verifier>
//                                                                  exit 0 when the pair matches, 1 when not;
//                                                                  the password comes from the environment,
//                                                                  never from the command line (shell history,
//                                                                  process listings)
//   node scripts/scram-verifier.mjs --help
//
// On-disk form:  SCRAM-SHA-256$<iterations>:<salt base64>$<StoredKey base64>:<ServerKey base64>
//   SaltedPassword = PBKDF2-HMAC-SHA-256(SASLprep(password), salt, iterations, 32 bytes)
//   ClientKey      = HMAC-SHA-256(SaltedPassword, "Client Key")
//   StoredKey      = SHA-256(ClientKey)
//   ServerKey      = HMAC-SHA-256(SaltedPassword, "Server Key")
import { createHash, createHmac, pbkdf2Sync, randomBytes, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROLE = 'himmih_edge';
// Postgres' default iteration count (scram_iterations); the server announces whatever the
// verifier carries, so the client needs no configuration.
export const SCRAM_ITERATIONS = 4096;
// What Postgres itself generates (SCRAM_DEFAULT_SALT_LEN).
export const SCRAM_SALT_BYTES = 16;
export const PASSWORD_BYTES = 32;
const KEY_BYTES = 32;

// SASLprep (RFC 4013) is the identity on printable ASCII. Anything else is refused rather than
// normalised approximately: a password this tool and Postgres could disagree on must not exist.
// The generated password is base64url, so generation never hits this.
export function saslprep(password) {
  if (typeof password !== 'string' || password.length === 0) throw new Error('the password must be a non-empty string');
  if (!/^[\x21-\x7e]+$/.test(password)) {
    throw new Error('only printable ASCII passwords are supported here (anything else would need SASLprep)');
  }
  return password;
}

export function generatePassword(bytes = PASSWORD_BYTES) {
  return randomBytes(bytes).toString('base64url');
}

export function deriveScram(password, salt, iterations = SCRAM_ITERATIONS) {
  if (!Buffer.isBuffer(salt) || salt.length === 0) throw new Error('the salt must be a non-empty Buffer');
  if (!Number.isInteger(iterations) || iterations < 1) throw new Error('iterations must be a positive integer');
  const saltedPassword = pbkdf2Sync(Buffer.from(saslprep(password), 'utf8'), salt, iterations, KEY_BYTES, 'sha256');
  const clientKey = createHmac('sha256', saltedPassword).update('Client Key').digest();
  const storedKey = createHash('sha256').update(clientKey).digest();
  const serverKey = createHmac('sha256', saltedPassword).update('Server Key').digest();
  return { saltedPassword, clientKey, storedKey, serverKey, salt, iterations };
}

export function formatVerifier({ iterations, salt, storedKey, serverKey }) {
  return `SCRAM-SHA-256$${iterations}:${salt.toString('base64')}$${storedKey.toString('base64')}:${serverKey.toString('base64')}`;
}

export function scramVerifier(password, salt = randomBytes(SCRAM_SALT_BYTES), iterations = SCRAM_ITERATIONS) {
  return formatVerifier(deriveScram(password, salt, iterations));
}

export function parseVerifier(text) {
  const match = /^SCRAM-SHA-256\$(\d{1,9}):([A-Za-z0-9+/]+={0,2})\$([A-Za-z0-9+/]+={0,2}):([A-Za-z0-9+/]+={0,2})$/.exec(text ?? '');
  if (!match) throw new Error('not a SCRAM-SHA-256 verifier');
  const parsed = {
    iterations: Number(match[1]),
    salt: Buffer.from(match[2], 'base64'),
    storedKey: Buffer.from(match[3], 'base64'),
    serverKey: Buffer.from(match[4], 'base64'),
  };
  if (parsed.iterations < 1) throw new Error('the verifier carries no iteration count');
  if (parsed.salt.length === 0) throw new Error('the verifier carries no salt');
  if (parsed.storedKey.length !== KEY_BYTES || parsed.serverKey.length !== KEY_BYTES) throw new Error('the verifier keys are not 32 bytes');
  return parsed;
}

export function checkPassword(password, verifier) {
  const parsed = parseVerifier(verifier);
  const derived = deriveScram(password, parsed.salt, parsed.iterations);
  // Both keys, constant time: the same comparison Postgres makes on the server side.
  return timingSafeEqual(derived.storedKey, parsed.storedKey) && timingSafeEqual(derived.serverKey, parsed.serverKey);
}

export function alterRoleStatement(verifier, role = ROLE) {
  if (!/^[a-z_][a-z0-9_]*$/.test(role)) throw new Error('role must be a plain lowercase identifier');
  return `alter role ${role} password '${verifier}';`;
}

const PASSWORD_ENV = 'HIMMIH_EDGE_PASSWORD';
const USAGE = `scram-verifier — the ${ROLE} password and its SCRAM-SHA-256 verifier for Postgres
  node scripts/scram-verifier.mjs                                    generate
  ${PASSWORD_ENV}=<password> node scripts/scram-verifier.mjs --check <verifier>   verify a pair
The plaintext is printed ONCE, to stderr; the verifier and the ALTER ROLE statement to stdout.
--check reads the password from ${PASSWORD_ENV} only: on the command line it would land in the shell
history and in process listings.`;

export function main(argv, io = {}) {
  const out = io.stdout ?? ((line) => process.stdout.write(`${line}\n`));
  const err = io.stderr ?? ((line) => process.stderr.write(`${line}\n`));
  const env = io.env ?? process.env;
  const [command, ...rest] = argv;
  if (command === '--help' || command === '-h') {
    out(USAGE);
    return 0;
  }
  if (command === '--check') {
    const [verifier, extra] = rest;
    if (extra !== undefined) {
      err(`refused: --check takes the verifier only; the password goes in ${PASSWORD_ENV}, never on the command line`);
      return 2;
    }
    const password = env[PASSWORD_ENV];
    if (!verifier || !password) {
      err(`usage: ${PASSWORD_ENV}=<password> node scripts/scram-verifier.mjs --check <verifier>`);
      return 2;
    }
    try {
      if (checkPassword(password, verifier)) {
        out('match: the password derives this verifier');
        return 0;
      }
      out('MISMATCH: the password does not derive this verifier');
      return 1;
    } catch (error) {
      err(`cannot check: ${error.message}`);
      return 2;
    }
  }
  if (command !== undefined) {
    err(`unknown argument ${command}\n${USAGE}`);
    return 2;
  }
  const password = io.password ?? generatePassword();
  const verifier = scramVerifier(password);
  err('');
  err(`PASSWORD for ${ROLE} (shown once, this terminal only — give it to 'wrangler hyperdrive create … --password' from an environment variable, then forget it):`);
  err(password);
  err('');
  out('# The verifier is what Postgres stores; it reveals nothing about the password. Run as postgres:');
  out(alterRoleStatement(verifier));
  out(`# Verify later with: ${PASSWORD_ENV}=<password> node scripts/scram-verifier.mjs --check <verifier>`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
