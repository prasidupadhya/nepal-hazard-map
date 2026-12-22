// Nepal's outline → public/terrain/border.json, the Nepal marks in the routing grid, and the grid cut into tiles.
// The outline is the official one of 2020 (scripts/build-border.py). Run: node scripts/bake-border.js  (bake-terrain.js also runs it)
import fs from 'node:fs';
import sharp from 'sharp';
import { BOX, ROUTE, D8 } from '../src/grid.js';

const OUT = 'public/terrain/', FULL = 'test/fixtures/route-full.png';
const ring = JSON.parse(fs.readFileSync('scripts/data/nepal-outline-2020.json'));
fs.writeFileSync(OUT + 'border.json', JSON.stringify(ring));

// B of the routing grid carries NEPAL_BIT (16) for cells inside Nepal and NEAR_BIT (32) for cells within ~5 km of Nepal,
// so traces can stop at the border (see tracePath in src/scenario.js).
const { nx, ny } = ROUTE, N = nx * ny, rbuf = await sharp(FULL).removeAlpha().raw().toBuffer();
const dir = new Uint8Array(N), z = new Uint16Array(N); for (let k = 0; k < N; k++) { z[k] = rbuf[3 * k] * 256 + rbuf[3 * k + 1]; dir[k] = rbuf[3 * k + 2] & 15; }
const path = 'M' + ring.map(([lo, la]) => `${((lo - BOX.w) / ROUTE.step).toFixed(2)},${((BOX.n - la) / ROUTE.step).toFixed(2)}`).join('L') + 'Z';
const inNepal = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${nx}" height="${ny}"><rect width="100%" height="100%" fill="#000"/><path d="${path}" fill="#fff"/></svg>`)).greyscale().raw().toBuffer();
const R5 = 11, rowNear = new Uint8Array(N), near = new Uint8Array(N); // dilate the Nepal mask by R5 cells (separable)
for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { let v = 0; for (let d = -R5; d <= R5 && !v; d++) { const q = i + d; if (q >= 0 && q < nx && inNepal[j * nx + q] >= 128) v = 1; } rowNear[j * nx + i] = v; }
for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { let v = 0; for (let d = -R5; d <= R5 && !v; d++) { const q = j + d; if (q >= 0 && q < ny && rowNear[q * nx + i]) v = 1; } near[j * nx + i] = v; }
for (let k = 0; k < N; k++) rbuf[3 * k + 2] = dir[k] | (inNepal[k] >= 128 ? 16 : 0) | (near[k] ? 32 : 0);
// full grid = test oracle only (2.7 MB); the site loads 64×64 tiles instead
await sharp(rbuf, { raw: { width: nx, height: ny, channels: 3 } }).png({ compressionLevel: 9 }).toFile(FULL);
const TS = 64, ntx = Math.ceil(nx / TS), nty = Math.ceil(ny / TS);
fs.rmSync(OUT + 'route', { recursive: true, force: true }); fs.mkdirSync(OUT + 'route', { recursive: true });
for (let ty = 0; ty < nty; ty++) for (let tx = 0; tx < ntx; tx++) {
  const w = Math.min(TS, nx - tx * TS), h = Math.min(TS, ny - ty * TS), b = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) rbuf.copy(b, y * w * 3, ((ty * TS + y) * nx + tx * TS) * 3, ((ty * TS + y) * nx + tx * TS + w) * 3);
  await sharp(b, { raw: { width: w, height: h, channels: 3 } }).png({ compressionLevel: 9 }).toFile(`${OUT}route/${tx}_${ty}.png`);
}
// For each tile, every tile that a flow path starting in it can visit before it stops.
const tileOf = (c) => Math.floor((c % nx) / TS) + Math.floor(Math.floor(c / nx) / TS) * ntx;
// stop(k): where a path ends.
function tilesDownstream(stop) {
  const memo = new Map(); // entry cell -> Set of tiles visited from there
  const fromCell = (c0) => {
    const chain = []; let c = c0, set = null;
    while (true) {
      if (memo.has(c)) { set = memo.get(c); break; }
      chain.push(c); const t = tileOf(c);
      let k = c, out = -1;
      while (true) { // walk inside tile t
        if (!dir[k] || stop(k)) break;
        const [dx, dy] = D8[dir[k] - 1], n = k + dy * nx + dx;
        if (tileOf(n) !== t) { out = n; break; }
        k = n;
      }
      if (out < 0) { set = new Set(); break; }
      c = out;
    }
    for (let q = chain.length - 1; q >= 0; q--) { set = new Set(set); set.add(tileOf(chain[q])); memo.set(chain[q], set); }
    return set;
  };
  const res = {};
  for (let ty = 0; ty < nty; ty++) for (let tx = 0; tx < ntx; tx++) {
    const all = new Set();
    for (let y = ty * TS; y < Math.min(ny, ty * TS + TS); y++) for (let x = tx * TS; x < Math.min(nx, tx * TS + TS); x++) for (const t of fromCell(y * nx + x)) all.add(t);
    res[tx + ty * ntx] = [...all].sort((a, b) => a - b);
  }
  return res;
}
// Same stop as tracePath's: in the Indian plains more than ~5 km from Nepal (paths that left Nepal end before that).
const downBorder = tilesDownstream((k) => !near[k] && z[k] < 400);
fs.writeFileSync(OUT + 'route/index.json', JSON.stringify({ size: TS, ntx, nty, down: downBorder }));
const mean = (o) => (Object.values(o).reduce((a, d) => a + d.length, 0) / (ntx * nty)).toFixed(1);
console.log('route tiles', ntx * nty, 'mean tiles to the border', mean(downBorder));
