// Home page: fill the Inicio Financial preview card from the same sample data
// and maths as the demo dashboard, so the numbers always match.

import { config } from './config.js';
import { buildSampleData } from './sample-data.js';
import { buildTimeline, fundStats, rangeStartIndex } from './metrics.js';

const card = document.querySelector('[data-mini-dash]');
if (card) {
  const { nav, transactions } = buildSampleData();
  const rows = buildTimeline(nav, transactions);
  const last = rows[rows.length - 1];
  const pnl = last.value - last.invested;

  const money = new Intl.NumberFormat(config.locale, { style: 'currency', currency: config.currency });
  const pct = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(1)}%`;
  const set = (key, text) => { card.querySelector(`[data-mini="${key}"]`).textContent = text; };

  const ytd = fundStats(rows.slice(rangeStartIndex(rows, 'YTD')), 'nav');
  const all = fundStats(rows, 'nav', config.riskFreeRate);

  set('value', money.format(last.value));
  set('delta', `${pnl >= 0 ? '▲' : '▼'} ${money.format(Math.abs(pnl))} (${pct(pnl / last.invested).replace(/^[+−]/, '')}) on net invested`);
  set('ytd', ytd ? pct(ytd.ret) : '—');
  set('vol', all ? `${(all.vol * 100).toFixed(1)}%` : '—');
  set('sharpe', all && all.sharpe != null ? all.sharpe.toFixed(2) : '—');

  // Sparkline of the position value, downsampled to ~120 points.
  const values = rows.filter((r) => r.units > 0).map((r) => r.value);
  const stride = Math.max(1, Math.floor(values.length / 120));
  const pts = values.filter((_, i) => i % stride === 0 || i === values.length - 1);
  const lo = Math.min(...pts);
  const hi = Math.max(...pts);
  const W = 300;
  const H = 90;
  const xy = pts.map((v, i) => [(i / (pts.length - 1)) * W, 8 + (1 - (v - lo) / (hi - lo || 1)) * (H - 16)]);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
  card.querySelector('[data-mini="line"]').setAttribute('d', line);
  card.querySelector('[data-mini="area"]').setAttribute('d', `${line}L${W},${H}L0,${H}Z`);
}
