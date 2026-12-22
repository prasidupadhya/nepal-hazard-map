// three.js terrain map. Renders on demand (only while something moves) to save battery.
import * as THREE from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { BOX, ROUTE, VIEW, cellLL, kmPerDegLon, KM_PER_DEG_LAT } from './grid.js';
import { fetchPNG } from './png.js';
import { MMI_COLORS } from './colors.js';
import { ribbonGeometry, ribbonPoint } from './ribbon.js';

const C = { lon: (BOX.w + BOX.e) / 2, lat: (BOX.s + BOX.n) / 2 };
const KX = kmPerDegLon(C.lat), EXAG = 2.5;
export const toXZ = (lon, lat) => [(lon - C.lon) * KX, (C.lat - lat) * KM_PER_DEG_LAT];
export const toLL = (x, z) => [C.lon + x / KX, C.lat - z / KM_PER_DEG_LAT];

// the point and shaking shaders write colours straight to the screen: keep them exactly as in the map key
const screenColor = (hex) => new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace);
const NIGHT = '#0b1316'; // the page colour: the land fades into it at the edges and far away
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const NET = 0.85; let netMinKm2 = 0; // scenario screens show only main rivers, for orientation
export const setNetworkMin = (km2) => { netMinKm2 = km2; for (const o of netObjs) o.material.opacity = km2 ? 0.4 : NET; dirty = true; }; // faded behind scenarios
let labelCanvas, lctx, labels = []; const labelW = new Map(), lineMats = [], netObjs = [];
let hidden = false, labelKey = '';
let inset = 0, insetB = 0, stripH = 0, canvasH = 1, cssH = 1, lastView = [1, 0], firstFrame = false, renderer, scene, camera, controls, terrain, heights, host, dirty = true, anim = null, onPick = null, onFrame = null, onView = null, followsRivers = null;
const layers = {};
// shared by terrain, points: rise = intro animation (0 → 1), fog follows camera distance
const common = { rise: { value: REDUCED ? 1 : 0 }, fogNear: { value: 900 }, fogFar: { value: 2600 }, fogColor: { value: screenColor(NIGHT) } };
const motion = {
  uTime: { value: 0 }, uPrint: { value: 0 }, uBlend: { value: 0 },
  uCamDist: { value: 1 }, uHeight: { value: 1 }, uFloodH: { value: -1 }, uRevealKm: { value: 0 },
};
const uni = {
  ...common,
  colour: { value: null }, light: { value: null }, nepal: { value: null }, uPrint: { value: 0 }, overlayOn: { value: 0 }, mag: { value: 7.8 },
  pal: { value: MMI_COLORS.map(screenColor) },
  rupA: { value: new THREE.Vector2() }, rupB: { value: new THREE.Vector2() }, radius: { value: 0 },
  // up to two close-up blocks (x0, z0, x1, z1) and how far each has replaced the overview (0..1, dithered dissolve)
  rectA: { value: new THREE.Vector4() }, fA: { value: 0 }, rectB: { value: new THREE.Vector4() }, fB: { value: 0 },
};

export function heightAt(lon, lat) {
  if (!heights) return 0;
  const fx = Math.min(VIEW.nx - 1.001, Math.max(0, (lon - BOX.w) / VIEW.step - 0.5)), fy = Math.min(VIEW.ny - 1.001, Math.max(0, (BOX.n - lat) / VIEW.step - 0.5));
  const i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j, k = j * VIEW.nx + i;
  return ((heights[k] * (1 - a) + heights[k + 1] * a) * (1 - b) + (heights[k + VIEW.nx] * (1 - a) + heights[k + VIEW.nx + 1] * a) * b) / 1000 * EXAG;
}



// Terrain: the colour of the land from space × baked light with soft shadows (scripts/bake-relief.js) + earthquake overlay.
// While the shaking wave travels, a small ripple lifts the relief at the wavefront.
// The look of the land, shared by the overview and the close-up tiles: warm sun, cool shade, Nepal in full light and
// the neighbours dimmed, everything melting into the page at the edge of the map. On paper: pale, so the ink stays legible.
const EDGE = [toXZ(BOX.w, BOX.n), toXZ(BOX.e, BOX.s)].flat().map((v) => v.toFixed(1));
const GRADE = `uniform sampler2D colour, nepal; uniform float uPrint;
vec3 land(vec2 uv, float l){
  vec3 c = texture2D(colour, uv).rgb;
  c = pow(c * 1.55, vec3(.92)) * l * mix(vec3(.62,.84,1.2), vec3(1.06,1.,.92), smoothstep(.16, .85, l));
  c = c * (1. + c * .16) / (1. + c * .62); // soft shoulder: snow keeps its shape in the sun
  float grey = dot(c, vec3(.3,.59,.11)), inside = texture2D(nepal, uv).r;
  c = pow(c, vec3(1. / 2.2)); grey = pow(grey, 1. / 2.2);
  if (uPrint > .5) return mix(vec3(.93,.94,.94) - .18 * (1. - l), mix(vec3(1.), c, .62) + .06, inside);
  return mix(mix(vec3(grey), c, .3) * vec3(.42,.5,.54), c, inside);
}
float edge(vec2 p){ vec2 d = min(p - vec2(${EDGE[0]}, ${EDGE[1]}), vec2(${EDGE[2]}, ${EDGE[3]}) - p); return smoothstep(0., 85., d.x) * smoothstep(0., 62., d.y); }
float keep(vec2 uv, vec2 p){ return max(edge(p), texture2D(nepal, uv).r); } // Nepal itself never fades, even where it touches the edge of the map`;
const landEdge = ([x, , z]) => { const f = (d, w) => THREE.MathUtils.smoothstep(d, 0, w), [x0, z0, x1, z1] = EDGE.map(Number); return f(Math.min(x - x0, x1 - x), 85) * f(Math.min(z - z0, z1 - z), 62); }; // the same fade for lines
const FOG = `uniform vec3 fogColor; uniform float fogNear; uniform float fogFar; varying float vDepth;`;
const seismic = `
uniform float overlayOn, mag, radius; uniform vec2 rupA, rupB;
varying vec2 vUv, vXZ;
vec2 radialOffset(vec2 point){
  vec2 segment = rupB - rupA;
  float fraction = clamp(dot(point - rupA, segment) / max(dot(segment, segment), 1e-6), 0., 1.);
  return point - rupA - fraction * segment;
}
// Atkinson & Wald (2007), California coefficients — exact analytical match to src/scenario.js
float mmiAt(float m, float d){
  float r = sqrt(d * d + 196.), lr = log(r) * .4342944819, b = max(0., lr - 1.6989700043), dm = m - 6.;
  return clamp(12.27 + 2.27 * dm + .1304 * dm * dm - 1.3 * lr - .000707 * r + 1.95 * b - .577 * m * lr, 1., 10.);
}
float envelope(){ return smoothstep(0., 5., radius) * (1. - smoothstep(720.,790.,radius)); }
vec2 packet(float distanceKm, float intensity){
  float offset = distanceKm - radius, precursor = distanceKm - radius * 1.72;
  float strength = smoothstep(3.8, 8.5, intensity) * envelope();
  vec2 wave = vec2(0.);
  if (offset > -80. && offset < 15.) {
    float width = offset < 0. ? 26. : 5.;
    float damping = exp(-offset * offset / (width * width)) * strength * 2.45;
    float crest = cos(.42 * offset);
    wave = damping * vec2(crest, -.42 * sin(.42 * offset) - 2. * offset * crest / (width * width));
  }
  if (abs(precursor) < 16.) {
    float damping = exp(-precursor * precursor / 32.) * strength * .38;
    wave += damping * vec2(sin(.86 * precursor), .86 * cos(.86 * precursor) - precursor / 16. * sin(.86 * precursor));
  }
  return wave;
}`;
const vert = `${seismic}
uniform float rise; varying float vDepth;
void main(){
  vUv = uv; vXZ = position.xz;
  vec3 p = position; p.y *= rise;
  if (overlayOn > .5 && radius > 0. && radius < 790.) {
    float distanceKm = length(radialOffset(p.xz));
    if (abs(distanceKm - radius) < 80. || abs(distanceKm - 1.72 * radius) < 16.) {
      p.y += packet(distanceKm, mmiAt(mag, distanceKm)).x;
    }
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.); vDepth = -mv.z; gl_Position = projectionMatrix * mv;
}`;
const frag = `${seismic}
uniform sampler2D light; uniform vec4 rectA; uniform float fA; uniform vec4 rectB; uniform float fB;
${FOG}
${GRADE}
uniform vec3 pal[11];
vec3 mmiColor(float m){ int i = int(clamp(floor(m), 1., 9.)); return mix(pal[i], pal[i + 1], clamp(m - float(i), 0., 1.)); }
void main(){
  float hid = 0., ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))); // same noise as the close-up shader
  if (vXZ.x > rectA.x && vXZ.x < rectA.z && vXZ.y > rectA.y && vXZ.y < rectA.w) hid = max(hid, fA);
  if (vXZ.x > rectB.x && vXZ.x < rectB.z && vXZ.y > rectB.y && vXZ.y < rectB.w) hid = max(hid, fB);
  if (ign < hid) discard;
  float l = texture2D(light, vUv).r * 1.25;
  vec3 base = land(vUv, l);
  vec3 ink = vec3(.106,.165,.196);
  if (overlayOn > 0.) {
    vec2 radial = radialOffset(vXZ);
    float distanceKm = length(radial);
    float offset = distanceKm - radius;
    float shown = mix(1. - smoothstep(-8., .0, offset), 1., smoothstep(720., 790., radius));
    float pressure = distanceKm - radius * 1.72;
    float pixel = max(.45, fwidth(distanceKm));
    bool travelling = radius > 0. && radius < 790. && (abs(offset) < 80. || abs(pressure) < 16.);
    float m = shown > 0. || travelling ? mmiAt(mag, distanceKm) : 0.;
    if (m > 3.5 && shown > 0.) base = mix(base, mmiColor(m) * (uPrint > .5 ? .55 + .5 * l : .06 + 1.04 * l), shown * overlayOn * smoothstep(3.6, 6.8, m) * .74);
    if (travelling) {
      float fade = envelope();
      float slope = packet(distanceKm, m).y;
      float sun = -slope * dot(radial / max(distanceKm, .001), normalize(vec2(-.5,-.6)));
      base = mix(base, vec3(1.,.96,.81), .43 * max(sun, 0.)) * (1. + .37 * min(sun, 0.));
      float edge = max(.85, pixel * 1.15);
      base = mix(base, ink, fade * .56 * (1. - smoothstep(0., edge * 1.8, abs(pressure - edge))));
      base = mix(base, vec3(.82,.96,1.), fade * .94 * (1. - smoothstep(0., edge, abs(pressure))));
      base = mix(base, ink, fade * .7 * (1. - smoothstep(.1, edge * 2.4, abs(offset - edge))));
      base = mix(base, vec3(1.,.55,.09), fade * .61 * (1. - smoothstep(0., 6. + edge, abs(offset + 2.))));
      base = mix(base, vec3(1.,.974,.79), fade * .96 * (1. - smoothstep(.1, edge * 1.8, abs(offset + .35))));
    }
  }
  gl_FragColor = vec4(mix(fogColor, base, keep(vUv, vXZ) * (1. - smoothstep(fogNear, fogFar, vDepth))), 1.);
}`;
export async function init(el, { onPick: pick, onFrame: frame, followsRivers: follows } = {}) {
  host = el; onPick = pick; onFrame = frame; followsRivers = follows;
  // some old phones and locked-down browsers have no WebGL: say so instead of failing noisily
  const probe = document.createElement('canvas');
  if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) throw new Error('no-webgl');
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  renderer.setPixelRatio(pr); ptUni.pr.value = pr;
  renderer.debug.checkShaderErrors = !!import.meta.env.DEV; // reading the logs stops the page while the GPU works
  renderer.setClearColor(NIGHT);
  el.appendChild(renderer.domElement);
  labelCanvas = document.createElement('canvas'); labelCanvas.className = 'labels'; labelCanvas.setAttribute('aria-hidden', 'true');
  el.appendChild(labelCanvas); lctx = labelCanvas.getContext('2d');
  document.fonts?.ready.then(() => { labelW.clear(); labelKey = ''; dirty = true; });
  // A phone may take the graphics away for a moment (another heavy app, a long sleep). The library builds everything again when
  // they come back; until then, hide the canvas, which would be plain white.
  const gl = renderer.domElement, night = renderer.getClearColor(new THREE.Color()).clone(), alpha = renderer.getClearAlpha();
  gl.addEventListener('webglcontextlost', () => { gl.style.visibility = 'hidden'; });
  gl.addEventListener('webglcontextrestored', () => { renderer.setClearColor(night, alpha); gl.style.visibility = ''; dirty = true; });
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(40, 1, 1, 5000);
  camera.position.set(0, 1500, 260); // starts high above; the intro settles it
  controls = new MapControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.08; // softer: wheel and trackpad steps blend into one glide
  controls.zoomSpeed = 0.7; controls.zoomToCursor = true;
  controls.maxPolarAngle = 1.3; controls.minDistance = 25; controls.maxDistance = 1400;
  controls.addEventListener('start', () => { chase = null; chaseHeld = true; }); // a hand on the map always wins over a camera move
  controls.addEventListener('change', () => { dirty = true; scheduleDetail(); });
  new ResizeObserver(resize).observe(el); resize();

  const load = async (name, srgb) => { const x = await new THREE.TextureLoader().loadAsync(`terrain/${name}.webp`); if (srgb) x.colorSpace = THREE.SRGBColorSpace; x.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); return x; };
  const [h, colour, light, ring] = await Promise.all([fetchPNG('terrain/height.png'), load('colour-s', true), load('light-s'), fetch('terrain/border.json').then((r) => r.json())]);
  heights = new Float32Array(VIEW.nx * VIEW.ny);
  for (let k = 0; k < heights.length; k++) heights[k] = (h.data[h.ch * k] / 2.68) ** 2; // see bake-terrain.js step 3
  uni.colour.value = colour; uni.light.value = light;

  const { nx, ny } = VIEW, pos = new Float32Array(nx * ny * 3), uv = new Float32Array(nx * ny * 2);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, [x, z] = toXZ(BOX.w + (i + 0.5) * VIEW.step, BOX.n - (j + 0.5) * VIEW.step);
    pos.set([x, (heights[k] / 1000) * EXAG, z], 3 * k); uv.set([(i + 0.5) / nx, 1 - (j + 0.5) / ny], 2 * k);
  }
  const idx = new Uint32Array((nx - 1) * (ny - 1) * 6);
  let q = 0; for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1; idx.set([a, c, b, b, c, d], q); q += 6; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  terrain = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: uni, vertexShader: vert, fragmentShader: frag }));
  scene.add(terrain);
  buildBorder(ring);
  pickHandlers(renderer.domElement);
  loop(performance.now());
  intro();
  // swap in the sharp pictures once the page is idle (not on Data Saver)
  if (!navigator.connection?.saveData) (window.requestIdleCallback || setTimeout)(() => Promise.all([['colour', true], ['light']].map(([n, srgb]) => load(Math.min(screen.width, screen.height) < 600 ? n + '-m' : n, srgb))).then(([c, l]) => {
    const old = [uni.colour.value, uni.light.value]; uni.colour.value = c; uni.light.value = l; old.forEach((x) => x.dispose()); dirty = true;
  }).catch(() => {}), { timeout: 4000 });
}

// The outline of Nepal: a mask for the shaders (inside is lit) and a thin bright line that stays crisp at any zoom.
let border = null, inNepal = () => true;
function buildBorder(ring) {
  const c = document.createElement('canvas'); c.width = 2048; c.height = Math.round((2048 * (BOX.n - BOX.s)) / (BOX.e - BOX.w));
  const g2 = c.getContext('2d', { willReadFrequently: true }); g2.fillStyle = '#000'; g2.fillRect(0, 0, c.width, c.height); g2.fillStyle = '#fff'; g2.beginPath();
  ring.forEach(([lo, la], k) => g2[k ? 'lineTo' : 'moveTo'](((lo - BOX.w) / (BOX.e - BOX.w)) * c.width, ((BOX.n - la) / (BOX.n - BOX.s)) * c.height)); g2.fill();
  const px = g2.getImageData(0, 0, c.width, c.height).data;
  inNepal = (lon, lat) => { const i = Math.round(((lon - BOX.w) / (BOX.e - BOX.w)) * c.width), j = Math.round(((BOX.n - lat) / (BOX.n - BOX.s)) * c.height); return px[4 * (Math.max(0, Math.min(c.height - 1, j)) * c.width + Math.max(0, Math.min(c.width - 1, i)))] > 127; };
  uni.nepal.value = new THREE.CanvasTexture(c);
  // follow the ground between the corners too, or long straight stretches would sink into ridges
  const seg = [], up = (lo, la) => { const [x, z] = toXZ(lo, la); return [x, heightAt(lo, la) + 0.7, z]; };
  for (let k = 1; k < ring.length; k++) { const [a, b] = [ring[k - 1], ring[k]], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.02)); for (let q = 0; q < n; q++) for (const f of [q / n, (q + 1) / n]) seg.push(...up(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f)); }
  const g = new LineSegmentsGeometry(); g.setPositions(seg);
  const m = new LineMaterial({ color: 0xffffff, linewidth: 1.3, transparent: true, opacity: 0.62 }); m.resolution.set(host.clientWidth || 1, host.clientHeight || 1); lineMats.push(m);
  border = new LineSegments2(g, m); border.renderOrder = 2; border.visible = false; scene.add(border);
}

// ---- sharp close-up terrain ----
// Zoomed in, a 4×4 block of Terrarium elevation tiles (AWS Open Data, 38–270 m per pixel) replaces the overview
// surface around the view. Each tile is a fine mesh lit live with the overview's light and colours, so it stays sharp
// at any zoom. Off on the earthquake screen (its overlay lives on the overview surface) and with Data Saver.
const DN = 65, detail = { layers: [], key: '', want: '', cache: new Map(), enabled: true, timer: 0, idx: null };
const mercX = (lon, z) => ((lon + 180) / 360) * 2 ** z;
const mercY = (lat, z) => { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z; };
const lonOf = (x, z) => (x / 2 ** z) * 360 - 180, latOf = (y, z) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;
const detailVert = `uniform float rise; attribute vec2 buv; varying vec3 vN; varying vec2 vBuv, vXZ; varying float vDepth;
void main(){ vN = normal; vBuv = buv; vXZ = position.xz; vec3 p = position; p.y *= rise; vec4 mv = modelViewMatrix * vec4(p,1.); vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`;
const detailFrag = `uniform sampler2D light; uniform float uF; ${FOG}
${GRADE}
varying vec3 vN; varying vec2 vBuv, vXZ;
void main(){
  if (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) >= uF) discard; // dissolve in/out
  // the same sun as in scripts/bake-relief.js, on finer ground; the long soft shadows come from the baked picture
  vec3 n = normalize(vN); float baked = texture2D(light, vBuv).r * 1.25;
  float live = .36 * (.6 + .4 * n.y) + .94 * max(0., dot(n, vec3(-.711,.545,-.444)));
  float l = live * mix(1., clamp(baked / .8, .3, 1.1), .55);
  gl_FragColor = vec4(mix(fogColor, land(vBuv, l), keep(vBuv, vXZ) * (1. - smoothstep(fogNear, fogFar, vDepth))), 1.);
}`;
// tiles are fetched and built in a Web Worker (src/detail-worker.js), so zooming never blocks the main thread
let worker = null, wid = 0; const pending = new Map();
function detailTile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (detail.cache.has(key)) return detail.cache.get(key);
  if (!worker) {
    worker = new Worker(new URL('./detail-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { const p = pending.get(data.id); pending.delete(data.id); if (!p) return; data.error ? p.reject(new Error(data.error)) : p.resolve(data); };
  }
  const p = new Promise((resolve, reject) => { const id = ++wid; pending.set(id, { resolve, reject }); worker.postMessage({ id, z, x, y, n: DN, C, KX, KY: KM_PER_DEG_LAT, EXAG, BOX }); })
    .then(({ pos, buv, nor }) => {
      if (!detail.idx) { const n = DN, ix = []; for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i; ix.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); } detail.idx = new THREE.BufferAttribute(new Uint32Array(ix), 1); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setAttribute('buv', new THREE.BufferAttribute(buv, 2)); g.setIndex(detail.idx);
      g.computeBoundingSphere(); return g;
    });
  detail.cache.set(key, p); p.catch(() => detail.cache.delete(key));
  if (detail.cache.size > 64) { const [k0, p0] = detail.cache.entries().next().value; detail.cache.delete(k0); p0.then((g) => g.dispose()).catch(() => {}); }
  return p;
}
// Each tile is built on its own, so heights and light differ a little along a shared edge: average both, and no seam shows.
function stitch(a, b, below) {
  for (const name of ['position', 'normal']) {
    const A = a.attributes[name], B = b.attributes[name];
    for (let k = 0; k < DN; k++) for (let c = 0; c < 3; c++) {
      const i = 3 * (below ? (DN - 1) * DN + k : k * DN + DN - 1) + c, j = 3 * (below ? k : k * DN) + c;
      A.array[i] = B.array[j] = (A.array[i] + B.array[j]) / 2;
    }
    A.needsUpdate = B.needsUpdate = true;
  }
}
// Close-up blocks on screen: each dissolves toward its target (1 = shown, 0 = gone) over FADE_MS.
const FADE_MS = 350;
function stepDetail(dt) {
  let moving = false;
  if (detail.layers.at(-1).uF.value === 1) for (const L of detail.layers.slice(0, -1)) L.target = 0;
  for (const L of detail.layers) {
    const f = L.uF.value, next = L.target > f ? Math.min(1, f + dt / FADE_MS) : Math.max(0, f - dt / FADE_MS);
    if (next !== f) { L.uF.value = REDUCED ? L.target : next; moving = true; }
  }
  for (const L of detail.layers.filter((l) => l.target === 0 && l.uF.value === 0)) { scene.remove(L.group); detail.layers.splice(detail.layers.indexOf(L), 1); }
  while (detail.layers.length > 2) { const L = detail.layers.shift(); scene.remove(L.group); } // rapid changes: drop the oldest
  const [A, B] = detail.layers;
  uni.fA.value = A ? A.uF.value : 0; if (A) uni.rectA.value.copy(A.rect);
  uni.fB.value = B ? B.uF.value : 0; if (B) uni.rectB.value.copy(B.rect);
  return moving;
}
export function setDetailEnabled(on) { detail.enabled = on; scheduleDetail(); }
function scheduleDetail() { clearTimeout(detail.timer); detail.timer = setTimeout(updateDetail, 300); }
async function updateDetail() {
  if (!camera || hidden) return;
  // Tile level from the screen scale: the finest level whose pixels match the screen (zRes), but coarse enough that
  // a 4×4 block covers the visible width (zCov). On when the overview texture (~0.4 km per texel) would be magnified.
  const dist = camera.position.distanceTo(controls.target), kmPerPx = (2 * dist * Math.tan((camera.fov * Math.PI) / 360)) / cssH;
  const widthKm = kmPerPx * Math.max(1, host.clientWidth - inset), TILE0 = 35400; // km across a zoom-0 tile at Nepal's latitude
  const zRes = Math.round(Math.log2(TILE0 / 256 / kmPerPx)), zCov = Math.floor(Math.log2((4 * TILE0) / (1.25 * widthKm)));
  const z = Math.min(12, zRes, zCov);
  const off = () => { for (const L of detail.layers) L.target = 0; detail.key = detail.want = ''; dirty = true; };
  if (!detail.enabled || kmPerPx > 0.45 || z < 9 || navigator.connection?.saveData || uni.overlayOn.value > 0.5) return off();
  const [lon, lat] = toLL(controls.target.x, controls.target.z);
  if (lon < BOX.w || lon > BOX.e || lat < BOX.s || lat > BOX.n) return off();
  const fx = mercX(lon, z), fy = mercY(lat, z), x0 = Math.round(fx) - 2, y0 = Math.round(fy) - 2, tiles = [];
  for (let y = y0; y < y0 + 4; y++) for (let x = x0; x < x0 + 4; x++) {
    if (lonOf(x + 1, z) < BOX.w || lonOf(x, z) > BOX.e || latOf(y, z) < BOX.s || latOf(y + 1, z) > BOX.n) continue;
    tiles.push([z, x, y]);
  }
  const key = tiles.map((t) => t.join('/')).join(',');
  if (key === detail.key || key === detail.want) return;
  detail.want = key;
  let geos; try { geos = await Promise.all(tiles.map((t) => detailTile(...t))); } catch { return; }
  if (detail.want !== key) return; // the view moved on meanwhile
  tiles.forEach(([, x, y], i) => tiles.forEach(([, x2, y2], j) => { if (x2 === x + 1 && y2 === y) stitch(geos[i], geos[j], 0); if (x2 === x && y2 === y + 1) stitch(geos[i], geos[j], 1); }));
  const uF = { value: 0 }, mat = new THREE.ShaderMaterial({ uniforms: { ...common, colour: uni.colour, light: uni.light, nepal: uni.nepal, uPrint: uni.uPrint, uF }, vertexShader: detailVert, fragmentShader: detailFrag, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -40 });
  const group = new THREE.Group(); geos.forEach((g) => group.add(new THREE.Mesh(g, mat))); scene.add(group);
  const [ax, az] = toXZ(Math.max(BOX.w, lonOf(x0, z)), Math.min(BOX.n, latOf(y0, z))), [bx, bz] = toXZ(Math.min(BOX.e, lonOf(x0 + 4, z)), Math.max(BOX.s, latOf(y0 + 4, z)));
  for (const L of detail.layers) L.mat.polygonOffsetUnits = 0; // the new block lies on top; the old one stays until it is covered (stepDetail)
  detail.layers.push({ group, uF, mat, target: 1, rect: new THREE.Vector4(ax, az, bx, bz) });
  detail.key = key; dirty = true;
}

// The one orchestrated moment: the relief rises out of the dark while the camera settles.
function intro() {
  if (REDUCED) { overview(1); return; }
  const t0 = performance.now(), ms = 2200;
  const step = () => { const p = Math.min(1, (performance.now() - t0) / ms); common.rise.value = 1 - (1 - p) ** 3; dirty = true; if (p < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step); overview(ms);
}

// The drawing buffer is rebuilt at most once per frame, and only when its size changed: it is slow on a weak GPU.
let sized = false;
function fitBuffer() {
  sized = true;
  const w = host.clientWidth, h = host.clientHeight, c = renderer.domElement;
  if (c.width !== Math.floor(w * pr) || c.height !== Math.floor(h * pr) || renderer.getPixelRatio() !== pr) renderer.setDrawingBufferSize(w, h, pr);
}

function resize() {
  if (!renderer) return;
  const w = host.clientWidth, h = host.clientHeight;
  hidden = !w || !h;
  if (hidden) return; // map hidden (data/about pages): keep the framebuffer, render nothing until shown
  labelKey = ''; sized = false;
  labelCanvas.width = Math.round(w * devicePixelRatio); labelCanvas.height = Math.round(h * devicePixelRatio);
  for (const m of lineMats) m.resolution.set(w, h);
  // On desktop the panel floats over the left of the map: shift the projection centre so that
  // flights and the overview centre in the part of the map people can see.
  const p = document.getElementById('panel')?.getBoundingClientRect(), hr = host.getBoundingClientRect();
  inset = p && p.width && p.right < hr.right - 200 ? Math.round(p.right - hr.left) : 0;
  // phones: the picture keeps one size and the panel covers more or less of it, down to where the page content starts
  const lid = parseFloat(getComputedStyle(host.closest('main')).paddingTop);
  insetB = stripH + (lid ? Math.max(0, Math.round(h - 22 - lid)) : 0); canvasH = h; cssH = h + insetB;
  // the free part of the map changed with the page: glide to it (a new window size applies at once)
  const same = live && live.w === w && live.h === h && !REDUCED;
  if (same && glide?.to[0] === inset && glide.to[1] === insetB) return;
  glide = same && (live.i !== inset || live.b !== insetB) ? { from: [live.i, live.b], to: [inset, insetB], t0: performance.now() } : null;
  if (glide) dirty = true; else setInsets(inset, insetB);
}
let live = null, glide = null; const GLIDE = 520;
const smooth = (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
function setInsets(i, b) {
  const w = host.clientWidth, h = host.clientHeight; live = { w, h, i, b };
  camera.aspect = (w + i) / (h + b);
  if (i || b) camera.setViewOffset(w + i, h + b, 0, b, w, h); else camera.clearViewOffset();
  camera.updateProjectionMatrix(); dirty = true;
}
// a shader value that changes over a moment instead of at once
const eases = new Map();
function ease(u, to, ms = 420, done = null) { if (REDUCED || !scene) { u.value = to; done?.(); dirty = true; return; } eases.set(u, { from: u.value, to, t0: performance.now(), ms, done }); dirty = true; }
// the section strip covers the bottom of the map: centre views in what is left above it
export const setBottomInset = (px) => { if (stripH !== px) { stripH = px; resize(); } };
export const relayout = resize;

// Adaptive resolution: while frames render back to back, drop the pixel ratio when
// they are slow (cheap phone GPUs are fill-rate bound) and raise it when there is headroom.
const MAX_PR = Math.min(devicePixelRatio, 2);
let pr = MAX_PR, lastT = 0, prevRendered = false; const ft = [];
// Each change resizes the drawing buffer (a hitch and a visible sharpness change), so: step down only after a
// sustained slow spell, and step back up only once the view has been still for a moment.
let stillSince = 0, crawls = 0;
const setPR = (v) => { if (v === pr) return; pr = v; ptUni.pr.value = pr; sized = false; dirty = true; };
function adapt(now, rendered) {
  const d = now - lastT, cont = rendered && prevRendered; lastT = now; prevRendered = rendered;
  if (!rendered) { if (!stillSince) stillSince = now; else if (pr < MAX_PR && now - stillSince > 1200 && ft.lowFor < 3) { setPR(Math.min(MAX_PR, pr + 0.25)); ft.lowFor = (ft.lowFor || 0) + 1; dirty = true; } return; }
  stillSince = 0;
  if (!cont) { ft.length = 0; return; } // only judge back-to-back frames
  ft.push(d);
  // a very slow GPU would need many seconds to draw 40 frames: judge it by the last 5 and go straight to the lowest sharpness
  // (the middle one of five, so a single long hitch does not count)
  const crawl = ft.length >= 5 && ft.slice(-5).sort((a, b) => a - b)[2] > 90;
  if (ft.length < 40 && !crawl) return;
  const m = ft.sort((a, b) => a - b)[ft.length >> 1]; ft.length = 0;
  if (m > 28) { setPR(crawl ? 1 : Math.max(1, pr - 0.25)); ft.lowFor = crawl && ++crawls > 1 ? 3 : 0; } // crawled twice: stay there
}

function loop(now) {
  requestAnimationFrame(loop);
  if (document.hidden || hidden) { loop.last = 0; return; }
  if (glide) { const p = Math.min(1, (now - glide.t0) / GLIDE), e = smooth(Math.max(0, p)), g = glide; if (p >= 1) glide = null; setInsets(g.from[0] + (g.to[0] - g.from[0]) * e, g.from[1] + (g.to[1] - g.from[1]) * e); }
  for (const [u, k] of eases) { const p = Math.min(1, Math.max(0, (now - k.t0) / k.ms)); u.value = k.from + (k.to - k.from) * p * p * (3 - 2 * p); if (p >= 1) { eases.delete(u); k.done?.(); } dirty = true; }
  if (anim) { const p = Math.min(1, (now - anim.t0) / anim.ms); anim.step(smooth(Math.max(0, p))); if (p >= 1) { anim = null; lastView = [1, 0]; scheduleDetail(); } dirty = true; }
  const delta = Math.min(100, now - (loop.last || now)) || 0;
  inPlayback = true;
  const playing = onFrame?.(now);
  inPlayback = false;
  if (playing && !REDUCED && !trace && !pathObj) dirty = true;
  const traceLive = !!(trace && now < traceActiveUntil);
  if (!REDUCED && (traceLive || (playing && pathObj && motion.uFloodH.value >= 0))) {
    motion.uTime.value += delta / 1000;
    waterDirty = true;
  }
  if (detail.layers.length && stepDetail(Math.min(50, delta))) dirty = true;
  if (chase && !anim) {
    const k = 1 - Math.exp(-delta / 650), off = camera.position.clone().sub(controls.target);
    controls.target.lerp(chase.at, k); off.lerp(new THREE.Vector3(...LOW).multiplyScalar(chase.dist), k); camera.position.copy(controls.target).add(off);
    if (now - lastTiles > 450) { lastTiles = now; updateDetail(); } // the timer in scheduleDetail waits for stillness, which never comes here
    dirty = true;
  }
  loop.last = now;
  const moved = controls.update();
  adapt(now, dirty || moved || waterDirty);
  if (dirty || moved || waterDirty) {
    if (!sized) fitBuffer();
    const dist = camera.position.distanceTo(controls.target);
    common.fogNear.value = dist * 1.1; common.fogFar.value = dist * 2.9;
    const risen = common.rise.value > 0.999; if (border) border.visible = risen;
    for (const o of netObjs) o.visible = risen && !!layers.network?.visible && dist < o.userData.maxDist && o.userData.minKm2 >= netMinKm2; // rivers appear once the relief has risen
    if (marker) marker.scale.setScalar(Math.max(0.35, dist / 260));
    sizeOverlays(dist, canvasH);
    renderMap(!anim && !moved && !REDUCED && (traceLive || (pathObj && motion.uFloodH.value >= 0)));
    dirty = waterDirty = false;
    drawLabels(dist);
    if (terrain && !firstFrame) { firstFrame = true; performance.mark('map-ready'); }
    // scale bar / north arrow: only when they change, and without reading layout (cssH is cached in resize)
    const kmPerPx = (2 * dist * Math.tan((camera.fov * Math.PI) / 360)) / cssH, az = controls.getAzimuthalAngle();
    const gone = isAway(dist);
    if (onView && (gone !== away || Math.abs(kmPerPx / lastView[0] - 1) > 0.01 || Math.abs(az - lastView[1]) > 0.005)) { lastView = [kmPerPx, az]; away = gone; onView({ kmPerPx, azimuth: az, away }); }
  }
}
export const flying = () => !!anim;
export const setOnView = (f) => { onView = f; dirty = true; };
// turn the view back to north-up, keeping distance and tilt
export function resetNorth() {
  const off = camera.position.clone().sub(controls.target), r = Math.hypot(off.x, off.z), a0 = Math.atan2(off.x, off.z);
  const da = Math.atan2(Math.sin(-a0), Math.cos(-a0));
  anim = { t0: performance.now(), ms: REDUCED ? 1 : 700, step: (e) => { const a = a0 + da * e; camera.position.set(controls.target.x + r * Math.sin(a), camera.position.y, controls.target.z + r * Math.cos(a)); } };
}

// Follow an area [west, south, east, north] that moves and grows (from the last water to the first) until told to stop or
// until someone takes hold of the map.
const LOW = [0, 0.62, 0.78]; // lower than the usual view, so the valleys show their depth
let chase = null, chaseHeld = false, lastTiles = 0;
export function follow(b, nearest = 110) {
  if (!b) { chase = null; return; }
  if (REDUCED || chaseHeld || !scene) return;
  chase ??= { at: new THREE.Vector3() }; chase.dist = Math.max(nearest, fitDist(b) * 1.3);
  const lon = (b[0] + b[2]) / 2, lat = (b[1] + b[3]) / 2, [x, z] = toXZ(lon, lat); chase.at.set(x, heightAt(lon, lat), z);
}
export const freeFollow = () => { chaseHeld = false; };
export const followHeld = () => chaseHeld;

// Smooth camera flight to a place; `dist` = viewing distance in km.
export function flyTo(lon, lat, dist = 120, ms = 1400, low = false) {
  if (!camera) return;
  chase = null;
  const [x, z] = toXZ(lon, lat), y = heightAt(lon, lat);
  const t0 = controls.target.clone(), t1 = new THREE.Vector3(x, y, z);
  const off0 = camera.position.clone().sub(t0), off1 = low ? new THREE.Vector3(...LOW).multiplyScalar(dist) : new THREE.Vector3(0, dist * 0.72, dist * 0.694);
  if (REDUCED) ms = 1;
  anim = { t0: performance.now(), ms, step: (e) => { controls.target.lerpVectors(t0, t1, e); camera.position.copy(controls.target).add(off0.clone().lerp(off1, e)); } };
}
// show an area [west, south, east, north] in the part of the map that is not covered
const fitDist = ([w, s, e, n]) => {
  const t = Math.tan((camera.fov * Math.PI) / 360), across = (host.clientWidth - inset) / cssH, down = (canvasH - insetB - 70) / cssH; // 70: the search box
  return Math.min(1500, Math.max(60, Math.max(((n - s) * KM_PER_DEG_LAT * 0.8) / 2 / t / Math.max(0.2, down), ((e - w) * KX) / 2 / t / across) * 1.12));
};
export const fitBounds = (b, ms = 1400) => flyTo((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, fitDist(b), ms);
export function zoomBy(f) { if (!camera) return; chase = null; const o0 = camera.position.clone().sub(controls.target), d = THREE.MathUtils.clamp(o0.length() * f, controls.minDistance, controls.maxDistance) / o0.length(); anim = { t0: performance.now(), ms: REDUCED ? 1 : 420, step: (e) => camera.position.copy(controls.target).addScaledVector(o0, 1 + (d - 1) * e) }; }
export const metresAt = (lon, lat) => (heightAt(lon, lat) / EXAG) * 1000;
// distance that fits the whole country in the current view
export function overview(ms = 1400) {
  const across = (host.clientWidth - inset) / (cssH || 1); // fit to the visible part, not under the panel
  const narrow = across < 0.75, W = (BOX.e - BOX.w) * KX * (narrow ? 1.07 : 1.13), d = Math.min(3200, Math.max(380, W / 2 / (Math.tan((camera.fov * Math.PI) / 360) * across)));
  controls.maxDistance = Math.max(1400, d * 1.1); // a narrow window needs to stand further back
  const at = [C.lon + (narrow ? 0.12 : 0), C.lat - 0.2]; // the south-east is nearer, so it reaches further out
  flyTo(...at, d, ms); anim.home = true; home = [...toXZ(...at), d];
}
// back to the whole country; a camera that follows a flood lets go
export function goHome() { chaseHeld = true; overview(1100); }
// has someone zoomed or moved away from the whole country?
let home = null, away = false;
const isAway = (dist) => !!home && !anim?.home && (Math.abs(dist / home[2] - 1) > 0.07 || Math.hypot(controls.target.x - home[0], controls.target.z - home[1]) > home[2] * 0.05);

// ---- point layers ----
const ptUni = { rise: common.rise, pr: { value: 1 } };
const ptVert = `uniform float rise, pr, show; attribute vec3 color; attribute float size; varying vec3 vC; varying float vA;
void main(){ vC = color; vA = smoothstep(.85, 1., rise) * show; vec3 p = position; p.y *= rise; vec4 mv = modelViewMatrix * vec4(p,1.);
  gl_PointSize = 1.5 * size * pr * clamp(340. / -mv.z, .85, 2.2); gl_Position = projectionMatrix * mv;
  // compare depth as if a little nearer, so the slope behind a dot doesn't cut it in half (a real ridge still hides it)
  vec4 near = projectionMatrix * vec4(mv.xy, mv.z * .97, 1.); gl_Position.z = near.z / near.w * gl_Position.w; }`;
// coloured disc with a dark rim and a soft glow of its own colour, so it reads on snow and on forest alike
const ptFrag = `varying vec3 vC; varying float vA; void main(){ vec2 p = gl_PointCoord*2.-1.; float r = length(p); if (r > 1.) discard;
  float w = fwidth(r), disc = 1. - smoothstep(.5 - w, .5 + w, r), rim = 1. - smoothstep(.62 - w, .62 + w, r);
  vec3 c = mix(vec3(.03,.06,.07), mix(vC, vec3(1.), .18 * (1. - smoothstep(0., .4, length(p + vec2(.12, .16))))), disc);
  gl_FragColor = vec4(mix(vC, c, rim), vA * max(rim * (.75 + .25 * disc), .42 * pow(1. - r, 1.5))); }`;
export function setPoints(name, items, colorOf, sizeOf = () => 9) {
  if (layers[name]) { scene.remove(layers[name].obj); layers[name].obj.geometry.dispose(); }
  const n = items.length, p = new Float32Array(n * 3), c = new Float32Array(n * 3), s = new Float32Array(n);
  items.forEach((it, k) => { const [x, z] = toXZ(...it.ll); p.set([x, heightAt(...it.ll) + 0.6, z], 3 * k); c.set(screenColor(colorOf(it)).toArray(), 3 * k); s[k] = sizeOf(it); });
  const g = new THREE.BufferGeometry(), { show, visible } = layers[name] || { show: { value: 1 }, visible: true };
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('size', new THREE.BufferAttribute(s, 1));
  const obj = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: { ...ptUni, show }, vertexShader: ptVert, fragmentShader: ptFrag, transparent: true, depthTest: true }));
  obj.renderOrder = 2; scene.add(obj); obj.visible = visible; layers[name] = { obj, items, pos: p, visible, show }; dirty = true;
}

// ---- river network: screen-space lines (main rivers thicker), pickable by their cells ----
// Corners are cut twice (Chaikin), so a river bends instead of turning; the ends stay where they are.
const bend = (p) => { if (p.length < 3) return p; const out = [p[0]]; for (let k = 0; k + 1 < p.length; k++) for (const f of [0.25, 0.75]) out.push([p[k][0] + (p[k + 1][0] - p[k][0]) * f, p[k][1] + (p[k + 1][1] - p[k][1]) * f]); out.push(p.at(-1)); return out; };
// Douglas–Peucker: drop points within tol (degrees) of the line between kept points
export function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(), [ax, ay] = pts[a], [bx, by] = pts[b], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
    let m = -1, md = tol;
    for (let k = a + 1; k < b; k++) { const d = Math.abs((pts[k][0] - ax) * dy - (pts[k][1] - ay) * dx) / L; if (d > md) { md = d; m = k; } }
    if (m > 0) { keep[m] = 1; st.push([a, m], [m, b]); }
  }
  return pts.filter((_, k) => keep[k]);
}
// polys: [{ pts: [[lon, lat], …], cells: [grid cell, …], km2 }], both in the direction of flow.
export function setRiverNetwork(polys) {
  for (const o of netObjs) { scene.remove(o); o.geometry.dispose(); }
  netObjs.length = 0;
  const reaches = reachesNepal(polys);
  // smaller rivers only when zoomed in: at the national view they are sub-pixel clutter
  for (const [minKm2, maxKm2, width, color, maxDist] of [[25, 250, 0.9, 0x6fc3e0, 300], [250, 1000, 1.1, 0x79cbe7, 520], [1000, 5000, 1.15, 0x7fd0ec, Infinity], [5000, Infinity, 1.9, 0x9be2fb, Infinity]]) {
    const seg = [], col = [], owner = [], full = new THREE.Color(color).toArray(), night = new THREE.Color(NIGHT).toArray();
    polys.forEach((pl, pi) => {
      if (pl.km2 < minKm2 || pl.km2 >= maxKm2) return;
      const lift = (ll) => { const [x, z] = toXZ(...ll); return [x, heightAt(...ll) + 0.45, z]; };
      const line = simplify(bend(bend(pl.pts)), 0.0012), at = line.map(lift), last = reaches[pi] ? Infinity : line.findLastIndex((ll) => inNepal(...ll)); // every piece costs a slow GPU, so the near-straight ones are joined again
      for (let k = 1; k < at.length; k++) { for (const q of [k - 1, k]) seg.push(at[q][0], at[q][1], at[q][2]); const inside = inNepal(...line[k]), seen = inside ? 1 : landEdge(at[k]); owner.push(k <= last && seen > 0.5 ? pi : -1); const c = inside ? full : full.map((v, q) => night[q] + (v * 0.16 - night[q]) * seen); col.push(...c, ...c); } // outside Nepal the rivers step back with the land
    });
    const g = new LineSegmentsGeometry(); g.setPositions(seg); g.setColors(col);
    const m = new LineMaterial({ vertexColors: true, linewidth: width, transparent: true, opacity: NET, depthTest: true });
    m.resolution.set(host.clientWidth || 1, host.clientHeight || 1); lineMats.push(m);
    const o = new LineSegments2(g, m); o.renderOrder = 1; o.visible = false; o.userData.maxDist = maxDist; o.userData.minKm2 = minKm2; o.userData.seg = new Float32Array(seg); o.userData.owner = owner; scene.add(o); netObjs.push(o);
  }
  layers.network = { obj: netObjs[0], items: [], pos: [], visible: layers.network?.visible ?? true }; // picked along its lines: see riverAt
  dirty = true;
}
// For each river: does the water leaving its last cell go on into Nepal? (A river that never does has no path to follow.)
function reachesNepal(polys) {
  const at = new Map(), exit = polys.map((pl) => pl.cells.findLastIndex((c) => inNepal(...cellLL(ROUTE, c % ROUTE.nx, Math.floor(c / ROUTE.nx)))));
  polys.forEach((pl, p) => pl.cells.forEach((c, k) => k < pl.cells.length - 1 && at.set(c, [p, k])));
  const out = [];
  const go = (p) => { if (out[p] !== undefined) return out[p]; out[p] = false; const n = at.get(polys[p].cells.at(-1)); return (out[p] = !!n && (n[1] <= exit[n[0]] || go(n[0]))); };
  polys.forEach((_, p) => go(p));
  return out;
}
// The drawn river nearest to a point on the screen, anywhere along its line: { d: px away, item: { poly, ll } }.
const pickM = new THREE.Matrix4();
function riverAt(sx, sy, w, h, reach) {
  const e = pickM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements, found = [];
  for (const o of netObjs) {
    if (!o.visible) continue;
    const { seg: s, owner } = o.userData;
    for (let k = 0; k < owner.length; k++) {
      if (owner[k] < 0) continue;
      const q = 6 * k, wa = e[3] * s[q] + e[7] * s[q + 1] + e[11] * s[q + 2] + e[15], wb = e[3] * s[q + 3] + e[7] * s[q + 4] + e[11] * s[q + 5] + e[15];
      if (wa <= 0 || wb <= 0) continue; // behind the camera
      const ax = ((e[0] * s[q] + e[4] * s[q + 1] + e[8] * s[q + 2] + e[12]) / wa + 1) * w / 2 - sx, bx = ((e[0] * s[q + 3] + e[4] * s[q + 4] + e[8] * s[q + 5] + e[12]) / wb + 1) * w / 2 - sx;
      if ((ax > reach && bx > reach) || (ax < -reach && bx < -reach)) continue;
      const ay = (1 - (e[1] * s[q] + e[5] * s[q + 1] + e[9] * s[q + 2] + e[13]) / wa) * h / 2 - sy, by = (1 - (e[1] * s[q + 3] + e[5] * s[q + 4] + e[9] * s[q + 5] + e[13]) / wb) * h / 2 - sy;
      const dx = bx - ax, dy = by - ay, f = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(ax + dx * f, ay + dy * f);
      if (d > reach) continue;
      const g = (f * wa) / (wb + f * (wa - wb)); // the same point on the ground (halfway on the screen is not halfway there)
      found.push({ d, poly: owner[k], at: [0, 1, 2].map((i) => s[q + i] + (s[q + 3 + i] - s[q + i]) * g) });
    }
  }
  const hit = found.sort((a, b) => a.d - b.d).find((x) => !behindRidge(x.at));
  return hit && { d: hit.d, item: { poly: hit.poly, ll: toLL(hit.at[0], hit.at[2]) } };
}
// is there higher ground between this point and the eye?
function behindRidge([x, y, z]) {
  const c = camera.position, len = Math.hypot(c.x - x, c.y - y, c.z - z);
  for (let s = 3; s < len; s += 1.5) { const f = s / len, up = y + (c.y - y) * f; if (up > 9 * EXAG) return false; if (heightAt(...toLL(x + (c.x - x) * f, z + (c.z - z) * f)) > up + 0.6) return true; }
  return false;
}

const waterScene = new THREE.Scene();
let inPlayback = false, waterDirty = false, backdrop = null;

function renderMap(cache) {
  if (!cache && backdrop) {
    backdrop.material.uniforms.frame.value.dispose();
    removeOverlay(backdrop); backdrop = null;
  }
  if (!cache || dirty || !backdrop) {
    renderer.render(scene, camera);
    if (cache) {
      const { width, height } = renderer.domElement;
      if (!backdrop) {
        backdrop = overlayMesh(new THREE.PlaneGeometry(2, 2), 0,
          'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
          'uniform sampler2D frame; varying vec2 vUv; void main(){ gl_FragColor = texture2D(frame, vUv); }',
          {}, { frame: { value: new THREE.FramebufferTexture(width, height) } });
        backdrop.material.transparent = false;
      }
      const frame = backdrop.material.uniforms.frame;
      if (frame.value.image.width !== width || frame.value.image.height !== height) {
        frame.value.dispose(); frame.value = new THREE.FramebufferTexture(width, height);
      }
      renderer.copyFramebufferToTexture(frame.value);
      backdrop.visible = false;
    }
  } else backdrop.visible = true;
  if (!trace && !pathObj) return;
  renderer.autoClear = false;
  try { renderer.render(waterScene, camera); }
  finally { renderer.autoClear = true; }
}

const ribbonVert = `
uniform float uCamDist, uHeight, uBlend, uPrint, uFloodH;
attribute vec3 filtered, arrival;
attribute vec4 banks, channel;
varying vec4 vChannel;
varying vec2 vArr, vBank;
void main(){
  vChannel = channel;
  vArr = arrival.xy;
  vec3 centre = mix(position, filtered, uBlend);
  vec2 bank = mix(banks.xy, banks.zw, uBlend);
  float width = 4.5;
  #ifdef FLOOD
    width = uFloodH < 0. || uPrint > .5 ? 4.5 : 4.1 + 3.9 * arrival.z;
  #endif
  #ifdef ROUTE
    width = 1.35;
  #endif
  #ifdef FAULT
    centre = position;
    bank = banks.xy;
    width = 2.45;
  #endif
  #ifdef CORE
    width -= 1.45;
  #endif
  vBank = bank / max(.001, length(bank));
  vec4 view = modelViewMatrix * vec4(centre, 1.);
  vec2 along = (modelViewMatrix * vec4(vBank.y, 0., -vBank.x, 0.)).xy;
  vec2 across = vec2(along.y, -along.x) / max(.001, length(along));
  float pixel = 2. * mix(uCamDist, -view.z, .8) / (projectionMatrix[1][1] * uHeight);
  view.xy += across * channel.x * width * pixel * clamp(length(bank), 1., 2.2);
  gl_Position = projectionMatrix * view;
}`;

const scenarioInk = `
const vec3 ink = vec3(27.,42.,50.) / 255.;
const vec3 gold = vec3(255.,214.,10.) / 255.;
const vec3 foam = vec3(.95,.985,1.);
const vec3 deep = vec3(12.,84.,196.) / 255.;   // the flood: a stronger blue than the rivers, so it stands out from them
const vec3 water = vec3(48.,150.,255.) / 255.;
const vec3 shore = vec3(5.,28.,58.) / 255.;
uniform float uTime, uPrint, uFloodH, uRevealKm;`;

const waterFrag = `${scenarioInk}
varying vec4 vChannel;
varying vec2 vArr, vBank;
void main(){
  float across = vChannel.x, km = vChannel.y;
  float pixel = max(.001, fwidth(km));
  float coverage = 1.;
  bool paper = uPrint > .5;
  #ifdef TRACE
    if (!paper) coverage = smoothstep(-.5 * pixel, .5 * pixel, uRevealKm - km);
  #else
    paper = paper || uFloodH < 0.;
    vec2 spread = max(fwidth(vArr), vec2(.0001));
    vec2 age = (uFloodH - vArr) / spread;
    if (!paper) coverage = smoothstep(-.5, .5, age.x);
    #ifdef ROUTE
      float dash = abs(fract(km / 8.) - .5);
      float edge = min(.24, pixel / 16.);
      gl_FragColor = vec4(ink, .86 * (1. - coverage) * (1. - smoothstep(.29 - edge, .29 + edge, dash)));
      return;
    #endif
  #endif
  if (coverage <= .0) discard;
  #ifndef CORE
    gl_FragColor = vec4(shore, coverage);
  #else
    if (paper) { gl_FragColor = vec4(water, coverage); return; }
    float flow = vChannel.z - 10. * uTime;
    float turn = sin(flow * .81 + across * 3.2);
    float braid = sin(9. * across + turn + sin(flow * .5));
    float wake = cos(flow * 1.6 + 4. * across + braid);
    float crest = cos(flow * .59 + abs(across) * 1.7);
    float filament = smoothstep(.55, 1., braid) * (.55 + .45 * wake) * (1. + .3 * vChannel.w);
    vec2 bank = vBank / max(length(vBank), .01);
    vec2 ripple = bank * (across * .55 + .27 * braid) + vec2(bank.y, -bank.x) * (.28 * wake + .34 * crest);
    vec3 normal = normalize(vec3(ripple.x, 1., ripple.y));
    vec3 sun = normalize(vec3(-.5,.62,-.6));
    float glint = pow(max(0., dot(normal, normalize(sun + vec3(0.,1.,0.)))), 28.);
    vec3 color = mix(deep, water, .86 - .58 * across * across + .12 * turn);
    color = mix(color, foam, min(.94, .64 * glint + .57 * filament + .28 * smoothstep(.88, 1., crest)));
    #ifdef FLOOD
      float uncertain = 1. - smoothstep(-.6, .6, age.y);
      float chevron = smoothstep(.65, .98, crest);
      color = mix(color, mix(vec3(.62,.83,1.), foam, chevron), uncertain);
      float bore = max(1. - smoothstep(0., 7., abs(age.x)), .83 * (1. - smoothstep(0., 5., abs(age.y))));
      color = mix(color, foam, bore * (.85 + .15 * wake));
      coverage *= 1. - .12 * uncertain * (1. - max(chevron, bore));
    #endif
    gl_FragColor = vec4(color, coverage);
  #endif
}`;

function overlayMesh(geometry, order, vertexShader, fragmentShader, defines, uniforms = motion, parent = waterScene) {
  const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, defines, uniforms,
    transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false; mesh.renderOrder = order;
  parent.add(mesh);
  return mesh;
}

function removeOverlay(...meshes) {
  for (const mesh of meshes) { mesh.removeFromParent(); mesh.material.dispose(); }
  meshes[0].geometry.dispose();
}

function waterRibbon(geometry, flood) {
  const order = flood ? 4 : 6, defines = flood ? { FLOOD: 1 } : { TRACE: 1 };
  const meshes = [overlayMesh(geometry, order, ribbonVert, waterFrag, defines),
    overlayMesh(geometry, order, ribbonVert, waterFrag, { ...defines, CORE: 1 })];
  if (flood) meshes.push(overlayMesh(geometry, 3, ribbonVert, waterFrag, { ROUTE: 1 }));
  return meshes;
}

function channelPoint(ll) {
  const [east, south] = toXZ(...ll);
  return { x: east, y: heightAt(...ll) + 0.6, z: south };
}

function sizeOverlays(dist, height) {
  motion.uCamDist.value = dist; motion.uHeight.value = height;
  motion.uBlend.value = .88 * THREE.MathUtils.smoothstep(dist / height, 0.04, 0.24);
  if (trace) ribbonPoint(trace[0].geometry, motion.uRevealKm.value, motion.uBlend.value, droplet.position);
  if (pathObj && fronts && motion.uFloodH.value >= 0) {
    for (const [index, front] of fronts.entries()) {
      if (front.visible) ribbonPoint(pathObj[0].geometry, motion.uFloodH.value, motion.uBlend.value, front.position, index);
    }
  }
}

let trace = null, droplet = null, traceActiveUntil = 0;
export function setTrace(pts) {
  clearTrace(); if (!scene || pts.length < 2) return;
  const geometry = ribbonGeometry(pts.map(channelPoint));
  if (!geometry) return;
  trace = waterRibbon(geometry, false);
  droplet = beacon({ TRACE: 1 });
  traceActiveUntil = REDUCED ? 0 : Infinity;
  setTraceProgress(0);
}
export function setTraceProgress(f) {
  if (!trace) return;
  const fraction = REDUCED ? 1 : THREE.MathUtils.clamp(f, 0, 1);
  motion.uRevealKm.value = trace[0].geometry.userData.totalKm * fraction;
  droplet.visible = fraction > 0;
  droplet.material.uniforms.uPulse.value = 1 - THREE.MathUtils.smoothstep(fraction, .96, 1);
  if (!REDUCED) traceActiveUntil = fraction < 1 ? Infinity : (traceActiveUntil === Infinity ? performance.now() + 2500 : traceActiveUntil);
  waterDirty = true;
}
export function clearTrace() {
  if (!trace) return;
  removeOverlay(...trace); removeOverlay(droplet);
  trace = droplet = null; traceActiveUntil = 0; dirty = true;
}

// ---- place-name labels: ranked, shown by zoom, no overlaps (2D canvas over the WebGL view) ----
// items: [{ ll, text, rank, pri }]  rank 0 = always shown … 4 = only when close; pri breaks ties (the capital first)
const LABEL_MAX_DIST = [Infinity, 1400, 700, 330, 105];
export function setLabels(items) {
  labels = items.map((l) => { const [x, z] = toXZ(...l.ll); return { ...l, x, y: l.y ?? heightAt(...l.ll), z }; }).sort((a, b) => a.rank - b.rank || (b.pri || 0) - (a.pri || 0));
  labelW.clear(); labelKey = ''; dirty = true;
}
const lv = new THREE.Vector3();
function drawLabels(dist) {
  // redraw only when the view, the labels or the relief changed (not on every animation frame)
  const e = camera.matrixWorld.elements, key = `${e[12].toFixed(2)},${e[13].toFixed(2)},${e[14].toFixed(2)},${e[8].toFixed(4)},${e[10].toFixed(4)},${common.rise.value.toFixed(3)},${labels.length}`;
  if (key === labelKey) return; labelKey = key;
  const W = labelCanvas.width, H = labelCanvas.height, s = devicePixelRatio;
  lctx.setTransform(1, 0, 0, 1, 0, 0); lctx.clearRect(0, 0, W, H);
  if (!labels.length || common.rise.value < 0.999 || !host.clientWidth) { if (labelCanvas.dataset.drawn) labelCanvas.dataset.drawn = ''; return; }
  const drawn = paintLabels(lctx, s, host.clientWidth, host.clientHeight, dist);
  const d = drawn.join('|'); if (labelCanvas.dataset.drawn !== d) labelCanvas.dataset.drawn = d;
}
const FONT = '"Hazard Sans", "Anek Devanagari", "Noto Sans Devanagari", system-ui, sans-serif';
const WEIGHT = ['620 14.5px', '580 13px', '500 12px', '500 12px', '500 11.5px'];
function paintLabels(lctx, s, w, h, dist, maxN = 90, paper = false) {
  lctx.setTransform(s, 0, 0, s, 0, 0);
  // on screen, names keep clear of the panel, the header and whatever stands at the bottom
  const boxes = paper ? [] : [[0, 0, w, inset ? 64 : 96], [0, h - insetB - (inset ? 44 : 8), w, insetB + 44]], drawn = [], left = paper ? 0 : inset;
  if (marker?.visible) { lv.set(0, 10.5, 0).applyMatrix4(marker.matrixWorld).project(camera); const x = ((lv.x + 1) / 2) * w, y = ((1 - lv.y) / 2) * h; boxes.push([x - 14, y - 14, 28, 44]); } // and of the pin
  const ink = paper ? '#14232a' : '#fff', halo = paper ? 'rgba(255,255,255,.92)' : 'rgba(6,14,17,.72)';
  lctx.textBaseline = 'middle'; lctx.lineJoin = 'round';
  for (const l of labels) {
    if (dist > LABEL_MAX_DIST[l.rank] || drawn.length >= maxN) continue;
    lv.set(l.x, l.y, l.z).project(camera);
    if (lv.z > 1) continue;
    const px = ((lv.x + 1) / 2) * w, py = ((1 - lv.y) / 2) * h;
    if (px < left || py < 0 || px > w || py > h) continue;
    const peak = l.kind === 'peak', font = `${peak ? '500 11.5px' : WEIGHT[l.rank]} ${FONT}`;
    lctx.font = font;
    const key = font + l.text; let tw = labelW.get(key); if (tw == null) { tw = lctx.measureText(l.text).width; labelW.set(key, tw); }
    const dot = l.rank !== 2 && !peak, bx = px + (dot ? 7 : -tw / 2), by = py - (peak ? 24 : 9), bw = tw + (dot ? 2 : 0), bh = peak ? 30 : 18;
    if (bx < left + 4 || bx + bw > w - 4) continue; // a name cut in half by the edge is worse than none
    if (boxes.some((b) => bx < b[0] + b[2] + 4 && bx + bw + 4 > b[0] && by < b[1] + b[3] && by + bh > b[1])) continue;
    boxes.push([bx, by, bw, bh]); drawn.push(l.text);
    lctx.globalAlpha = l.rank === 2 || peak ? 0.86 : 1;
    lctx.lineWidth = 3; lctx.strokeStyle = halo; lctx.fillStyle = ink;
    if (dot) { lctx.beginPath(); lctx.arc(px, py, l.rank === 0 ? 3 : 2.3, 0, 7); lctx.lineWidth = 2.4; lctx.stroke(); lctx.fill(); lctx.lineWidth = 3; }
    // a summit: a small triangle with its name above
    if (peak) { lctx.beginPath(); lctx.moveTo(px, py - 4); lctx.lineTo(px + 4, py + 3); lctx.lineTo(px - 4, py + 3); lctx.closePath(); lctx.stroke(); lctx.fill(); }
    const tx = dot ? px + 8 : px - tw / 2, ty = peak ? py - 14 : py;
    lctx.strokeText(l.text, tx, ty); lctx.fillText(l.text, tx, ty);
  }
  lctx.globalAlpha = 1;
  return drawn;
}
export function showLayer(name, on) {
  const L = layers[name]; if (!L || L.visible === on) return;
  L.visible = on; dirty = true;
  if (!L.show) { L.obj.visible = on; return; } // rivers
  if (on) L.obj.visible = true; ease(L.show, on ? 1 : 0, 380, () => { L.obj.visible = L.visible; });
}

// ---- picking: the nearest dot within 22 px, or a river if the page follows rivers, else the ground ----
function pickAt(sx, sy, w, h, touch) {
  const v = new THREE.Vector3(); let best = null, bd = 22;
  for (const [name, L] of Object.entries(layers)) {
    if (!L.visible) continue;
    const a = L.pos;
    for (let k = 0; k < L.items.length; k++) {
      v.set(a[3 * k], a[3 * k + 1], a[3 * k + 2]).project(camera);
      if (v.z > 1) continue;
      const d = Math.hypot(((v.x + 1) / 2) * w - sx, ((1 - v.y) / 2) * h - sy);
      if (d < bd) { bd = d; best = { layer: name, item: L.items[k] }; }
    }
  }
  // gauges stand on rivers: a tap on the dot itself means the gauge
  const river = followsRivers?.() && !(best && bd < 9) && riverAt(sx, sy, w, h, touch ? 11 : 6);
  return river && river.d < bd ? { layer: 'network', item: river.item } : best;
}
function pickHandlers(el) {
  let down = null, over = null;
  const at = (e) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top, r.width, r.height]; };
  el.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; el.style.cursor = ''; });
  el.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6 || !onPick) return;
    const [sx, sy, w, h] = at(e), best = pickAt(sx, sy, w, h, e.pointerType !== 'mouse');
    if (best) return onPick(best);
    if (followsRivers?.()) return; // empty land
    const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2((sx / w) * 2 - 1, -(sy / h) * 2 + 1), camera);
    const hit = ray.intersectObject(terrain)[0];
    if (hit) onPick({ ground: toLL(hit.point.x, hit.point.z) });
  });
  // a mouse shows a hand wherever a click opens something (at most once per frame)
  el.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || e.buttons) return;
    if (!over) requestAnimationFrame(() => { el.style.cursor = followsRivers?.() && !anim && pickAt(...at(over)) ? 'pointer' : ''; over = null; });
    over = e;
  });
}

// ---- earthquake overlay ----
const faultFrag = `${scenarioInk}
uniform float radius, halfLength;
varying vec4 vChannel;
void main(){
  float tip = .8 * radius, distanceKm = abs(vChannel.y - halfLength);
  float pixel = max(.01, fwidth(distanceKm));
  float opened = smoothstep(-pixel, pixel, tip - distanceKm) * smoothstep(0., 1., radius);
  float glow = (1. - smoothstep(0., 13., abs(tip - distanceKm))) * (1. - smoothstep(halfLength, halfLength + 12., tip));
  vec3 seam = mix(vec3(184.,50.,42.) / 255., ink, smoothstep(.44, .7, abs(vChannel.x)));
  seam = mix(seam, mix(gold, foam, glow), glow);
  gl_FragColor = vec4(seam, opened * (.9 + .1 * glow));
}`;

const shockFrag = `${seismic}
void main(){
  float radial = length(vXZ - (rupA + rupB) * .5);
  float phase = fract((radius * .38 - radial) / 22.);
  float distanceKm = min(phase, 1. - phase) * 22.;
  float ring = 1. - smoothstep(.05, max(1.35, 1.5 * fwidth(radial)), distanceKm);
  float fade = envelope() * (1. - smoothstep(3., 47., radial)) * (1. - smoothstep(0., 790., radius));
  gl_FragColor = vec4(1.,.945,.7, .82 * fade * ring * smoothstep(0., 3., radius * .38 - radial));
}`;

function shockPatch(centre) {
  const [lon, lat] = centre, span = 52;
  const col = THREE.MathUtils.clamp(Math.floor((lon - BOX.w) / VIEW.step) - span / 2, 0, VIEW.nx - span - 1);
  const row = THREE.MathUtils.clamp(Math.floor((BOX.n - lat) / VIEW.step) - span / 2, 0, VIEW.ny - span - 1);
  const patch = new THREE.PlaneGeometry(1, 1, span, span);
  for (let index = 0; index < patch.attributes.position.count; index++) {
    const source = (row + Math.floor(index / (span + 1))) * VIEW.nx + col + index % (span + 1);
    patch.attributes.position.copyAt(index, terrain.geometry.attributes.position, source);
    patch.attributes.uv.copyAt(index, terrain.geometry.attributes.uv, source);
  }
  return overlayMesh(patch, 5, vert, shockFrag, {}, uni, scene);
}

let fault = null, shock = null;
export function setShaking(mag, a, b) {
  uni.mag.value = mag; eases.delete(uni.overlayOn); uni.overlayOn.value = 1; scheduleDetail();
  uni.rupA.value.set(...toXZ(...a)); uni.rupB.value.set(...toXZ(...b));
  if (fault) removeOverlay(fault);
  if (shock) removeOverlay(shock);
  const along = (fraction) => [a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction];
  const geometry = ribbonGeometry(Array.from({ length: 49 }, (_, index) => channelPoint(along(index / 48))));
  fault = geometry && overlayMesh(geometry, 5, ribbonVert, faultFrag, { FAULT: 1 },
    { ...motion, radius: uni.radius, halfLength: { value: geometry.userData.totalKm / 2 } }, scene);
  shock = shockPatch(along(.5));
  setShakeRadius(0); dirty = true;
}
export const setShakeRadius = (km) => {
  const radius = REDUCED ? 800 : km;
  if (shock) shock.visible = radius > 0 && radius < 790;
  if (uni.radius.value !== radius) { uni.radius.value = radius; dirty = true; }
};
export const clearShaking = () => {
  if (fault) removeOverlay(fault);
  if (shock) removeOverlay(shock);
  fault = shock = null;
  if (uni.overlayOn.value) ease(uni.overlayOn, 0, 420, scheduleDetail); // the colours fade as the page changes
};

let pathObj = null, marker = null;
export function setPath(pts) {
  clearPath();
  if (!scene || pts.length < 2) return;
  const geometry = ribbonGeometry(pts.map(({ ll, arrivalH, peak }) => ({ ...channelPoint(ll), arrivalH, peak })));
  if (!geometry) return;
  pathObj = waterRibbon(geometry, true);
  setPathTime(-1);
}
export function setPathTime(h) {
  if (!pathObj) return;
  if (REDUCED && inPlayback) h = -1;
  if (motion.uFloodH.value === h) return;
  motion.uFloodH.value = h;
  waterDirty = true;
}
export function clearPath() {
  if (pathObj) removeOverlay(...pathObj);
  pathObj = null; motion.uFloodH.value = -1;
  hideFronts(); dirty = true;
}

// single highlighted location (search result / epicentre / lake): a slim survey pin
export function setMarker(ll, color = '#ffffff') {
  if (!scene) return;
  if (!marker) {
    marker = new THREE.Group();
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 10, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    stem.position.y = 5; marker.add(stem);
    const head = new THREE.Mesh(new THREE.SphereGeometry(1.8, 20, 14), new THREE.MeshBasicMaterial({ color }));
    head.position.y = 10.5; head.name = 'head'; marker.add(head);
    const foot = new THREE.Mesh(new THREE.RingGeometry(1.4, 1.9, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, side: THREE.DoubleSide }));
    foot.rotation.x = -Math.PI / 2; foot.position.y = 0.3; marker.add(foot);
    marker.renderOrder = 4; scene.add(marker);
  }
  marker.getObjectByName('head').material.color.set(color);
  const [x, z] = toXZ(...ll); marker.position.set(x, heightAt(...ll), z); marker.visible = true; marker.updateMatrixWorld(); labelKey = ''; dirty = true;
}
export const hideMarker = () => { if (marker) { marker.visible = false; dirty = true; } };

const beaconVert = `uniform float uHeight; varying vec2 local;
void main(){
  local = position.xy * 68.;
  vec4 view = modelViewMatrix * vec4(0.,0.,0.,1.);
  view.xy += local * (-2. * view.z / (projectionMatrix[1][1] * uHeight));
  gl_Position = projectionMatrix * view;
}`;
const beaconFrag = `${scenarioInk}
uniform float uPulse;
varying vec2 local;
float pulse(float distancePx, float phase){
  float ring = abs(distancePx - (8. + phase * 23.));
  return (1. - smoothstep(.3, 1.65, ring)) * (1. - phase) * smoothstep(0., .14, phase);
}
void main(){
  if (uPrint > .5) discard;
  float radial = length(local), size = 8.;
  vec3 core = water, rim = foam;
  #ifdef TRACE
    size = 4.5 + 2. * uPulse;
    core = mix(water, foam, uPulse * (1. - smoothstep(0., size, radial)));
  #else
    if (uFloodH < 0.) discard;
    #ifdef LATE
      core = shore; rim = water;
    #endif
  #endif
  float phase = uTime * .72;
  float shock = uPulse * (pulse(radial, fract(phase)) + pulse(radial, fract(phase + .5)));
  vec3 color = mix(core, rim, smoothstep(size - 2.9, size - 1.9, radial));
  float disc = 1. - smoothstep(size - .6, size + .6, radial);
  gl_FragColor = vec4(mix(foam, color, disc), max(disc, .64 * shock));
}`;
function beacon(defines) {
  return overlayMesh(new THREE.PlaneGeometry(), 6, beaconVert, beaconFrag, defines,
    { ...motion, uPulse: { value: REDUCED ? 0 : 1 } });
}

let fronts = null;
export function setFronts(early, late) {
  if (!scene || (REDUCED && inPlayback) || (!fronts && !early && !late)) return;
  fronts ??= [beacon({}), beacon({ LATE: 1 })];
  [early, late].forEach((ll, index) => {
    const front = fronts[index];
    front.visible = !!ll;
    if (ll && !pathObj) front.position.copy(channelPoint(ll));
  });
  waterDirty = true;
}
export const hideFronts = () => setFronts(null, null);

// Shaders take time to build, and a layer's first frame waits for them. Build them all while the page is idle, and keep one
// of each, so opening a scenario never makes the page change stumble.
let warm = null;
export function warmUp() {
  if (warm || !scene) return;
  warm = new THREE.Group();
  const g = new THREE.PlaneGeometry(), add = (...a) => overlayMesh(g, 0, ...a, motion, warm);
  for (const kind of ['TRACE', 'FLOOD']) { add(ribbonVert, waterFrag, { [kind]: 1 }); add(ribbonVert, waterFrag, { [kind]: 1, CORE: 1 }); }
  add(ribbonVert, waterFrag, { ROUTE: 1 }); add(ribbonVert, faultFrag, { FAULT: 1 }); add(vert, shockFrag, {});
  for (const d of [{}, { TRACE: 1 }, { LATE: 1 }]) add(beaconVert, beaconFrag, d);
  if (!marker) { setMarker([84, 28]); hideMarker(); }
  return Promise.all([renderer.compileAsync(warm, camera, waterScene), renderer.compileAsync(scene, camera)])
    .then(() => { for (const p of renderer.info.programs) { p.getUniforms(); p.getAttributes(); } }); // asked at first use otherwise, which waits for the GPU
}

// ---- print: a north-up, straight-down map of an area, with place names, scale bar and north arrow ----
// Not a copy of the screen: the screen view is tilted, cropped by the sheet and has no scale.
// bounds = [west, south, east, north]; cw × ch = layout size in CSS px, k = pixels per CSS px.
export function printImage({ bounds, cw = 1000, ch = 540, k = 2, km = 'km' }) {
  if (!terrain) return null;
  const [w, s, e, n] = bounds, [x0, z0] = toXZ(w, n), [x1, z1] = toXZ(e, s);
  // a long lens (near-orthographic): high ground isn't pushed outward, so the frame and the scale bar hold
  const FOV = 10, ty = Math.tan((FOV * Math.PI) / 360), tx = (ty * cw) / ch, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const cy = heightAt(...toLL(cx, cz)) * 0.5;
  const dist = Math.max((x1 - x0) / 2 / tx, (z1 - z0) / 2 / ty) * 1.04;
  const eq = (dist * ty) / Math.tan((camera.fov * Math.PI) / 360); // the screen camera's distance for the same view (zoom-dependent detail)
  const save = { pos: camera.position.clone(), tgt: controls.target.clone(), fov: camera.fov, far: camera.far, near: camera.near, pr: renderer.getPixelRatio(), fA: uni.fA.value, fB: uni.fB.value, det: detail.layers.map((L) => L.group.visible) };
  camera.fov = FOV; camera.far = dist * 2 + 500; camera.near = dist * 0.5; // tight depth range: rivers stay above the relief
  // straight down (a hair of tilt keeps "up" = north well defined): the scale is the same across the sheet
  camera.position.set(cx, cy + dist, cz + dist * 0.004); controls.target.set(cx, cy, cz); camera.lookAt(controls.target);
  camera.aspect = cw / ch; camera.clearViewOffset(); camera.updateProjectionMatrix();
  renderer.setPixelRatio(k); renderer.setSize(cw, ch, false); ptUni.pr.value = k;
  for (const m of lineMats) m.resolution.set(cw, ch);
  // the close-up tiles belong to the screen view: print the even overview everywhere
  uni.fA.value = uni.fB.value = 0; for (const L of detail.layers) L.group.visible = false;
  common.fogNear.value = dist * 3; common.fogFar.value = dist * 6;
  // rivers at full strength on paper (scenario screens fade them behind the scenario)
  for (const o of netObjs) { o.visible = common.rise.value > 0.999 && !!layers.network?.visible && o.userData.minKm2 >= netMinKm2 && eq < o.userData.maxDist * 1.6; o.material.opacity = 0.9; o.material.vertexColors = false; o.material.color.set(0x0a6787); o.material.needsUpdate = true; }
  if (marker) marker.scale.setScalar(Math.max(0.35, eq / 260));
  motion.uPrint.value = uni.uPrint.value = 1; common.fogColor.value.setRGB(1, 1, 1); renderer.setClearColor(0xffffff); if (border) border.material.color.set(0x14232a);
  sizeOverlays(dist, ch);
  const radius = uni.radius.value;
  uni.radius.value = 800;
  try { renderMap(false); }
  finally { motion.uPrint.value = uni.uPrint.value = 0; common.fogColor.value.copy(screenColor(NIGHT)); renderer.setClearColor(NIGHT); if (border) border.material.color.set(0xffffff); uni.radius.value = radius; }
  const out = document.createElement('canvas'); out.width = cw * k; out.height = ch * k;
  const c = out.getContext('2d'); c.drawImage(renderer.domElement, 0, 0);
  paintLabels(c, k, cw, ch, eq * 0.8, 140, true);
  // scale bar (true at the centre; the view is straight down, so it holds across the map to within a few %)
  const kmPerPx = (2 * dist * ty) / ch, nice = [1, 2, 5, 10, 20, 25, 50, 100, 200].filter((v) => v / kmPerPx <= cw * 0.2).pop() || 1, bw = nice / kmPerPx;
  c.setTransform(k, 0, 0, k, 0, 0);
  const bx = 14, by = ch - 16;
  c.fillStyle = 'rgba(255,255,255,.88)'; c.beginPath(); if (c.roundRect) c.roundRect(bx - 8, by - 28, bw + 16 + 40, 38, 5); else c.rect(bx - 8, by - 28, bw + 16 + 40, 38); c.fill();
  c.fillStyle = '#1b2a32'; c.fillRect(bx, by - 5, bw / 2, 5); c.strokeStyle = '#1b2a32'; c.lineWidth = 1; c.strokeRect(bx + 0.5, by - 5 + 0.5, bw - 1, 5 - 1);
  c.font = '600 12px ' + FONT; c.textBaseline = 'alphabetic';
  c.fillText('0', bx - 2, by - 10); const lab = km(nice); c.fillText(lab, bx + bw - c.measureText(lab).width / 2, by - 10);
  // north arrow
  const nx = cw - 32, ny = 32;
  c.fillStyle = 'rgba(255,255,255,.88)'; c.beginPath(); c.arc(nx, ny + 1, 19, 0, 7); c.fill();
  c.fillStyle = '#1b2a32'; c.font = '700 11px ' + FONT; c.fillText('N', nx - c.measureText('N').width / 2, ny - 4);
  c.beginPath(); c.moveTo(nx, ny - 1); c.lineTo(nx + 6, ny + 14); c.lineTo(nx, ny + 10); c.lineTo(nx - 6, ny + 14); c.closePath(); c.fill();
  // put the screen view back
  camera.position.copy(save.pos); controls.target.copy(save.tgt); camera.fov = save.fov; camera.far = save.far; camera.near = save.near; camera.updateProjectionMatrix(); renderer.setPixelRatio(save.pr); ptUni.pr.value = save.pr;
  for (const o of netObjs) { o.material.opacity = netMinKm2 ? 0.4 : NET; o.material.vertexColors = true; o.material.color.set(0xffffff); o.material.needsUpdate = true; }
  uni.fA.value = save.fA; uni.fB.value = save.fB; detail.layers.forEach((L, i) => (L.group.visible = save.det[i] ?? true));
  resize(); labelKey = ''; dirty = true;
  return out.toDataURL('image/jpeg', 0.9);
}
export const ready = () => !!terrain;
