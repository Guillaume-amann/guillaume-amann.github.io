// Data for the demo dashboard (no sign-in, no Supabase call from the browser).
// loadDemoData() shows the Demo account from assets/data/demo.json: the fund's real track
// record, its holdings and the account's real subscriptions. The deterministic random walk
// below (same formula as supabase/seed.sql) is only a fallback, with illustrative holdings
// (the model portfolio from AlgoTrading/PortfolioOptimisation) and subscriptions.

export const MODEL_HOLDINGS = [
  { ticker: 'TSLA', name: 'Tesla', region: 'North America', asset_class: 'Equity', weight: 0.07 },
  { ticker: 'BRK-B', name: 'Berkshire Hathaway', region: 'North America', asset_class: 'Equity', weight: 0.07 },
  { ticker: 'AAPL', name: 'Apple', region: 'North America', asset_class: 'Equity', weight: 0.07 },
  { ticker: 'JPM', name: 'JPMorgan Chase', region: 'North America', asset_class: 'Equity', weight: 0.07 },
  { ticker: 'E', name: 'Eni', region: 'Europe', asset_class: 'Equity', weight: 0.07 },
  { ticker: 'IMBBF', name: 'Imperial Brands', region: 'Europe', asset_class: 'Equity', weight: 0.07 },
  { ticker: 'DAU0.F', name: null, region: 'Europe', asset_class: 'Equity', weight: 0.07 },
  { ticker: '1199.HK', name: 'COSCO Shipping Ports', region: 'Asia-Pacific', asset_class: 'Equity', weight: 0.07 },
  { ticker: 'BATS.L', name: 'British American Tobacco', region: 'Europe', asset_class: 'Equity', weight: 0.07 },
  { ticker: 'ING', name: 'ING Groep', region: 'Europe', asset_class: 'Equity', weight: 0.07 },
  { ticker: 'PST.MI', name: 'Poste Italiane', region: 'Europe', asset_class: 'Equity', weight: 0.07 },
  { ticker: 'MO.BA', name: 'Altria', region: 'North America', asset_class: 'Equity', weight: 0.07 },
  { ticker: 'CSF.F', name: null, region: 'Europe', asset_class: 'Equity', weight: 0.07 },
  { ticker: 'MAERSK-B.CO', name: 'A.P. Møller-Maersk', region: 'Europe', asset_class: 'Equity', weight: 0.07 },
  { ticker: 'NLY-PI', name: 'Annaly Capital (pref. I)', region: 'North America', asset_class: 'Preferred', weight: 0.02 },
];

// Portable pseudo-random numbers: the same formula runs in supabase/seed.sql,
// so the demo and a freshly seeded Supabase project show the same fund.
const fract = (x) => x - Math.floor(x);
const uniform = (k, seed) => Math.min(1 - 1e-9, Math.max(1e-9, fract(Math.sin(k * 12.9898 + seed) * 43758.5453)));
const normal = (k, seed) => Math.sqrt(-2 * Math.log(uniform(k, seed))) * Math.cos(2 * Math.PI * uniform(k + 1, seed));

const iso = (d) => d.toISOString().slice(0, 10);

// Day i (1 = 2 Jan 2024) draws from fixed indices, so history never changes —
// each new business day just extends it.
export function buildSampleData(today = new Date(), seed = 90) {
  const nav = [];
  let fund = 100;
  let bench = 100;
  const end = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  for (let t = Date.UTC(2024, 0, 2); t <= end; t += 86400000) {
    const d = new Date(t);
    const dow = d.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const i = nav.length + 1;
    if (i > 1) {
      const zb = normal(4 * i, seed);
      const ze = normal(4 * i + 2, seed);
      bench *= Math.exp(0.0003 + 0.0095 * zb);
      fund *= Math.exp(0.00045 + 0.0082 * (0.75 * zb + 0.66 * ze));
    }
    nav.push({ date: iso(d), nav: +fund.toFixed(4), benchmark: +bench.toFixed(4) });
  }

  return guestAccount(nav, MODEL_HOLDINGS);
}

// The Demo account (shown as "Guest"). Without its real transactions: two illustrative
// subscriptions, one at inception and a top-up about a year before the last NAV.
function guestAccount(nav, holdings, transactions = []) {
  const first = nav[0];
  if (!transactions.length) {
    const lastTime = Date.parse(nav[nav.length - 1].date);
    const topUp = nav.find((p) => Date.parse(p.date) >= lastTime - 365 * 86400000) || first;
    transactions = [
      { trade_date: first.date, type: 'subscription', amount: 10000, units: 10000 / first.nav },
      { trade_date: topUp.date, type: 'subscription', amount: 5000, units: 5000 / topUp.nav },
    ];
  }

  return {
    user: { email: 'guest@example.com' },
    profile: { full_name: 'Guest', company: null, created_at: first.date },
    nav,
    holdings,
    transactions,
  };
}

// The Demo account, refreshed every weekday from Supabase by .github/workflows/demo-data.yml
// (tools/build_demo_data.py). Falls back to the random walk above when the file is missing
// or unreadable (e.g. opened from file://).
const DEMO_URL = new URL('../data/demo.json', import.meta.url);

export async function loadDemoData(today = new Date()) {
  try {
    const res = await fetch(DEMO_URL, { cache: 'no-cache' });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.nav) && data.nav.length > 1) {
        const holdings = Array.isArray(data.holdings) && data.holdings.length ? data.holdings : MODEL_HOLDINGS;
        return guestAccount(data.nav, holdings, Array.isArray(data.transactions) ? data.transactions : []);
      }
    }
  } catch {
    // fall through to the illustrative data
  }
  return buildSampleData(today);
}
