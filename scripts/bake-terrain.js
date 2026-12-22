// One-off: build public/terrain/* from open Terrarium elevation tiles (AWS Open Data,
// derived from SRTM and other public DEMs). Run: NODE_USE_ENV_PROXY=1 node scripts/bake-terrain.js
import fs from 'node:fs';
import sharp from 'sharp';
import { fromFile } from 'geotiff';
import { BOX, ROUTE, VIEW, D8 } from '../src/grid.js';

const Z = 8, CACHE = '.cache/tiles/', OUT = 'public/terrain/';
fs.mkdirSync(CACHE, { recursive: true }); fs.mkdirSync(OUT, { recursive: true });
const tx = (lon) => ((lon + 180) / 360) * 2 ** Z;
const ty = (lat) => { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** Z; };

// 1. tiles → bilinear sampler in tile-pixel space
const x0 = Math.floor(tx(BOX.w)), x1 = Math.floor(tx(BOX.e)), y0 = Math.floor(ty(BOX.n)), y1 = Math.floor(ty(BOX.s));
const TW = (x1 - x0 + 1) * 256, TH = (y1 - y0 + 1) * 256, dem = new Float32Array(TW * TH);
for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
  const f = `${CACHE}${Z}-${x}-${y}.png`;
  if (!fs.existsSync(f)) {
    const r = await fetch(`https://elevation-tiles-prod.s3.amazonaws.com/terrarium/${Z}/${x}/${y}.png`);
    if (!r.ok) throw new Error(`tile ${x},${y}: ${r.status}`);
    fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
  }
  const { data, info } = await sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let py = 0; py < 256; py++) for (let px = 0; px < 256; px++) {
    const k = (py * 256 + px) * info.channels;
    dem[((y - y0) * 256 + py) * TW + (x - x0) * 256 + px] = data[k] * 256 + data[k + 1] + data[k + 2] / 256 - 32768;
  }
}
const sample = (lon, lat) => {
  const fx = (tx(lon) - x0) * 256 - 0.5, fy = (ty(lat) - y0) * 256 - 0.5;
  const ix = Math.max(0, Math.min(TW - 2, Math.floor(fx))), iy = Math.max(0, Math.min(TH - 2, Math.floor(fy)));
  const ax = fx - ix, ay = fy - iy, k = iy * TW + ix;
  return (dem[k] * (1 - ax) + dem[k + 1] * ax) * (1 - ay) + (dem[k + TW] * (1 - ax) + dem[k + TW + 1] * ax) * ay;
};
const grid = (g) => {
  const a = new Float32Array(g.nx * g.ny);
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) a[j * g.nx + i] = Math.max(0, sample(BOX.w + (i + 0.5) * g.step, BOX.n - (j + 0.5) * g.step));
  return a;
};

// 2. routing grid = the HydroSHEDS 15″ grid (Lehner, Verdin & Jarvis 2008; free for any use with citation).
// Its flow directions come from a DEM conditioned with mapped river lines, so they follow the real channels
// even across the flat Terai, where directions computed from elevation alone wander.
// Download once: data.hydrosheds.org/file/hydrosheds-v1-dir/hyd_as_dir_15s.zip → .cache/hydrosheds/
const { nx, ny } = ROUTE, N = nx * ny, z = grid(ROUTE);
const hs = await (await fromFile('.cache/hydrosheds/hyd_as_dir_15s.tif')).getImage(), [hx0, hy0] = hs.getOrigin();
const col0 = Math.round((BOX.w - hx0) * 240), row0 = Math.round((hy0 - BOX.n) * 240);
const [esri] = await hs.readRasters({ window: [col0, row0, col0 + nx, row0 + ny] });
const ESRI = { 1: 1, 2: 2, 4: 3, 8: 4, 16: 5, 32: 6, 64: 7, 128: 8 }; // ESRI D8 → our D8 codes (E, SE, S, SW, W, NW, N, NE)
const dir = new Uint8Array(N);
for (let k = 0; k < N; k++) {
  const d = ESRI[esri[k]] || 0; if (!d) continue;
  const i = (k % nx) + D8[d - 1][0], j = ((k / nx) | 0) + D8[d - 1][1];
  dir[k] = i >= 0 && j >= 0 && i < nx && j < ny ? d : 0; // flows out of the map: outlet
}
// flow accumulation (cells draining through each cell), in topological order
const down = new Int32Array(N).fill(-1), indeg = new Int32Array(N);
for (let k = 0; k < N; k++) if (dir[k]) { const [dx, dy] = D8[dir[k] - 1]; down[k] = k + dy * nx + dx; indeg[down[k]]++; }
const acc = new Float32Array(N).fill(1), order = [];
for (let k = 0; k < N; k++) if (!indeg[k]) order.push(k);
for (let h = 0; h < order.length; h++) { const k = order[h], d = down[k]; if (d >= 0) { acc[d] += acc[k]; if (--indeg[d] === 0) order.push(d); } }
if (order.length !== N) throw new Error('flow directions contain a cycle');
// R,G = raw elevation (m), B = D8 code. Raw (not filled) elevation keeps lake-surface slopes honest.
const rbuf = Buffer.alloc(N * 3);
for (let k = 0; k < N; k++) { const e = Math.round(z[k]); rbuf[3 * k] = e >> 8; rbuf[3 * k + 1] = e & 255; rbuf[3 * k + 2] = dir[k]; }
await sharp(rbuf, { raw: { width: nx, height: ny, channels: 3 } }).png({ compressionLevel: 9 }).toFile('test/fixtures/route-full.png');

// 3. view grid heights for the 3D mesh (display only): 8-bit, value = round(√h · 2.68),
// so steps are ≤ 8 m below 500 m and ≤ 30 m on the highest peaks. Scenario maths use route tiles.
const v = grid(VIEW), vbuf = Buffer.alloc(VIEW.nx * VIEW.ny);
for (let k = 0; k < v.length; k++) vbuf[k] = Math.min(255, Math.round(Math.sqrt(v[k]) * 2.68));
await sharp(vbuf, { raw: { width: VIEW.nx, height: VIEW.ny, channels: 1 } }).png({ compressionLevel: 9 }).toFile(OUT + 'height.png');

console.log('ok', { tilesPx: [TW, TH], route: [nx, ny], view: [VIEW.nx, VIEW.ny] });

// 4. mark which cells lie in Nepal and cut the routing grid into tiles
await import('./bake-border.js');
