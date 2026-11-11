/**
 * Push pre-exported public JSON objects to one Algolia index.
 * Input file: JSON array of objects (must include objectID). Never logs the admin key.
 *
 *   $env:ALGOLIA_ADMIN_KEY = "…"   # or .dev.vars
 *   node scripts/algolia/push-objects.mjs posts_public path/to/batch.json
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

function loadDevVars(cwd) {
  const path = resolve(cwd, ".dev.vars");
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

loadDevVars(process.cwd());

const APP_ID = process.env.ALGOLIA_APP_ID || "6MTV61XIPZ";
const ADMIN_KEY = process.env.ALGOLIA_ADMIN_KEY;
const indexName = process.argv[2];
const filePath = process.argv[3];

if (!ADMIN_KEY || !indexName || !filePath) {
  console.error("Usage: node scripts/algolia/push-objects.mjs <index> <file.json>");
  process.exit(1);
}

const objects = JSON.parse(readFileSync(filePath, "utf8"));
if (!Array.isArray(objects)) {
  console.error("File must be a JSON array");
  process.exit(1);
}

const BATCH = 500;
let pushed = 0;
for (let i = 0; i < objects.length; i += BATCH) {
  const chunk = objects.slice(i, i + BATCH);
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
    console.error(`batch ${i}: ${res.status} ${text.slice(0, 200)}`);
    process.exit(1);
  }
  pushed += chunk.length;
  console.log(`ok ${indexName} ${pushed}/${objects.length}`);
}
console.log(JSON.stringify({ index: indexName, pushed }));
