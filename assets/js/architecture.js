// Programming page: draws assets/data/architecture.json as an interactive module map.
// The JSON is regenerated from the source repositories on every push (tools/build_architecture.py).
// Dependency-free SVG, same approach as charts.js.

(() => {
  const root = document.getElementById('arch-map');
  if (!root) return;

  const SVG = 'http://www.w3.org/2000/svg';
  const W = 176, H = 72, COL_GAP = 84, ROW_GAP = 22, PAD = 20;
  const LANG_COLOR = {
    'C++': '#1f4fe0', Python: '#0a8f7a', OCaml: '#c77d0a',
    Bash: '#6e6e73', launchd: '#6e6e73', Notebook: '#7a4fd6',
  };
  const EDGE_LABEL = { include: 'includes', import: 'imports', run: 'runs', data: 'reads data from' };

  const el = (name, attrs = {}, parent) => {
    const n = document.createElementNS(SVG, name);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plural = (n, word) => `${n.toLocaleString('en-GB')} ${word}${n === 1 ? '' : 's'}`;

  fetch(root.dataset.src, { cache: 'no-cache' })
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(draw)
    .catch(() => {
      root.querySelector('.arch-status').textContent =
        'The architecture map could not be loaded. The module list below covers the same ground.';
    });

  function draw(data) {
    const nodes = data.nodes, edges = data.edges;
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const outs = new Map(nodes.map((n) => [n.id, []]));
    const ins = new Map(nodes.map((n) => [n.id, []]));
    edges.forEach((e) => { outs.get(e.from).push(e); ins.get(e.to).push(e); });

    // ---- Layout: columns by dependency depth; data and third-party on the right ----
    const isMod = (n) => n.kind === 'module';
    const standalone = nodes.filter((n) => !outs.get(n.id).length && !ins.get(n.id).length);
    const placed = nodes.filter((n) => !standalone.includes(n));
    const depth = new Map();
    const visiting = new Set();
    const depthOf = (n) => {
      if (depth.has(n.id)) return depth.get(n.id);
      if (visiting.has(n.id)) return 0;                      // cycle guard
      visiting.add(n.id);
      let d = 0;
      ins.get(n.id).forEach((e) => {
        const p = byId.get(e.from);
        if (isMod(p) && isMod(n)) d = Math.max(d, depthOf(p) + 1);
      });
      visiting.delete(n.id);
      depth.set(n.id, d);
      return d;
    };
    placed.filter(isMod).forEach(depthOf);
    const lastMod = Math.max(0, ...placed.filter(isMod).map((n) => depth.get(n.id)));
    const sideCol = placed.some((n) => !isMod(n)) ? lastMod + 1 : lastMod;
    placed.filter((n) => !isMod(n)).forEach((n) => depth.set(n.id, sideCol));

    const cols = Array.from({ length: sideCol + 1 }, () => []);
    placed
      .sort((a, b) => (a.group || '~').localeCompare(b.group || '~') || a.id.localeCompare(b.id))
      .forEach((n) => cols[depth.get(n.id)].push(n));

    // Barycentre sweeps to reduce crossings
    const pos = new Map();
    const reindex = () => cols.forEach((c) => c.forEach((n, i) => pos.set(n.id, i)));
    const bary = (n, list) => {
      const v = list.map((e) => pos.get(e.from === n.id ? e.to : e.from)).filter((x) => x !== undefined);
      return v.length ? v.reduce((a, b) => a + b, 0) / v.length : pos.get(n.id);
    };
    reindex();
    for (let pass = 0; pass < 4; pass++) {
      const order = pass % 2 ? [...cols.keys()].reverse() : [...cols.keys()];
      order.forEach((ci) => {
        const key = new Map(cols[ci].map((n) => [n.id, bary(n, pass % 2 ? outs.get(n.id) : ins.get(n.id))]));
        cols[ci].sort((a, b) => key.get(a.id) - key.get(b.id));
        reindex();
      });
    }

    const tallest = Math.max(...cols.map((c) => c.length));
    const colH = (n) => n * H + (n - 1) * ROW_GAP;
    const bodyH = colH(tallest);
    const width = PAD * 2 + cols.length * W + (cols.length - 1) * COL_GAP;
    const perRow = Math.max(1, Math.floor((width - PAD * 2 + COL_GAP) / (W + COL_GAP)));
    const standRows = Math.ceil(standalone.length / perRow);
    const standTop = PAD + bodyH + 44;
    const height = standalone.length ? standTop + standRows * (H + ROW_GAP) : PAD * 2 + bodyH;

    const box = new Map();
    cols.forEach((c, ci) => c.forEach((n, i) => {
      box.set(n.id, { x: PAD + ci * (W + COL_GAP), y: PAD + (bodyH - colH(c.length)) / 2 + i * (H + ROW_GAP) });
    }));
    standalone.forEach((n, i) => {
      box.set(n.id, { x: PAD + (i % perRow) * (W + COL_GAP), y: standTop + Math.floor(i / perRow) * (H + ROW_GAP) });
    });

    // ---- Reachability for highlighting (everything upstream and downstream) ----
    const reach = (start, map, key) => {
      const seen = new Set([start]);
      const stack = [start];
      while (stack.length) map.get(stack.pop()).forEach((e) => {
        if (!seen.has(e[key])) { seen.add(e[key]); stack.push(e[key]); }
      });
      return seen;
    };

    // ---- Draw ----
    const svg = el('svg', {
      viewBox: `0 0 ${width} ${height}`, role: 'group', class: 'arch-svg',
      'aria-label': 'Module dependency map of the quant library',
    });
    svg.style.minWidth = `${Math.min(width, 980)}px`;
    const defs = el('defs', {}, svg);
    [['arrow', '#9a9aa2'], ['arrow-on', '#1f4fe0']].forEach(([id, fill]) => {
      const m = el('marker', { id: `arch-${id}`, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 8, markerHeight: 8, orient: 'auto' }, defs);
      el('path', { d: 'M1 1 L9 5 L1 9 Z', fill }, m);
    });

    if (standalone.length) {
      const t = el('text', { x: PAD, y: standTop - 14, class: 'arch-band' }, svg);
      t.textContent = 'Standalone, no links detected';
    }

    const edgeG = el('g', { class: 'arch-edges' }, svg);
    const edgeEls = edges.map((e) => {
      const a = box.get(e.from), b = box.get(e.to);
      const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x - 2, y2 = b.y + H / 2;
      const dx = Math.max(40, (x2 - x1) / 2);
      const p = el('path', {
        d: `M${x1} ${y1} C${x1 + dx} ${y1} ${x2 - dx} ${y2} ${x2} ${y2}`,
        class: `arch-edge ${e.kind}`, 'marker-end': 'url(#arch-arrow)',
      }, edgeG);
      return { e, p };
    });

    const nodeEls = new Map();
    const nodeG = el('g', { class: 'arch-nodes' }, svg);
    nodes.forEach((n) => {
      const b = box.get(n.id);
      const lang = n.langs[0];
      const g = el('g', {
        class: `arch-node ${n.kind}`, transform: `translate(${b.x} ${b.y})`,
        tabindex: 0, role: 'button', 'aria-pressed': 'false',
      }, nodeG);
      const uses = outs.get(n.id).map((e) => byId.get(e.to).label);
      const meta = n.kind === 'external' ? `used by ${plural(ins.get(n.id).length, 'module')}`
        : `${plural(n.files, 'file')}${n.loc ? ` · ${n.loc.toLocaleString('en-GB')} lines` : ''}`;
      const caption = n.kind === 'external' ? 'Third-party'
        : n.kind === 'data' ? 'Data'
        : [n.group, n.langs.slice(0, 2).join(' + ')].filter(Boolean).join(' · ');
      g.setAttribute('aria-label', `${n.label}. ${caption}. ${meta}.${uses.length ? ` Uses ${uses.join(', ')}.` : ''}`);
      el('title', {}, g).textContent = n.desc ? `${n.label}: ${n.desc}` : n.label;
      el('rect', { width: W, height: H, rx: 14, class: 'arch-box' }, g);
      if (n.kind === 'module') el('rect', { x: 0, y: 14, width: 4, height: H - 28, rx: 2, fill: LANG_COLOR[lang] || '#6e6e73' }, g);
      el('text', { x: 18, y: 22, class: 'arch-cap' }, g).textContent = caption;
      el('text', { x: 18, y: 42, class: 'arch-label' }, g).textContent = n.label;
      el('text', { x: 18, y: 60, class: 'arch-meta' }, g).textContent = meta;
      nodeEls.set(n.id, g);
    });

    // ---- Interaction ----
    const detail = root.querySelector('.arch-detail');
    let selected = null;
    const paint = (id) => {
      if (!id) {
        svg.classList.remove('is-focus');
        nodeEls.forEach((g) => g.classList.remove('on', 'dim'));
        edgeEls.forEach(({ p }) => { p.classList.remove('on', 'dim'); p.setAttribute('marker-end', 'url(#arch-arrow)'); });
        return;
      }
      const up = reach(id, outs, 'to'), down = reach(id, ins, 'from');
      const rel = new Set([...up, ...down]);
      svg.classList.add('is-focus');
      nodeEls.forEach((g, nid) => { g.classList.toggle('on', nid === id); g.classList.toggle('dim', !rel.has(nid)); });
      edgeEls.forEach(({ e, p }) => {
        const on = (up.has(e.from) && up.has(e.to)) || (down.has(e.from) && down.has(e.to));
        p.classList.toggle('on', on); p.classList.toggle('dim', !on);
        p.setAttribute('marker-end', `url(#arch-${on ? 'arrow-on' : 'arrow'})`);
      });
    };
    const show = (n) => {
      const list = (rows) => rows.length ? rows.map(esc).join(', ') : 'nothing detected';
      const uses = outs.get(n.id).map((e) => `${byId.get(e.to).label} (${EDGE_LABEL[e.kind]})`);
      const usedBy = ins.get(n.id).map((e) => byId.get(e.from).label);
      const langs = n.langs.length ? n.langs.map((l) => `<span class="chip">${esc(l)}</span>`).join('') : '';
      const members = n.members.length ? `<p class="arch-files">${n.members.map((m) => `<code>${esc(m)}</code>`).join(' ')}</p>` : '';
      const link = n.url ? `<a class="arch-src" href="${esc(n.url)}" target="_blank" rel="noopener">View source on GitHub ↗</a>` : '';
      detail.innerHTML = `
        <div class="arch-detail-head"><h3>${esc(n.label)}</h3>${langs}</div>
        ${n.desc ? `<p>${esc(n.desc)}</p>` : ''}
        <dl>
          <div><dt>Uses</dt><dd>${list(uses)}</dd></div>
          <div><dt>Used by</dt><dd>${list(usedBy)}</dd></div>
        </dl>${members}${link}`;
    };
    const select = (id) => {
      selected = selected === id ? null : id;
      nodeEls.forEach((g, nid) => g.setAttribute('aria-pressed', String(nid === selected)));
      paint(selected);
      if (selected) show(byId.get(selected));
      else detail.innerHTML = '<p class="arch-hint">Select a module to see what it uses, what uses it, and where the code lives.</p>';
    };
    nodeEls.forEach((g, id) => {
      g.addEventListener('mouseenter', () => paint(id));
      g.addEventListener('mouseleave', () => paint(selected));
      g.addEventListener('focus', () => paint(id));
      g.addEventListener('blur', () => paint(selected));
      g.addEventListener('click', () => select(id));
      g.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); select(id); }
      });
    });

    // ---- Mount, with the "generated from" line ----
    root.querySelector('.arch-status').remove();
    root.querySelector('.arch-scroll').appendChild(svg);
    const when = new Date(data.generated).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    const srcs = data.sources.map((s) => s.url
      ? `<a href="${esc(s.url)}/commit/${esc(s.commit)}" target="_blank" rel="noopener">${esc(s.name)}@${esc(s.commit)}</a>` : esc(`${s.name}@${s.commit}`)).join(' · ');
    root.querySelector('.arch-stamp').innerHTML = `Generated from the code on ${when} — ${srcs}. Rebuilt automatically on every push.`;
  }
})();
