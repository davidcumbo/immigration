/**
 * Bootstrap the four public Algolia Free indexes (settings only — creates empty indexes).
 *
 * MCP Algolia is read-only; writes need the Admin API key locally:
 *   $env:ALGOLIA_APP_ID = "6MTV61XIPZ"
 *   $env:ALGOLIA_ADMIN_KEY = "<admin key from dashboard>"
 *   node scripts/algolia/bootstrap-indexes.mjs
 *
 * Never commits keys. Never indexes private fields.
 */
const APP_ID = process.env.ALGOLIA_APP_ID || "6MTV61XIPZ";
const ADMIN_KEY = process.env.ALGOLIA_ADMIN_KEY;
if (!ADMIN_KEY) {
  console.error("Set ALGOLIA_ADMIN_KEY (dashboard → API Keys → Admin). MCP cannot write indexes.");
  process.exit(1);
}

const RETRIEVE = [
  "objectID", "type", "title", "name", "username", "summary", "bio", "tags",
  "author_name", "country", "language", "profession", "location", "description",
  "thumbnail", "link",
];

const SETTINGS = {
  posts_public: {
    searchableAttributes: ["title", "summary", "tags", "author_name", "country", "language"],
    attributesToRetrieve: RETRIEVE,
    attributesForFaceting: ["filterOnly(country)", "filterOnly(language)", "filterOnly(type)"],
    customRanking: ["desc(likes_count)", "desc(created_at_ts)"],
    hitsPerPage: 10,
    paginationLimitedTo: 100,
  },
  users_public: {
    searchableAttributes: ["name", "username", "bio", "country", "profession"],
    attributesToRetrieve: RETRIEVE,
    attributesForFaceting: ["filterOnly(country)", "filterOnly(type)"],
    customRanking: ["desc(follow_count)", "desc(created_at_ts)"],
    hitsPerPage: 10,
    paginationLimitedTo: 100,
  },
  events_public: {
    searchableAttributes: ["title", "description", "location", "country", "tags"],
    attributesToRetrieve: RETRIEVE,
    attributesForFaceting: ["filterOnly(country)", "filterOnly(type)"],
    customRanking: ["desc(starts_at_ts)"],
    hitsPerPage: 10,
    paginationLimitedTo: 100,
  },
  destinations_public: {
    searchableAttributes: ["name", "country", "description", "tags"],
    attributesToRetrieve: RETRIEVE,
    attributesForFaceting: ["filterOnly(country)", "filterOnly(type)"],
    customRanking: ["asc(name)"],
    hitsPerPage: 10,
    paginationLimitedTo: 100,
  },
};

async function putSettings(indexName, settings) {
  const url = `https://${APP_ID}.algolia.net/1/indexes/${encodeURIComponent(indexName)}/settings`;
  const res = await fetch(url, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      "X-Algolia-Application-Id": APP_ID,
      "X-Algolia-API-Key": ADMIN_KEY,
    },
    body: JSON.stringify(settings),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`${indexName}: ${res.status} ${body}`);
  console.log(`ok ${indexName}`, body);
}

for (const [name, settings] of Object.entries(SETTINGS)) {
  await putSettings(name, settings);
}
console.log("Done. Indexes are empty until sync; Worker stays on Postgres until ALGOLIA_ENABLED=on + search key secret.");
