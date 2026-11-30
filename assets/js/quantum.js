// Quantum page: renders the simulator's results from assets/data,
// which tools/build_quantum_data.py generates from scripts/Quantum/src/results.

import { lineChart, attachTip } from './charts.js';

const $ = (id) => document.getElementById(id);
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const fmt = (v, d) => new Intl.NumberFormat('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
const eur = (v) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(v);
const MINUS = '−';
const signedNum = (v, d) => (v < 0 ? MINUS : '') + fmt(Math.abs(v), d);
const pct = (v, d = 2) => `${fmt(v * 100, d)}%`;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const bits = (state) => state.replace(/[|>]/g, '');
const ket = (state) => `|${bits(state)}⟩`;
const hours = (start, end) => (end - start === 1 ? `hour ${start + 1}` : `hours ${start + 1}–${end}`);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function set(key, text) {
  document.querySelectorAll(`[data-q="${key}"]`).forEach((node) => { node.textContent = text; });
}

// Band types keep the same colour everywhere (validated categorical slots).
const TYPE_SLOT = { nuclear: 1, gas: 2, wind: 3 };
const typeColor = (type) => css(`--series-${TYPE_SLOT[type] || 4}`);

// ---------------------------------------------------------------- headline numbers

function renderFigures(d) {
  const { problem, run, states } = d;
  const optimum = states.find((s) => s.state === run.optimumState);
  set('qubits', String(problem.qubits));
  set('states', (2 ** problem.qubits).toLocaleString('en-GB'));
  set('pairs', (run.grid[0] * run.grid[1]).toLocaleString('en-GB'));
  set('grid', `${run.grid[0].toLocaleString('en-GB')} × ${run.grid[1].toLocaleString('en-GB')}`);
  set('ranks', String(run.ranks));
  set('minutes', String(Math.round(run.gridSeconds / 60)));
  set('cost', eur(run.optimumCost));
  set('budget', eur(problem.budget));
  if (optimum) set('amp', `${fmt(optimum.ideal / run.uniform, 1)}×`);
  set('gamma', fmt(run.bestGamma, 4));
  set('alpha', fmt(run.bestAlpha, 4));
  set('emin', signedNum(run.minEnergy, 3));
  set('gridtime', `${Math.round(run.gridSeconds).toLocaleString('en-GB')} s on ${run.ranks} ranks`);
  set('noisylabel', `${fmt(run.noisyP * 100, 0)}% noise`);
  set('shots', run.shots.toLocaleString('en-GB'));
}

// ---------------------------------------------------------------- bands timeline

function renderBands(d) {
  const { bands, demand, budget } = d.problem;
  const chosen = bits(d.run.optimumState);
  const T = demand.length;
  const grid = $('bands');
  grid.style.setProperty('--hours', T);
  grid.replaceChildren();

  const place = (node, row, col, span = 1) => {
    node.style.gridRow = String(row);
    node.style.gridColumn = `${col} / span ${span}`;
    grid.append(node);
    return node;
  };

  let row = 1;
  place(el('div', 'hour-head', 'Hour'), row, 1).style.textAlign = 'left';
  for (let t = 0; t < T; t++) place(el('div', 'hour-head', String(t + 1)), row, t + 2);

  bands.forEach((b, i) => {
    row++;
    const bought = chosen[i] === '1';
    const label = el('div', 'row-label');
    label.append(el('span', null, cap(b.type)), el('span', 'q', `q${b.qubit}`));
    place(label, row, 1);
    for (let t = 0; t < T; t++) place(el('div', 'slot'), row, t + 2);

    const bar = el('div', `band ${bought ? 'bought' : 'skipped'}`, eur(b.cost));
    bar.style.setProperty('--c', typeColor(b.type));
    bar.tabIndex = 0;
    bar.setAttribute('aria-label', `${cap(b.type)}, ${hours(b.start, b.end)}, ${eur(b.cost)}, ${bought ? 'bought' : 'not bought'}`);
    attachTip(bar, () => [`${cap(b.type)} · ${eur(b.cost)}`, `${cap(hours(b.start, b.end))} · ${bought ? 'bought' : 'not bought'}`]);
    place(bar, row, b.start + 2, b.end - b.start);
  });

  row++;
  place(el('div', 'divider'), row, 1, T + 1);
  const coverage = d.run.optimum.coverage;
  row++;
  place(el('div', 'total-label', 'Supplied, MW'), row, 1);
  coverage.forEach((c, t) => place(el('div', `total ${c >= demand[t] ? 'met' : 'short'}`, String(c)), row, t + 2));
  row++;
  place(el('div', 'total-label', 'Demand, MW'), row, 1);
  demand.forEach((v, t) => place(el('div', 'total', String(v)), row, t + 2));

  const legend = $('band-legend');
  legend.replaceChildren();
  [...new Set(bands.map((b) => b.type))]
    .sort((a, b) => (TYPE_SLOT[a] || 9) - (TYPE_SLOT[b] || 9))
    .forEach((type) => {
      const swatch = el('span', 'key-swatch');
      swatch.style.setProperty('--c', typeColor(type));
      const li = el('li');
      li.append(swatch, document.createTextNode(cap(type)));
      legend.append(li);
    });
  const skipped = el('li');
  skipped.append(el('span', 'key-swatch key-skipped'), document.createTextNode('Not bought'));
  legend.append(skipped);

  const exact = coverage.every((c, t) => c === demand[t]);
  const verdict = $('bands-verdict');
  verdict.replaceChildren(
    el('strong', null, exact ? 'Every hour covered exactly.' : 'Every hour covered.'),
    document.createTextNode(` ${eur(d.run.optimumCost)} of a ${eur(budget)} budget — found by QAOA and confirmed by brute force over all ${2 ** d.problem.qubits} plans.`),
  );
}

// ---------------------------------------------------------------- energy landscape

// Diverging scale around 0, which is exactly what a random guess scores:
// blue arm = better than random (down to the minimum), red arm = worse (up to the maximum).
// Each arm spans its own extreme, so both use their full range of steps.
const toRgb = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
const BLUE_ARM = ['#efefef', '#b6d5f8', '#519ced', '#1b64be', '#0e3d7e'].map(toRgb);
const RED_ARM = ['#efefef', '#f6b8b8', '#ec7576', '#c8312f', '#8a1c1c'].map(toRgb);

function armColor(arm, t) {
  const x = Math.min(1, Math.max(0, t)) * (arm.length - 1);
  const i = Math.min(arm.length - 2, Math.floor(x));
  const f = x - i;
  return arm[i].map((c, k) => Math.round(c + (arm[i + 1][k] - c) * f));
}

const divergingColor = (v, min, max) => (v < 0 ? armColor(BLUE_ARM, v / min) : armColor(RED_ARM, v / max));

function renderLandscape(d, values) {
  const { size: N, span, min, max } = d.surface;
  const { bestGamma, bestAlpha, minEnergy } = d.run;
  const energy = (i, j) => min + (values[j * N + i] / 65535) * (max - min);
  const angle = (k) => (k / (N - 1)) * span;

  $('landscape-sub').textContent = `Normalised units · ${d.surface.fullSize.toLocaleString('en-GB')} × ${d.surface.fullSize.toLocaleString('en-GB')} grid, shown at ${N} × ${N}`;
  $('cb-min').textContent = signedNum(min, 2);
  $('cb-max').textContent = signedNum(max, 2);

  // Paint the grid once, offscreen; alpha grows upwards.
  const image = document.createElement('canvas');
  image.width = N;
  image.height = N;
  const ictx = image.getContext('2d');
  const pixels = ictx.createImageData(N, N);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const [r, g, b] = divergingColor(energy(i, j), min, max);
      const o = ((N - 1 - j) * N + i) * 4;
      pixels.data[o] = r;
      pixels.data[o + 1] = g;
      pixels.data[o + 2] = b;
      pixels.data[o + 3] = 255;
    }
  }
  ictx.putImageData(pixels, 0, 0);

  const host = $('landscape');
  const canvas = el('canvas');
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `Energy landscape for gamma and alpha between 0 and 2π. The minimum, ${signedNum(minEnergy, 3)}, is at gamma ${fmt(bestGamma, 3)} and alpha ${fmt(bestAlpha, 3)}.`);
  const pin = el('div', 'pin', `Minimum ${signedNum(minEnergy, 3)}`);
  const tip = el('div', 'chart-tip');
  tip.hidden = true;
  host.replaceChildren(canvas, pin, tip);

  const TICKS = [[0, '0'], [Math.PI / 2, 'π/2'], [Math.PI, 'π'], [(3 * Math.PI) / 2, '3π/2'], [2 * Math.PI, '2π']];
  let g = null;
  let cursor = null; // { i, j } in grid cells

  function draw() {
    const W = Math.max(280, Math.floor(host.clientWidth));
    const m = { top: 6, right: 6, bottom: 44, left: 52 };
    const pw = W - m.left - m.right;
    const ph = Math.round(Math.min(pw * 0.72, 460));
    const H = ph + m.top + m.bottom;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.height = `${H}px`;
    const c = canvas.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    c.drawImage(image, m.left, m.top, pw, ph);

    const xOf = (v) => m.left + (v / span) * pw;
    const yOf = (v) => m.top + ph - (v / span) * ph;
    const font = getComputedStyle(document.body).fontFamily;
    c.fillStyle = css('--text-3');
    c.font = `12px ${font}`;
    c.textBaseline = 'top';
    TICKS.forEach(([v, label], k) => {
      c.textAlign = k === 0 ? 'left' : k === TICKS.length - 1 ? 'right' : 'center';
      c.fillText(label, xOf(v), m.top + ph + 8);
    });
    c.textAlign = 'right';
    c.textBaseline = 'middle';
    TICKS.forEach(([v, label]) => c.fillText(label, m.left - 10, Math.min(m.top + ph - 6, Math.max(m.top + 6, yOf(v)))));
    c.fillStyle = css('--text-2');
    c.font = `600 13px ${font}`;
    c.textAlign = 'center';
    c.textBaseline = 'bottom';
    c.fillText('γ — cost angle', m.left + pw / 2, H - 2);
    c.save();
    c.translate(12, m.top + ph / 2);
    c.rotate(-Math.PI / 2);
    c.textBaseline = 'middle';
    c.fillText('α — mixer angle', 0, 0);
    c.restore();

    // The minimum: a ring with a surface-coloured halo.
    const mx = xOf(bestGamma);
    const my = yOf(bestAlpha);
    c.beginPath();
    c.arc(mx, my, 6, 0, 2 * Math.PI);
    c.lineWidth = 2.5;
    c.strokeStyle = '#fff';
    c.stroke();
    const pinLeft = mx + 140 > W ? mx - 152 : mx;
    pin.style.left = `${pinLeft}px`;
    pin.style.top = `${my}px`;
    pin.hidden = cursor !== null;

    if (cursor) {
      const cx = m.left + (cursor.i / (N - 1)) * pw;
      const cy = m.top + ph - (cursor.j / (N - 1)) * ph;
      c.strokeStyle = 'rgba(255, 255, 255, 0.75)';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(Math.round(cx) + 0.5, m.top);
      c.lineTo(Math.round(cx) + 0.5, m.top + ph);
      c.moveTo(m.left, Math.round(cy) + 0.5);
      c.lineTo(m.left + pw, Math.round(cy) + 0.5);
      c.stroke();
      c.beginPath();
      c.arc(cx, cy, 4.5, 0, 2 * Math.PI);
      c.fillStyle = '#fff';
      c.fill();
    }
    g = { W, m, pw, ph };
  }

  function showTip() {
    if (!cursor || !g) { tip.hidden = true; return; }
    const { i, j } = cursor;
    tip.replaceChildren(el('div', 'chart-tip-date', `γ ${fmt(angle(i), 3)} · α ${fmt(angle(j), 3)}`));
    const rowEl = el('div', 'chart-tip-row');
    const e = energy(i, j);
    const verdict = Math.abs(e) < 0.005 ? 'same as a random guess' : e < 0 ? 'better than a random guess' : 'worse than a random guess';
    rowEl.append(el('strong', null, signedNum(e, 3)), el('span', null, verdict));
    tip.append(rowEl);
    tip.hidden = false;
    const cx = g.m.left + (i / (N - 1)) * g.pw;
    const cy = g.m.top + g.ph - (j / (N - 1)) * g.ph;
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    tip.style.left = `${cx + 14 + tw > g.W ? cx - tw - 14 : cx + 14}px`;
    tip.style.top = `${Math.max(0, cy - th - 12)}px`;
  }

  const cellAt = (event) => {
    const r = canvas.getBoundingClientRect();
    const px = event.clientX - r.left;
    const py = event.clientY - r.top;
    if (px < g.m.left || px > g.m.left + g.pw || py < g.m.top || py > g.m.top + g.ph) return null;
    return {
      i: Math.round(((px - g.m.left) / g.pw) * (N - 1)),
      j: Math.round(((g.m.top + g.ph - py) / g.ph) * (N - 1)),
    };
  };
  const update = (next) => { cursor = next; draw(); showTip(); };

  canvas.addEventListener('pointermove', (e) => update(cellAt(e)));
  canvas.addEventListener('pointerdown', (e) => update(cellAt(e)));
  canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') update(null); });
  canvas.addEventListener('blur', () => update(null));
  canvas.addEventListener('focus', () => {
    update({ i: Math.round((bestGamma / span) * (N - 1)), j: Math.round((bestAlpha / span) * (N - 1)) });
  });
  canvas.addEventListener('keydown', (e) => {
    if (!cursor) return;
    const stride = e.shiftKey ? 10 : 1;
    const moves = { ArrowLeft: [-stride, 0], ArrowRight: [stride, 0], ArrowUp: [0, stride], ArrowDown: [0, -stride] };
    if (e.key === 'Escape') { update(null); return; }
    if (!moves[e.key]) return;
    e.preventDefault();
    const [di, dj] = moves[e.key];
    update({ i: Math.min(N - 1, Math.max(0, cursor.i + di)), j: Math.min(N - 1, Math.max(0, cursor.j + dj)) });
  });

  let lastWidth = 0;
  new ResizeObserver(() => {
    const w = Math.floor(host.clientWidth);
    if (w !== lastWidth) { lastWidth = w; draw(); showTip(); }
  }).observe(host);
  draw();
}

// ---------------------------------------------------------------- measured answers

function tagsFor(s, d) {
  const short = s.coverage.map((c, t) => (c < d.problem.demand[t] ? t + 1 : null)).filter(Boolean);
  if (s.state === d.run.optimumState) return [['Optimal', 'good']];
  if (short.length) return [[`Short at hour ${short.join(', ')}`, 'warn']];
  if (!s.withinBudget) return [['Over budget', 'warn']];
  return [['Valid', '']];
}

function renderAnswers(d) {
  const { run } = d;
  const list = $('answers');
  list.replaceChildren();
  const max = Math.max(...d.states.map((s) => Math.max(s.ideal, s.noisy)));
  const width = (v) => `${(v / max) * 100}%`;

  d.states.forEach((s) => {
    const left = el('div');
    left.append(el('div', 'answer-state', ket(s.state)));
    const meta = el('div', 'answer-meta');
    meta.append(el('span', null, eur(s.cost)));
    tagsFor(s, d).forEach(([text, kind]) => meta.append(el('span', `chip ${kind}`, text)));
    left.append(meta);

    const bars = el('div', 'answer-bars');
    const ideal = el('span', 'bar ideal');
    ideal.style.width = width(s.ideal);
    const noisy = el('span', 'bar noisy');
    noisy.style.width = width(s.noisy);
    const rule = el('span', 'rule');
    rule.style.left = width(run.uniform);
    bars.append(ideal, noisy, rule);

    const valuesEl = el('div', 'answer-values');
    valuesEl.append(el('strong', null, pct(s.ideal)), el('span', null, pct(s.noisy)));

    const li = el('li', 'answer');
    li.tabIndex = 0;
    li.setAttribute('aria-label', `${ket(s.state)}, ${eur(s.cost)}, ${tagsFor(s, d).map((t) => t[0]).join(', ')}: ${pct(s.ideal)} with ideal qubits, ${pct(s.noisy)} with noise`);
    li.append(left, bars, valuesEl);
    attachTip(li, () => [
      `${pct(s.ideal)} ideal · ${pct(s.noisy)} noisy`,
      `Supplies ${s.coverage.join(' · ')} MW · random guess ${pct(run.uniform)}`,
    ]);
    list.append(li);
  });

  const optimum = d.states.find((s) => s.state === run.optimumState);
  $('answers-lede').textContent = `Measuring the optimised state ${run.shots.toLocaleString('en-GB')} times. `
    + `The most frequent plans are almost tied — and the optimum leads, at ${pct(optimum.ideal)} against ${pct(run.uniform)} for a random guess.`;
}

// ---------------------------------------------------------------- noise

function renderNoise(d) {
  const s = d.sweep;
  const n = d.problem.qubits;
  const nearest = (target) => s.p.reduce((best, p, i) => (Math.abs(p - target) < Math.abs(s.p[best] - target) ? i : best), 0);
  const lastP = s.p[s.p.length - 1];
  const wholePercents = Array.from({ length: Math.floor(lastP * 100 + 1e-9) + 1 }, (_, k) => nearest(k / 100));
  lineChart($('noise-chart'), {
    dates: s.p.map(String),
    series: [
      { name: 'Fidelity', color: css('--series-1'), values: s.fidelity, primary: true },
      { name: 'Purity', color: css('--series-2'), values: s.purity },
    ],
    format: (v) => pct(v, 1),
    axisFormat: (v) => `${Math.round(v * 100)}%`,
    dateFormat: (p, _span, long) => (long ? `p = ${fmt(Number(p) * 100, 2)}%` : `${Math.round(Number(p) * 100)}%`),
    domain: [0, 1],
    xTicks: wholePercents,
    height: 300,
    label: `Fidelity and purity fall from 100% towards zero as the depolarising probability rises from 0 to ${fmt(s.p[s.p.length - 1] * 100, 0)}%.`,
  });

  set('fid1', pct(s.fidelity[nearest(d.run.noisyP)], 0));
  const optimum = d.states.find((st) => st.state === d.run.optimumState);
  if (optimum) set('opt1', pct(optimum.noisy, 2));
  if (s.firstDriftP != null) {
    const k = nearest(s.firstDriftP);
    set('drift', `at ${fmt(s.p[k] * 100, 2)}%, to ${eur(s.topCost[k])}`);
  }
  const last = s.p.length - 1;
  set('entropy', `${fmt(s.entropy[last], 2)} nats`);
  set('entropynote', `At p = ${fmt(s.p[last] * 100, 0)}%. A completely random state would reach ln ${2 ** n} ≈ ${fmt(Math.log(2 ** n), 2)} nats.`);
}

// ---------------------------------------------------------------- start

async function start() {
  try {
    const [data, surface] = await Promise.all([
      fetch('assets/data/quantum.json').then((r) => { if (!r.ok) throw new Error(`quantum.json: HTTP ${r.status}`); return r.json(); }),
      fetch('assets/data/energy-surface.bin').then((r) => { if (!r.ok) throw new Error(`energy-surface.bin: HTTP ${r.status}`); return r.arrayBuffer(); }),
    ]);
    renderFigures(data);
    renderBands(data);
    renderLandscape(data, new Uint16Array(surface));
    renderAnswers(data);
    renderNoise(data);
  } catch (error) {
    console.error(error);
    ['bands', 'landscape', 'answers', 'noise-chart'].forEach((id) => {
      $(id).replaceChildren(el('p', 'colorbar-note', 'The results could not be loaded. Try refreshing the page.'));
    });
  }
}

start();
