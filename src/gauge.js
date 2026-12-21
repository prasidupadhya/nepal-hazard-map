// How close a river gauge is to its warning level, 0–1 (1 = at the warning level).
// Some gauges report depth (1.6 m), others height above sea level (1,340 m against a warning of 1,342 m), so
// level ÷ warning would call every high-up stream nearly full. Only the metres left count: 5 m or more below is 0,
// or an empty river where the warning level itself is under 5 m.
const WINDOW = 5;
export const refLevel = (r) => r.warn ?? r.danger ?? null;
const floor = (r) => Math.max(0, refLevel(r) - WINDOW);
export const rise = (r) => (refLevel(r) == null || r.level == null ? null : Math.max(0, (r.level - floor(r)) / (refLevel(r) - floor(r) || 1)));
// the same scale for the bar in the list: level, warning and danger marks in percent of its width
export function bar(r) {
  const lo = floor(r), top = lo + (Math.max(r.danger ?? 0, r.warn ?? 0) - lo) * 1.15, pc = (v) => (v == null ? null : +Math.max(0, Math.min(100, ((v - lo) / (top - lo || 1)) * 100)).toFixed(1));
  return { level: pc(r.level), warn: pc(r.warn), danger: pc(r.danger) };
}
