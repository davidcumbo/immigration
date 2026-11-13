/**
 * Real Chromium navigation of production Home.
 *
 * Each VU is a browser: it opens https://immitrip.com/ already signed in as one
 * load-ramp account, waits for the app's own GET /api/home/page, then scrolls
 * the feed. This is the page and the JavaScript real visitors run — not the
 * soak worker's HTTP client.
 *
 *   $env:K6_BROWSER_EXECUTABLE_PATH = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
 *   $env:K6_BROWSER_HEADLESS = "true"
 *   k6 run scripts/load/k6-home-browse.js -e SESSIONS_FILE=$env:TEMP\k6-home-sessions.json -e VUS=4
 *
 * SESSIONS_FILE is a JSON array of Supabase session objects. Do not commit it.
 */
import { browser } from 'k6/browser';
import { check } from 'k6';
import { Trend } from 'k6/metrics';

const homeApiMs = new Trend('home_api_ms', true);
const sessions = JSON.parse(open(__ENV.SESSIONS_FILE));

const vus = Math.max(1, Number(__ENV.VUS || 4));

export const options = {
  scenarios: {
    home: {
      executor: 'per-vu-iterations',
      vus,
      iterations: 1,
      maxDuration: '3m',
      options: {
        browser: {
          type: 'chromium',
        },
      },
    },
  },
};

const PHONE = {
  width: 390,
  height: 844,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
};

export default async function () {
  const session = sessions[(__VU - 1) % sessions.length];
  const context = await browser.newContext({
    viewport: { width: PHONE.width, height: PHONE.height },
    userAgent: PHONE.userAgent,
  });
  const page = await context.newPage();
  try {
    const raw = JSON.stringify(session);
    await context.addInitScript(`localStorage.setItem('edx-immigration-auth-token', ${JSON.stringify(raw)});`);

    const pending = page.waitForResponse(/\/api\/home\/page/, { timeout: 45000 });
    await page.goto('https://immitrip.com/', { waitUntil: 'domcontentloaded', timeout: 45000 });
    const response = await pending;
    const status = response.status();

    const timing = await page.evaluate(() => {
      const hits = performance.getEntriesByType('resource').filter((entry) => entry.name.includes('/api/home/page'));
      const last = hits[hits.length - 1];
      return last ? Math.round(last.duration) : 0;
    });
    if (timing > 0) homeApiMs.add(timing, { status: String(status) });

    check(null, {
      'home api 2xx': () => status >= 200 && status < 300,
    });

    await page.evaluate(() => window.scrollBy(0, 1100));
    await page.waitForTimeout(2000);
    await page.evaluate(() => window.scrollBy(0, 1600));
    await page.waitForTimeout(1500);
  } finally {
    await page.close();
    await context.close();
  }
}
