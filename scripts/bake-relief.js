// One-off: build the two pictures the 3D map is painted with, from open data.
//   public/terrain/colour.webp  the colour of the land: the ESA WorldCover picture of 2021, made from a year of Sentinel-2 passes (CC BY 4.0), with the
//                               shadows of the photographs softened, so that ours can fall from one side
//   public/terrain/light.webp   how light falls on the relief: sun with soft shadows, and open sky (AWS Terrain Tiles)
// Both also in a small size for the first paint and a middle size for phones. Run: node scripts/bake-relief.js [colour|light]  (needs ~190 MB of tiles, kept in .cache;
// the two parts don't depend on each other, so they can run side by side)
import fs from 'node:fs';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import sharp from 'sharp';
import { fromUrl } from 'geotiff';
import { BOX, kmPerDegLon, KM_PER_DEG_LAT } from '../src/grid.js';

const CACHE = '.cache/relief/', OUT = 'public/terrain/';
fs.mkdirSync(CACHE, { recursive: true });
const DEM = (z, x, y) => `https://elevation-tiles-prod.s3.amazonaws.com/terrarium/${z}/${x}/${y}.png`, metres = (d, k) => [Math.max(0, d[k] * 256 + d[k + 1] + d[k + 2] / 256 - 32768)];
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
const h = !isMainThread ? workerData.h : (await mosaic(10, 'dem', DEM, metres, 1))(W, H);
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
// 750 px per degree, one file per square degree; the red, green and blue bands as reflectance × 10,000 (0 = no data)
const P = 750, LON = [79, 88], LAT = [26, 30], TW = (LON[1] - LON[0] + 1) * P, TH = (LAT[1] - LAT[0] + 1) * P, src = new Float32Array(TW * TH * 3), list = [];
for (let n = LAT[0]; n <= LAT[1]; n++) for (let e = LON[0]; e <= LON[1]; e++) list.push([n, e]);
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let t; (t = list.shift());) {
    const [n, e] = t, f = `${CACHE}s2-2021-N${n}E0${e}.raw`;
    if (!fs.existsSync(f)) {
      const tif = await fromUrl(`https://esa-worldcover-s2.s3.eu-central-1.amazonaws.com/rgbnir/2021/N${n}/ESA_WorldCover_10m_2021_v200_N${n}E0${e}_S2RGBNIR.tif`), px = await (await tif.getImage(4)).readRasters({ samples: [0, 1, 2], interleave: true });
      fs.writeFileSync(f, Buffer.from(px.buffer));
    }
    const d = fs.readFileSync(f), a = new Uint16Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.length));
    for (let y = 0; y < P; y++) src.set(a.subarray(y * P * 3, (y + 1) * P * 3), (((LAT[1] - n) * P + y) * TW + (e - LON[0]) * P) * 3);
  }
}));
const [W, H] = sizeOf(3072), z = (await mosaic(10, 'dem', DEM, metres, 1))(W, H), rgb = new Float32Array(W * H * 3), snow = Buffer.alloc(W * H);
const sx = (BOX.e - BOX.w) / W, sy = (BOX.n - BOX.s) / H, top = LAT[1] + 1;
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { // average of the pixels under each cell; cells without data are filled below
  const x0 = Math.floor((BOX.w + i * sx - LON[0]) * P), x1 = Math.ceil((BOX.w + (i + 1) * sx - LON[0]) * P), y0 = Math.max(0, Math.floor((top - BOX.n + j * sy) * P)), y1 = Math.min(TH, Math.ceil((top - BOX.n + (j + 1) * sy) * P)), k = j * W + i; let n = 0, all = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const q = 3 * (y * TW + x); all++; if (!src[q] && !src[q + 1]) continue; n++; for (let c = 0; c < 3; c++) rgb[3 * k + c] += src[q + c]; }
  if (n) for (let c = 0; c < 3; c++) rgb[3 * k + c] /= n;
  // the brightest snow was taken for cloud and left out: high up, a gap is snow
  snow[k] = z[k] > 4200 ? Math.round(255 * (1 - n / all)) : 0;
}
const gap = await sharp(snow, { raw: { width: W, height: H, channels: 1 } }).blur(0.8).extractChannel(0).raw().toBuffer();
const HAZE = [[150, 150, 300], [210, 230, 260]], SNOW = [235, 240, 246], tone = (v) => 255 * Math.min(1, Math.max(0, v / 4300)) ** (1 / 1.62), c8 = Buffer.alloc(W * H * 3), lum = Buffer.alloc(W * H);
for (let k = 0; k < W * H; k++) {
  const air = Math.min(1, Math.max(0, (4200 - z[k]) / 1500)), low = Math.max(0, 1 - z[k] / 1500), v = [0, 1, 2].map((c) => rgb[3 * k + c] - HAZE[0][c] * air - HAZE[1][c] * low), g = 0.3 * v[0] + 0.59 * v[1] + 0.11 * v[2], w = gap[k] / 255; // haze: a little over the hills, more over the plains
  for (let c = 0; c < 3; c++) c8[3 * k + c] = Math.round(tone(g + (v[c] - g) * 1.5) * (1 - w) + SNOW[c] * w);
  lum[k] = Math.round(0.3 * c8[3 * k] + 0.59 * c8[3 * k + 1] + 0.11 * c8[3 * k + 2]);
}
// keep the hue of every spot, take most of its brightness from the neighbourhood: valleys keep their greens and glaciers
// their white, without the shadows of the hour the pictures were taken
const soft = await sharp(lum, { raw: { width: W, height: H, channels: 1 } }).blur(3.6).extractChannel(0).raw().toBuffer();
for (let k = 0; k < W * H; k++) { const f = (soft[k] + (lum[k] - soft[k]) * 0.5) / Math.max(12, lum[k]); for (let c = 0; c < 3; c++) c8[3 * k + c] = Math.max(0, Math.min(255, Math.round(c8[3 * k + c] * f))); }
const img = () => sharp(c8, { raw: { width: W, height: H, channels: 3 } });
await img().webp({ quality: 70, effort: 6, smartSubsample: true }).toFile(OUT + 'colour.webp');
await img().resize(2048).webp({ quality: 70, effort: 6, smartSubsample: true }).toFile(OUT + 'colour-m.webp'); // phones
await img().resize(768).webp({ quality: 72, effort: 6 }).toFile(OUT + 'colour-s.webp');
}
for (const f of ['colour', 'colour-m', 'colour-s', 'light', 'light-m', 'light-s']) console.log(f, Math.round(fs.statSync(`${OUT}${f}.webp`).size / 1024) + ' KB');
