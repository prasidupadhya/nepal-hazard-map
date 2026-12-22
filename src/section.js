// The section strip under the map: the ground cut open along a line, as in the margin of a survey sheet.
// Flood and river trace: the river bed from source to border, with the mountains beside it. Earthquake: how the
// shaking fades with distance from the fault. Drawn on a 2D canvas; the page text and tables hold the same facts.
import { MMI_COLORS } from './colors.js';
import { mmiAW07, ROMAN } from './scenario.js';

const INK = '#f1f6f6', SOFT = '#a9babd', FLOOD = '#3096ff', PALE = '#9fd0ff', DARK = '#0f191d', WATER = '#8fdcf7';
const FONT = '"Hazard Sans", "Anek Devanagari", "Noto Sans Devanagari", system-ui, sans-serif';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const mmi = (M, km) => clamp(mmiAW07(M, km), 1, 10);

// value of `out` at `v` along rows sorted by `key` (linear)
export function along(rows, key, v, out) {
  let a = 0, b = rows.length - 1; if (v <= key(rows[0])) return out(rows[0]); if (v >= key(rows[b])) return out(rows[b]);
  while (b - a > 1) { const m = (a + b) >> 1; if (key(rows[m]) <= v) a = m; else b = m; }
  const f = (v - key(rows[a])) / Math.max(1e-9, key(rows[b]) - key(rows[a])); return out(rows[a]) + (out(rows[b]) - out(rows[a])) * f;
}

export function sectionStrip(canvas, onScrub) {
  const c = canvas.getContext('2d'); let W = 0, H = 0, spec = null, state = {}, box = null;
  const fit = () => { const k = Math.min(devicePixelRatio, 2); W = canvas.clientWidth; H = canvas.clientHeight; canvas.width = W * k; canvas.height = H * k; c.setTransform(k, 0, 0, k, 0, 0); };
  const X = (km) => box.l + (km / spec.maxKm) * (box.r - box.l), Y = (v) => box.b - ((v - spec.min) / (spec.max - spec.min)) * (box.b - box.t);
  const line = (rows, x, y, from = 0) => { c.beginPath(); rows.forEach((r, i) => c[i || from ? 'lineTo' : 'moveTo'](x(r), y(r))); };
  const text = (s, x, y, { size = 12, weight = 500, fill = INK, align = 'left' } = {}) => { c.font = `${weight} ${size}px ${FONT}`; c.textAlign = align; c.fillStyle = fill; c.fillText(s, x, y); };

  // names under the ground line, nearest-first priority, dropped where they would touch
  function names(list, reached) {
    const used = [], order = list.map((p, i) => [p, i]).sort((a, b) => (b[0].pri || 0) - (a[0].pri || 0) || a[1] - b[1]);
    for (const [p] of order) {
      const x = X(p.km), on = reached(p); c.font = `600 11.5px ${FONT}`; const w = c.measureText(p.name).width, l = clamp(x - w / 2, 2, W - w - 2);
      if (used.some((u) => l < u[1] + 9 && l + w > u[0] - 9)) continue; used.push([l, l + w]);
      c.strokeStyle = on ? INK : SOFT; c.globalAlpha = on ? 1 : 0.5; c.lineWidth = 1; c.beginPath(); c.moveTo(x, box.b); c.lineTo(x, box.b + 5); c.stroke(); c.globalAlpha = 1;
      text(p.name, l, box.b + 17, { size: 11.5, weight: on ? 600 : 500, fill: on ? INK : SOFT });
    }
  }
  function river() {
    const { pts, walls } = spec, x = (p) => X(p.km), y = (p) => Y(p.z);
    // the mountains on both sides, then the ground under the river
    c.beginPath(); c.moveTo(X(0), box.b); walls.forEach((p) => c.lineTo(x(p), y(p))); c.lineTo(X(spec.maxKm), box.b); c.closePath();
    const g = c.createLinearGradient(0, box.t, 0, box.b); g.addColorStop(0, 'rgba(235,245,248,.42)'); g.addColorStop(0.45, 'rgba(150,185,195,.2)'); g.addColorStop(1, 'rgba(150,185,195,.05)'); c.fillStyle = g; c.fill();
    c.beginPath(); c.moveTo(X(0), box.b); pts.forEach((p) => c.lineTo(x(p), y(p))); c.lineTo(X(spec.maxKm), box.b); c.closePath(); c.fillStyle = 'rgba(8,15,18,.62)'; c.fill();
    // the river, then the flood on it: pale up to the earliest front, full blue up to the latest (as on the map)
    c.lineCap = 'round'; c.lineJoin = 'round';
    line(pts, x, (p) => y(p) - 1); c.strokeStyle = WATER; c.globalAlpha = 0.7; c.lineWidth = 1.6; c.stroke(); c.globalAlpha = 1;
    const part = (km) => { const cut = pts.filter((p) => p.km < km); if (km > 0) cut.push({ km, z: along(pts, (p) => p.km, km, (p) => p.z) }); return cut; };
    const flow = (km, colour) => { const cut = part(km); if (cut.length < 2) return; line(cut, x, (p) => y(p) - 2.5); c.strokeStyle = colour; c.lineWidth = 4.5; if (colour === FLOOD) { c.shadowColor = 'rgba(48,150,255,.65)'; c.shadowBlur = 10; } c.stroke(); c.shadowBlur = 0;
      if (state.clock != null) { c.save(); c.setLineDash([5, 17]); c.lineDashOffset = -state.clock * 34; c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = 1.5; c.stroke(); c.restore(); } };
    flow(state.early ?? 0, state.late == null ? FLOOD : PALE); if (state.late != null) flow(state.late, FLOOD);
    names(spec.places, (p) => p.km <= (state.early ?? 0));
    const dot = (km, fill, rim) => { if (!(km > 0)) return; const px = X(km), py = Y(along(pts, (p) => p.km, km, (p) => p.z)) - 2.5; c.beginPath(); c.arc(px, py, 6, 0, 7); c.fillStyle = rim; c.fill(); c.beginPath(); c.arc(px, py, 3.6, 0, 7); c.fillStyle = fill; c.fill(); };
    if (state.late != null) dot(state.late, DARK, FLOOD); dot(state.early, FLOOD, '#fff');
    text(spec.from, box.l - 6, Y(pts[0].z) + 4, { size: 11.5, fill: SOFT, align: 'right' }); text(spec.to, box.r + 9, Y(pts.at(-1).z) + 1, { size: 11.5, fill: SOFT });
  }
  function shaking() {
    const { M, maxKm } = spec, r = state.r ?? Infinity, step = 4;
    for (let px = box.l; px < box.r; px += step) {
      const km = ((px - box.l) / (box.r - box.l)) * maxKm, m = mmi(M, km), top = Y(m), near = clamp((r - km) / 14, 0, 1);
      c.globalAlpha = 0.16 + 0.84 * near; c.fillStyle = MMI_COLORS[clamp(Math.round(m), 1, 10)];
      // the ground trembles just behind the wave
      const jolt = state.moving && r > km ? Math.exp(-(r - km) / 24) * Math.sin((r - km) * 0.55) * 7 : 0;
      c.fillRect(px, top - jolt, step - 0.6, box.b - top + jolt);
    }
    c.globalAlpha = 1;
    const curve = Array.from({ length: 90 }, (_, i) => (i / 89) * maxKm); line(curve, X, (km) => Y(mmi(M, km))); c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 1.4; c.stroke();
    c.lineWidth = 1; for (const m of [4, 6, 8, 10]) { if (Y(m) < box.t - 2) continue; text(ROMAN[m], box.l - 7, Y(m) + 4, { size: 11.5, fill: SOFT, align: 'right', weight: 600 }); c.lineWidth = 1; c.strokeStyle = 'rgba(255,255,255,.12)'; c.beginPath(); c.moveTo(box.l, Y(m)); c.lineTo(box.r, Y(m)); c.stroke(); }
    if (r > 0 && r < maxKm) { c.strokeStyle = INK; c.lineWidth = 2; c.beginPath(); c.moveTo(X(r), box.t - 4); c.lineTo(X(r), box.b); c.stroke(); }
    for (const p of spec.places) if (r >= p.km) { const m = mmi(M, p.km), x = X(p.km), y = Y(m); c.beginPath(); c.arc(x, y, 5, 0, 7); c.fillStyle = DARK; c.fill(); c.beginPath(); c.arc(x, y, 3, 0, 7); c.fillStyle = INK; c.fill(); }
    names(spec.places, (p) => r >= p.km);
  }
  function draw(next) {
    if (next) state = next; if (!spec || !W) return;
    c.clearRect(0, 0, W, H); c.textBaseline = 'alphabetic';
    box = spec.M ? { l: 34, r: W - 12, t: 8, b: H - 22 } : { l: W < 480 ? 52 : 60, r: W - (W < 480 ? 40 : 48), t: 6, b: H - 22 };
    spec.M ? shaking() : river();
  }
  new ResizeObserver(() => { fit(); draw(); }).observe(canvas);
  document.fonts?.ready.then(() => draw());
  if (onScrub) {
    const to = (e) => { if (!box || !spec) return; onScrub(clamp((e.clientX - canvas.getBoundingClientRect().left - box.l) / (box.r - box.l), 0, 1) * spec.maxKm); };
    canvas.addEventListener('pointerdown', (e) => { if (!spec?.scrub) return; canvas.setPointerCapture(e.pointerId); to(e); }); canvas.addEventListener('pointermove', (e) => { if (canvas.hasPointerCapture(e.pointerId)) to(e); });
  }
  return { set(s) { spec = s; state = {}; fit(); draw(); }, draw };
}
