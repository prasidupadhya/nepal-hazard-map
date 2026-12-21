// Nepal seen from the south, drawn from real heights (scripts/bake-skyline.js): five ridgelines, the nearest
// one the colour of the page, so the page itself becomes the ground. Readings stand where their stations are.
const SVG = 'http://www.w3.org/2000/svg', SNOW = 5000, TINT = ['var(--paper)', '#7d9ea6', '#9bb7bc', '#b8cbce', '#cfdbdc'];
// name, lon, lat, metres: the peaks people look for
export const PEAKS = [
  [{ en: 'Everest', ne: 'सगरमाथा' }, 86.925, 27.9881, 8849], [{ en: 'Kangchenjunga', ne: 'कञ्चनजङ्घा' }, 88.1475, 27.7025, 8586],
  [{ en: 'Makalu', ne: 'मकालु' }, 87.0889, 27.8897, 8485], [{ en: 'Cho Oyu', ne: 'चोयु' }, 86.6608, 28.0942, 8188],
  [{ en: 'Dhaulagiri', ne: 'धौलागिरी' }, 83.4875, 28.6983, 8167], [{ en: 'Manaslu', ne: 'मनास्लु' }, 84.5597, 28.5497, 8163],
  [{ en: 'Annapurna', ne: 'अन्नपूर्ण' }, 83.8203, 28.5958, 8091], [{ en: 'Api', ne: 'अपी' }, 80.9331, 30.0044, 7132],
];
let dataP = null;
const load = () => (dataP ??= fetch('terrain/skyline.json').then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).catch((e) => { dataP = null; throw e; }));
const node = (tag, attrs, parent) => { const n = document.createElementNS(SVG, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); parent?.append(n); return n; };

// points: [{ ll, h (px above the ground), r, c, hollow, text }]; label(peak) → [name, height]
export async function skyline(el, { points = [], peaks = [], label, onPick } = {}) {
  let S; try { S = await load(); } catch { return { set() {} }; } // decoration only: without it the page still works
  const n = S.south.length, svg = node('svg', { 'aria-hidden': 'true', focusable: 'false' }), tip = Object.assign(document.createElement('span'), { className: 'sky-tip', hidden: true });
  el.replaceChildren(svg, tip);
  let W = 0, H = 0, spots = [];
  const column = (lon) => Math.max(0, Math.min(n - 1, ((lon - S.w) / (S.e - S.w)) * (n - 1)));
  const X = (lon) => (column(lon) / (n - 1)) * W;
  const scale = () => (H * 0.56) / 8850, Y = (m, k) => H - H * 0.05 - k * H * 0.055 - m * scale();
  const ground = ([lon, lat]) => {
    const c = Math.round(column(lon)), f = (lat - S.south[c]) / Math.max(0.01, S.north[c] - S.south[c]), k = Math.max(0, Math.min(S.strips.length - 1, Math.floor(f * S.strips.length)));
    return { k, y: Y(S.strips[k][c] * 10, k) };
  };
  function draw(grow) {
    W = el.clientWidth; H = el.clientHeight; if (!W || !H) return;
    svg.replaceChildren(); svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const defs = node('defs', {}, svg);
    for (let k = S.strips.length - 1; k >= 0; k--) {
      const row = S.strips[k], skip = Math.max(1, Math.round((n * 2.4) / W)); // a narrow screen gets fewer, wider peaks
      const d = row.map((m, c) => (c % skip && c < n - 1 ? '' : `${c ? 'L' : 'M'}${((c / (n - 1)) * W).toFixed(1)},${Y(Math.max(...row.slice(c, c + skip)) * 10, k).toFixed(1)}`)).join('');
      const g = node('linearGradient', { id: `sky${k}`, gradientUnits: 'userSpaceOnUse', x1: 0, x2: 0, y1: Y(SNOW + 700, k), y2: Y(SNOW - 500, k) }, defs);
      node('stop', { offset: 0, 'stop-color': '#fbfdfc' }, g); node('stop', { offset: 1, 'stop-color': TINT[k], style: `stop-color:${TINT[k]}` }, g);
      const ridge = node('g', { class: 'ridge', style: `--k:${k}` }, svg);
      node('path', { d: `${d}V${H + 2}H0Z`, fill: `url(#sky${k})` }, ridge);
      node('path', { d, fill: 'none', stroke: '#1b2a32', 'stroke-width': k ? 0.8 : 1.2, 'stroke-opacity': k ? 0.32 : 0.75, 'stroke-linejoin': 'round' }, ridge);
    }
    const top = node('g', { class: 'peaks' }, svg), taken = [];
    for (const p of peaks) {
      const c = Math.round(column(p[1])), x = X(p[1]), y = Math.min(...[-2, -1, 0, 1, 2].map((q) => Y((S.strips.at(-1)[c + q] ?? 0) * 10, S.strips.length - 1)));
      const [a, b] = label(p), half = Math.max(a.length, b.length) * 3.9, lx = Math.max(half + 6, Math.min(W - half - 6, x));
      if (taken.some((q) => Math.abs(q[0] - lx) < q[1] + half + 6) || (W < 700 && taken.length > 2)) continue; // no room: leave it out
      taken.push([lx, half]);
      node('path', { d: `M${x},${y - 3}V${y - 13}`, stroke: '#1b2a32', 'stroke-opacity': 0.5 }, top);
      node('text', { x: lx, y: y - 31, 'text-anchor': 'middle', class: 'pk' }, top).textContent = a;
      node('text', { x: lx, y: y - 18, 'text-anchor': 'middle', class: 'pm' }, top).textContent = b;
    }
    drawPoints(grow);
  }
  function drawPoints(grow) {
    svg.querySelector('.pts')?.remove();
    const g = node('g', { class: grow ? 'pts grow' : 'pts' }, svg); spots = [];
    for (const p of points) {
      const x = X(p.ll[0]), { y } = ground(p.ll), s = W < 700 ? 0.72 : 1, h = (p.h || 0) * s, r = (p.r || 2.4) * s;
      const one = node('g', { style: `--x:${(x / W).toFixed(3)};transform-origin:${x.toFixed(1)}px ${y.toFixed(1)}px` }, g);
      if (h) node('path', { d: `M${x.toFixed(1)},${y.toFixed(1)}v${-h.toFixed(1)}`, stroke: p.c, 'stroke-width': 2 * s, 'stroke-linecap': 'round' }, one);
      node('circle', { cx: x.toFixed(1), cy: (y - h).toFixed(1), r, fill: p.hollow ? 'var(--paper)' : p.c, stroke: p.hollow ? p.c : 'var(--paper)', 'stroke-width': 1.1, ...(p.o ? { 'fill-opacity': p.o } : {}) }, one);
      spots.push({ x, y: y - h, h, p });
    }
    tip.hidden = true;
  }
  const at = (e) => {
    const b = svg.getBoundingClientRect(), mx = e.clientX - b.left, my = e.clientY - b.top; let best = null, bd = 18;
    for (const s of spots) { const d = Math.hypot(s.x - mx, my > s.y ? Math.max(0, my - s.y - s.h) : s.y - my); if (d < bd) { bd = d; best = s; } }
    return best;
  };
  svg.addEventListener('pointermove', (e) => {
    const s = at(e); tip.hidden = !s; svg.style.cursor = s && onPick ? 'pointer' : ''; if (!s) return;
    tip.textContent = s.p.text; tip.style.left = Math.max(tip.offsetWidth / 2 + 8, Math.min(W - tip.offsetWidth / 2 - 8, s.x)) + 'px'; tip.style.top = s.y - 12 + 'px';
  });
  svg.addEventListener('pointerleave', () => (tip.hidden = true));
  svg.addEventListener('click', (e) => { const s = at(e); if (s) onPick?.(s.p); });
  let lastW = 0; new ResizeObserver(() => { if (el.isConnected && el.clientWidth !== lastW) { const first = !lastW; lastW = el.clientWidth; draw(first); } }).observe(el);
  return { set(next, pick) { points = next; onPick = pick; if (W) drawPoints(true); } };
}
