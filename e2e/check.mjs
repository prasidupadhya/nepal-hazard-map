// End-to-end checks: every route × language at phone width; search; scenarios; print.
// Usage: node e2e/check.mjs [baseURL] [part …]  (serve dist first: npx vite preview --port 4173)
// Parts don't depend on each other, so they can run side by side: pages-en pages-ne map lakes scenarios archive phone links live failures
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW || 'playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
const SHOTS = process.env.SHOTS || '';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const only = process.argv.slice(3), part = (name) => !only.length || only.includes(name);
// The site reads newer data straight from BIPAD. Tests never call it: they get this reply (empty unless a check sets it).
let bipad = () => [];
const newContext = browser.newContext.bind(browser);
browser.newContext = async (o) => { const c = await newContext(o); await c.route('https://bipadportal.gov.np/**', (r) => r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { results: bipad(r.request().url()) } })); return c; };
browser.newPage = async (o) => (await browser.newContext(o)).newPage();
const fails = []; const ok = (c, m) => { if (!c) fails.push(m); console.log(c ? 'PASS' : 'FAIL', m); if (!c && process.env.GITHUB_ACTIONS) console.log(`::error title=e2e::${String(m).replace(/\n/g, ' ')}`); };
for (const lang of ['en', 'ne']) for (const width of [360, 1280]) {
  if (!part('pages-' + lang)) continue;
  const ctx = await browser.newContext({ viewport: { width, height: width < 500 ? 740 : 800 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await page.addInitScript((l) => localStorage.setItem('lang', l), lang);
  for (const r of ['', 'data', 'data/quakes', 'glof', 'quake', 'sources', 'about']) {
    await page.goto(BASE + '#/' + r); await page.waitForFunction(() => !document.querySelector('#panel').textContent.includes('Loading') && !document.querySelector('#panel').textContent.includes('लोड हुँदैछ') && document.querySelector('#panel h1'), null, { timeout: 30000 });
    await page.waitForTimeout(r === 'quake' ? 1500 : 400);
    const tag = `[${lang} ${width}px #/${r}]`;
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, disc: getComputedStyle(document.querySelector('.disclaimer')).display !== 'none' && document.querySelector('.disclaimer').getBoundingClientRect().height > 10, lang: document.documentElement.lang, text: document.body.innerText }));
    ok(m.sw <= m.cw, `${tag} no horizontal scroll (${m.sw} ≤ ${m.cw})`);
    ok(m.disc, `${tag} disclaimer visible`);
    ok(m.lang === lang, `${tag} html lang=${lang}`);
    if (lang === 'ne') ok(/[ऀ-ॿ]{3}/.test(m.text) && !/\b(Loading|Result|Assumptions|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec|AM|PM)\b/.test(m.text), `${tag} Nepali text present, no untranslated UI labels`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${lang}-${width}-${r.replace('/', '_') || 'map'}.png` });
  }
  const nav = await page.$$eval('#nav a', (a) => a.filter((x) => x.offsetWidth).map((x) => ({ v: x.dataset.v, cut: x.scrollWidth > x.clientWidth + 1 })));
  ok(nav.length === (width < 861 ? 5 : 6) && !nav.some((x) => x.cut), `[${lang} ${width}px] ${nav.length} menu items, none cut off`);
  ok(errs.length === 0, `[${lang} ${width}px] no console errors ${errs.slice(0, 3).join(' | ')}`);
  await ctx.close();
}
// functional: search + GLOF + quake + print
const ctx = await browser.newContext({ viewport: { width: 390, height: 800 } }); const page = await ctx.newPage();
await page.goto(BASE + '#/'); await page.waitForSelector('#chips', { timeout: 30000 });
if (part('map')) {
await page.fill('#q', 'pokh'); const first = await page.textContent('#results li'); ok(/Pokhara/.test(first), `search "pokh" → ${first}`);
await page.fill('#q', 'काठमाडौं'); const ne = await page.textContent('#results li'); ok(/Kathmandu/.test(ne), `Nepali search → ${ne}`);
// map: rivers only by default, labels drawn in both languages, tapping a river traces it downstream
for (const [lang, want] of [['en', 'Kathmandu'], ['ne', 'काठमाडौ']]) {
  const d = await browser.newPage({ viewport: { width: 1280, height: 800 } }); await d.addInitScript((l) => localStorage.setItem('lang', l), lang);
  await d.goto(BASE + '#/'); await d.waitForFunction(() => document.querySelector('canvas.labels')?.dataset.drawn, null, { timeout: 40000 });
  const drawn = await d.$eval('canvas.labels', (c) => c.dataset.drawn);
  ok(drawn.includes(want), `[${lang}] map labels include ${want}`);
  if (lang === 'en') {
    const on = await d.$$eval('#chips [aria-pressed="true"]', (b) => b.map((x) => x.dataset.l));
    ok(on.length === 1 && on[0] === 'network', `only the river layer is on by default (${on})`);
    // the pointer is a hand over a river and nowhere else: sample the map, then click one spot of each kind
    await d.waitForTimeout(2500); const width = () => d.$eval('#scalebar', (e) => e.style.width), full = await width(), before = await d.isVisible('#home');
    // wait for each step, not a fixed time: without a graphics chip the map can take seconds
    const soon = (f, arg) => d.waitForFunction(f, arg, { timeout: 15000 }).then(() => true, () => false);
    await d.click('#zin'); const shown = await soon((w) => document.querySelector('#home').classList.contains('on') && document.querySelector('#scalebar').style.width !== w, full), near = await width();
    if (shown) await d.click('#home');
    const back = await soon((w) => !document.querySelector('#home').classList.contains('on') && document.querySelector('#scalebar').style.width === w, full);
    ok(!before && shown && back, `"All of Nepal" shows once zoomed and returns to the same size (${full}, ${near}, ${await width()})`);
    const spots = { pointer: [], '': [] };
    for (let y = 300; y < 560; y += 13) for (let x = 520; x < 1180; x += 41) { await d.mouse.move(x, y); const c = await d.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(document.querySelector('#gl canvas').style.cursor))))); spots[c]?.push([x, y]); }
    ok(spots.pointer.length > 15 && spots[''].length > spots.pointer.length, `the map has river spots and empty land (${spots.pointer.length}, ${spots[''].length})`);
    const some = (a, n) => a.filter((_, k) => k % Math.ceil(a.length / n) === 0); let opened = 0;
    for (const [x, y] of some(spots[''], 12)) { await d.mouse.click(x, y); await d.waitForTimeout(80); if (await d.$('#sel .callout')) opened++; }
    ok(!opened, `a click on empty land opens nothing (${opened} opened)`);
    await d.mouse.click(...spots.pointer[spots.pointer.length >> 1]); const traced = await d.waitForSelector('#sel .callout h3', { timeout: 8000 }).then(() => true, () => false);
    const txt = traced ? await d.$eval('#sel', (e) => e.innerText) : '';
    ok(traced && /Followed for/.test(txt) && /Dangerous glacial lakes upstream/.test(txt), 'a click on a river opens its downstream trace');
  }
  await d.close();
}
}
// lake burst: 47 ICIMOD lakes; tapping bare ground does not create a lake; unknown volume asks for one
if (part('lakes')) { const d = await browser.newPage({ viewport: { width: 1280, height: 800 } }); await d.goto(BASE + '#/glof'); await d.waitForFunction(() => performance.getEntriesByName('map-ready').length); await d.waitForTimeout(2500);
  ok((await d.$$eval('#lake option', (o) => o.length)) === 47, '47 lakes to choose from');
  const before = await d.$eval('#lake', (s) => s.value); await d.mouse.click(760, 640); await d.waitForTimeout(300);
  ok((await d.$eval('#lake', (s) => s.value)) === before && /lake circles/.test(await d.$eval('#hint', (h) => h.textContent)), 'a tap on bare ground keeps the lake and shows a hint');
  await d.selectOption('#lake', 'GL087945E27781N'); // unsurveyed lake: volume estimated from its satellite-measured area
  ok(+(await d.$eval('#v0', (i) => i.value)) > 0 && /satellite/.test(await d.$eval('#volnote', (n) => n.textContent)), 'an unsurveyed lake comes with a volume range from its measured area');
  await d.fill('#v0', ''); await d.fill('#v1', ''); await d.click('#run');
  ok(/Enter how much water/.test(await d.$eval('#volnote', (n) => n.textContent)), 'running with the volume cleared asks for one');
  await d.close(); }
if (part('scenarios')) {
await page.goto(BASE + '#/glof'); await page.waitForSelector('#run'); await page.click('#run');
await page.waitForSelector('#out table tbody tr', { timeout: 30000 });
// the section strip: a timeline that also works from the keyboard
{ await page.waitForSelector('#hud canvas[role="slider"]'); await page.focus('#hud canvas'); await page.keyboard.press('End'); const end = await page.textContent('#tout'); await page.keyboard.press('Home'); const start = await page.textContent('#tout');
  ok(/^\d+ h .* after the burst/.test(end) && /^0 min/.test(start) && /Play/.test(await page.textContent('#play')), `the river section is a timeline for the keyboard too (${start} … ${end})`); }
const rows = await page.$$eval('#out tbody tr', (t) => t.map((r) => r.innerText));
ok(rows.length >= 3 && /Nepal border/.test(rows.at(-1)), `GLOF table has ${rows.length} rows ending at the Nepal border`);
ok(rows.every((r) => /–/.test(r)), 'every GLOF row shows ranges');
await page.evaluate(() => { window.print = () => (window.__printed = 1); }); await page.waitForTimeout(1500);
await page.click('#pr'); await page.waitForFunction(() => window.__printed, null, { timeout: 30000 });
await page.emulateMedia({ media: 'print' });
const pv = await page.evaluate(() => { const d = (s) => { const e = document.querySelector(s); return e ? getComputedStyle(e).display : 'missing'; }, img = document.querySelector('.report img.shot');
  return { stage: d('#stage'), nav: d('#nav'), report: d('.report'), warn: d('.rp-warn'), warnText: document.querySelector('.rp-warn')?.textContent.includes('Not an official warning'), figs: document.querySelectorAll('.rp-figs > div').length, chart: d('.rp-chart'), map: !!img && img.naturalWidth >= 1800 }; });
ok(pv.stage === 'none' && pv.nav === 'none' && pv.report === 'block' && pv.warn !== 'none' && pv.warnText && pv.figs === 4 && pv.chart !== 'none' && pv.map, `print report: no screen map/nav; warning, 4 key figures, chart and a drawn print map ${JSON.stringify(pv)}`);
await page.pdf({ path: (SHOTS || '/tmp') + '/glof-print.pdf', format: 'A4' }); await page.emulateMedia({ media: 'screen' });
await page.goto(BASE + '#/quake'); await page.waitForSelector('body[data-view=quake] #out .shaking tbody tr', { timeout: 30000 });
const q = await page.$$eval('#out tbody tr', (t) => t.map((r) => r.innerText));
ok(q.length === 77, `quake table lists all 77 districts (${q.length})`);
ok(q.every((r) => /[IVX]+\s*–\s*[IVX]+/.test(r)), 'every district shows a shaking band');
const ktm = q.find((r) => r.startsWith('Kathmandu')); ok(!!ktm, `Kathmandu row: ${ktm?.replace(/\s+/g, ' ')}`);
}
// every archived record must be reachable through "Load older", newest first
// on paper every basin is open: a closed one would print as a heading with no gauges
if (part('archive')) { await page.goto(BASE + '#/data/rivers'); await page.waitForSelector('details.group'); await page.evaluate(() => { window.print = () => (window.__printed = document.querySelectorAll('details.group:not([open])').length); }); await page.click('#pr'); await page.waitForFunction(() => window.__printed != null, null, { timeout: 30000 });
  const shut = await page.evaluate(() => window.__printed); await page.evaluate(() => dispatchEvent(new Event('afterprint')));
  ok(shut === 0 && (await page.$$('details.group[open]')).length === 0, `printing the data opens every basin, then closes them again (${shut} left closed)`); }
// the data page: every list puts its own readings on the map, and a name in the list flies there
if (part('archive')) { const d = await browser.newPage({ viewport: { width: 1280, height: 800 } }); await d.goto(BASE + '#/data'); await d.waitForSelector('#glance [data-k="rain"]'); await d.click('#glance [data-k="rain"]');
  await d.waitForFunction(() => /rain/.test(document.querySelector('.say').textContent) && document.querySelector('#tab-rain[aria-selected="true"]')); await d.waitForFunction(() => performance.getEntriesByName('map-ready').length); await d.waitForTimeout(2500);
  const far = await d.textContent('#scalelabel'); await d.click('#rows .go'); await d.waitForTimeout(2500); const near = await d.textContent('#scalelabel');
  ok(parseInt(near) < parseInt(far), `a station in the rain list flies the map to it (scale bar ${far} → ${near})`); await d.context().close(); }
if (part('archive')) for (const tab of ['incidents', 'quakes']) {
  await page.goto(BASE + '#/data/' + tab); await page.waitForSelector('#rows li');
  while (await page.$('#more button')) { await page.click('#more button'); await page.waitForFunction(() => document.querySelector('#more button') || /No older/.test(document.querySelector('#more').textContent)); }
  const want = await page.evaluate(async (tab) => { const ix = await (await fetch('data/archive/index.json')).json(); const ids = new Set(); for (const m of Object.keys(ix.months)) for (const x of (await (await fetch('data/archive/' + m + '.json')).json())[tab]) ids.add(x.id); return ids.size; }, tab);
  const got = await page.$$eval('#rows li', (l) => l.reduce((n, x) => n + (+x.dataset.n || 1), 0)); // merged duplicate reports count each record
  ok(got === want, `all archived ${tab} reachable via Load older (${got}/${want})`);
}
// iPhone-like: touch only, and canvas read-backs carry noise as with Safari's fingerprinting protection
// (on by default since Safari 26). Routing must not depend on canvas pixels; taps must reach the map.
if (part('phone')) { const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { const wrap = (P) => { if (!P) return; const g = P.prototype.getImageData; P.prototype.getImageData = function (...a) { const d = g.apply(this, a); for (let i = 0; i < d.data.length; i += 4) if (Math.random() < 0.1) d.data[i + ((Math.random() * 3) | 0)] ^= 1; return d; }; }; wrap(window.CanvasRenderingContext2D); wrap(window.OffscreenCanvasRenderingContext2D); });
  const p = await ctx.newPage();
  await p.goto(BASE + '#/glof'); await p.waitForFunction(() => performance.getEntriesByName('map-ready').length, null, { timeout: 90000 });
  await p.waitForSelector('#run'); await p.tap('#run'); await p.waitForSelector('#out tbody tr', { timeout: 30000 });
  const last = await p.$eval('#out tbody tr:last-child', (r) => r.innerText.replace(/\s+/g, ' '));
  ok(/Nepal border \* 348 km/.test(last), `phone + canvas noise: lake burst reaches the border at the right distance (${last.slice(0, 40)})`);
  await p.tap('#nav a[data-v="map"]'); await p.waitForTimeout(2500);
  ok(await p.evaluate(() => scrollY === 0), 'switching tab from a scrolled page brings the map back into view');
  const box = await p.locator('#gl').boundingBox(); let txt = '';
  for (let k = 0; k < 24 && !/Followed for/.test(txt); k++) { await p.touchscreen.tap(box.x + box.width * (0.3 + 0.05 * (k % 8)), box.y + box.height * (0.3 + 0.06 * Math.floor(k / 8))); await p.waitForTimeout(500); txt = await p.$eval('#sel', (e) => e.innerText).catch(() => ''); }
  const km = +((txt.replace(/\n+/g, ' ').match(/Followed for ([\d,]+) km/) || [])[1] || '0').replace(/,/g, '');
  ok(km > 5 && km < 900, `phone + canvas noise: a finger tap traces the river to the border (${km} km)`);
  ok(await p.$eval('#sel', (e) => e.getBoundingClientRect().top < innerHeight - 120), 'the trace details open in view, right under the map');
  await ctx.close(); }
// phone: Run is below the map; the page scrolls back up so the flood starts in view
if (part('phone')) { const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  await p.goto(BASE + '#/glof'); await p.waitForFunction(() => performance.getEntriesByName('map-ready').length, null, { timeout: 90000 });
  await p.locator('#run').scrollIntoViewIfNeeded(); const y0 = await p.evaluate(() => scrollY);
  await p.tap('#run'); await p.waitForSelector('#out tbody tr', { timeout: 30000 });
  await p.waitForFunction(() => scrollY === 0 && /Pause/.test(document.getElementById('play')?.textContent || ''), null, { timeout: 10000 }).catch(() => {});
  const st = await p.evaluate(() => ({ y: scrollY, t: document.getElementById('tout')?.textContent, play: document.getElementById('play')?.textContent }));
  ok(y0 > 100 && st.y === 0 && /Pause/.test(st.play), `phone: Run scrolls up to the map, then the flood plays (scrolled from ${y0} to ${st.y}; ${st.play}, ${st.t})`);
  await ctx.close(); }
// shared links reopen the exact scenario
if (part('links')) { const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } }); const p = await ctx.newPage();
  await p.goto(BASE + '#/glof/GL086925E27898N/20-35'); await p.waitForSelector('#out tbody tr', { timeout: 30000 });
  const g = await p.evaluate(() => [document.getElementById('lake').value, document.getElementById('v0').value, document.getElementById('v1').value]);
  ok(g.join() === 'GL086925E27898N,20,35', `a lake-burst link opens that lake and volume and runs it (${g})`);
  await p.goto(BASE + '#/quake/27.700,85.300/6.9/120'); await p.waitForSelector('body[data-view=quake] #out .shaking tbody tr', { timeout: 30000 });
  const q = await p.evaluate(() => [document.getElementById('mo').textContent, document.getElementById('S').value, location.hash]);
  ok(q[0] === '6.9' && q[1] === '120' && q[2] === '#/quake/27.700,85.300/6.9/120', `an earthquake link opens that epicentre, magnitude and direction (${q})`);
  await ctx.close(); }
// failure cases: no WebGL (old phones, locked-down browsers) and data that fails to load
if (part('failures')) { const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : g.call(this, t, ...a); }; });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + '#/glof'); await p.waitForSelector('#run'); await p.tap('#run');
  const rows = await p.waitForSelector('#out tbody tr', { timeout: 30000 }).then(() => p.$$eval('#out tbody tr', (r) => r.length), () => 0);
  ok(rows > 3 && /WebGL/.test(await p.$eval('#stage', (e) => e.innerText)) && !errs.length, `no WebGL: the map says why, the lake burst still runs (${rows} rows), no errors ${JSON.stringify(errs.slice(0, 1))}`);
  await ctx.close(); }
if (part('failures')) { const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await ctx.route('**/data/latest.json', (r) => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + '#/'); const shown = await p.waitForSelector('#retry', { timeout: 20000 }).then(() => true, () => false);
  ok(shown && !errs.length, 'data fails to load: a clear message and a "Try again" button, no errors');
  await ctx.close(); }
// a download that fails once must offer a retry, and the retry must work
if (part('failures')) {
  const once = async (url, hash, start, box, done, what) => {
    const p = await browser.newPage({ viewport: { width: 1280, height: 800 } }), errs = []; let down = true; p.on('pageerror', (e) => errs.push(e.message));
    await p.route(url, (r) => (down ? r.abort() : r.continue())); await p.goto(BASE + hash);
    if (start) await p.click(start);
    const said = await p.waitForSelector(`${box} [role="alert"]`, { timeout: 20000 }).then(() => true, () => false); down = false;
    await p.click(`${box} button`).catch(() => {});
    const works = await p.waitForFunction(done, null, { timeout: 20000 }).then(() => true, () => false);
    ok(said && works && !errs.length, `${what} fails once: a message, then "Try again" works ${JSON.stringify([said, works, ...errs])}`); await p.context().close();
  };
  await once('**/terrain/route/**', '#/glof', '#run', '#out', () => document.querySelectorAll('#out tbody tr').length > 3, 'river path');
  await once('**/archive/index.json', '#/data/quakes', '', '#more', () => /No older/.test(document.querySelector('#more').textContent), 'archive list');
  await once('**/archive/20*.json', '#/data/incidents', '#more button', '#more', () => document.querySelectorAll('#rows li').length > 180, 'older month');
}
// newer readings: an old daily copy is on screen first, then a gauge that rose since then shows up as an alert
if (part('live')) { const p = await browser.newPage({ viewport: { width: 1280, height: 800 } }), errs = []; p.on('pageerror', (e) => errs.push(e.message));
  let gauge; const at = new Date(Date.now() - 6e5).toISOString();
  await p.route('**/data/latest.json', async (r) => { const j = await (await r.fetch()).json(); for (const k of ['rivers', 'rain']) { j.sources[k].newest = new Date(Date.now() - 20 * 36e5).toISOString(); for (const x of j[k]) x.at = j.sources[k].newest; } gauge = j.rivers.find((x) => x.danger); await r.fulfill({ json: j }); });
  bipad = (url) => (/river/.test(url) ? [{ station: gauge.id, title: gauge.name, basin: gauge.basin, point: { coordinates: gauge.ll }, waterLevel: gauge.danger + 1, warningLevel: gauge.warn, dangerLevel: gauge.danger, status: 'DANGER LEVEL', steady: 'RISING', waterLevelOn: at }] : []);
  await p.goto(BASE + '#/');
  const shown = await p.waitForFunction(() => /directly from BIPAD/.test(document.querySelector('#panel')?.innerText || ''), null, { timeout: 20000 }).then(() => true, () => false);
  const now = await p.$eval('#now', (e) => e.innerText);
  ok(shown && now.includes(gauge.name) && /Danger level/.test(now), `a gauge that rose since the daily copy appears as an alert (${gauge.name})`);
  await p.goto(BASE + '#/data'); await p.waitForSelector('#glance');
  const g = await p.$eval('#panel', (e) => e.innerText), n = await p.$eval('.tabs .count', (e) => +e.textContent);
  ok(/1 river gauge is at warning or danger level/.test(g) && n > 100, `the other gauges keep their copied reading (${n} listed)`);
  ok(!errs.length, `live readings: no errors ${errs}`);
  await p.context().close(); bipad = () => []; }
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASS'); process.exit(fails.length ? 1 : 0);
