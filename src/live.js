// Newer river and rain readings, read by the visitor's browser straight from BIPAD's public API.
// The daily copy is already on screen: this only ever replaces a reading with a newer one.
import { BIPAD, parseRivers, parseRain, newest } from './parse.js';

async function rows(path) {
  const res = await fetch(BIPAD.api + path, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return (await res.json()).results;
}
// stations missing from the live page keep their copied reading
export function newerReadings(old, live) {
  const m = new Map(old.map((x) => [x.id, x]));
  for (const x of live) if (!m.has(x.id) || Date.parse(x.at) > Date.parse(m.get(x.id).at)) m.set(x.id, x);
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
}
// Updates `latest` in place and calls onNewer for each dataset that got newer, as soon as it arrives.
export async function readLive(latest, onNewer) {
  await Promise.all([['rivers', parseRivers], ['rain', parseRain]].map(async ([key, parse]) => {
    let live; try { live = parse(await rows(BIPAD[key])); } catch { return; } // offline, slow or changed: the daily copy and its age stay on screen
    const merged = newerReadings(latest[key], live), at = newest(merged), S = latest.sources[key];
    if (!(Date.parse(at) > Date.parse(S.newest))) return;
    latest[key] = merged; latest.sources[key] = { ...S, ok: true, newest: at, count: merged.length, live_at: new Date().toISOString() };
    onNewer();
  }));
}
