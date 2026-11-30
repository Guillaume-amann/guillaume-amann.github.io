// Inicio Financial — client dashboard.
// Signed in: reads the user's own rows from Supabase (Row Level Security does the scoping).
// ?preview=1: renders sample data without touching Supabase.

import { config } from './config.js';
import { getClient, signOut } from './inicio.js';
import { loadDemoData } from './sample-data.js';
import { lineChart, attachTip } from './charts.js';
import { buildTimeline, rangeStartIndex, fundStats, monthlyReturns } from './metrics.js';

const $ = (id) => document.getElementById(id);
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const { locale, currency } = config;
const money = new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money0 = new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 });
const moneyCompact = new Intl.NumberFormat(locale, { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 });
const num = (v, d = 2) => new Intl.NumberFormat(locale, { minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
const MINUS = '−';
const signed = (s, v) => (v > 0 ? '+' : v < 0 ? MINUS : '') + s;
const pct = (v, d = 1) => signed(`${Math.abs(v * 100).toFixed(d)}%`, Number((v * 100).toFixed(d)));
const pctPlain = (v, d = 0) => `${(v * 100).toFixed(d)}%`;
const toDate = (iso) => new Date(`${iso}T00:00:00Z`);
const dateFmt = (iso, opts) => new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...opts }).format(toDate(iso));
const longDate = (iso) => dateFmt(iso, { day: 'numeric', month: 'long', year: 'numeric' });
const shortDate = (iso) => dateFmt(iso, { day: 'numeric', month: 'short', year: 'numeric' });
const axisDate = (iso, spanDays, long) => {
  if (long) return dateFmt(iso, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  return spanDays > 300 ? dateFmt(iso, { month: 'short', year: '2-digit' }) : dateFmt(iso, { day: 'numeric', month: 'short' });
};

const params = new URLSearchParams(window.location.search);
const preview = params.has('preview') && config.allowPreview;

let state = null;
let range = 'ALL';
let signingOut = false;
let positionChart = null;
let fundChart = null;

// ---------------------------------------------------------------- data

async function fetchAll(query) {
  // PostgREST caps responses (1,000 rows by default): page through.
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await query().range(from, from + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

async function loadAccount() {
  if (preview) return { ...(await loadDemoData()), preview: true };

  const sb = getClient();
  if (!sb) {
    window.location.replace('fund.html');
    return null;
  }
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    window.location.replace('fund.html');
    return null;
  }

  // Session ended elsewhere (another tab, expiry): leave the dashboard.
  sb.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT' && !signingOut) window.location.replace('fund.html');
  });

  const user = session.user;
  const [profile, nav, holdings, transactions] = await Promise.all([
    sb.from('profiles').select('full_name, company, created_at').eq('id', user.id).maybeSingle(),
    fetchAll(() => sb.from('fund_nav').select('date, nav, benchmark').order('date')),
    sb.from('fund_holdings').select('weight, asset:assets(symbol, name, region, asset_class)').order('weight', { ascending: false }),
    fetchAll(() => sb.from('client_transactions').select('trade_date, type, amount, units').order('trade_date')),
  ]);
  for (const res of [profile, holdings]) if (res.error) throw res.error;

  // Same shape as the demo's MODEL_HOLDINGS: name, region and class live in `assets`.
  const lines = holdings.data.map(({ weight, asset }) => ({
    ticker: asset.symbol, name: asset.name, region: asset.region, asset_class: asset.asset_class, weight,
  }));
  return { user, profile: profile.data, nav, holdings: lines, transactions, preview: false };
}

// ---------------------------------------------------------------- render

function firstName(account) {
  const full = account.profile && account.profile.full_name;
  if (full && full.trim()) return full.trim().split(/\s+/)[0];
  const local = (account.user.email || '').split('@')[0].split(/[._+-]/)[0];
  return /^[a-z]{2,}$/i.test(local) ? local[0].toUpperCase() + local.slice(1).toLowerCase() : '';
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

function setDelta(el, value, text) {
  el.textContent = '';
  el.className = `delta ${value > 0 ? 'up' : value < 0 ? 'down' : ''}`;
  if (value !== 0) {
    const icon = document.createElement('span');
    icon.className = 'delta-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = value > 0 ? '▲' : '▼';
    el.append(icon);
  }
  el.append(document.createTextNode(text));
}

function renderSummary() {
  const { rows, account } = state;
  const last = rows[rows.length - 1];
  const name = firstName(account);
  $('greeting').textContent = `${greeting()}${name ? `, ${name}` : ''}.`;
  $('as-of').textContent = `Valued at the ${longDate(last.date)} NAV.`;

  $('kpi-value').textContent = money.format(last.value);
  $('kpi-invested').textContent = money.format(last.invested);
  $('kpi-units').textContent = num(last.units, 4);
  $('kpi-nav').textContent = money.format(last.nav);
  $('kpi-nav-note').textContent = `As of ${shortDate(last.date)}`;

  const firstTx = [...account.transactions].sort((a, b) => a.trade_date.localeCompare(b.trade_date))[0];
  $('kpi-share').textContent = firstTx ? `Since ${shortDate(firstTx.trade_date)}` : 'No subscriptions yet';
  const count = account.transactions.length;
  $('kpi-invested-note').textContent = `${count} transaction${count === 1 ? '' : 's'}`;

  if (last.invested > 0) {
    const pnl = last.value - last.invested;
    setDelta($('kpi-pnl'), pnl, `${signed(money.format(Math.abs(pnl)), pnl)} (${pct(pnl / last.invested)}) on net invested`);
  } else {
    $('kpi-pnl').textContent = '';
  }
}

function renderPerformance() {
  const { rows } = state;
  const s = rangeStartIndex(rows, range);
  const navSlice = rows.slice(s);
  const blue = css('--series-1');
  const muted = css('--series-muted');

  // --- Your position
  const firstInvested = rows.findIndex((r) => r.units > 0);
  const hasPosition = firstInvested >= 0;
  $('position-empty').hidden = hasPosition;
  $('position-chart').hidden = !hasPosition;
  if (hasPosition) {
    const p0 = Math.max(s, firstInvested);
    const pos = rows.slice(p0);
    const a = pos[0];
    const b = pos[pos.length - 1];
    const gain = (b.value - a.value) - (b.invested - a.invested);
    const label = range === 'ALL' ? 'since your first investment' : `since ${shortDate(a.date)}`;
    $('position-sub').textContent = `${signed(money.format(Math.abs(gain)), gain)} ${label}, net of flows`;

    const opts = {
      dates: pos.map((r) => r.date),
      series: [
        { name: 'Position value', color: blue, values: pos.map((r) => r.value), area: true, primary: true },
        { name: 'Net invested', color: muted, values: pos.map((r) => r.invested), step: true },
      ],
      format: (v) => money.format(v),
      axisFormat: (v) => (Math.abs(v) >= 10000 ? moneyCompact.format(v) : money0.format(v)),
      dateFormat: axisDate,
      height: 320,
      label: `Position value from ${shortDate(a.date)} to ${shortDate(b.date)}: ${money.format(a.value)} to ${money.format(b.value)}.`,
    };
    if (positionChart) positionChart.update(opts);
    else positionChart = lineChart($('position-chart'), opts);
  }

  // --- Fund vs benchmark
  const base = navSlice[0];
  const hasBench = navSlice.every((r) => Number.isFinite(r.benchmark)) && Number.isFinite(base.benchmark);
  $('fund-legend').children[1].hidden = !hasBench;
  const series = [{ name: 'Inicio Financial', color: blue, values: navSlice.map((r) => (r.nav / base.nav) * 100), primary: true }];
  if (hasBench) series.push({ name: config.benchmarkLabel, color: muted, values: navSlice.map((r) => (r.benchmark / base.benchmark) * 100) });
  const fundOpts = {
    dates: navSlice.map((r) => r.date),
    series,
    format: (v) => num(v, 1),
    axisFormat: (v) => num(v, 0),
    dateFormat: axisDate,
    height: 280,
    label: `Fund NAV rebased to 100 from ${shortDate(base.date)}.`,
  };
  if (fundChart) fundChart.update(fundOpts);
  else fundChart = lineChart($('fund-chart'), fundOpts);

  // --- Statistics
  const f = fundStats(navSlice, 'nav', config.riskFreeRate);
  const bm = hasBench ? fundStats(navSlice, 'benchmark', config.riskFreeRate) : null;
  $('stats-sub').textContent = `${shortDate(base.date)} – ${shortDate(navSlice[navSlice.length - 1].date)}`;
  $('st-ret').textContent = f ? pct(f.ret) : '—';
  $('st-bench').textContent = bm ? pct(bm.ret) : '—';
  $('st-vol').textContent = f ? pctPlain(f.vol, 1) : '—';
  $('st-dd').textContent = f ? pct(f.maxDD) : '—';
  $('st-sharpe').textContent = f && f.sharpe != null ? num(f.sharpe, 2) : '—';
  $('st-bench-label').textContent = `${config.benchmarkLabel} return`;
}

const REGION_ORDER = ['North America', 'Europe', 'Asia-Pacific'];

// assets.asset_class is a lower-case code ('equity', 'etf'...); the demo data is already labelled.
const ASSET_CLASS_LABELS = { etf: 'ETF', fx: 'FX' };
const assetClassLabel = (c) => (c ? ASSET_CLASS_LABELS[c] || c[0].toUpperCase() + c.slice(1) : 'Other');

function renderHoldings() {
  const holdings = (state.account.holdings || []).map((h) => ({ ...h, weight: Number(h.weight) }))
    .sort((a, b) => b.weight - a.weight);
  const total = holdings.reduce((s, h) => s + h.weight, 0) || 1;

  // Ranked bars (fold the tail into "Other" past 15 lines).
  const MAX_ROWS = 15;
  const shown = holdings.length > MAX_ROWS ? holdings.slice(0, MAX_ROWS - 1) : holdings;
  const rest = holdings.length > MAX_ROWS ? holdings.slice(MAX_ROWS - 1) : [];
  const items = rest.length
    ? [...shown, { ticker: `${rest.length} more`, name: 'Other', weight: rest.reduce((s, h) => s + h.weight, 0), other: true }]
    : shown;
  const max = Math.max(...items.map((h) => h.weight), 0.0001);
  const list = $('holdings-bars');
  list.replaceChildren();
  items.forEach((h) => {
    const li = document.createElement('li');
    li.className = 'bar-row';
    li.tabIndex = 0;
    const label = document.createElement('span');
    label.className = 'bar-label';
    const nameEl = document.createElement('span');
    nameEl.textContent = h.name || h.ticker;
    label.append(nameEl);
    if (h.name) {
      const tick = document.createElement('span');
      tick.className = 'bar-ticker';
      tick.textContent = h.ticker;
      label.append(tick);
    }
    const track = document.createElement('span');
    track.className = 'bar-track';
    const fill = document.createElement('span');
    fill.className = 'bar-fill';
    fill.style.width = `${(h.weight / max) * 100}%`;
    track.append(fill);
    const val = document.createElement('span');
    val.className = 'bar-value';
    val.textContent = pctPlain(h.weight / total, 1);
    li.append(label, track, val);
    li.setAttribute('aria-label', `${h.name || h.ticker}${h.name ? ` (${h.ticker})` : ''}: ${pctPlain(h.weight / total, 1)}`);
    attachTip(li, () => [pctPlain(h.weight / total, 1), `${h.name || h.ticker}${h.name ? ` · ${h.ticker}` : ''}${h.region ? ` · ${h.region}` : ''}`]);
    list.append(li);
  });

  // Regional exposure — a tall segmented bar; colour follows the region, not its rank.
  const byRegion = new Map();
  holdings.forEach((h) => {
    const r = h.region || 'Other';
    byRegion.set(r, (byRegion.get(r) || 0) + h.weight);
  });
  const known = REGION_ORDER.filter((r) => byRegion.has(r));
  const others = [...byRegion.keys()].filter((r) => !REGION_ORDER.includes(r));
  const regions = known.map((r) => ({ name: r, w: byRegion.get(r) }));
  if (others.length) regions.push({ name: others.length === 1 ? others[0] : 'Other', w: others.reduce((s, r) => s + byRegion.get(r), 0) });
  const colorFor = (name) => {
    const i = REGION_ORDER.indexOf(name);
    return css(`--series-${i >= 0 ? i + 1 : 4}`);
  };
  const bar = $('region-bar');
  const legend = $('region-legend');
  bar.replaceChildren();
  legend.replaceChildren();
  const barWidth = bar.clientWidth || 320;
  regions.forEach((r) => {
    const share = r.w / total;
    const seg = document.createElement('span');
    seg.className = 'seg';
    seg.tabIndex = 0;
    seg.style.flexGrow = String(share);
    seg.style.background = colorFor(r.name);
    seg.setAttribute('aria-label', `${r.name}: ${pctPlain(share)}`);
    if (share * barWidth > 52) {
      seg.textContent = pctPlain(share);
      if (colorFor(r.name) === css('--series-4')) seg.classList.add('on-light');
    }
    attachTip(seg, () => [pctPlain(share, 1), r.name]);
    bar.append(seg);

    const li = document.createElement('li');
    const key = document.createElement('span');
    key.className = 'key-swatch';
    key.style.setProperty('--c', colorFor(r.name));
    const label = document.createElement('span');
    label.textContent = r.name;
    const value = document.createElement('span');
    value.className = 'legend-value';
    value.textContent = pctPlain(share, 1);
    li.append(key, label, value);
    legend.append(li);
  });
  bar.setAttribute('aria-label', `Regional exposure: ${regions.map((r) => `${r.name} ${pctPlain(r.w / total)}`).join(', ')}`);

  // Concentration stats.
  const top5 = holdings.slice(0, 5).reduce((s, h) => s + h.weight, 0) / total;
  const classes = new Map();
  holdings.forEach((h) => {
    const label = assetClassLabel(h.asset_class);
    classes.set(label, (classes.get(label) || 0) + h.weight);
  });
  const stats = $('holdings-stats');
  stats.replaceChildren();
  const addStat = (dt, dd) => {
    const wrap = document.createElement('div');
    const t = document.createElement('dt');
    t.textContent = dt;
    const d = document.createElement('dd');
    d.textContent = dd;
    wrap.append(t, d);
    stats.append(wrap);
  };
  addStat('Positions', String(holdings.length));
  addStat('Largest position', holdings.length ? pctPlain(holdings[0].weight / total, 1) : '—');
  addStat('Top five', pctPlain(top5, 1));
  [...classes.entries()].sort((a, b) => b[1] - a[1]).forEach(([c, w]) => addStat(c, pctPlain(w / total, 1)));

  $('holdings-sub').textContent = holdings.length ? `${holdings.length} positions · weights at the latest close` : 'No holdings published yet';
}

const HEAT = [
  { max: -0.05, bg: '#a12727', ink: '#fff', label: '≤ −5%' },
  { max: -0.025, bg: '#dc3c3d', ink: '#fff', label: '−5 to −2.5%' },
  { max: -0.01, bg: '#f4a3a3', ink: '#1d1d1f', label: '−2.5 to −1%' },
  { max: -0.0025, bg: '#fcdcdc', ink: '#1d1d1f', label: '−1 to −0.25%' },
  { max: 0.0025, bg: '#efefef', ink: '#1d1d1f', label: 'Flat' },
  { max: 0.01, bg: '#cce3fd', ink: '#1d1d1f', label: '0.25 to 1%' },
  { max: 0.025, bg: '#84b9f3', ink: '#1d1d1f', label: '1 to 2.5%' },
  { max: 0.05, bg: '#2370cd', ink: '#fff', label: '2.5 to 5%' },
  { max: Infinity, bg: '#0f4a96', ink: '#fff', label: '≥ 5%' },
];
const heatFor = (v) => HEAT.find((h) => v < h.max) || HEAT[HEAT.length - 1];

function renderMonthly() {
  const data = monthlyReturns(state.rows);
  const table = $('heatmap');
  table.replaceChildren();
  const months = Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, i, 1))));
  const thead = table.createTHead();
  const hr = thead.insertRow();
  const corner = document.createElement('th');
  corner.scope = 'col';
  corner.append(Object.assign(document.createElement('span'), { className: 'visually-hidden', textContent: 'Year' }));
  hr.append(corner);
  [...months, 'Year'].forEach((t) => {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = t;
    hr.append(th);
  });
  const body = table.createTBody();
  [...data.entries()].sort((a, b) => b[0] - a[0]).forEach(([year, row]) => {
    const tr = body.insertRow();
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = String(year);
    tr.append(th);
    row.months.forEach((v, i) => {
      const td = tr.insertCell();
      if (v == null) { td.className = 'empty'; return; }
      const h = heatFor(v);
      td.style.background = h.bg;
      td.style.color = h.ink;
      td.textContent = (v * 100).toFixed(1).replace('-', MINUS);
      td.title = `${months[i]} ${year}: ${pct(v)}`;
    });
    const total = tr.insertCell();
    total.className = 'total';
    total.textContent = row.year == null ? '—' : pct(row.year);
  });

  const legend = $('heat-legend');
  legend.replaceChildren();
  HEAT.forEach((h) => {
    const li = document.createElement('li');
    const key = document.createElement('span');
    key.className = 'key-swatch';
    key.style.setProperty('--c', h.bg);
    li.append(key, document.createTextNode(h.label));
    legend.append(li);
  });
}

function renderActivity() {
  const tx = [...state.account.transactions].sort((a, b) => b.trade_date.localeCompare(a.trade_date));
  const tbody = $('activity-table').tBodies[0];
  tbody.replaceChildren();
  $('activity-empty').hidden = tx.length > 0;
  tx.forEach((t) => {
    const tr = tbody.insertRow();
    const amount = Number(t.amount);
    const units = Number(t.units);
    const isRedemption = t.type === 'redemption';
    const chip = Object.assign(document.createElement('span'), {
      className: `chip ${isRedemption ? '' : 'brand'}`,
      textContent: isRedemption ? 'Redemption' : 'Subscription',
    });
    tr.insertCell().textContent = shortDate(t.trade_date);
    tr.insertCell().append(chip);
    const cells = [
      signed(money.format(amount), isRedemption ? -1 : 1),
      units ? money.format(amount / units) : '—',
      num(units, 4),
    ];
    cells.forEach((text) => {
      const td = tr.insertCell();
      td.className = 'num';
      td.textContent = text;
    });
  });
}

function renderAll() {
  renderSummary();
  renderPerformance();
  renderHoldings();
  renderMonthly();
  renderActivity();
}

// ---------------------------------------------------------------- wiring

function showError(error) {
  $('dash-error').hidden = false;
  $('dash-error-text').textContent = (error && error.message) || String(error);
  document.querySelectorAll('.dash-section, .summary-grid').forEach((el) => { el.hidden = true; });
}

async function start() {
  const main = $('main');
  $('dash-error').hidden = true;
  document.querySelectorAll('.dash-section, .summary-grid').forEach((el) => { el.hidden = false; });

  try {
    const account = await loadAccount();
    if (!account) return;
    if (!account.nav || !account.nav.length) {
      throw new Error('The fund has no NAV history yet. Run supabase/seed.sql (or publish your own NAV series) in the Supabase SQL editor.');
    }
    state = { account, rows: buildTimeline(account.nav, account.transactions || []) };
    $('preview-banner').hidden = !account.preview;
    $('bench-name').textContent = config.benchmarkLabel;
    renderAll();
  } catch (error) {
    console.error(error);
    showError(error);
  } finally {
    main.classList.remove('is-loading');
    main.removeAttribute('aria-busy');
  }
}

document.querySelectorAll('#range button').forEach((button) => {
  button.addEventListener('click', () => {
    range = button.dataset.range;
    document.querySelectorAll('#range button').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
    if (state) renderPerformance();
  });
});

const signOutButton = $('sign-out');
if (preview) {
  signOutButton.textContent = 'Exit demo';
  signOutButton.addEventListener('click', () => window.location.assign('fund.html'));
} else {
  signOutButton.addEventListener('click', async () => {
    signOutButton.disabled = true;
    signingOut = true;
    await signOut();
    window.location.replace('fund.html');
  });
}

$('retry').addEventListener('click', start);
start();
