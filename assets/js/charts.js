// Minimal SVG charts for the Inicio Financial dashboard. No dependencies.
// Specs: 2px lines, hairline solid grid, ~10% area wash, crosshair that snaps
// to the nearest date, one tooltip listing every series, keyboard support.

const NS = 'http://www.w3.org/2000/svg';
let uid = 0;

function svgEl(tag, attrs = {}, parent = null) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (parent) parent.appendChild(el);
  return el;
}

function div(className, text) {
  const el = document.createElement('div');
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

export function niceTicks(min, max, count = 5) {
  const raw = (max - min) / Math.max(1, count - 1);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Number(v.toFixed(10)));
  return ticks;
}

function pathD(values, x, y, step) {
  let d = '';
  let prev = null;
  values.forEach((v, i) => {
    if (!Number.isFinite(v)) { prev = null; return; }
    if (prev === null) d += `M${x(i)},${y(v)}`;
    else if (step) d += `L${x(i)},${y(prev)}L${x(i)},${y(v)}`;
    else d += `L${x(i)},${y(v)}`;
    prev = v;
  });
  return d;
}

/**
 * Line chart.
 *   dates       ISO date strings, plotted evenly by index (trading days)
 *   series      [{ name, color, values, area?, step?, primary? }]
 *   format      value -> tooltip / end-label string
 *   axisFormat  value -> y tick string
 *   dateFormat  (iso, spanDays, long) -> string
 *   height      px, including the x-axis band
 *   label       accessible summary
 *   domain      optional [min, max] for the y-axis (e.g. [0, 1] for a share)
 *   xTicks      optional indices to label on the x-axis (default: evenly spaced)
 */
export function lineChart(container, options) {
  let o = { height: 300, label: '', ...options };
  const id = ++uid;
  container.replaceChildren();
  container.classList.add('chart');
  const svg = svgEl('svg', { role: 'img', tabindex: '0', class: 'chart-svg' });
  const tip = div('chart-tip');
  tip.hidden = true;
  container.append(svg, tip);

  let g = null;        // geometry of the current render
  let active = null;   // index under the crosshair
  let lastWidth = 0;

  function render() {
    const { dates, series, height: H } = o;
    const W = Math.max(280, Math.floor(container.clientWidth));
    lastWidth = W;
    const n = dates.length;
    svg.setAttribute('aria-label', o.label);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('height', H);
    svg.replaceChildren();
    if (!n) return;

    const values = series.flatMap((s) => s.values).filter(Number.isFinite);
    let lo = Math.min(...values);
    let hi = Math.max(...values);
    if (lo === hi) { lo -= 1; hi += 1; }
    const pad = (hi - lo) * 0.06;
    const ticks = o.domain
      ? niceTicks(o.domain[0], o.domain[1], H < 260 ? 4 : 5)
      : niceTicks(lo - pad, hi + pad, H < 260 ? 4 : 5);
    const y0 = ticks[0];
    const y1 = ticks[ticks.length - 1];
    const tickLabels = ticks.map(o.axisFormat || o.format);

    const endLabels = W >= 560;
    const m = {
      top: 14,
      right: endLabels ? 78 : 14,
      bottom: 30,
      left: Math.max(36, Math.max(...tickLabels.map((t) => t.length)) * 7 + 16),
    };
    const pw = W - m.left - m.right;
    const ph = H - m.top - m.bottom;
    const x = (i) => m.left + (n <= 1 ? pw / 2 : (i * pw) / (n - 1));
    const y = (v) => m.top + (1 - (v - y0) / (y1 - y0)) * ph;

    const defs = svgEl('defs', {}, svg);
    const grid = svgEl('g', {}, svg);

    ticks.forEach((t, k) => {
      svgEl('line', { x1: m.left, x2: W - m.right, y1: y(t), y2: y(t), class: k === 0 ? 'chart-axis' : 'chart-grid' }, grid);
      svgEl('text', { x: m.left - 10, y: y(t), class: 'chart-tick', 'text-anchor': 'end', 'dominant-baseline': 'middle' }, grid)
        .textContent = tickLabels[k];
    });

    const spanDays = (Date.parse(dates[n - 1]) - Date.parse(dates[0])) / 864e5;
    const xCount = Math.max(2, Math.min(7, Math.floor(pw / 120)));
    const xIdx = o.xTicks || Array.from({ length: xCount }, (_, k) => Math.round((k * (n - 1)) / (xCount - 1)));
    xIdx.forEach((i) => {
      const anchor = i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle';
      svgEl('text', { x: x(i), y: H - 8, class: 'chart-tick', 'text-anchor': anchor }, grid)
        .textContent = o.dateFormat(dates[i], spanDays, false);
    });

    // Series: areas first so every line sits above every wash.
    series.forEach((s, si) => {
      if (!s.area) return;
      const finite = s.values.map((v, i) => (Number.isFinite(v) ? i : -1)).filter((i) => i >= 0);
      if (!finite.length) return;
      const gid = `wash-${id}-${si}`;
      const lg = svgEl('linearGradient', { id: gid, x1: 0, x2: 0, y1: 0, y2: 1 }, defs);
      svgEl('stop', { offset: 0, 'stop-color': s.color, 'stop-opacity': 0.14 }, lg);
      svgEl('stop', { offset: 1, 'stop-color': s.color, 'stop-opacity': 0.02 }, lg);
      const base = m.top + ph;
      svgEl('path', {
        d: `${pathD(s.values, x, y, s.step)}L${x(finite[finite.length - 1])},${base}L${x(finite[0])},${base}Z`,
        fill: `url(#${gid})`,
      }, svg);
    });
    series.forEach((s) => {
      svgEl('path', {
        d: pathD(s.values, x, y, s.step),
        fill: 'none',
        stroke: s.color,
        'stroke-width': 2,
        'stroke-linejoin': 'round',
        'stroke-linecap': 'round',
      }, svg);
    });

    // End markers and end-value labels (dropped where they would collide).
    const ends = series.map((s) => {
      let i = s.values.length - 1;
      while (i >= 0 && !Number.isFinite(s.values[i])) i--;
      return i >= 0 ? { s, i, v: s.values[i], ty: y(s.values[i]) } : null;
    }).filter(Boolean);
    ends.forEach((e) => {
      svgEl('circle', { cx: x(e.i), cy: e.ty, r: 4, fill: e.s.color, stroke: '#fff', 'stroke-width': 2 }, svg);
    });
    if (endLabels) {
      const placed = [];
      [...ends].sort((a, b) => (b.s.primary ? 1 : 0) - (a.s.primary ? 1 : 0)).forEach((e) => {
        if (placed.some((p) => Math.abs(p - e.ty) < 16)) return;
        placed.push(e.ty);
        svgEl('text', {
          x: x(e.i) + 10,
          y: e.ty,
          'dominant-baseline': 'middle',
          class: e.s.primary ? 'chart-end chart-end-primary' : 'chart-end',
        }, svg).textContent = o.format(e.v);
      });
    }

    // Crosshair layer.
    const cross = svgEl('g', { visibility: 'hidden', 'pointer-events': 'none' }, svg);
    const crossLine = svgEl('line', { y1: m.top, y2: m.top + ph, class: 'chart-cross' }, cross);
    const crossDots = series.map((s) => svgEl('circle', { r: 4.5, fill: s.color, stroke: '#fff', 'stroke-width': 2 }, cross));

    g = { W, m, pw, n, x, y, cross, crossLine, crossDots };
    if (active !== null) show(Math.min(active, n - 1));
  }

  function indexAt(clientX) {
    const r = svg.getBoundingClientRect();
    const scale = g.W / r.width;
    const px = (clientX - r.left) * scale;
    return Math.max(0, Math.min(g.n - 1, Math.round(((px - g.m.left) / g.pw) * (g.n - 1))));
  }

  function show(i) {
    if (!g) return;
    active = i;
    const { series, dates } = o;
    g.cross.setAttribute('visibility', 'visible');
    g.crossLine.setAttribute('x1', g.x(i));
    g.crossLine.setAttribute('x2', g.x(i));
    series.forEach((s, k) => {
      const v = s.values[i];
      const dot = g.crossDots[k];
      if (Number.isFinite(v)) {
        dot.setAttribute('cx', g.x(i));
        dot.setAttribute('cy', g.y(v));
        dot.setAttribute('visibility', 'visible');
      } else {
        dot.setAttribute('visibility', 'hidden');
      }
    });

    tip.replaceChildren(div('chart-tip-date', o.dateFormat(dates[i], 0, true)));
    series.forEach((s) => {
      const row = div('chart-tip-row');
      const key = document.createElement('span');
      key.className = 'chart-tip-key';
      key.style.background = s.color;
      const value = document.createElement('strong');
      value.textContent = Number.isFinite(s.values[i]) ? o.format(s.values[i]) : '—';
      const name = document.createElement('span');
      name.textContent = s.name;
      row.append(key, value, name);
      tip.append(row);
    });
    tip.hidden = false;

    const scale = svg.getBoundingClientRect().width / g.W || 1;
    const px = g.x(i) * scale;
    const tw = tip.offsetWidth;
    let left = px + 14;
    if (left + tw > container.clientWidth - 4) left = px - tw - 14;
    tip.style.left = `${Math.max(4, left)}px`;
    tip.style.top = `${g.m.top}px`;
  }

  function hide() {
    active = null;
    if (g) g.cross.setAttribute('visibility', 'hidden');
    tip.hidden = true;
  }

  svg.addEventListener('pointermove', (e) => show(indexAt(e.clientX)));
  svg.addEventListener('pointerdown', (e) => show(indexAt(e.clientX)));
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
  svg.addEventListener('focus', () => show(active ?? g.n - 1));
  svg.addEventListener('blur', hide);
  svg.addEventListener('keydown', (e) => {
    if (!g) return;
    const stride = e.shiftKey ? 10 : 1;
    let i = active ?? g.n - 1;
    if (e.key === 'ArrowLeft') i -= stride;
    else if (e.key === 'ArrowRight') i += stride;
    else if (e.key === 'Home') i = 0;
    else if (e.key === 'End') i = g.n - 1;
    else if (e.key === 'Escape') { hide(); return; }
    else return;
    e.preventDefault();
    show(Math.max(0, Math.min(g.n - 1, i)));
  });

  const ro = new ResizeObserver(() => {
    if (Math.floor(container.clientWidth) !== lastWidth) render();
  });
  ro.observe(container);
  render();

  return {
    update(next) { o = { ...o, ...next }; active = null; tip.hidden = true; render(); },
    destroy() { ro.disconnect(); container.replaceChildren(); },
  };
}

/** Lightweight hover/focus tooltip for HTML marks (bars, segments). */
export function attachTip(el, lines) {
  let tip = null;
  const open = (clientX, clientY) => {
    if (!tip) {
      tip = div('chart-tip chart-tip-float');
      document.body.appendChild(tip);
    }
    tip.replaceChildren(...lines().map((text, k) => div(k === 0 ? 'chart-tip-value' : 'chart-tip-name', text)));
    const r = el.getBoundingClientRect();
    const x = clientX ?? r.left + r.width / 2;
    const y = clientY ?? r.top;
    tip.style.left = `${Math.min(window.innerWidth - tip.offsetWidth - 8, Math.max(8, x + 12))}px`;
    tip.style.top = `${Math.max(8, y - tip.offsetHeight - 12) + window.scrollY}px`;
  };
  const close = () => { if (tip) { tip.remove(); tip = null; } };
  el.addEventListener('pointermove', (e) => open(e.clientX, e.clientY));
  el.addEventListener('pointerleave', close);
  el.addEventListener('focus', () => open());
  el.addEventListener('blur', close);
}
