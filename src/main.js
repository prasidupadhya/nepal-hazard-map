import { T, t, setLang, lang, name, num } from './i18n.js';
import { map, mapModule } from './map.js';
import { VIEWS, lakesReady } from './views.js';
import { ROUTE, D8, cellLL } from './grid.js';
import { PEAKS } from './peaks.js';
import { ICON } from './icons.js';

// The river network is the only layer on at first; the rest are a tap away in the panel.
export const state = { latest: null, places: [], rivers: null, layers: { network: true, lakes: false, rivers: false, rain: false, quakes: false, incidents: false }, view: null };
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (s) => document.querySelector(s);
export const panel = $('#panel');

// Colours on the map: hazard levels use amber/red only.
export const LAYER_COLOR = { network: '#8fdcf7', rivers: '#4fc3ee', rain: '#a9b4ff', quakes: '#ffab91', lakes: '#ff7b6e', incidents: '#cfd8dc' };
// Scenarios: gold for an earthquake, water blue for a flood or a trace (stronger than the rivers), so neither blends with the base map
export const SCENARIO = { ink: '#FFD60A', water: '#3096FF', deep: '#051C3A' };
export const LAKE_RANK_COLOR = { I: '#ff5f50', II: '#ffb84a', III: '#d9e2e3' };
const riverColor = (r) => (r.status === 'DANGER LEVEL' ? '#ff5f50' : r.status === 'WARNING LEVEL' ? '#ffb84a' : LAYER_COLOR.rivers);

// ---------- language ----------
const saved = (() => { try { return localStorage.getItem('lang'); } catch { return null; } })();
// English first; Nepali if chosen before, asked for in the URL, or the browser prefers it
setLang(new URLSearchParams(location.search).get('lang') || saved || ((navigator.language || '').startsWith('ne') ? 'ne' : 'en'));
function applyText() {
  document.title = t('title');
  document.querySelectorAll('[data-t]').forEach((el) => (el.textContent = t(el.dataset.t)));
  $('#lang').textContent = lang === 'en' ? 'नेपाली' : 'English';
  $('#lang').setAttribute('aria-label', lang === 'en' ? 'नेपालीमा हेर्नुहोस्' : 'View in English');
  $('#q').placeholder = t('search'); $('#q').setAttribute('aria-label', t('search'));
  $('#nav').innerHTML = Object.keys(T.en.nav).map((k) => `<a href="#/${k === 'map' ? '' : k}" data-v="${k}">${ICON[k]}<span>${t('nav.' + k)}</span></a>`).join('');
  $('#home span').textContent = t('home');
  for (const [id, k] of [['#northbtn', 'north'], ['#zin', 'zoomIn'], ['#zout', 'zoomOut']]) { $(id).setAttribute('aria-label', t(k)); $(id).title = t(k); }
  markNav(); drawLabels();
}
$('#lang').onclick = () => { setLang(lang === 'en' ? 'ne' : 'en'); try { localStorage.setItem('lang', lang); } catch {} applyText(); route(); };

// ---------- layers ----------
panel.addEventListener('click', (e) => {
  const b = e.target.closest('#chips [data-l]'); if (!b) return;
  const k = b.dataset.l; state.layers[k] = !state.layers[k]; b.setAttribute('aria-pressed', state.layers[k]); map.showLayer(k, state.layers[k]);
});
// The user's layer choices apply on the map page; every other page shows the layers it needs.
export function showLayers(only) { map.setNetworkMin(only && state.view?.quiet ? 1000 : 0); for (const k in state.layers) map.showLayer(k, only ? only.includes(k) : state.layers[k]); }

// ---------- scale bar + north arrow ----------
const NICE = [1, 2, 5, 10, 20, 50, 100, 200, 500];
function onView({ kmPerPx, azimuth, away }) {
  $('#home').classList.toggle('on', away);
  const km = NICE.filter((n) => n / kmPerPx <= 110).pop() || 1, label = `${num(km)} ${t('km')}`;
  $('#scalebar').style.width = (km / kmPerPx).toFixed(1) + 'px';
  if ($('#scalelabel').textContent !== label) $('#scalelabel').textContent = label;
  $('#northbtn svg').style.transform = `rotate(${azimuth.toFixed(3)}rad)`;
  // rivers smaller than 250 km²: fetched the first time someone zooms in close on the map view (not in scenarios)
  if (kmPerPx < 0.35 && state.rivers && !state.rivers.small && !state.view?.quiet && !map.flying()) {
    state.rivers.small = decodeRivers('terrain/rivers-small.json').then((j) => {
      const all = state.rivers.polys.concat(j.polys); state.rivers.polys = all;
      all.forEach((pl, i) => pl.cells.forEach((c) => state.rivers.cellReach.has(c) || state.rivers.cellReach.set(c, i)));
      map.setRiverNetwork(all);
    });
  }
}
$('#home').onclick = () => { map.goHome(); $('#northbtn').focus({ preventScroll: true }); }; // the button goes away, so the keyboard needs a next stop
$('#northbtn').onclick = () => map.resetNorth(); $('#zin').onclick = () => map.zoomBy(0.6); $('#zout').onclick = () => map.zoomBy(1.65);


// ---------- search ----------
const norm = (s) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
let hits = [], sel = -1;
function searchPlaces(q) {
  q = norm(q.trim()); if (!q) return [];
  const rank = { d: 0, l: 1, m: 2, s: 3 }, out = [];
  for (const p of state.places) {
    const a = (p._en ??= norm(p.en)), b = (p._ne ??= norm(p.ne));
    const s = a.startsWith(q) || b.startsWith(q) ? 0 : a.includes(' ' + q) || b.includes(' ' + q) ? 1 : a.includes(q) || b.includes(q) ? 2 : -1;
    if (s >= 0) out.push([s * 10 + rank[p.t], p]);
  }
  return out.sort((x, y) => x[0] - y[0] || x[1].en.localeCompare(y[1].en)).slice(0, 12).map((x) => x[1]);
}
function renderHits() {
  const ul = $('#results');
  ul.innerHTML = hits.length ? hits.map((p, i) => `<li role="option" id="h${i}" aria-selected="${i === sel}" data-i="${i}"><span>${name(p)}</span><small>${p.dn ? name(state.places.find((d) => d.t === 'd' && d.en === p.dn) || { en: p.dn }) + ', ' : ''}${t('kinds.' + p.t).toLowerCase()}</small></li>`).join('') : `<li aria-disabled="true">${t('noResults')}</li>`;
  ul.hidden = false; $('#q').setAttribute('aria-expanded', 'true');
  if (sel >= 0) $('#q').setAttribute('aria-activedescendant', 'h' + sel); else $('#q').removeAttribute('aria-activedescendant');
}
const closeHits = () => { $('#results').hidden = true; $('#q').setAttribute('aria-expanded', 'false'); };
$('#q').addEventListener('input', (e) => { hits = searchPlaces(e.target.value); sel = hits.length ? 0 : -1; e.target.value.trim() ? renderHits() : closeHits(); });
$('#q').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { sel = Math.min(hits.length - 1, sel + 1); renderHits(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); renderHits(); e.preventDefault(); }
  else if (e.key === 'Enter' && hits[sel]) choose(hits[sel]);
  else if (e.key === 'Escape') closeHits();
});
$('#results').addEventListener('click', (e) => { const li = e.target.closest('[data-i]'); if (li) choose(hits[+li.dataset.i]); });
document.addEventListener('click', (e) => { if (!e.target.closest('.search')) closeHits(); });
function choose(p) {
  closeHits(); $('#q').value = name(p); $('#q').blur();
  map.flyTo(...p.ll, p.t === 'd' ? 220 : 130); map.setMarker(p.ll);
  state.view?.onPlace?.(p);
}

// ---------- router ----------
function markNav() {
  const v = location.hash.split('/')[1] || 'map';
  document.querySelectorAll('#nav a').forEach((a) => {
    if (a.dataset.v !== v) return a.removeAttribute('aria-current');
    a.setAttribute('aria-current', 'page'); // the white pill slides to it
    $('#nav').style.setProperty('--x', a.offsetLeft + 'px'); $('#nav').style.setProperty('--w', a.offsetWidth + 'px');
  });
}
addEventListener('resize', markNav); document.fonts?.ready.then(markNav);
let gen = 0;
export async function route(reset = false) {
  const key = location.hash.split('/')[1] || 'map', v = VIEWS[key] || VIEWS.map, my = ++gen;
  markNav();
  const was = state.view, moves = was && was !== v && !REDUCED;
  if (moves) { // the old page steps out, then the new one comes in while the panel and the map glide to their new places
    panel.classList.remove('in'); panel.classList.add('out'); await new Promise((r) => setTimeout(r, 130)); if (my !== gen) return;
  }
  was?.leave?.();
  const from = panel.getBoundingClientRect().top;
  state.view = v;
  document.body.dataset.view = VIEWS[key] ? key : 'map';
  if (reset && !(was === v && v === VIEWS.data)) { panel.scrollTop = 0; scrollTo(0, 0); } // a new page starts at the top; another list on the data page keeps its place
  map.relayout(); // the panel's width decides where the map is centred
  panel.classList.remove('out');
  if (moves) {
    panel.classList.add('in'); clearTimeout(route.done); route.done = setTimeout(() => panel.classList.remove('in'), 700);
    const by = from - panel.getBoundingClientRect().top;
    if (by && matchMedia('(max-width: 860px)').matches) panel.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration: 520, easing: 'cubic-bezier(.65, 0, .35, 1)' });
  }
  if (was?.quiet && !v.quiet) map.overview();
  try { await v.enter(panel, () => my === gen); }
  catch (err) {
    // the data could not be loaded (first visit with a bad connection): say so and offer a retry
    if (my !== gen) return;
    console.warn(err);
    panel.innerHTML = `<h1>${t('loadFail')}</h1><p class="lead">${t('loadFailHelp')}</p><p><button class="btn" type="button" id="retry">${t('retry')}</button></p>`;
    $('#retry').onclick = () => location.reload();
    return;
  }
  if (my === gen) performance.mark('view:' + key);
}
window.addEventListener('hashchange', () => route(true));

// ---------- place names on the map (current language) ----------
export function drawLabels() {
  if (!state.places.length || !map.ready()) return;
  const rank = (p) => (p.t === 'm' ? [0, 0, 1, 3, 4][p.k] : 2); // metropolitan, sub-metropolitan, districts, municipalities, rural
  map.setLabels([
    ...state.places.filter((p) => p.t === 'm' || p.t === 'd').map((p) => ({ ll: p.ll, text: name(p), rank: rank(p), pri: p.t === 'm' && p.en === 'Kathmandu' ? 1 : 0 })),
    ...PEAKS.map(([n, lon, lat, m], i) => ({ ll: [lon, lat], text: `${name(n)} ${num(m)} ${t('m')}`, rank: i ? 1 : 0, kind: 'peak' }))]);
}
// river network from public/terrain/rivers.json (start cell + D8 codes per reach)
async function decodeRivers(url) {
  const j = await (await fetch(url)).json();
  j.polys = j.lines.map(([start, codes, km2]) => {
    let i = start % ROUTE.nx, jj = Math.floor(start / ROUTE.nx); const pts = [cellLL(ROUTE, i, jj)], cells = [start];
    for (const c of codes) { i += D8[c - 1][0]; jj += D8[c - 1][1]; pts.push(cellLL(ROUTE, i, jj)); cells.push(jj * ROUTE.nx + i); }
    return { pts: map.simplify(pts, ROUTE.step * 0.6), cells, km2 }; // drawn simplified; cells keep full detail for tracing
  });
  return j;
}
const shown = (k) => (state.view?.layers ? state.view.layers.includes(k) : state.layers[k]);
export async function loadRivers() {
  const j = await decodeRivers('terrain/rivers.json'), polys = j.polys;
  const cellReach = new Map(); polys.forEach((pl, i) => pl.cells.forEach((c) => cellReach.has(c) || cellReach.set(c, i)));
  state.rivers = { polys, lakes: j.lakes, cellReach };
  map.setRiverNetwork(polys);
  map.showLayer('network', shown('network'));
}

// ---------- boot ----------
export function drawLayers() {
  const L = state.latest; if (!L || !map.ready()) return;
  map.setPoints('rivers', L.rivers, riverColor, (r) => (r.status === 'BELOW WARNING LEVEL' ? 10 : 14));
  map.setPoints('rain', L.rain, () => LAYER_COLOR.rain, (r) => 8 + Math.min(10, (r.h24 || 0) / 10));
  map.setPoints('quakes', L.quakes.slice(0, 100), () => LAYER_COLOR.quakes, (q) => 4 + q.mag * 1.5);
  map.setPoints('incidents', L.incidents.filter((i) => i.ll), () => LAYER_COLOR.incidents, () => 8);
  lakesReady.then((LAKES) => {
    map.setPoints('lakes', LAKES, (l) => LAKE_RANK_COLOR[l.rank], () => 12);
    map.showLayer('lakes', shown('lakes'));
  });
  for (const k in state.layers) map.showLayer(k, shown(k));
}

// The daily copy shows at once; if it is over an hour old, newer river and rain readings replace it when they arrive.
let lastLive = 0;
async function goLive() {
  const newestAt = Date.parse(state.latest?.sources.rivers?.newest);
  if (document.hidden || navigator.connection?.saveData || !(Date.now() - newestAt > 36e5) || Date.now() - lastLive < 6e5) return;
  lastLive = Date.now();
  const { readLive } = await import('./live.js');
  await readLive(state.latest, () => { drawLayers(); state.view?.refresh?.(); });
}
document.addEventListener('visibilitychange', () => goLive().catch(() => {}));

applyText();
const dataP = Promise.all([fetch('data/latest.json').then((r) => r.json()), fetch('data/places.json').then((r) => r.json())])
  .then(([l, p]) => { state.latest = l; state.places = p; });
const mapP = mapModule.then((m) => { m.setOnView(onView); return m.init(document.getElementById('gl'), { onPick: (x) => state.view?.onPick?.(x), onFrame: (now) => state.view?.onFrame?.(now), followsRivers: () => !!state.view?.followsRivers }); });
export const dataReady = dataP;
// map-only follow-ups wait on this; with no 3D map they simply never run (nothing else waits on it)
export const mapReady = mapP.catch(() => new Promise(() => {}));
// rivers are decoded when the browser is idle, so they never compete with the first frames
export const ready = Promise.all([dataP, mapP]).then(() => { drawLayers(); drawLabels(); (window.requestIdleCallback || setTimeout)(() => loadRivers().then(map.warmUp), { timeout: 1500 }); });
// no 3D map (no WebGL, or it failed to start): everything else still works, and the map area says why
mapP.catch(() => { document.body.classList.add('nogl'); const n = document.createElement('p'); n.className = 'nogl-note'; n.dataset.t = 'noMap'; n.textContent = t('noMap'); $('#stage').append(n); });
ready.catch(() => {});
dataP.then(goLive).catch(() => {});
route();
