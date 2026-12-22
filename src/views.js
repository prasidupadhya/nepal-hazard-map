import { t, tf, num, when, day, age, name, lang, digits, monthYear } from './i18n.js';
import { freshness } from './age.js';
import { map } from './map.js';
import { MMI_COLORS } from './colors.js';
import { state, dataReady, mapReady, showLayers, LAYER_COLOR, LAKE_RANK_COLOR, SCENARIO } from './main.js';
import { ROUTE, D8, BOX, cellLL, llCell } from './grid.js';
import { makeRouteLoader } from './route-tiles.js';
import * as js from './scenario.js';
import { fetchPNG } from './png.js';
import { rise, bar } from './gauge.js';
import { ICON } from './icons.js';
import { sectionStrip, along, mmi } from './section.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const ROMAN = js.ROMAN;
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
// Phones: the map sits above the controls. Before an animation starts, bring the map back into view
// and wait for the scroll to finish, so the start is not missed. (Safari without 'scrollend': the timeout.)
const phone = () => matchMedia('(max-width: 860px)').matches;
function mapIntoView() {
  if (!phone() || scrollY < 4) return Promise.resolve();
  return new Promise((res) => {
    let done = false; const end = () => { if (done) return; done = true; removeEventListener('scrollend', end); res(); };
    addEventListener('scrollend', end); setTimeout(end, REDUCED ? 0 : 700);
    scrollTo({ top: 0, behavior: REDUCED ? 'auto' : 'smooth' });
  });
}
// Scenario links: the address holds the scenario (#/glof/<lake id>/<from>-<to>, #/quake/<lat>,<lon>/<M>/<strike>),
// kept up to date without a page change, so a copied link reopens exactly what is on screen.
const setHash = (h) => { if (location.hash !== h) history.replaceState(null, '', h); };
const hashParts = () => location.hash.split('/').slice(2).map(decodeURIComponent);
const shareBtn = () => `<button class="btn ghost" type="button" id="share">${t('share')}</button>`;
function wireShare(root) {
  const b = root.querySelector('#share'); if (!b) return;
  b.onclick = async () => {
    const url = location.href;
    if (navigator.share && phone()) { try { await navigator.share({ title: document.title, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(url); b.textContent = t('linkCopied'); setTimeout(() => (b.textContent = t('share')), 2000); }
    catch { b.insertAdjacentHTML('afterend', `<input class="sharelink" readonly value="${esc(url)}" aria-label="${t('share')}">`); b.nextElementSibling.select(); }
  };
}

// ---------- shared bits ----------
// a download failed: say so in place and offer to try again
function showFail(el, again) {
  el.innerHTML = `<div role="alert"><p class="note">${t('loadFail')}. ${t('loadFailHelp')}</p><p><button class="btn ghost" type="button">${t('retry')}</button></p></div>`;
  el.querySelector('button').onclick = again;
}
// NEMRC's feed can stop for months: say when it did, and that later rows are from the USGS
const quakeNote = () => { const q = state.latest.quakes, n = q.find((x) => !x.src); return n && q[0].src ? tf('quakeUsgsNote', day(n.at)) : t('quakeAgeNote'); };
const fill = (r) => r.style.setProperty('--fill', ((r.value - r.min) / (r.max - r.min || 1)) * 100 + '%');
const fmtH = (h) => {
  const m = Math.round(h * 60), H = Math.floor(m / 60), M = m % 60;
  return H ? `${num(H)} ${t('hr')} ${digits(String(M).padStart(2, '0'))} ${t('unit.min')}` : `${num(M)} ${t('unit.min')}`;
};
const mmiBand = (lo, hi) => { const a = Math.round(lo), b = Math.round(hi); return `<span class="mmi"><i style="background:${MMI_COLORS[a]}"></i><i style="background:${MMI_COLORS[b]}"></i>${ROMAN[a]}–${ROMAN[b]}</span>`; };
const mmiWord = (m) => { const k = [10, 9, 8, 7, 6, 5, 4, 2].find((x) => Math.round(m) >= x); return t('quake.mmi.' + k); };
// The section strip under the map (see section.js): one line of text, then the cut-open ground.
const hudEl = () => document.getElementById('hud');
let strip = null, scrub = null;
function showStrip(spec, onScrub, keys) {
  const h = hudEl(); if (!h || !map.ready()) return;
  h.hidden = false; h.classList.toggle('grab', !!onScrub); document.body.classList.add('has-cut'); scrub = onScrub;
  strip ??= sectionStrip(h.querySelector('canvas'), (km) => scrub?.(km));
  // with a timeline the section is also a slider for the keyboard
  const cv = h.querySelector('canvas'); for (const a of ['role', 'tabindex', 'aria-label', 'aria-valuemin', 'aria-valuemax', 'aria-hidden']) cv.removeAttribute(a);
  if (keys) { cv.setAttribute('role', 'slider'); cv.tabIndex = 0; cv.setAttribute('aria-label', keys.label); cv.setAttribute('aria-valuemin', 0); cv.setAttribute('aria-valuemax', keys.max); } else cv.setAttribute('aria-hidden', 'true');
  cv.onkeydown = keys ? (e) => { const d = { ArrowRight: 0.02, ArrowUp: 0.02, ArrowLeft: -0.02, ArrowDown: -0.02, PageUp: 0.1, PageDown: -0.1, Home: -1, End: 1 }[e.key]; if (d) { e.preventDefault(); keys.step(d); } } : null;
  strip.set({ ...spec, scrub: !!onScrub }); map.setBottomInset(h.offsetHeight + (phone() ? 30 : 44));
}
function stripText(head, tail) { const h = hudEl(), a = h.querySelector('.hud-t'), b = h.querySelector('.hud-loc'); if (a.textContent !== head) a.textContent = head; if (b.textContent !== tail) b.textContent = tail; }
function hideHud() { const h = hudEl(); if (!h || h.hidden) return; h.hidden = true; h.querySelector('.hud-play').hidden = true; document.body.classList.remove('has-cut'); map.setBottomInset(0); }
// a river path as a section: its bed, and the highest ground within 8 km of it
function riverSection(path, places) {
  const step = Math.max(1, Math.floor(path.length / 260)), rows = path.filter((_, i) => i % step === 0 || i === path.length - 1);
  const walls = rows.map((p) => { let z = p.z; for (let a = 0; a < 8; a++) for (const d of [0.035, 0.075]) z = Math.max(z, map.metresAt(p.ll[0] + Math.cos((a * Math.PI) / 4) * d, p.ll[1] + Math.sin((a * Math.PI) / 4) * d)); return { km: p.km, z }; });
  const m = (z) => `${num(Math.round(z))} ${t('m')}`;
  return { pts: rows, walls, maxKm: path.at(-1).km, min: -60, max: Math.max(...walls.map((p) => p.z)) * 1.04, places, from: m(path[0].z), to: m(path.at(-1).z) };
}
const stripPlaces = (rows) => rows.filter(({ p }) => p.t !== 's').map(({ p, q }) => ({ km: q.km, name: name(p), pri: p.t === 'end' ? 5 : p.k <= 2 ? 3 : 0 }));

// ---------- print report ----------
// What the printer gets is a report sheet, not the screen: masthead, a plain "not a warning" box,
// the key numbers, a north-up map drawn for paper (with names, scale and legend), then the details.
const LOGO = `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M2 25 11 11l4 5 6-9 9 18z" fill="currentColor"/><path d="M2 27.5h28" stroke="#0a6787" stroke-width="2"/></svg>`;
const MLN = () => (lang === 'ne' ? 'दस लाख घन मि.' : 'million m³');
const swatch = (kind, c) => `<i class="rp-sw ${kind}" style="--c:${c}"></i>`;
function report({ kicker, title, sub = '', figs = [], caption = '', legend: lg = '', scenario = true }) {
  return `<section class="report print-only">
    <header class="rp-mast"><span class="rp-brand">${LOGO}${t('title')}</span><span>${scenario ? t('rp.report') + ' · ' : ''}${t('printed')} ${when(new Date().toISOString())}<br>${esc(location.host + location.pathname)}</span></header>
    <p class="rp-kicker">${kicker}</p><h1 class="rp-title">${title}</h1>${sub ? `<p class="rp-sub">${sub}</p>` : ''}
    <div class="rp-warn"><b>${scenario ? t('rp.notWarning') : t('disclaimer')}</b> ${scenario ? `${t('rp.scenario')} ${t('disclaimer')}` : t('rp.dataNote')}<span class="rp-sos">${t('rp.emergency')}</span></div>
    ${figs.length ? `<dl class="rp-figs">${figs.map((f) => `<div><dt>${f.k}</dt><dd>${f.v}</dd>${f.s ? `<p>${f.s}</p>` : ''}</div>`).join('')}</dl>` : ''}
    <figure class="rp-map"><img class="shot" alt=""><figcaption>${lg ? `<span class="rp-legend">${lg}</span>` : ''}<span>${caption} ${t('rp.north')}</span></figcaption></figure>
  </section>`;
}
// bounds: [w, s, e, n] to draw; before/after: put the map into its print state and back
async function doPrint(bounds = [BOX.w, BOX.s, BOX.e, BOX.n], before, after) {
  const img = document.querySelector('#panel .report img.shot');
  if (img && map.ready()) {
    before?.();
    img.src = map.printImage({ bounds, km: (v) => `${num(v)} ${t('km')}` }) || '';
    after?.();
    await img.decode().catch(() => {});
  }
  // closed groups would print as a heading with nothing under it
  const closed = [...document.querySelectorAll('#panel details.group:not([open])')]; closed.forEach((d) => (d.open = true));
  addEventListener('afterprint', () => closed.forEach((d) => (d.open = false)), { once: true }); // on phones print() returns before the page is printed
  window.print();
}
// area around a set of points, padded, at least `minDeg` across
function boundsOf(lls, pad = 0.12, minDeg = 0.5) {
  let w = 180, s = 90, e = -180, n = -90;
  for (const [x, y] of lls) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  const cx = (w + e) / 2, cy = (s + n) / 2, hw = Math.max(minDeg, (e - w) * (1 + 2 * pad)) / 2, hh = Math.max(minDeg * 0.6, (n - s) * (1 + 2 * pad)) / 2;
  return [cx - hw, cy - hh, cx + hw, cy + hh];
}
const niceStep = (max, n) => { const raw = max / n, p = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 2.5, 5, 10].map((m) => m * p).find((v) => v >= raw); };
// arrival band along the path (earliest–latest), with a numbered ruler of the places in the table
function arrivalChart(res, rows) {
  const W = 700, l = 48, r = 16, top = 10, bot = 120, maxKm = res.at(-1).km, maxH = res.at(-1).arrivalH[1];
  const xs = niceStep(maxKm, 7), hs = niceStep(maxH, 5), hMax = Math.ceil(maxH / hs) * hs;
  const X = (km) => l + (km / maxKm) * (W - l - r), Y = (h) => bot - (h / hMax) * (bot - top);
  const step = Math.max(1, Math.floor(res.length / 300)), pts = res.filter((_, i) => i % step === 0 || i === res.length - 1);
  const line = (k) => pts.map((q, i) => `${i ? 'L' : 'M'}${X(q.km).toFixed(1)},${Y(q.arrivalH[k]).toFixed(1)}`).join('');
  const band = line(0) + pts.slice().reverse().map((q) => `L${X(q.km).toFixed(1)},${Y(q.arrivalH[1]).toFixed(1)}`).join('') + 'Z';
  let grid = '';
  for (let h = 0; h <= hMax + 1e-9; h += hs) grid += `<line x1="${l}" x2="${W - r}" y1="${Y(h)}" y2="${Y(h)}" class="g"/><text x="${l - 6}" y="${Y(h) + 3.5}" text-anchor="end">${num(h)}</text>`;
  for (let k = 0; k <= maxKm + 1e-9; k += xs) grid += `<line x1="${X(k)}" x2="${X(k)}" y1="${bot}" y2="${bot + 4}" class="a"/><text x="${X(k)}" y="${bot + 16}" text-anchor="middle">${num(k)}</text>`;
  // numbered places, in up to four lanes so close neighbours don't overlap
  const lanes = [], RW = 15; let marks = '';
  rows.forEach(({ q }, i) => {
    const x = X(q.km); let lane = lanes.findIndex((end) => x - end >= RW); if (lane < 0) { lane = Math.min(3, lanes.length); } lanes[lane] = x;
    const y = bot + 30 + lane * 15;
    marks += `<line x1="${x}" x2="${x}" y1="${Y(q.arrivalH[0])}" y2="${y - 7}" class="t"/><circle cx="${x}" cy="${y}" r="7"/><text x="${x}" y="${y + 3.3}" text-anchor="middle" class="n">${num(i + 1)}</text>`;
  });
  const H = bot + 30 + Math.max(1, lanes.length) * 15 + 14;
  return `<figure class="rp-chart print-only"><figcaption><b>${t('rp.chart')}</b><span>${swatch('band', SCENARIO.water)}${t('rp.early')} – ${t('rp.late')}</span><span>${t('rp.chartNote')}</span></figcaption>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t('rp.chart')}">${grid}
    <path d="${band}" class="band"/><path d="${line(1)}" class="late"/><path d="${line(0)}" class="early"/>
    <line x1="${l}" x2="${W - r}" y1="${bot}" y2="${bot}" class="a"/>${marks}
    <text x="${(l + W - r) / 2}" y="${H - 4}" text-anchor="middle" class="ax">${t('rp.xAxis')}</text>
    <text transform="translate(12 ${(top + bot) / 2}) rotate(-90)" text-anchor="middle" class="ax">${t('rp.yAxis')}</text></svg></figure>`;
}

// Scenario engine: Rust→WASM when available (faster on phones), JS otherwise. Same results (tested).
let engineP = null;
const engine = () => (engineP ??= import('./scenario-wasm.js').then((m) => m.loadWasm('wasm/scenario.wasm')).catch(() => null));
// decoded in JavaScript, byte-exact: a canvas read-back can be altered (see png.js), which breaks river directions
async function tilePixels(url) {
  const { w, h, data } = await fetchPNG(url);
  return { w, h, rgb: data };
}
const loadTiles = makeRouteLoader((tx, ty) => tilePixels(`terrain/route/${tx}_${ty}.png`), () => fetch('terrain/route/index.json').then((r) => r.json()));
let wasmTiles = 0; // how many tiles the WebAssembly copy of the grid holds
async function routeFor(ll) {
  const [{ grid, loaded }, w] = await Promise.all([loadTiles(...ll), engine()]);
  if (w && loaded !== wasmTiles) { w.setRoute(grid); wasmTiles = loaded; }
  return grid;
}

// ---------- glacial lakes (ICIMOD 2020) ----------
// Own chunk: starts loading at boot but never delays the first text on screen.
export let LAKES = [];
export const lakesReady = import('./lakes.js').then((m) => (LAKES = m.LAKES));
const COUNTRY_ORDER = ['Nepal', 'Tibet, China', 'India'], RANK_ORDER = { I: 0, II: 1, III: 2 };
const lakeLabel = (l) => `${name(l)}, ${l.rank}, ${lang === 'ne' ? l.basin[1] : l.basin[0]}`;
function lakeOptions() {
  return COUNTRY_ORDER.map((c) => {
    const ls = LAKES.filter((l) => l.country[0] === c).sort((a, b) => RANK_ORDER[a.rank] - RANK_ORDER[b.rank] || b.named - a.named || a.no - b.no);
    return `<optgroup label="${esc(lang === 'ne' ? ls[0].country[1] : c)}">${ls.map((l) => `<option value="${l.id}">${esc(lakeLabel(l))}</option>`).join('')}</optgroup>`;
  }).join('');
}
function lakeFacts(l) {
  const vol = l.volSrc === 'survey' ? [t('lake.volSurvey'), `${num(l.survey, 2)} ${lang === 'ne' ? 'दस लाख घन मि.' : 'million m³'}`]
    : l.volSrc === 'area' ? [t('lake.volArea'), `${num(l.vol[0], l.vol[1] < 10 ? 2 : 0)}–${num(l.vol[1], l.vol[1] < 10 ? 2 : 0)} ${lang === 'ne' ? 'दस लाख घन मि.' : 'million m³'}`] : null;
  return fields([[t('lake.rank'), `<span style="color:${LAKE_RANK_COLOR[l.rank]};font-weight:600">${t('lake.rank' + l.rank)}</span>`],
    [t('lake.basin'), lang === 'ne' ? l.basin[1] : l.basin[0]], [t('lake.country'), lang === 'ne' ? l.country[1] : l.country[0]],
    l.area && [t('lake.area'), `${num(l.area, 2)} ${lang === 'ne' ? 'वर्ग कि.मि.' : 'km²'} (Sentinel-2, ${day(l.areaDate)})`], [t('lake.id'), l.id], vol]);
}
export function openLakeScenario(l) { G = { lake: l, vol: l.vol ? l.vol.slice() : null, res: null, t: 0, playing: false, last: 0 }; location.hash = '#/glof'; }

// ---------- river trace (map view) ----------
let RT = null; // { res, t, end, last }
const riverOf = (station) => station.split(/\s+at\s+/i)[0].trim();
let lakeCells = null;
function lakesThrough(cell) {
  if (!state.rivers) return [];
  lakeCells ??= Object.fromEntries(Object.entries(state.rivers.lakes).map(([id, [start, codes]]) => {
    const set = new Set([start]); let i = start % ROUTE.nx, j = Math.floor(start / ROUTE.nx);
    for (const c of codes) { i += D8[c - 1][0]; j += D8[c - 1][1]; set.add(j * ROUTE.nx + i); }
    return [id, set];
  }));
  const near = []; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) near.push(cell + dj * ROUTE.nx + di);
  return LAKES.filter((l) => near.some((c) => lakeCells[l.id]?.has(c))).sort((a, b) => RANK_ORDER[a.rank] - RANK_ORDER[b.rank]);
}
const cellAt = (c) => cellLL(ROUTE, c % ROUTE.nx, Math.floor(c / ROUTE.nx));
// the river cell nearest to a place, at most 2 cells (1 km) away
function riverCellNear(ll, isRiver) {
  const [ci, cj] = llCell(ROUTE, ...ll); let best = null, bd = 9;
  for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const c = (cj + dj) * ROUTE.nx + ci + di, d = di * di + dj * dj; if (d < bd && isRiver(c)) { bd = d; best = c; } }
  return best;
}
// the exact cell of a river under the point where its drawn line was tapped
const riverStart = ({ poly, ll }) => { const off = (c) => { const q = cellAt(c); return Math.hypot(q[0] - ll[0], q[1] - ll[1]); }; return cellAt(state.rivers.polys[poly].cells.reduce((a, c) => (off(c) < off(a) ? c : a))); };
async function traceRiver(el, ll, live) {
  el.innerHTML = `<div class="callout"><p class="note">${t('loading')}</p></div>`;
  let grid; try { grid = await routeFor(ll); } catch { if (live()) showFail(el, () => traceRiver(el, ll, live)); return; }
  await lakesReady; if (!live()) return;
  const path = js.tracePath(grid, ...ll); // follows the river to where it leaves Nepal
  const cell = Math.floor((30.5 - ll[1]) / ROUTE.step) * ROUTE.nx + Math.floor((ll[0] - 79.9) / ROUTE.step);
  // a gauge counts only if its nearest mapped river cell lies on this path (gauges just up a tributary do not)
  const onPath = new Map(), pathCells = path.map((q) => Math.floor((30.5 - q.ll[1]) / ROUTE.step) * ROUTE.nx + Math.floor((q.ll[0] - 79.9) / ROUTE.step));
  pathCells.forEach((c, k) => onPath.set(c, path[k].km));
  const gauges = [];
  for (const r of state.latest.rivers) {
    const best = riverCellNear(r.ll, (c) => onPath.has(c) || state.rivers?.cellReach.has(c));
    if (best != null && onPath.has(best)) gauges.push({ r, km: onPath.get(best) });
  }
  gauges.sort((a, b) => a.km - b.km);
  const names = [...new Set(gauges.map((g) => riverOf(g.r.name)))];
  const near = placesAlong(path).filter((x) => x.p.t === 'm').slice(0, 8);
  const lakes = lakesThrough(cell), end = path.at(-1);
  el.innerHTML = `<div class="callout scenario" style="--sel:${SCENARIO.water}">
    <h3>${names.length ? esc(names[0]) : t('river.unnamed')}</h3>
    ${fields([[t('river.length'), `${num(end.km)} ${t('km')}`], [t('river.drop'), `${num(path[0].z)} ${t('m')} ${t('river.to')} ${num(end.z)} ${t('m')}`],
      names.length > 1 && [t('river.becomes'), names.map(esc).join(', ')], near.length && [t('river.near'), near.map((x) => esc(name(x.p))).join(', ')]])}
    <h3>${t('river.gauges')}</h3>
    ${gauges.length ? `<ul class="list">${gauges.map((g) => riverRow(g.r)).join('')}</ul>` : `<p class="note">${t('river.noGauges')}</p>`}
    <h3>${t('river.lakesUp')}</h3>
    ${lakes.length ? `<p class="note">${t('river.lakesNote')}</p><ul class="list lakes">${lakes.map((l) => `<li><button type="button" class="linkish" data-lake="${l.id}">${esc(name(l))}</button><span class="val" style="color:${LAKE_RANK_COLOR[l.rank]}">${l.rank}</span><span class="sub"><span>${esc(lang === 'ne' ? l.basin[1] : l.basin[0])}</span><span>${esc(lang === 'ne' ? l.country[1] : l.country[0])}</span></span></li>`).join('')}</ul>` : `<p class="note">${t('river.noLakes')}</p>`}
    <p class="note">${t('river.ends')}</p></div>`;
  el.querySelectorAll('[data-lake]').forEach((b) => (b.onclick = () => openLakeScenario(LAKES.find((l) => l.id === b.dataset.lake))));
  RT = { t: 0, last: 0, km: end.km };
  map.clearPath(); map.setTrace(path.map((q) => q.ll)); map.setMarker(ll, SCENARIO.water);
  if (path.length > 2) {
    showStrip(riverSection(path, stripPlaces(placesAlong(path)))); strip?.draw({ early: 0 });
    stripText(names.length ? names[0] : t('river.unnamed'), tf('cut.fall', num(end.km), num(path[0].z), num(end.z)));
  }
  map.fitBounds(boundsOf(path.map((q) => q.ll)));
}

// ---------- MAP ----------
// The first thing to read is the answer: are the rivers high? With old readings there is no answer, only their age.
function headline() {
  const L = state.latest, s = L.sources.rivers || {}, high = L.rivers.filter(isHigh), unrated = L.rivers.filter((r) => !isHigh(r) && !isRated(r)).length;
  const h = high.length ? tf('now.some', num(high.length)) : freshness(s.newest, s.expect_h || 6, Date.now()) === 'fresh' ? t('now.ok') : tf('now.old', age(s.newest));
  return `<h1>${h}</h1>${high.length ? `<ul class="list alerts">${high.map(riverRow).join('')}</ul>` : `<p class="lead">${tf('glance.allBelow', num(L.rivers.length - unrated))}${unrated ? ' ' + tf('glance.unrated', num(unrated)) : ''}</p>`}`;
}
// Every layer is a switch, and says how things stand right now: the reading, and how old it is.
function layerRows() {
  const L = state.latest, now = Date.now(), high = L.rivers.filter(isHigh).length, wet = L.rain.reduce((a, r) => (r.h24 > (a?.h24 || 0) ? r : a), null), q = L.quakes[0];
  const recent = L.incidents.filter((i) => now - Date.parse(i.at) < 30 * 864e5).length;
  const say = { network: t('say.network'), rivers: high ? tf('say.high', num(high)) : tf('say.gauges', num(L.rivers.filter(isRated).length)), rain: wet ? tf('say.rain', num(wet.h24, 1), esc(wet.name)) : t('say.dry'),
    quakes: q ? tf('say.quake', num(q.mag, 1), esc(q.place)) : '', lakes: t('say.lakes'), incidents: tf('say.reports', num(recent)) };
  return Object.keys(say).map((k) => {
    const s = L.sources[k], f = s?.expect_h ? freshness(s.newest, s.expect_h, now) : '';
    return `<button type="button" data-l="${k}" aria-pressed="${state.layers[k]}"><span class="sw${k === 'network' ? ' line' : ''}" style="--c:${LAYER_COLOR[k]}"></span><span class="n">${t('layers.' + k)}</span><span class="a ${s?.ok === false ? 'err' : f}">${s ? age(s.newest, now) : ''}</span><span class="switch"></span><span class="s">${say[k]}</span></button>`;
  }).join('');
}
const nowBlock = () => `${headline()}<h2>${t('key')}</h2><div id="chips" class="layers" role="group" aria-label="${t('key')}">${layerRows()}</div>`;
const copyNote = () => { const S = state.latest.sources; return tf('edNote', when(S.rivers?.fetched_at)) + (S.rivers?.live_at || S.rain?.live_at ? ' ' + t('live') : ''); };
const mapView = {
  async enter(el, live) {
    el.innerHTML = `<h1>${t('title')}</h1><p class="lead">${t('loading')}</p>`;
    await dataReady; if (!live()) return;
    showLayers(); map.clearPath(); map.clearShaking();
    // the tapped item comes first: on a phone the panel starts right under the map, so it is seen at once
    el.innerHTML = `<div id="sel"></div><div id="now">${nowBlock()}</div>
      <h2>${t('whatif')}</h2><nav class="whatif noprint" aria-label="${t('whatif')}"><a href="#/glof">${ICON.glof}${t('tryGlof')}</a><a href="#/quake">${ICON.quake}${t('tryQuake')}</a></nav>
      <p class="note" id="copied" style="margin-top:20px">${copyNote()}</p><p class="actions noprint" style="margin-top:8px"><a href="#/data">${t('allData')}</a><a href="#/sources">${t('allSources')}</a></p>`;
  },
  refresh() { const el = document.getElementById('now'); if (el) { el.innerHTML = nowBlock(); document.getElementById('copied').textContent = copyNote(); } },
  followsRivers: true,
  onPick({ layer, item }, live = () => true) {
    const el = document.getElementById('sel'); if (!el || !layer) return; // empty land: nothing to open
    // phones: the details open at the top of the sheet, so bring the sheet back up if it was scrolled
    mapIntoView();
    if (layer === 'network') return traceRiver(el, riverStart(item), () => live() && state.view === mapView);
    RT = null; map.clearTrace(); hideHud();
    if (layer === 'lakes') {
      map.setMarker(item.ll, LAKE_RANK_COLOR[item.rank]);
      el.innerHTML = `<div class="callout" style="--sel:${LAKE_RANK_COLOR[item.rank]}"><h3>${esc(name(item))}</h3>${lakeFacts(item)}<p><button class="btn" type="button" id="lakego">${t('lake.scenario')}</button></p></div>`;
      el.querySelector('#lakego').onclick = () => openLakeScenario(item);
      return;
    }
    map.setMarker(item.ll, LAYER_COLOR[layer]);
    el.innerHTML = `<div class="callout" style="--sel:${LAYER_COLOR[layer]}">${CARD[layer](item)}${layer === 'rivers' ? `<p><button class="btn ghost" type="button" id="tracego">${t('river.traceBtn')}</button></p>` : ''}</div>`;
    el.querySelector('#tracego')?.addEventListener('click', () => {
      const c = riverCellNear(item.ll, (x) => state.rivers?.cellReach.has(x)); // the gauge's river, not the bank beside it
      traceRiver(el, c == null ? item.ll : cellAt(c), () => live() && state.view === mapView);
    });
  },
  onFrame(now) {
    if (!RT || RT.t >= 1) return false;
    RT.t = REDUCED ? 1 : Math.min(1, RT.t + (now - (RT.last || now)) / 1800); RT.last = now; // draw the whole course in 1.8 s
    map.setTraceProgress(1 - (1 - RT.t) ** 2); strip?.draw({ early: RT.km * (1 - (1 - RT.t) ** 2) });
    return true;
  },
  leave() { RT = null; map.clearTrace(); map.hideMarker(); hideHud(); },
};
const isHigh = (r) => !!r.status && r.status !== 'BELOW WARNING LEVEL';
const isRated = (r) => r.warn != null || r.danger != null;
// BIPAD calls a gauge "below warning" even when no warning level exists for it: never repeat that as an all-clear
const statusText = (r) => (isHigh(r) || isRated(r) ? t('status.' + r.status) : t('glance.noLevels'));
const lvlClass = (r) => (r.status === 'DANGER LEVEL' ? 'lvl-danger' : r.status === 'WARNING LEVEL' ? 'lvl-warn' : '');
const riverRow = (r) => `<li><span>${esc(r.name)}</span><span class="val ${lvlClass(r)}">${num(r.level, 2)} ${t('m')}</span><span class="sub"><span class="${lvlClass(r)}">${esc(statusText(r))}</span>${r.warn != null ? `<span>${t('warn')} ${num(r.warn, 1)} ${t('m')}</span>` : ''}${r.danger != null ? `<span>${t('danger')} ${num(r.danger, 1)} ${t('m')}</span>` : ''}<span>${age(r.at)}</span></span></li>`;
const fields = (rows) => `<dl>${rows.filter(Boolean).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
const riverCard = (r) => `<h3>${esc(r.name)}</h3>${fields([[t('level'), `<b class="${lvlClass(r)}">${num(r.level, 2)} ${t('m')}</b>`], [t('status2'), `<span class="${lvlClass(r)}">${esc(statusText(r))}</span>`], r.trend && [t('trendL'), esc(t('trend.' + r.trend))], r.warn != null && [t('warn'), `${num(r.warn, 1)} ${t('m')}`], r.danger != null && [t('danger'), `${num(r.danger, 1)} ${t('m')}`], [t('newest'), `${when(r.at)}, ${age(r.at)}`], [t('source'), t('origin.DHM via BIPAD')]])}`;
const rainCard = (r) => `<h3>${esc(r.name)}</h3>${fields([[t('rain1'), `<b>${num(r.h1, 1)} ${t('mm')}</b>`], [t('rain24'), `<b>${num(r.h24, 1)} ${t('mm')}</b>`], [t('newest'), `${when(r.at)}, ${age(r.at)}`], [t('source'), t('origin.DHM via BIPAD')]])}`;
const quakeCard = (q) => `<h3>${esc(q.place)}</h3>${fields([[t('mag'), `<b>${num(q.mag, 1)}</b>`], [t('newest'), `${when(q.at)}, ${age(q.at)}`], [t('source'), t('origin.' + (q.src || 'NEMRC via BIPAD'))]])}`;
const incidentCard = (i) => `<h3>${esc(lang === 'ne' && i.titleNe ? i.titleNe : i.title)}</h3>${fields([[t('status2'), t('hazard.' + i.hazard) + (i.verified ? `, ${t('verified')}` : '')], [t('newest'), `${when(i.at)}, ${age(i.at)}`], [t('source'), 'BIPAD']])}`;

const CARD = { rivers: riverCard, rain: rainCard, quakes: quakeCard, incidents: incidentCard };

// ---------- DATA ----------
let archiveMonths = null;
// River basins as DHM names them (the source spells some differently: "Babai Basin", "mahakali", none).
const BASIN_NE = { Koshi: 'कोशी', Narayani: 'नारायणी', Karnali: 'कर्णाली', Bagmati: 'बागमती', Mahakali: 'महाकाली', 'West Rapti': 'पश्चिम राप्ती', Babai: 'बबई', Kamala: 'कमला', Kankai: 'कन्काई', Mechi: 'मेची', Bheri: 'भेरी', Tinau: 'तिनाउ', Mohana: 'मोहना', Banganga: 'बाणगंगा', Keshaliya: 'केशलिया', Lalbakaiya: 'लालबकैया', Ratu: 'रातु', 'Balan-Khado': 'बलान-खाँडो' };
const basinOf = (r) => { const b = (r.basin || '').replace(/\s+basin$/i, '').trim(), k = Object.keys(BASIN_NE).find((x) => x.toLowerCase() === b.toLowerCase()); return k || null; };
// a gauge bar: level against the warning (and danger) marks
function gauge(r) {
  if (!isRated(r)) return ''; // nothing to compare against: no bar
  const b = bar(r);
  return `<span class="gauge ${lvlClass(r)}" aria-hidden="true"><i style="width:${b.level ?? 0}%"></i>${b.warn != null ? `<b class="w" style="left:${b.warn}%"></b>` : ''}${b.danger != null ? `<b class="d" style="left:${b.danger}%"></b>` : ''}</span>`;
}
// a name in a list flies the map to its place
const go = (x, text) => (x.ll ? `<button type="button" class="go" data-ll="${x.ll}">${esc(text)}</button>` : `<span>${esc(text)}</span>`);
const gaugeRow = (r) => `<li class="g">${go(r, r.name)}<span class="val ${lvlClass(r)}">${num(r.level, 2)} ${t('m')}</span>${gauge(r)}<span class="sub">${isHigh(r) ? `<span class="${lvlClass(r)}">${esc(t('status.' + r.status))}</span>` : ''}${r.warn != null ? `<span>${t('glance.ofWarn')} ${num(r.warn, 1)} ${t('m')}</span>` : ''}${r.danger != null ? `<span>${t('glance.ofDanger')} ${num(r.danger, 1)} ${t('m')}</span>` : ''}${isRated(r) ? '' : `<span>${t('glance.noLevels')}</span>`}${Date.parse(state.latest.sources.rivers.newest) - Date.parse(r.at) > 6 * 36e5 ? `<span class="lvl-warn">${age(r.at)}</span>` : ''}</span></li>`;
// fixed scale so a drizzle never looks like a downpour: 100 mm in 24 h fills the bar (or the day's maximum, if higher)
const rainRow = (max) => (r) => `<li class="g">${go(r, r.name)}<span class="val">${num(r.h24, 1)} ${t('mm')}</span><span class="gauge rain" aria-hidden="true"><i style="width:${((r.h24 / Math.max(100, max)) * 100).toFixed(1)}%"></i></span>${r.h1 > 0 ? `<span class="sub"><span>${t('rain1')} ${num(r.h1, 1)} ${t('mm')}</span></span>` : ''}</li>`;
const quakeRow = (q) => `<li>${go(q, q.place)}<span class="tag">M ${num(q.mag, 1)}</span><span class="sub"><span>${when(q.at)}</span>${q.src ? `<span>${esc(q.src)}</span>` : ''}</span></li>`;
// BIPAD sometimes files the same place and date twice: show one row with the number of reports
const incidentRow = (i) => `<li data-n="${i.n || 1}">${go(i, lang === 'ne' && i.titleNe ? i.titleNe : i.title)}<span class="tag">${t('hazard.' + i.hazard)}</span><span class="sub"><span>${/T00:00:00/.test(i.at) ? day(i.at) : when(i.at)}</span>${i.n > 1 ? `<span>${tf('glance.reports', num(i.n))}</span>` : ''}</span></li>`;
function mergeSame(rows) { const out = [], seen = new Map(); for (const x of rows) { const k = `${x.hazard}|${x.title}|${x.at}`; if (seen.has(k)) seen.get(k).n++; else { const y = { ...x, n: 1 }; seen.set(k, y); out.push(y); } } return out; }
const byMonth = (rows, fmt) => { let out = '', cur = null; for (const x of rows) { const m = x.at.slice(0, 7); if (m !== cur) { out += `${cur ? '</ul>' : ''}<h2 class="month">${monthYear(x.at)}</h2><ul class="list">`; cur = m; } out += fmt(x); } return out + (cur ? '</ul>' : ''); };

// Four lists as tabs, then the answer of the open one in a sentence. A row of small columns shows how close every gauge in a basin is to its warning level.
function glance(tab) {
  const L = state.latest, now = Date.now(), alerts = L.rivers.filter(isHigh), unrated = L.rivers.filter((r) => !isHigh(r) && !isRated(r)).length;
  const wet = L.rain.filter((r) => r.h24 > 0).sort((a, b) => b.h24 - a.h24), dry = L.rain.length - wet.length, q = L.quakes[0], recent = L.incidents.filter((i) => now - Date.parse(i.at) < 30 * 864e5).length;
  const cls = alerts.some((r) => r.status === 'DANGER LEVEL') ? 'danger' : alerts.length ? 'warn' : '';
  const say = { rivers: () => (alerts.length ? `${tf('glance.someAbove', num(alerts.length))} ${alerts.map((r) => esc(r.name)).join(', ')}` : `${tf('glance.allBelow', num(L.rivers.length - unrated))}${unrated ? ' ' + tf('glance.unrated', num(unrated)) : ''}`),
    rain: () => (wet.length ? `${tf('glance.wettest', num(wet[0].h24, 1), esc(wet[0].name))} ${tf('glance.dry', num(dry), num(L.rain.length))}` : t('glance.noRain')),
    quakes: () => (q ? tf('glance.lastQuake', num(q.mag, 1), esc(q.place), age(q.at, now)) : ''), incidents: () => (L.incidents[0] ? tf('glance.lastReport', age(L.incidents[0].at, now), num(recent)) : '') };
  return `<div class="tabs" role="tablist" aria-label="${t('glance.h')}">${Object.keys(say).map((k) => `<button type="button" role="tab" id="tab-${k}" aria-selected="${k === tab}" aria-controls="list" tabindex="${k === tab ? 0 : -1}" data-k="${k}" class="${k === 'rivers' ? cls : ''}"><span class="count">${num(L[k].length)}</span><span>${t('tabs.' + k)}</span></button>`).join('')}</div>
    <p class="say ${tab === 'rivers' ? cls : ''}">${say[tab]()}</p><p class="feedline">${feedline(tab)}</p>`;
}
const columns = (rows) => `<span class="cols" aria-hidden="true">${rows.map((r) => `<i class="${isRated(r) ? lvlClass(r) : 'none'}" style="--h:${isRated(r) ? Math.max(0.06, Math.min(1, rise(r))).toFixed(2) : 0.06}"></i>`).join('')}</span>`;
// the last twelve months at a glance: earthquakes by date and strength, flood reports by month
function trend(tab, rows) {
  if ((tab !== 'quakes' && tab !== 'incidents') || !rows.length) return '';
  const W = 430, H = 92, l = 22, b = 74, end = new Date(), M = Array.from({ length: 13 }, (_, k) => Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 11 + k, 1)), X = (at) => l + ((at - M[0]) / (M[12] - M[0])) * (W - l);
  const seen = rows.map((r) => ({ r, at: Date.parse(r.at) })).filter((x) => x.at >= M[0]); let g = '';
  const label = M.slice(0, 12).map((m, k) => (k % 3 ? '' : `<text x="${X(m).toFixed(1)}" y="${H - 4}">${monthYear(new Date(m + 864e5).toISOString())}</text>`)).join('');
  if (tab === 'quakes') {
    const Y = (m) => b - ((Math.min(7.5, m) - 3) / 4.5) * (b - 6);
    for (const m of [4, 5, 6, 7]) g += `<line x1="${l}" x2="${W}" y1="${Y(m)}" y2="${Y(m)}"/><text x="0" y="${Y(m) + 4}">${num(m)}</text>`;
    g += seen.map(({ r, at }) => `<circle cx="${X(at).toFixed(1)}" cy="${Y(Math.max(3, r.mag)).toFixed(1)}" r="${Math.max(1.8, (r.mag - 2.6) * 1.5).toFixed(1)}"/>`).join('');
  } else {
    const n = M.slice(0, 12).map((m, k) => seen.filter((x) => x.at >= m && x.at < M[k + 1]).length), top = Math.max(1, ...n), w = (W - l) / 12;
    g = `<line x1="${l}" x2="${W}" y1="${b}" y2="${b}"/>` + n.map((c, k) => (c ? `<rect x="${(l + k * w + 3).toFixed(1)}" width="${(w - 6).toFixed(1)}" y="${(b - (c / top) * (b - 18)).toFixed(1)}" height="${((c / top) * (b - 18)).toFixed(1)}" rx="3"/><text x="${(l + (k + 0.5) * w).toFixed(1)}" y="${(b - (c / top) * (b - 18) - 4).toFixed(1)}" text-anchor="middle">${num(c)}</text>` : '')).join('');
  }
  return `<svg class="trend" viewBox="0 0 ${W} ${H}" role="img" aria-label="${t('trendOf.' + tab)}">${g}${label}</svg>`;
}

const feedline = (tab) => { const S = state.latest.sources[tab] || {}; return `${S.ok === false ? `<span class="state err">${t('failed')}</span> ` : ''}${tf('glance.updated', age(S.newest), esc(t('origin.' + S.origin)))}${tab === 'quakes' ? ` ${quakeNote()}` : ''}`; };
const getJSON = async (url) => { const res = await fetch(url); if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); };
const dataView = {
  layers: ['network'],
  async enter(el, live) {
    if (!el.querySelector('#glance')) el.innerHTML = `<h1>${t('nav.data')}</h1><p class="lead">${t('loading')}</p>`;
    await dataReady; if (!live()) return;
    const tab = ['rivers', 'rain', 'quakes', 'incidents'].find((k) => k === location.hash.split('/')[2]) || 'rivers', L = state.latest;
    const back = document.activeElement?.closest?.('#glance'); // the tab just pressed keeps the keyboard
    this.layers = ['network', tab]; showLayers(this.layers); map.clearPath(); map.clearShaking(); map.hideMarker();
    el.innerHTML = `${report({ kicker: t('rp.kData'), title: t('nav.data'), scenario: false, caption: t('rp.mapData'), sub: `${t('rp.dataAsOf')}: ${when(L.sources.rivers?.fetched_at)}`,
      legend: this.layers.map((k) => `${swatch(k === 'network' ? 'line' : 'dot', k === 'network' ? '#0a6787' : LAYER_COLOR[k])}${t('layers.' + k)}`).join('') })}
      <h1>${t('nav.data')}</h1><div id="glance">${glance(tab)}</div><div id="sel"></div>
      <div id="list" role="tabpanel" aria-labelledby="tab-${tab}"><div id="trend">${trend(tab, L[tab])}</div>
      <input class="filter" type="search" placeholder="${t('filter')}" aria-label="${t('filter')}">
      <div id="rows"></div><p class="row noprint" id="more"></p>
      <p class="noprint"><button class="btn ghost" type="button" id="pr">${t('print')}</button></p></div>`;
    if (back) el.querySelector(`#glance [data-k="${tab}"]`).focus({ preventScroll: true });
    el.querySelector('#glance').onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) location.hash = '#/data/' + b.dataset.k; };
    el.querySelector('#glance').onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key], b = [...el.querySelectorAll('#glance [data-k]')], i = b.indexOf(e.target); if (d && i >= 0) b[(i + d + b.length) % b.length].click(); };
    el.querySelector('#rows').onclick = (e) => { const b = e.target.closest('[data-ll]'); if (!b) return; const ll = b.dataset.ll.split(',').map(Number); map.setMarker(ll, LAYER_COLOR[tab]); map.flyTo(...ll, 150); mapIntoView(); };
    el.querySelector('#pr').onclick = () => doPrint();
    let all = { rivers: L.rivers, rain: L.rain, quakes: L.quakes, incidents: L.incidents }[tab].slice();
    const box = el.querySelector('#rows'), filter = el.querySelector('.filter');
    const match = (x, q) => !q || (x.name || x.place || x.title || '').toLowerCase().includes(q) || (x.titleNe || '').includes(q);
    const draw = () => {
      const q = filter.value.trim().toLowerCase(), rows = all.filter((x) => match(x, q));
      if (tab === 'rivers') {
        const alerts = rows.filter(isHigh), rest = rows.filter((r) => !alerts.includes(r));
        if (q) { box.innerHTML = `<ul class="list">${rows.map(gaugeRow).join('')}</ul>`; return; } // searching: one flat list
        const groups = {}; for (const r of rest) (groups[basinOf(r) || ''] ??= []).push(r);
        const names = Object.keys(groups).sort((a, b) => (!a) - (!b) || groups[b].length - groups[a].length);
        box.innerHTML = `${alerts.length ? `<h2 class="month">${t('glance.alerts')}</h2><ul class="list">${alerts.map(gaugeRow).join('')}</ul>` : ''}
          <p class="note">${t('glance.basinsNote')}</p>
          ${names.map((b) => `<details class="group" data-g="${esc(b)}"><summary><span>${b ? esc(lang === 'ne' ? BASIN_NE[b] : b) : t('glance.other')}</span><span class="count">${tf('glance.gauges', num(groups[b].length))}</span>${columns(groups[b])}</summary><ul class="list">${groups[b].map(gaugeRow).join('')}</ul></details>`).join('')}`;
      } else if (tab === 'rain') {
        const wet = rows.filter((r) => r.h24 > 0).sort((a, b) => b.h24 - a.h24), dry = rows.filter((r) => !(r.h24 > 0)), row = rainRow(wet[0]?.h24 || 0);
        box.innerHTML = `<ul class="list">${wet.map(row).join('')}</ul>${dry.length ? `<details class="group" data-g="dry"${q ? ' open' : ''}><summary><span>${tf('glance.noRainList', num(dry.length))}</span></summary><ul class="list">${dry.map(row).join('')}</ul></details>` : ''}`;
      } else box.innerHTML = tab === 'quakes' ? byMonth(rows, quakeRow) : byMonth(mergeSame(rows), incidentRow);
    };
    filter.oninput = draw; draw();
    // newer readings arrived: update the text and the list, but leave open basins and the filter as they are
    this.refresh = () => {
      el.querySelector('#glance').innerHTML = glance(tab);
      if (tab !== 'rivers' && tab !== 'rain') return;
      const open = [...box.querySelectorAll('details[open]')].map((d) => d.dataset.g);
      all = L[tab].slice(); draw();
      box.querySelectorAll('details').forEach((d) => { if (open.includes(d.dataset.g)) d.open = true; });
    };
    if (tab === 'quakes' || tab === 'incidents') {
      const more = el.querySelector('#more');
      const oldest = all.length ? all.at(-1).at.slice(0, 7) : '9999';
      let months = null, mi = 0;
      const loadIndex = async () => {
        archiveMonths ??= getJSON('data/archive/index.json').then((j) => Object.entries(j.months).sort((a, b) => (a[0] < b[0] ? 1 : -1))).catch((e) => { archiveMonths = null; throw e; });
        months = await archiveMonths; mi = months.findIndex(([m]) => m <= oldest);
        // the boundary month can hold older rows too (deduped by id below), unless they are all listed already
        if (mi >= 0 && all.filter((x) => x.at.startsWith(months[mi][0])).length >= months[mi][1][tab]) mi++;
      };
      const btn = () => { more.innerHTML = mi >= 0 && months.slice(mi).some(([, n]) => n[tab] > 0) ? `<button class="btn ghost" type="button">${t('loadOlder')}</button>` : `<span class="note">${t('noOlder')}</span>`; };
      const failed = () => { more.innerHTML = `<span class="note" role="alert">${t('loadFail')}.</span> <button class="btn ghost" type="button">${t('retry')}</button>`; };
      more.onclick = async (e) => {
        if (!e.target.closest('button')) return;
        more.innerHTML = `<span class="note">${t('loading')}</span>`;
        let from = mi, got;
        try {
          if (!months) { await loadIndex(); from = mi; }
          // the index knows each month's row count: pick enough months for 20+ rows, fetch them in parallel
          const pick = []; let n = 0;
          while (mi >= 0 && mi < months.length && n < 20) { if (months[mi][1][tab] > 0) { pick.push(months[mi][0]); n += months[mi][1][tab]; } mi++; }
          got = await Promise.all(pick.map((m) => getJSON(`data/archive/${m}.json`)));
        } catch { mi = from; failed(); return; } // the same months are asked for again on retry
        const have = new Set(all.map((x) => x.id));
        for (const g of got) for (const x of g[tab]) if (!have.has(x.id)) { have.add(x.id); all.push(x); }
        all.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.id - a.id);
        draw(); btn();
      };
      try { await loadIndex(); } catch { if (live()) failed(); return; }
      if (live()) btn();
    }
  },
  onPick({ layer, item }) {
    const el = document.getElementById('sel'); if (!el || !CARD[layer]) return;
    map.setMarker(item.ll, LAYER_COLOR[layer]); el.innerHTML = `<div class="callout" style="--sel:${LAYER_COLOR[layer]}">${CARD[layer](item)}</div>`;
    if (!phone()) el.scrollIntoView({ block: 'nearest', behavior: REDUCED ? 'auto' : 'smooth' });
  },
  leave() { map.hideMarker(); },
};

// ---------- GLOF ----------
let G = null; // scenario state
const glofView = {
  quiet: true, layers: ['lakes', 'network'],
  async enter(el, live) {
    showLayers(this.layers); map.clearShaking();
    await lakesReady; if (!live()) return;
    const first = LAKES.find((l) => l.en === 'Tsho Rolpa');
    // a shared link: #/glof/<lake id>/<from>-<to> opens that lake and runs it
    const [lid, lv] = hashParts(), linked = lid && LAKES.find((l) => l.id === lid);
    const vols = (lv || '').split('-').map(Number), linkVol = vols.length === 2 && vols.every((v) => v >= 0.1 && v <= 500) && vols[0] <= vols[1] ? vols : null;
    if (linked) G = { lake: linked, vol: linkVol || (linked.vol ? linked.vol.slice() : null), res: null, t: 0, playing: false, last: 0 };
    G ??= { lake: first, vol: first.vol.slice(), res: null, t: 0, playing: false, last: 0 };
    const syncLink = () => setHash(`#/glof/${G.lake.id}${G.vol ? `/${G.vol[0]}-${G.vol[1]}` : ''}`);
    el.innerHTML = `<h1>${t('glof.h')}</h1><p class="lead">${t('glof.lead')}</p>
      <div class="noprint">
        <div class="row"><label class="f">${t('glof.lake')}<select id="lake">${lakeOptions()}</select></label></div>
        <p class="note">${t('glof.tap')} <span id="hint" class="hint"></span></p>
        <p class="field-label" style="margin:18px 0 0"><label for="v0">${t('glof.volume')}</label></p>
        <div class="row" style="margin-top:4px"><label class="f">${t('glof.from')}<input id="v0" type="number" min="0.1" max="500" step="0.1" inputmode="decimal"></label>
        <label class="f">${t('glof.to')}<input id="v1" type="number" min="0.1" max="500" step="0.1" inputmode="decimal"></label></div>
        <p class="note" id="volnote"></p>
        <div class="row"><button class="btn wide" id="run" type="button">${t('glof.run')}</button></div>
      </div>
      <div id="out"></div>
      <div id="lakefacts" class="lakefacts noprint"></div><p class="note noprint">${t('lake.source')}</p>`;
    const sel = el.querySelector('#lake'), v0 = el.querySelector('#v0'), v1 = el.querySelector('#v1');
    const showLake = () => {
      sel.value = G.lake.id; v0.value = G.vol ? G.vol[0] : ''; v1.value = G.vol ? G.vol[1] : '';
      el.querySelector('#lakefacts').innerHTML = `<h2>${esc(name(G.lake))}</h2>${lakeFacts(G.lake)}`;
      el.querySelector('#volnote').textContent = G.lake.volSrc === 'survey' ? (lang === 'ne' ? 'पूर्वनिर्धारित दायरा: सर्वेक्षण गरिएको आयतनको आधादेखि पूरै।' : 'Default range: half to all of the surveyed volume.')
        : G.lake.frozen ? t('lake.frozenNote')
        : G.lake.volSrc === 'area' ? (lang === 'ne' ? 'पूर्वनिर्धारित दायरा: स्याटेलाइटबाट नापिएको क्षेत्रफलबाट अनुमान (Huggel र अन्य २००२) को ०.७ देखि १.५ गुणा। आफू चाहे बदल्न सक्नुहुन्छ।' : 'Default range: 0.7 to 1.5 times the estimate from the satellite-measured area (Huggel et al. 2002). You can change it.') + (G.lake.area > 2 ? ' ' + t('lake.bigNote') : '') : t('lake.volNone');
    };
    G.select = (l) => { G.lake = l; G.vol = l.vol ? l.vol.slice() : null; showLake(); syncLink(); clearResult(el); map.setMarker(l.ll, LAKE_RANK_COLOR[l.rank]); map.flyTo(...l.ll, 200); routeFor(l.ll).catch(() => {}); };
    sel.onchange = () => G.select(LAKES.find((x) => x.id === sel.value));
    el.querySelector('#run').onclick = () => {
      if (!(+v0.value > 0) || !(+v1.value > 0)) { el.querySelector('#volnote').textContent = t('lake.needVol'); v0.focus(); return; }
      const a = Math.max(0.1, +v0.value), b = Math.max(a, +v1.value); G.vol = [a, b]; v0.value = a; v1.value = b; syncLink(); run(el, live);
    };
    showLake(); syncLink();
    routeFor(G.lake.ll).catch(() => {}); // early start; a failure shows when the scenario runs
    await dataReady; if (!live()) return;
    if (linked && G.vol && !G.res) { run(el, live); return; }
    if (G.res) showResult(el);
    await mapReady; if (!live()) return;
    map.setMarker(G.lake.ll, LAKE_RANK_COLOR[G.lake.rank]);
    if (G.res) { map.setPath(G.res); map.setPathTime(G.t); syncFronts(); floodStrip(); wholePath(); } else map.flyTo(...G.lake.ll, 200); // start loading this lake's tiles while the user reads
  },
  // only the ICIMOD lakes can be chosen: a tap elsewhere just points to the circles
  onPick({ layer, item }) {
    if (layer === 'lakes') return G.select(item);
    const h = document.getElementById('hint'); if (!h) return;
    h.textContent = t('lake.pickLake'); h.classList.remove('flash'); void h.offsetWidth; h.classList.add('flash');
  },
  onPlace(p) { if (p.t === 'l') { const l = LAKES.find((x) => x.id === p.id); if (l) G.select(l); } },
  onFrame(now) {
    if (!G?.playing || !G.res) return false;
    const dt = Math.min(0.1, (now - (G.last || now)) / 1000); G.last = now;
    const [t0, t1] = G.res.at(-1).arrivalH; G.clock = (G.clock || 0) + dt;
    // the earliest front gets 9 s, the wait for the latest one 5 s; the change of pace is gradual
    const rate = t0 / 9 + (Math.max(0, t1 - t0) / 5 - t0 / 9) * Math.min(1, Math.max(0, (G.t - 0.9 * t0) / Math.max(1e-6, 0.2 * t0)));
    G.t = Math.min(t1, G.t + dt * Math.max(rate, t0 / 9));
    map.setPathTime(G.t); syncFronts();
    // the camera keeps both fronts in view, from the last water to the first, and ends on the whole path
    if (G.t < t0) map.follow(between()); else if (!G.whole) { G.whole = true; map.follow(null); if (!map.followHeld()) wholePath(2200); }
    if (G.t >= t1) { G.playing = false; if (map.followHeld()) wholePath(1800); syncPlay(); }
    syncTime();
    return true;
  },
  leave() { if (G) G.playing = false; map.follow(null); hideHud(); map.hideMarker(); map.hideFronts(); },
};
// where each front is at time G.t: last path point the earliest / latest arrival has reached
function frontAt(k) {
  const res = G.res; if (!res || G.t <= 0) return null;
  let i = 0; while (i + 1 < res.length && res[i + 1].arrivalH[k] <= G.t) i++;
  if (i + 1 >= res.length) return res.at(-1).ll;
  const a = res[i], b = res[i + 1], f = Math.min(1, Math.max(0, (G.t - a.arrivalH[k]) / Math.max(1e-6, b.arrivalH[k] - a.arrivalH[k])));
  return [a.ll[0] + (b.ll[0] - a.ll[0]) * f, a.ll[1] + (b.ll[1] - a.ll[1]) * f];
}
// the area from the latest front (the lake, until it sets off) to a little ahead of the earliest one, since the camera takes a moment to follow
const between = () => { const a = kmAt(1), b = kmAt(0, G.t + G.res.at(-1).arrivalH[0] / 9); return boundsOf([frontAt(1), frontAt(0), ...G.res.filter((q) => q.km >= a && q.km <= b).map((q) => q.ll)].filter(Boolean)); };
const wholePath = (ms = 1400) => map.fitBounds(boundsOf(G.res.map((q) => q.ll)), ms);
const syncFronts = () => map.setFronts(frontAt(0), frontAt(1));
async function run(el, live) {
  const shown = mapIntoView(); // scroll up to the map while the flood is computed
  const out = el.querySelector('#out'); out.innerHTML = `<p class="note">${t('loading')}</p>`;
  let r; try { r = await routeFor(G.lake.ll); } catch { if (live()) showFail(out, () => run(el, live)); return; }
  const w = await engine(); await dataReady; if (!live()) return;
  G.res = w ? w.glof(...G.lake.ll, G.vol) : js.glof(js.tracePath(r, ...G.lake.ll), G.vol);
  G.t = 0; G.playing = false; G.last = 0; G.whole = false;
  showResult(el);
  mapReady.then(() => { if (!live()) return; map.setPath(G.res); map.setPathTime(0); syncFronts(); floodStrip(); if (REDUCED) wholePath(); else toLake(); });
  performance.mark('glof-result');
  await shown; if (!REDUCED) await new Promise((r) => setTimeout(r, 1100)); if (!live() || G.playing || G.t > 0) return;
  G.t = 0; G.last = 0; G.playing = true; syncPlay(); // the flood starts once the map is in view
}
function placesAlong(res) {
  const out = [], seen = new Set();
  for (const p of state.places) {
    if (p.t !== 'm' && p.t !== 's') continue;
    const lim = p.t === 'm' ? 5 : 1.5; let best = null, bd = lim;
    for (const q of res) { const d = Math.hypot((q.ll[0] - p.ll[0]) * 98, (q.ll[1] - p.ll[1]) * 111.32); if (d < bd) { bd = d; best = q; } }
    if (best && !seen.has(p.en)) { seen.add(p.en); out.push({ p, q: best }); }
  }
  out.push({ p: { en: 'Nepal border', ne: 'नेपालको सिमाना', t: 'end' }, q: res.at(-1) });
  return out.sort((a, b) => a.q.km - b.q.km);
}
// play starts at the lake, looking down the valley
const toLake = () => { G.whole = false; map.freeFollow(); map.flyTo(...G.res[0].ll, 110, 1200, true); };
function toggleGlofPlay() {
  if (!G?.res) return;
  const end = G.res.at(-1).arrivalH[1];
  if (G.playing) { G.playing = false; map.follow(null); syncPlay(); return; }
  mapIntoView().then(() => { if (G.t >= end) { G.t = 0; toLake(); } G.playing = true; G.last = 0; syncPlay(); });
}
const setTime = (h) => { G.t = h; G.playing = false; map.follow(null); if (!G.whole) { G.whole = true; wholePath(900); } syncPlay(); map.setPathTime(G.t); syncTime(); syncFronts(); };
// a drag along the section moves the earliest front to that place
function floodStrip() {
  showStrip(riverSection(G.res, [{ km: 0, name: name(G.lake), pri: 4 }, ...stripPlaces(G.rows)]), (km) => setTime(Math.max(1e-3, along(G.res, (q) => q.km, km, (q) => q.arrivalH[0]))),
    { label: t('glof.time'), max: Math.round(G.res.at(-1).arrivalH[1]), step: (d) => { const end = G.res.at(-1).arrivalH[1]; setTime(Math.min(end, Math.max(0, G.t + d * end))); } });
  const b = hudEl()?.querySelector('.hud-play'); if (b) { b.hidden = false; b.onclick = toggleGlofPlay; } syncPlay();
}
function clearResult(el) { G.res = null; G.playing = false; G.t = 0; el.querySelector('#out').innerHTML = ''; map.clearPath(); hideHud(); }
const kmAt = (k, h = G.t) => along(G.res, (q) => q.arrivalH[k], h, (q) => q.km);
function syncHudGlof() {
  const h = hudEl(); if (!h || h.hidden || !G?.res) return;
  const b = h.querySelector('.hud-play'), rows = G.rows || []; let hit = null;
  b.textContent = G.playing ? t('glof.pause') : t('glof.play'); b.classList.toggle('on', G.playing);
  for (const r of rows) if (r.p.t !== 's' && G.t > 0 && G.t >= r.q.arrivalH[0]) hit = r; // stations have English names only
  stripText(`${fmtH(G.t)} ${t('cut.after')}`, hit ? tf('cut.reach', name(hit.p)) : '');
  const cv = h.querySelector('canvas'), said = fmtH(G.t); if (cv.getAttribute('aria-valuetext') !== said) { cv.setAttribute('aria-valuenow', Math.round(G.t)); cv.setAttribute('aria-valuetext', said); }
  strip?.draw({ early: G.t > 0 ? kmAt(0) : 0, late: G.t > 0 ? kmAt(1) : 0, clock: G.playing ? G.clock : null });
  const trs = document.querySelectorAll('#out tbody tr');
  trs.forEach((tr, i) => { const r = rows[i]; const on = !!r && G.t > 0 && G.t >= r.q.arrivalH[0]; tr.classList.toggle('hit', on); tr.classList.toggle('past', on && !!rows[i + 1] && G.t >= rows[i + 1].q.arrivalH[0]); });
}
const syncTime = syncHudGlof, syncPlay = syncHudGlof;
function showResult(el) {
  const res = G.res, out = el.querySelector('#out'), A = js.ASSUMPTIONS.glof;
  const rows = (G.rows = placesAlong(res));
  const last = res.at(-1), fmtQ = (q) => `${num(Math.round(q[0] / 10) * 10)}–${num(Math.round(q[1] / 10) * 10)}`, units = lang === 'ne' ? 'घन मि./से.' : 'm³/s';
  out.innerHTML = `${report({ kicker: t('rp.kGlof'), title: esc(tf('rp.tGlof', name(G.lake))),
    sub: `${t('lake.rank')} ${t('lake.rank' + G.lake.rank)} · ${t('lake.basin')} ${lang === 'ne' ? G.lake.basin[1] : G.lake.basin[0]} · ${num(G.lake.ll[1], 3)}°N ${num(G.lake.ll[0], 3)}°E`,
    figs: [{ k: t('glof.volume').replace(/\s*\(.*\)/, ''), v: `${num(G.vol[0], 1)}–${num(G.vol[1], 1)}`, s: MLN() },
      { k: t('rp.peak'), v: fmtQ(res[0].peak), s: units },
      { k: t('rp.border'), v: `${fmtH(last.arrivalH[0])} – ${fmtH(last.arrivalH[1])}`, s: tf('rp.downstream', num(last.km)) },
      { k: t('rp.places'), v: num(rows.length - 1), s: t('rp.placesSub') }],
    caption: t('rp.mapGlof'), legend: `${swatch('path', SCENARIO.water)}${t('rp.path')}${swatch('dot', LAKE_RANK_COLOR[G.lake.rank])}${t('rp.lake')}${swatch('line', LAYER_COLOR.network || '#0A6787')}${t('rp.rivers')}` })}
    ${arrivalChart(res, rows)}
    <h2>${t('glof.result')}</h2>
    <p class="fronts noprint"><span style="--c:${SCENARIO.water};--o:#fff">${lang === 'ne' ? 'छिटो आइपुग्ने अग्रभाग' : 'Earliest front'}</span><span style="--c:${SCENARIO.deep};--o:${SCENARIO.water}">${lang === 'ne' ? 'ढिलो आइपुग्ने अग्रभाग' : 'Latest front'}</span></p>
    <table class="arrive"><thead><tr><th>${t('glof.place')}</th><th>${t('glof.arrival')}</th><th>${t('glof.peak')}</th><th>${t('glof.depth')}</th></tr></thead>
    <tbody>${rows.map(({ p, q }, i) => `<tr><td><span class="rn print-only">${num(i + 1)}</span>${esc(name(p))}${q.z < js.PLAINS_M ? ' *' : ''}<small>${num(q.km)} ${t('km')}</small></td><td><span class="first">${fmtH(q.arrivalH[0])}</span> <small>– ${fmtH(q.arrivalH[1])}</small></td><td class="n">${num(Math.round(q.peak[0] / 10) * 10)} <small>– ${num(Math.round(q.peak[1] / 10) * 10)}</small></td><td class="n">${num(q.depth[0], 1)} <small>– ${num(q.depth[1], 1)}</small></td></tr>`).join('')}</tbody></table>
    <p class="note">${t('glof.ends')}</p>
    <h3>${t('assumptions')}</h3>
    <ul class="note"><li>${A.peakLow}; ${A.peakHigh}</li><li>Manning n ${A.manningN.join('–')}; width = (${A.widthCoef.join('–')})·√Q; peak decay length ${A.attenuationKm.join('–')} km; flood front ≤ ${A.maxCelerity} m/s</li>
    <li>${lang === 'ne' ? 'स्थानीय तहको केन्द्रबिन्दु बाटोबाट ५ कि.मि. भित्र भए मात्र तालिकामा देखिन्छ।' : 'A local level is listed when its centre is within 5 km of the path.'}</li></ul>
    <p class="noprint row">${shareBtn()}<button class="btn ghost" type="button" id="pr">${t('print')}</button></p>`;
  wireShare(out);
  // print the whole flooded path (not the moment the timeline is at), then put the timeline back
  out.querySelector('#pr').onclick = () => doPrint(boundsOf(res.map((q) => q.ll)), () => { map.setPathTime(-1); map.hideFronts(); }, () => { map.setPathTime(G.t); syncFronts(); });
  syncPlay(); syncTime();
}

// ---------- EARTHQUAKE ----------
let Q = null;
const quakeView = {
  quiet: true, layers: [],
  async enter(el, live) {
    showLayers(this.layers); map.clearPath();
    const BARPAK = { en: '2015 Gorkha epicentre (Barpak)', ne: '२०७२ गोरखा भूकम्पको केन्द्र (बारपाक)' };
    // a shared link: #/quake/<lat>,<lon>/<M>/<strike>
    const [qll, qm, qs] = hashParts(), [lat, lon] = (qll || '').split(',').map(Number);
    if (lat >= BOX.s - 1 && lat <= BOX.n + 1 && lon >= BOX.w - 1 && lon <= BOX.e + 1 && +qm >= 5 && +qm <= 8.6) {
      const ll = [lon, lat], near = state.places.find((p) => Math.abs(p.ll[0] - lon) < 5e-4 && Math.abs(p.ll[1] - lat) < 5e-4);
      Q = { M: Math.round(+qm * 10) / 10, strike: (((Math.round(+qs) || 0) % 360) + 360) % 360, ll, label: near || (lon === 84.731 && lat === 28.231 ? BARPAK : null), r: 0, animating: false };
    }
    Q ??= { M: 7.8, strike: 290, ll: [84.731, 28.231], label: BARPAK, r: 0, animating: false };
    el.innerHTML = `<h1>${t('quake.h')}</h1><p class="lead">${t('quake.lead')}</p>
      <div class="noprint">
        <dl class="epi"><dt>${t('quake.epi')}</dt><dd id="epi"></dd></dl><p class="note">${t('quake.tap')}</p>
        <label for="M" class="field-label mag">${t('quake.mag')} <output id="mo"></output></label><input id="M" type="range" min="5" max="8.6" step="0.1">
        <div class="row"><label class="f">${t('quake.strike')}<input id="S" type="number" min="0" max="359" step="5" inputmode="numeric"></label>
        <button class="btn" id="go" type="button">${t('quake.replay')}</button></div>
      </div>
      <div id="out"></div>`;
    const M = el.querySelector('#M'), S = el.querySelector('#S');
    M.value = Q.M; S.value = Q.strike; fill(M);
    M.oninput = () => { Q.M = +M.value; fill(M); update(false); };
    S.onchange = () => { Q.strike = ((+S.value % 360) + 360) % 360; update(false); };
    el.querySelector('#go').onclick = () => mapIntoView().then(() => update(true, true));
    await dataReady; if (!live()) return;
    // a shared epicentre on a place: show its name (places load with the data)
    if (!Q.label) Q.label = state.places.find((p) => Math.abs(p.ll[0] - Q.ll[0]) < 5e-4 && Math.abs(p.ll[1] - Q.ll[1]) < 5e-4) || null;
    update(true, true);
  },
  onPick({ ground, item }) { const ll = ground || item?.ll; if (!ll) return; Q.ll = ll; Q.label = null; update(true); },
  onPlace(p) { Q.ll = p.ll; Q.label = p; update(true); },
  onFrame(now) {
    if (!Q?.animating) return false;
    const dt = Math.min(100, now - (Q.last || now)); Q.last = now;
    if ((Q.wait -= dt) > 0) return true; // the camera is still on its way to the epicentre
    if (Q.pull) { Q.pull = false; map.flyTo(...Q.ll, 460, 4200); }
    Q.r = Math.min(800, Q.r + dt * (0.08 + Q.r * 0.0003)); // slow near the fault, faster far out (real S-waves: about 3.5 km/s)
    map.setShakeRadius(Q.r); if (Q.r >= 800) Q.animating = false; syncHudQuake();
    return true;
  },
  leave() { if (Q) Q.animating = false; hideHud(); map.clearShaking(); map.hideMarker(); },
};
function syncHudQuake() {
  if (!Q) return;
  const moving = Q.animating && !REDUCED && Q.r < 790;
  if (moving) stripText(`${t('quake.swave')} ~${num(Math.round(Q.r / 3.5))} ${t('sec')}`, `${num(Math.round(Q.r))} ${t('km')}`); else stripText(`M ${num(Q.M, 1)}`, t('cut.fade'));
  strip?.draw({ r: moving ? Q.r : Infinity, moving });
}
function quakeStrip() {
  let maxKm = 120; while (maxKm < 520 && mmi(Q.M, maxKm) > 4) maxKm += 10;
  const places = state.places.filter((p) => p.t === 'm' && p.k <= 2).map((p) => ({ km: js.faultDistKm(Q, ...p.ll), name: name(p), pri: 3 - p.k })).filter((p) => p.km < maxKm).sort((a, b) => b.pri - a.pri || a.km - b.km);
  showStrip({ M: Q.M, maxKm, min: 2, max: 10.4, places });
}
let pending = false;
function update(animate, cinema) {
  if (pending) return; pending = true;
  requestAnimationFrame(() => {
    pending = false;
    const half = js.ruptureKm(Q.M) / 2, th = (Q.strike * Math.PI) / 180, kx = 111.32 * Math.cos((Q.ll[1] * Math.PI) / 180);
    const a = [Q.ll[0] - (Math.sin(th) * half) / kx, Q.ll[1] - (Math.cos(th) * half) / 111.32], b = [Q.ll[0] + (Math.sin(th) * half) / kx, Q.ll[1] + (Math.cos(th) * half) / 111.32];
    renderQuakeTable();
    mapReady.then(() => {
      map.setShaking(Q.M, a, b); map.setMarker(Q.ll, SCENARIO.ink);
      quakeStrip();
      if (animate) { Q.r = 0; Q.last = 0; Q.wait = 0; Q.animating = true; } else { Q.animating = false; map.setShakeRadius((Q.r = 800)); }
      if (cinema) { Q.pull = !REDUCED; Q.wait = REDUCED ? 0 : 950; map.flyTo(...Q.ll, REDUCED ? 460 : 250, 900); }
      syncHudQuake();
    });
    performance.mark('quake-shaking');
  });
}
function renderQuakeTable() {
  const el = document.getElementById('out'); if (!el) return;
  setHash(`#/quake/${Q.ll[1].toFixed(3)},${Q.ll[0].toFixed(3)}/${Q.M}/${Q.strike}`);
  document.getElementById('mo').textContent = num(Q.M, 1);
  document.getElementById('epi').textContent = Q.label ? name(Q.label) : `${num(Q.ll[1], 3)}°N, ${num(Q.ll[0], 3)}°E`;
  const dist = state.places.filter((p) => p.t === 'd').map((d) => ({ d, b: js.shakingAt(Q, ...d.ll) })).sort((x, y) => y.b[1] - x.b[1]);
  const A = js.ASSUMPTIONS.quake;
  const severe = dist.filter(({ b }) => Math.round(b[1]) >= 8).length, severeHi = dist.filter(({ b }) => Math.round(b[2]) >= 8).length, top = dist[0];
  // districts grouped by middle estimate, strongest first, names A–Z inside a group
  const groups = [];
  for (const { d, b } of dist) { const k = Math.max(1, Math.min(10, Math.round(b[1]))); let g = groups.find((x) => x.k === k); if (!g) groups.push((g = { k, lo: 10, hi: 1, ds: [] })); g.ds.push(d); g.lo = Math.min(g.lo, Math.round(b[0])); g.hi = Math.max(g.hi, Math.round(b[2])); }
  el.innerHTML = `${report({ kicker: t('rp.kQuake'), title: esc(tf('rp.tQuake', num(Q.M, 1))),
    sub: `${t('quake.epi')}: ${Q.label ? esc(name(Q.label)) + ' · ' : ''}${num(Q.ll[1], 3)}°N ${num(Q.ll[0], 3)}°E · ${t('quake.strike')}: ${num(Q.strike)}`,
    figs: [{ k: t('quake.mag'), v: num(Q.M, 1) },
      { k: tf('rp.atLeast', mmiWord(8)), v: num(severe), s: tf('rp.upTo', num(severeHi)) },
      { k: t('rp.strongest'), v: esc(name(top.d)), s: `${ROMAN[Math.round(top.b[0])]}–${ROMAN[Math.round(top.b[2])]} · ${mmiWord(top.b[1])}` },
      { k: t('rp.rupture'), v: `${num(js.ruptureKm(Q.M))} ${t('km')}`, s: t('rp.centred') }],
    caption: t('rp.mapQuake'), legend: `${swatch('dot', SCENARIO.ink)}${t('rp.epi')}<span class="rp-mmi">${[3, 4, 5, 6, 7, 8, 9, 10].map((m) => `<i style="background:${MMI_COLORS[m]}"></i>`).join('')}</span>${t('quake.legend')}: ${ROMAN[3]}–${ROMAN[10]}` })}
    <section class="rp-groups print-only"><h2>${t('rp.groups')}</h2>${groups.map((g) => `<div class="rp-group"><h3>${swatch('dot', MMI_COLORS[g.k])}${ROMAN[g.k]} · ${t('quake.mmi.' + [10, 9, 8, 7, 6, 5, 4, 2].find((x) => g.k >= x))} <small>${t('rp.band')} ${ROMAN[g.lo]}–${ROMAN[g.hi]} · ${num(g.ds.length)}</small></h3>
      <p>${g.ds.map((d) => esc(name(d))).sort((a, b) => a.localeCompare(b, lang)).join(' · ')}</p></div>`).join('')}</section>
    <h2 class="noprint">${t('quake.result')}</h2>
    <table class="noprint shaking"><thead><tr><th>${t('quake.district')}</th><th>${t('quake.band')}</th><th>${t('quake.middle')}</th></tr></thead><tbody>
    ${dist.map(({ d, b }) => `<tr><td>${esc(name(d))}</td><td class="n">${mmiBand(b[0], b[2])}</td><td>${mmiWord(b[1])}</td></tr>`).join('')}</tbody></table>
    <h3>${t('assumptions')}</h3><ul class="note"><li>${A.model}</li><li>${A.rupture}: ${num(js.ruptureKm(Q.M))} ${t('km')}</li><li>±${A.spread} ${lang === 'ne' ? 'तीव्रता तह अनिश्चितता (अनुमानित)' : 'intensity level model spread (assumed)'}; ${lang === 'ne' ? 'माटो र उपत्यकाको प्रभाव समावेश छैन' : 'soil and basin effects not included'}</li></ul>
    <p class="noprint row">${shareBtn()}<button class="btn ghost" type="button" id="pr">${t('print')}</button></p>`;
  wireShare(el);
  el.querySelector('#pr').onclick = () => doPrint(undefined, () => { Q.animating = false; map.setShakeRadius((Q.r = 800)); });
}

// ---------- SOURCES ----------
const REPO = 'https://github.com/prasidupadhya/nepal-hazard-map';
const ext = (url, text) => `<a href="${esc(url)}" target="_blank" rel="noopener">${text}</a>`;
function sourceItem(s) {
  const S = state.latest.sources, down = s.nemrc && S.nemrc_site && !S.nemrc_site.ok, newestNemrc = s.nemrc && state.latest.quakes.find((q) => !q.src);
  const ages = s.nemrc ? (newestNemrc ? `${t('newest')}: ${age(newestNemrc.at)}` : '') : (s.feed || []).map((k) => `${t('feeds.' + k)}: ${age(S[k]?.newest)}`).join(' · ');
  const terms = s.terms && !s.notice && (s.termsUrl ? ext(s.termsUrl, esc(name(s.terms))) : esc(name(s.terms)));
  return `<li><h3>${ext(s.url, esc(name(s.name)))}</h3><p>${esc(name(s.use))}</p>
    ${ages || terms ? `<p class="meta">${ages ? `<span>${ages}</span>` : ''}${terms ? `<span>${terms}</span>` : ''}</p>` : ''}
    ${down ? `<p class="meta">${tf('src.nemrcDown', day(S.nemrc_site.checked_at))}</p>` : ''}
    ${s.notice ? `<details><summary>${esc(name(s.terms))}</summary><p class="meta" lang="en">${esc(s.notice)} ${ext(s.termsUrl, 'PDF')}</p></details>` : ''}</li>`;
}
// pages of text: the map stays beside them, with the rivers only
const plainMap = () => { showLayers(['network']); map.clearPath(); map.clearShaking(); map.hideMarker(); };
const sourcesView = {
  layers: ['network'],
  async enter(el, live) {
    plainMap(); el.innerHTML = `<h1>${t('src.h')}</h1><p class="lead">${t('loading')}</p>`;
    const [{ SOURCES }] = await Promise.all([import('./sources.js'), dataReady]); if (!live()) return;
    const S = state.latest.sources;
    el.innerHTML = `<h1>${t('src.h')}</h1><p class="lead">${t('src.lead')}</p>
      ${SOURCES.map((g) => `<section class="src"><h2>${t('src.' + g.id)}</h2><ul>${g.items.map(sourceItem).join('')}</ul></section>`).join('')}
      <section class="src"><h2>${t('src.checks')}</h2><div><p class="note">${t('src.checksNote')}</p>
      <table><thead><tr><th>${t('src.dataset')}</th><th>${t('src.fixed')}</th><th>${t('src.dropped')}</th></tr></thead><tbody>
      ${['rivers', 'rain', 'quakes', 'incidents'].map((k) => `<tr><td>${t('feeds.' + k)}</td><td class="n">${num(S[k]?.qc?.swapped || 0)}</td><td class="n">${num(S[k]?.qc?.rejected || 0)}</td></tr>`).join('')}</tbody></table>
      </div></section><section class="src"><h2>${t('src.wrong')}</h2><p>${ext(REPO + '/issues/new/choose', t('src.report'))}</p></section>`;
  },
};

// ---------- ABOUT ----------
const aboutView = {
  layers: ['network'],
  async enter(el) {
    plainMap();
    const ne = lang === 'ne';
    el.innerHTML = `<h1>${t('about')}</h1><p class="opening">${ne ? 'यो नि:शुल्क, खुला स्रोतको साइटले नेपालको नदीको सतह, वर्षा, भूकम्प र बाढीको आधिकारिक तथ्यांक एउटै नक्सामा देखाउँछ, र हिमताल फुटे वा ठूलो भूकम्प गए के हुन सक्छ भनी हेर्न दिन्छ।' : 'This free, open-source site puts Nepal’s official river, rain, earthquake and flood records on one map, and shows what a lake burst or big earthquake could do.'}</p>
    <section class="src"><h2>${t('nav.glof')}</h2><div class="prose">
    <p>${ne ? 'नदीको बहाव दिशा (~५०० मि. को ग्रिड) पछ्याएर पानी बग्ने बाटो पत्ता लगाइन्छ। दुई प्रकाशित सूत्रले उच्चतम बहावको न्यूनतम र अधिकतम मान दिन्छन्। म्यानिङ समीकरणले सबैभन्दा छिटो र ढिलो आइपुग्ने समय दिन्छ।' : 'The water follows mapped river directions (~500 m grid). Two published formulas give the lowest and highest peak flow, Manning’s equation the fastest and slowest arrival.'}</p>
    <p>${ne ? 'Tsho Rolpa, Imja र Thulagi को आयतन सन् २००९ मा नापिएको हो। अरूको आयतन स्याटेलाइट तस्बिरको क्षेत्रफलबाट (V = 0.104·A^1.42) निकालेर ०.७ देखि १.५ गुणासम्म देखाइन्छ। नापिएका तालमा यो सूत्रले ०–२७% कम देखाउँछ।' : 'The volumes of Tsho Rolpa, Imja Tsho and Thulagi were surveyed in 2009. For the others it is estimated from the water area in satellite images (V = 0.104·A^1.42) and shown as 0.7 to 1.5 times that. On surveyed lakes this comes out 0–27% low.'}</p>
    </div></section><section class="src"><h2>${t('nav.quake')}</h2><div class="prose">
    <p>${ne ? 'कम्पनको तीव्रता Atkinson र Wald (२००७) को समीकरणबाट, सिधा फल्टसम्मको दूरी प्रयोग गरेर निकालिन्छ। फल्टको लम्बाइ Wells र Coppersmith (१९९४) अनुसार हुन्छ। माटो र उपत्यकाको प्रभाव समावेश छैन।' : 'Shaking comes from the Atkinson & Wald (2007) intensity equation, using the distance to a straight fault whose length follows Wells & Coppersmith (1994). Soil and valley effects are not included.'}</p>
    <p class="note">${ne ? 'यी परिदृश्य सिकाइ र योजनाका लागि मात्र हुन्, पूर्वानुमान होइनन्।' : 'For learning and planning. These are not forecasts.'}</p>
    </div></section><p class="actions noprint"><a href="#/sources">${t('allSources')}</a><a href="${REPO}" target="_blank" rel="noopener">${ne ? 'GitHub मा स्रोत कोड' : 'Source code on GitHub'}</a></p>`;
  },
};

export const VIEWS = { map: mapView, data: dataView, glof: glofView, quake: quakeView, sources: sourcesView, about: aboutView };
