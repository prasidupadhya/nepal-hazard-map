// The skyline on the data, sources and about pages: Nepal seen from the south, as five ridgelines.
// Between the southern and northern border, each column of the country is cut into five equal strips;
// a ridgeline is the highest ground in its strip. Input: public/terrain/{height.png,border.json}.
// Run: node scripts/bake-skyline.js
import { readFile, writeFile } from 'node:fs/promises';
import { decodePNG } from '../src/png.js';
import { BOX, VIEW } from '../src/grid.js';

const STRIPS = 5, COLS = 320;
const { data, ch } = await decodePNG(new Uint8Array(await readFile('public/terrain/height.png')));
const ring = JSON.parse(await readFile('public/terrain/border.json', 'utf8'));
const elev = (lon, lat) => {
  const i = Math.min(VIEW.nx - 1, Math.max(0, Math.floor((lon - BOX.w) / VIEW.step))), j = Math.min(VIEW.ny - 1, Math.max(0, Math.floor((BOX.n - lat) / VIEW.step)));
  return (data[ch * (j * VIEW.nx + i)] / 2.68) ** 2; // see bake-terrain.js step 3
};
// the southernmost and northernmost border crossing at a longitude
function span(lon) {
  let s = 90, n = -90;
  ring.forEach(([x1, y1], k) => {
    const [x2, y2] = ring[(k + 1) % ring.length];
    if ((x1 - lon) * (x2 - lon) > 0 || x1 === x2) return;
    const y = y1 + ((lon - x1) / (x2 - x1)) * (y2 - y1); s = Math.min(s, y); n = Math.max(n, y);
  });
  return [s, n];
}
const w = Math.min(...ring.map((p) => p[0])) + 0.01, e = Math.max(...ring.map((p) => p[0])) - 0.01;
const south = [], north = [], strips = Array.from({ length: STRIPS }, () => []);
for (let c = 0; c < COLS; c++) {
  const lon = w + ((e - w) * c) / (COLS - 1), [s, n] = span(lon);
  south.push(+s.toFixed(3)); north.push(+n.toFixed(3));
  strips.forEach((row, k) => {
    let top = 0;
    for (let f = k / STRIPS; f <= (k + 1) / STRIPS + 1e-9; f += 1 / STRIPS / 12) for (const d of [-0.012, 0, 0.012]) top = Math.max(top, elev(lon + d, s + (n - s) * f));
    row.push(Math.round(top / 10)); // tens of metres
  });
}
const out = JSON.stringify({ w: +w.toFixed(4), e: +e.toFixed(4), south, north, strips });
await writeFile('public/terrain/skyline.json', out);
console.log(`skyline.json ${(out.length / 1024).toFixed(1)} KB`, strips.map((r) => `${Math.min(...r) * 10}–${Math.max(...r) * 10} m`));
