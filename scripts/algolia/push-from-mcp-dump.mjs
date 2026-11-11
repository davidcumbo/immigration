/**
 * Parse an MCP execute_sql dump file that wraps jsonb_agg, then push to Algolia.
 *   node scripts/algolia/push-from-mcp-dump.mjs <index> <dump.txt>
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

function loadDevVars() {
  const path = resolve(root, ".dev.vars");
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadDevVars();

const APP_ID = process.env.ALGOLIA_APP_ID || "6MTV61XIPZ";
const ADMIN_KEY = process.env.ALGOLIA_ADMIN_KEY;
const indexName = process.argv[2];
const dumpPath = process.argv[3];

if (!ADMIN_KEY || !indexName || !dumpPath) {
  console.error("Usage: node scripts/algolia/push-from-mcp-dump.mjs <index> <dump.txt>");
  process.exit(1);
}

const raw = readFileSync(dumpPath, "utf8");
let objects;

function aggFromTagged(text) {
  // The MCP prose mentions `<untrusted-data-…>` before the real block; only accept a JSON array body.
  const matches = String(text).matchAll(/<untrusted-data-[^>]+>\s*(\[[\s\S]*?\])\s*<\/untrusted-data-/g);
  for (const tagged of matches) {
    try {
      const payload = JSON.parse(tagged[1]);
      const agg = Array.isArray(payload) ? payload[0]?.jsonb_agg : payload?.jsonb_agg;
      if (Array.isArray(agg)) return agg;
      if (Array.isArray(payload) && payload[0]?.objectID) return payload;
    } catch {
      // try next match
    }
  }
  return null;
}

try {
  const outer = JSON.parse(raw);
  if (typeof outer?.result === "string") {
    objects = aggFromTagged(outer.result);
  } else if (Array.isArray(outer)) {
    objects = outer[0]?.jsonb_agg ?? outer;
  }
} catch {
  objects = null;
}

if (!objects) objects = aggFromTagged(raw);
if (!objects && raw.trimStart().startsWith("[")) objects = JSON.parse(raw);
if (!Array.isArray(objects)) {
  console.error("unrecognised dump format / missing jsonb_agg");
  process.exit(1);
}
if (indexName === "users_public") {
  objects = objects.filter((row) => {
    const name = String(row.name || "");
    const username = String(row.username || "");
    if (name.startsWith("load-ramp") || username.startsWith("load-ramp")) return false;
    if (username.startsWith("jwtprobe") || name.includes("jwtprobe")) return false;
    return Boolean(name.trim());
  });
}

const outDir = resolve(root, "scripts/algolia/data");
mkdirSync(outDir, { recursive: true });
writeFileSync(resolve(outDir, `${indexName}.json`), JSON.stringify(objects));

const BATCH = 500;
let pushed = 0;
for (let offset = 0; offset < objects.length; offset += BATCH) {
  const chunk = objects.slice(offset, offset + BATCH);
  const url = `https://${APP_ID}-1.algolianet.com/1/indexes/${encodeURIComponent(indexName)}/batch`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Algolia-Application-Id": APP_ID,
      "X-Algolia-API-Key": ADMIN_KEY,
    },
    body: JSON.stringify({
      requests: chunk.map((body) => ({ action: "addObject", body })),
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    console.error(`batch ${offset}: ${res.status} ${text.slice(0, 200)}`);
    process.exit(1);
  }
  pushed += chunk.length;
  console.log(`ok ${indexName} ${pushed}/${objects.length}`);
}
console.log(JSON.stringify({ index: indexName, pushed }));
