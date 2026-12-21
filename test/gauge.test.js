import { it, expect } from 'vitest';
import { rise, bar } from '../src/gauge.js';
import { along } from '../src/section.js';
it('a gauge is compared by the metres left to its warning level, whatever its zero point', () => {
  expect(rise({ level: 1340.51, warn: 1342.5 })).toBeCloseTo(0.602, 3); // height above sea level: 2 m to go
  expect(rise({ level: 1.56, warn: 6 })).toBeCloseTo(0.112, 3);         // depth: 4.4 m to go
  expect(rise({ level: 1.5, warn: 3 })).toBeCloseTo(0.5);               // warning under 5 m: half full
  expect(rise({ level: 6, warn: 6 })).toBe(1); expect(rise({ level: 0, warn: 90 })).toBe(0);
  expect(rise({ level: 2, warn: null, danger: null })).toBeNull();
});
it('the bar marks keep their order and stay on the bar', () => {
  const b = bar({ level: 1340.51, warn: 1342.5, danger: 1343.3 });
  expect(b.level).toBeLessThan(b.warn); expect(b.warn).toBeLessThan(b.danger); expect(b.danger).toBeLessThanOrEqual(100);
  expect(bar({ level: 2, warn: null, danger: 4 }).warn).toBeNull();
});
it('a value between two points on a path is interpolated, and held at the ends', () => {
  const rows = [{ km: 0, h: 0 }, { km: 10, h: 2 }, { km: 30, h: 3 }], at = (km) => along(rows, (r) => r.km, km, (r) => r.h);
  expect(at(5)).toBe(1); expect(at(20)).toBe(2.5); expect(at(-4)).toBe(0); expect(at(99)).toBe(3);
});
