import fs from 'node:fs';
import path from 'node:path';
import { parseJsonc } from './jsonc.mjs';

export const PRIMARY_SUPABASE_HTTP_URL = 'https://aqntoiismiwfjnknjhyk.supabase.co';
export const SUPABASE_HTTP_ENDPOINT_CONFIGS = Object.freeze([
  'wrangler.worker.jsonc',
  'wrangler.social.jsonc',
  'wrangler.chatbot.jsonc',
  'wrangler.console.jsonc',
  'wrangler.jsonc',
  'wrangler.ai.jsonc',
]);

export function supabaseHttpEndpointFailures(root) {
  const errors = [];
  for (const relative of SUPABASE_HTTP_ENDPOINT_CONFIGS) {
    const file = path.join(root, relative);
    if (!fs.existsSync(file)) {
      errors.push(`${relative}: missing`);
      continue;
    }
    let parsed;
    try {
      parsed = parseJsonc(fs.readFileSync(file, 'utf8'));
    } catch {
      errors.push(`${relative}: not parseable as JSONC`);
      continue;
    }
    if (parsed?.vars?.SUPABASE_URL !== PRIMARY_SUPABASE_HTTP_URL) {
      errors.push(`${relative}: vars.SUPABASE_URL must be ${PRIMARY_SUPABASE_HTTP_URL}`);
    }
  }
  return errors;
}
