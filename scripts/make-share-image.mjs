// Share image for link previews (public/og.jpg). Serve dist first: node bench/serve.mjs 4181 dist
// Usage: PW=<playwright> node scripts/make-share-image.mjs http://localhost:4181/ public/og.jpg
// share image (1200×630): the map as it opens, with the title in the site's own type
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW);
const [BASE, OUT] = process.argv.slice(2);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await p.goto(BASE + '#/'); await p.waitForFunction(() => performance.getEntriesByName('map-ready').length, null, { timeout: 90000 }); await p.waitForTimeout(6000);
await p.addStyleTag({ content: `.top, #plate, #panel, .instruments { visibility: hidden } .card { position: fixed; z-index: 50; inset: 0; padding: 54px 60px; color: #fff; background: linear-gradient(90deg, rgba(11,19,22,.96), rgba(11,19,22,.72) 34%, rgba(11,19,22,0) 60%); }
  .card b { display: flex; align-items: center; gap: 14px; font-size: 25px; font-weight: 620; font-stretch: 108%; } .card h2 { margin: 74px 0 0; width: 500px; font-size: 58px; line-height: 1.04; font-weight: 600; font-stretch: 108%; letter-spacing: -.028em; } .card p { position: absolute; left: 60px; bottom: 46px; margin: 0; display: flex; align-items: center; gap: 12px; font-size: 21px; } .card p::before { content: ''; width: 11px; height: 11px; border-radius: 50%; background: #ffb84a; }` });
await p.evaluate(() => document.body.insertAdjacentHTML('beforeend', `<div class="card"><b>${document.querySelector('.brand svg').outerHTML.replace('<svg', '<svg width="44"')}Nepal Hazard Map</b><h2>Floods, glacial lakes and earthquakes</h2><p>Not an official warning</p></div>`));
await p.waitForTimeout(300); await p.screenshot({ path: OUT, type: 'jpeg', quality: 86 });
await b.close();
