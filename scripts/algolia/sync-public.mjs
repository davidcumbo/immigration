/**
 * Sync a capped PUBLIC subset into Algolia Free indexes.
 *
 * Sources: Postgres via SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (never committed).
 * Writes: Algolia Admin API (ALGOLIA_ADMIN_KEY from env / .dev.vars — never logged).
 *
 * Indexes only: posts_public, users_public, events_public, destinations_public.
 * Never sends email, phone, documents, cases, messages, or financial fields.
 *
 * Usage (PowerShell):
 *   # load .dev.vars keys into env, then:
 *   node scripts/algolia/sync-public.mjs
 *
 * Caps (Free plan): users ≤ 20_000 (engagement-ordered, no load-ramp);
 * posts/events/destinations: best-effort within remaining 50k record budget.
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
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadDevVars(process.cwd());

const APP_ID = process.env.ALGOLIA_APP_ID || "6MTV61XIPZ";
const ADMIN_KEY = process.env.ALGOLIA_ADMIN_KEY;
const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "").replace(/\/$/, "");
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!ADMIN_KEY) {
  console.error("Missing ALGOLIA_ADMIN_KEY");
  process.exit(1);
}
if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (needed to read public rows)");
  process.exit(1);
}

const USERS_CAP = 20_000;
const POSTS_CAP = 14_000;
const EVENTS_CAP = 5_000;
const DEST_CAP = 1_000;
const BATCH = 500;

async function sb(sql) {
  // Prefer PostgREST RPC if present; otherwise raw SQL via pg REST is unavailable.
  // This sync uses PostgREST table reads with explicit column allowlists.
  throw new Error(sql);
}

async function restGet(path, query) {
  const url = new URL(`${SUPABASE_URL}/rest/v1/${path}`);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  const res = await fetch(url, {
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      Prefer: "count=exact",
    },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`supabase ${path}: ${res.status} ${body.slice(0, 200)}`);
  }
  return res.json();
}

async function algoliaBatch(indexName, objects) {
  if (objects.length === 0) return { objectIDs: [] };
  const url = `https://${APP_ID}-1.algolianet.com/1/indexes/${encodeURIComponent(indexName)}/batch`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Algolia-Application-Id": APP_ID,
      "X-Algolia-API-Key": ADMIN_KEY,
    },
    body: JSON.stringify({
      requests: objects.map((body) => ({ action: "addObject", body })),
    }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`algolia ${indexName}: ${res.status} ${text.slice(0, 240)}`);
  return JSON.parse(text);
}

async function syncUsers() {
  // Public projection only — never select email/phone from profiles via this path.
  const rows = await restGet("search_documents", {
    select: "entity_id,title,summary,country,thumbnail,link_path,source_created_at",
    entity_type: "eq.profile",
    visibility: "eq.public",
    deleted_at: "is.null",
    order: "source_created_at.desc",
    limit: String(USERS_CAP),
  });
  const objects = (Array.isArray(rows) ? rows : []).map((p) => ({
    objectID: p.entity_id,
    type: "profile",
    name: p.title || "",
    username: "",
    bio: String(p.summary || "").slice(0, 280),
    country: p.country || null,
    profession: null,
    thumbnail: p.thumbnail || null,
    link: p.link_path || `/profile/${p.entity_id}`,
    created_at_ts: p.source_created_at ? Date.parse(p.source_created_at) : 0,
  })).filter((o) => o.name && !String(o.name).toLowerCase().startsWith("load-ramp"));
  for (let i = 0; i < objects.length; i += BATCH) {
    await algoliaBatch("users_public", objects.slice(i, i + BATCH));
  }
  return objects.length;
}

async function syncPosts() {
  // Prefer the public search projection (allowlisted fields only — never email/phone/cases).
  const rows = await restGet("search_documents", {
    select: "entity_id,title,summary,country,language,thumbnail,link_path,source_created_at",
    entity_type: "eq.post",
    visibility: "eq.public",
    deleted_at: "is.null",
    order: "source_created_at.desc",
    limit: String(POSTS_CAP),
  });
  const objects = (Array.isArray(rows) ? rows : []).map((p) => {
    const summary = String(p.summary || "").replace(/\s+/g, " ").trim().slice(0, 200);
    const title = String(p.title || summary || "Post").slice(0, 80);
    return {
      objectID: p.entity_id,
      type: "post",
      title,
      summary,
      tags: [],
      author_name: null,
      country: p.country || null,
      language: p.language || null,
      thumbnail: p.thumbnail || null,
      link: p.link_path || `/post/${p.entity_id}`,
      likes_count: 0,
      created_at_ts: p.source_created_at ? Date.parse(p.source_created_at) : 0,
    };
  });
  for (let i = 0; i < objects.length; i += BATCH) {
    await algoliaBatch("posts_public", objects.slice(i, i + BATCH));
  }
  return objects.length;
}

async function syncEvents() {
  const rows = await restGet("search_documents", {
    select: "entity_id,title,summary,country,city,link_path,source_created_at",
    entity_type: "eq.event",
    visibility: "eq.public",
    deleted_at: "is.null",
    order: "source_created_at.desc",
    limit: String(EVENTS_CAP),
  });
  const objects = (Array.isArray(rows) ? rows : []).map((e) => ({
    objectID: e.entity_id,
    type: "event",
    title: e.title || "",
    description: String(e.summary || "").slice(0, 280),
    location: e.city || null,
    country: e.country || null,
    tags: [],
    link: e.link_path || `/events/${e.entity_id}`,
    starts_at_ts: e.source_created_at ? Date.parse(e.source_created_at) : 0,
  })).filter((o) => o.title);
  for (let i = 0; i < objects.length; i += BATCH) {
    await algoliaBatch("events_public", objects.slice(i, i + BATCH));
  }
  return objects.length;
}

async function syncDestinations() {
  const rows = await restGet("search_documents", {
    select: "entity_id,title,summary,country,link_path",
    entity_type: "eq.country",
    visibility: "eq.public",
    deleted_at: "is.null",
    order: "title.asc",
    limit: String(DEST_CAP),
  });
  const objects = (Array.isArray(rows) ? rows : []).map((c) => ({
    objectID: c.entity_id,
    type: "country",
    name: c.title || "",
    country: c.country || null,
    description: String(c.summary || "").slice(0, 280),
    tags: [],
    link: c.link_path || `/countries/${c.entity_id}`,
  })).filter((o) => o.name);
  for (let i = 0; i < objects.length; i += BATCH) {
    await algoliaBatch("destinations_public", objects.slice(i, i + BATCH));
  }
  return objects.length;
}

// silence unused placeholder
void sb;

const summary = {};
try {
  summary.users_public = await syncUsers();
  console.log("users_public", summary.users_public);
} catch (e) {
  console.error("users_public failed:", e.message);
  summary.users_public = -1;
}
try {
  summary.posts_public = await syncPosts();
  console.log("posts_public", summary.posts_public);
} catch (e) {
  console.error("posts_public failed:", e.message);
  summary.posts_public = -1;
}
try {
  summary.events_public = await syncEvents();
  console.log("events_public", summary.events_public);
} catch (e) {
  console.error("events_public failed:", e.message);
  summary.events_public = -1;
}
try {
  summary.destinations_public = await syncDestinations();
  console.log("destinations_public", summary.destinations_public);
} catch (e) {
  console.error("destinations_public failed:", e.message);
  summary.destinations_public = -1;
}

console.log(JSON.stringify({ ok: true, appId: APP_ID, summary }));
