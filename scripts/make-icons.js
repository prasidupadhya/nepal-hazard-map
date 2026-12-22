// App icons (home screen, browser tab, install) from the site's mountain mark. Run: node scripts/make-icons.js
import sharp from 'sharp';
import fs from 'node:fs';

const NIGHT = '#0B1316', OUT = 'public/icons/';
fs.mkdirSync(OUT, { recursive: true });
// pad = share of the canvas left empty around the mark (maskable icons need ~20% safe area)
const svg = (pad, bg, round) => {
  const s = 32 / (1 - 2 * pad), o = -pad * s; // the mark spans y 5–29, so the view is shifted 1 down to centre it
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${o} ${o + 1} ${s} ${s}">
    ${bg ? `<rect x="${o}" y="${o + 1}" width="${s}" height="${s}" ${round ? 'rx="8"' : ''} fill="${bg}"/>` : ''}
    <path d="M2 23 11 9l4 5 6-9 9 18z" fill="#fff"/><path d="M2 28c3 0 3-1.8 6-1.8s3 1.8 6 1.8 3-1.8 6-1.8 3 1.8 6 1.8 3-1.8 4-1.8" fill="none" stroke="#8fdcf7" stroke-width="2.4" stroke-linecap="round"/></svg>`);
};
const make = (file, size, pad, bg) => sharp(svg(pad, bg), { density: 72 * (size / 32) }).resize(size, size).png({ compressionLevel: 9 }).toFile(OUT + file);
await make('icon-192.png', 192, 0.14, NIGHT);
await make('icon-512.png', 512, 0.14, NIGHT);
await make('maskable-512.png', 512, 0.24, NIGHT);
await make('apple-touch-icon.png', 180, 0.14, NIGHT);
fs.writeFileSync(OUT + 'icon.svg', svg(0.16, NIGHT, true));
console.log(fs.readdirSync(OUT));
