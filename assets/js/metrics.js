// Pure portfolio maths shared by the dashboard and the home-page preview.
// Inputs are plain rows: NAV points { date, nav, benchmark } and transactions
// { trade_date, type, amount, units }. Dates are ISO strings (YYYY-MM-DD).

const toDate = (iso) => new Date(`${iso}T00:00:00Z`);

export function buildTimeline(nav, transactions) {
  const tx = transactions
    .map((t) => ({
      date: t.trade_date,
      sign: t.type === 'redemption' ? -1 : 1,
      amount: Number(t.amount),
      units: Number(t.units),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  let k = 0;
  let units = 0;
  let invested = 0;
  return nav.map((p) => {
    while (k < tx.length && tx[k].date <= p.date) {
      units += tx[k].sign * tx[k].units;
      invested += tx[k].sign * tx[k].amount;
      k++;
    }
    const navValue = Number(p.nav);
    return {
      date: p.date,
      nav: navValue,
      benchmark: p.benchmark == null ? null : Number(p.benchmark),
      units,
      invested,
      value: units * navValue,
    };
  });
}

export function rangeStartIndex(rows, id) {
  if (id === 'ALL' || !rows.length) return 0;
  const last = toDate(rows[rows.length - 1].date);
  const start = new Date(last);
  if (id === 'YTD') start.setUTCMonth(0, 0); // 31 Dec of the previous year
  else start.setUTCMonth(start.getUTCMonth() - { '1M': 1, '3M': 3, '6M': 6, '1Y': 12 }[id]);
  const iso = start.toISOString().slice(0, 10);
  // Base the period on the last NAV on or before the boundary.
  let idx = 0;
  for (let i = 0; i < rows.length && rows[i].date <= iso; i++) idx = i;
  return idx;
}

export function fundStats(slice, key, riskFreeRate = 0) {
  const v = slice.map((r) => r[key]).filter(Number.isFinite);
  if (v.length < 2) return null;
  const ret = v[v.length - 1] / v[0] - 1;
  const logs = [];
  for (let i = 1; i < v.length; i++) logs.push(Math.log(v[i] / v[i - 1]));
  const mean = logs.reduce((s, x) => s + x, 0) / logs.length;
  const variance = logs.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, logs.length - 1);
  const vol = Math.sqrt(variance) * Math.sqrt(252);
  let peak = -Infinity;
  let maxDD = 0;
  for (const x of v) { peak = Math.max(peak, x); maxDD = Math.min(maxDD, x / peak - 1); }
  const annual = (v[v.length - 1] / v[0]) ** (252 / (v.length - 1)) - 1;
  const sharpe = v.length >= 40 && vol > 0 ? (annual - riskFreeRate) / vol : null;
  return { ret, vol, maxDD, sharpe };
}

export function monthlyReturns(rows) {
  const monthEnd = new Map();
  rows.forEach((r) => monthEnd.set(r.date.slice(0, 7), r.nav));
  const months = [...monthEnd.keys()];
  const out = new Map(); // year -> { months: [12], year }
  let prev = rows.length ? rows[0].nav : null;
  let prevYearEnd = prev;
  months.forEach((key, i) => {
    const [y, m] = key.split('-').map(Number);
    if (!out.has(y)) out.set(y, { months: Array(12).fill(null), year: null });
    const value = monthEnd.get(key);
    out.get(y).months[m - 1] = value / prev - 1;
    prev = value;
    const nextKey = months[i + 1];
    if (!nextKey || Number(nextKey.slice(0, 4)) !== y) {
      out.get(y).year = value / prevYearEnd - 1;
      prevYearEnd = value;
    }
  });
  return out;
}
