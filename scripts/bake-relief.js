// One-off: build the two pictures the 3D map is painted with, from open data.
//   public/terrain/colour.webp  the colour of the land: NASA Blue Marble Next Generation (public domain), with the
//                               shadows of the photographs softened, so that ours can fall from one side
//   public/terrain/light.webp   how light falls on the relief: sun with soft shadows, and open sky (AWS Terrain Tiles)
// Both also in a small size for the first paint, and the light in a middle size for phones. Run: node scripts/bake-relief.js [colour|light]  (needs ~20 MB of tiles, kept in .cache;
// the two parts don't depend on each other, so they can run side by side)
import fs from 'node:fs';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import sharp from 'sharp';
import { BOX, kmPerDegLon, KM_PER_DEG_LAT } from '../src/grid.js';

const CACHE = '.cache/relief/', OUT = 'public/terrain/';
fs.mkdirSync(CACHE, { recursive: true });
const only = process.argv[2], want = (part) => !only || only === part;
const sizeOf = (W) => [W, Math.round((W * (BOX.n - BOX.s)) / (BOX.e - BOX.w))];

// web-map tiles over the map box → a function giving the average of the pixels under each cell of a W-wide lon/lat grid
async function mosaic(Z, name, url, value, channels) {
  const tx = (lon) => ((lon + 180) / 360) * 2 ** Z, ty = (lat) => { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** Z; };
  const x0 = Math.floor(tx(BOX.w)), x1 = Math.floor(tx(BOX.e)), y0 = Math.floor(ty(BOX.n)), y1 = Math.floor(ty(BOX.s)), TW = (x1 - x0 + 1) * 256, TH = (y1 - y0 + 1) * 256;
  const px = new Float32Array(TW * TH * channels), list = []; for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) list.push([x, y]);
  const one = async ([x, y]) => {
    const f = `${CACHE}${name}-${Z}-${x}-${y}`;
    if (!fs.existsSync(f)) { const r = await fetch(url(Z, x, y)); if (!r.ok) throw new Error(`${url(Z, x, y)}: ${r.status}`); fs.writeFileSync(f, Buffer.from(await r.arrayBuffer())); }
    const data = await sharp(f).removeAlpha().toColourspace('srgb').raw().toBuffer();
    for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) px.set(value(data, 3 * (j * 256 + i)), channels * (((y - y0) * 256 + j) * TW + (x - x0) * 256 + i));
  };
  for (let q = 0; q < list.length; q += 12) await Promise.all(list.slice(q, q + 12).map(one));
  return (W, H) => {
    const out = new Float32Array(W * H * channels), sx = (BOX.e - BOX.w) / W, sy = (BOX.n - BOX.s) / H;
    for (let j = 0; j < H; j++) {
      const cy = (ty(BOX.n - (j + 0.5) * sy) - y0) * 256 - 0.5, ry = Math.max(0.5, ((ty(BOX.n - (j + 1) * sy) - ty(BOX.n - j * sy)) * 256) / 2);
      for (let i = 0; i < W; i++) {
        const cx = (tx(BOX.w + (i + 0.5) * sx) - x0) * 256 - 0.5, rx = Math.max(0.5, (sx / 360) * 2 ** Z * 128), k = channels * (j * W + i); let n = 0;
        for (let y = Math.max(0, Math.ceil(cy - ry - 0.5)); y <= Math.min(TH - 1, cy + ry + 0.5); y++) for (let x = Math.max(0, Math.ceil(cx - rx - 0.5)); x <= Math.min(TW - 1, cx + rx + 0.5); x++) {
          const w = Math.min(1, ry + 0.5 - Math.abs(y - cy)) * Math.min(1, rx + 0.5 - Math.abs(x - cx)); if (w <= 0) continue;
          for (let c = 0; c < channels; c++) out[k + c] += w * px[channels * (y * TW + x) + c]; n += w;
        }
        for (let c = 0; c < channels; c++) out[k + c] /= n;
      }
    }
    return out;
  };
}

if (want('light') || !isMainThread) {
const [W, H] = sizeOf(4096), sx = (BOX.e - BOX.w) / W, sy = (BOX.n - BOX.s) / H;
const h = !isMainThread ? workerData.h : (await mosaic(10, 'dem', (z, x, y) => `https://elevation-tiles-prod.s3.amazonaws.com/terrarium/${z}/${x}/${y}.png`, (d, k) => [Math.max(0, d[k] * 256 + d[k + 1] + d[k + 2] / 256 - 32768)], 1))(W, H);
// Heights are doubled, about as much as the map stretches them.
const kmx = sx * kmPerDegLon((BOX.n + BOX.s) / 2), kmy = sy * KM_PER_DEG_LAT, EX = 2.1 / 1000;
const horizon = (i, j, dx, dy, steps) => { // steepest slope (tangent) toward a direction
  const z = h[j * W + i]; let best = 0;
  for (const s of steps) { const x = Math.round(i + dx * s), y = Math.round(j + dy * s); if (x < 0 || y < 0 || x >= W || y >= H) break; const t = (h[y * W + x] - z) / s; if (t > best) best = t; }
  return best;
};
const unit = Math.min(kmx, kmy), STEP = (az) => [(Math.sin(az) * unit) / kmx, (-Math.cos(az) * unit) / kmy]; // one step = `unit` km on the ground
const FAR = Array.from({ length: 13 }, (_, k) => Math.round(1.55 ** (k + 1))), NEAR = Array.from({ length: 26 }, (_, k) => Math.round(1 + k * 1.2 + k * k * 0.16));
const rad = (d) => (d * Math.PI) / 180, SUN = { az: 302, alt: 33 };
const skyDirs = Array.from({ length: 16 }, (_, k) => STEP(rad(k * 22.5))), sunDirs = [-9, -3, 3, 9].map((d) => STEP(rad(SUN.az + d)));
const L = [Math.sin(rad(SUN.az)) * Math.cos(rad(SUN.alt)), Math.cos(rad(SUN.az)) * Math.cos(rad(SUN.alt)), Math.sin(rad(SUN.alt))]; // east, north, up
const at = (i, j) => h[Math.max(0, Math.min(H - 1, j)) * W + Math.max(0, Math.min(W - 1, i))];
if (!isMainThread) {
const { from, to } = workerData, light = new Float32Array(W * (to - from));
for (let j = from; j < to; j++) for (let i = 0; i < W; i++) {
  const gx = ((at(i + 1, j) - at(i - 1, j)) / (2 * kmx)) * EX, gy = ((at(i, j - 1) - at(i, j + 1)) / (2 * kmy)) * EX, n = 1 / Math.hypot(gx, gy, 1);
  let sky = 0; for (const [dx, dy] of skyDirs) { const t = (horizon(i, j, dx, dy, FAR) / unit) * EX; sky += 1 / (1 + t * t); } sky /= skyDirs.length;
  let sun = 0; for (const [dx, dy] of sunDirs) { const a = Math.atan((horizon(i, j, dx, dy, NEAR) / unit) * EX), k = (rad(SUN.alt) - a) / rad(7) + 0.5; sun += Math.max(0, Math.min(1, k)); } sun /= sunDirs.length;
  const lit = Math.max(0, (-gx * L[0] - gy * L[1] + L[2]) * n);
  light[(j - from) * W + i] = 0.34 * sky ** 1.4 * (0.6 + 0.4 * n) + 0.86 * lit * (0.12 + 0.88 * sun); // flat open ground: 0.81
}
parentPort.postMessage(light); process.exit();
}
// four bands side by side
const CUT = [0, 1, 2, 3, 4].map((q) => Math.round((H * q) / 4)), shared = new Float32Array(new SharedArrayBuffer(4 * W * H)); shared.set(h);
const light = (await Promise.all([0, 1, 2, 3].map((q) => new Promise((done, fail) => { const w = new Worker(new URL(import.meta.url), { workerData: { h: shared, from: CUT[q], to: CUT[q + 1] } }); w.once('message', done); w.once('error', fail); })))).reduce((all, b, q) => { all.set(b, W * CUT[q]); return all; }, new Float32Array(W * H));
const l8 = Buffer.alloc(W * H); for (let k = 0; k < l8.length; k++) l8[k] = Math.max(0, Math.min(255, Math.round((light[k] / 1.25) * 255)));
const lightImg = () => sharp(l8, { raw: { width: W, height: H, channels: 1 } });
await lightImg().resize(3072).webp({ quality: 66, effort: 6 }).toFile(OUT + 'light.webp');
await lightImg().resize(2048).webp({ quality: 66, effort: 6 }).toFile(OUT + 'light-m.webp'); // phones
await lightImg().resize(1024).webp({ quality: 74, effort: 6 }).toFile(OUT + 'light-s.webp');
}

if (want('colour') && isMainThread) {
const [W, H] = sizeOf(2048);
const rgb = (await mosaic(8, 'bmng', (z, x, y) => `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_NextGeneration/default/2004-10/GoogleMapsCompatible_Level8/${z}/${y}/${x}.jpeg`, (d, k) => [d[k], d[k + 1], d[k + 2]], 3))(W, H);
// keep the hue of every spot, take most of its brightness from the neighbourhood: valleys keep their greens and glaciers
// their white, without the shadows of the day the pictures were taken
const lum = Buffer.alloc(W * H); for (let k = 0; k < W * H; k++) lum[k] = Math.round(0.3 * rgb[3 * k] + 0.59 * rgb[3 * k + 1] + 0.11 * rgb[3 * k + 2]);
const soft = await sharp(lum, { raw: { width: W, height: H, channels: 1 } }).blur(2.4).extractChannel(0).raw().toBuffer(), c8 = Buffer.alloc(W * H * 3);
for (let k = 0; k < W * H; k++) { const f = (soft[k] + (lum[k] - soft[k]) * 0.45) / Math.max(12, lum[k]); for (let q = 0; q < 3; q++) c8[3 * k + q] = Math.max(0, Math.min(255, Math.round(rgb[3 * k + q] * f))); }
const img = () => sharp(c8, { raw: { width: W, height: H, channels: 3 } });
await img().webp({ quality: 80, effort: 6, smartSubsample: true }).toFile(OUT + 'colour.webp');
await img().resize(768).webp({ quality: 72, effort: 6 }).toFile(OUT + 'colour-s.webp');
}
for (const f of ['colour', 'colour-s', 'light', 'light-m', 'light-s']) console.log(f, Math.round(fs.statSync(`${OUT}${f}.webp`).size / 1024) + ' KB');
