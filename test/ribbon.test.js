import { expect, test } from 'vitest';
import { Vector3 } from 'three';
import { mmiAW07 } from '../src/scenario.js';
import { ribbonPoint, ribbonGeometry } from '../src/ribbon.js';

test('paired banks preserve unequal XZ lengths, hydraulic samples and integrated current speed', () => {
  const geometry = ribbonGeometry([
    { x: 0, y: 7, z: 0, peak: [50, 150] },
    { x: 3, y: 4.5, z: 4, peak: [20, 30], arrivalH: [1, 3] },
    { x: 3, y: 6, z: 5, arrivalH: [2, 5] },
  ]);
  const { position, channel, arrival } = geometry.attributes;
  expect(geometry.userData.totalKm).toBe(6);
  expect(geometry.index.count).toBe(12);
  expect(position.count).toBe(6);
  expect([...channel.array].filter((_, index) => index % 4 === 0)).toEqual([-1, 1, -1, 1, -1, 1]);
  expect(channel.getY(2)).toBe(5);
  expect(channel.getW(2)).toBe(0.5);
  expect(channel.getW(4)).toBe(0);
  expect(channel.getZ(4)).toBeCloseTo(50 / 21 + 1);
  expect([...arrival.array.slice(6, 12)]).toEqual([1, 3, 0.5, 1, 3, 0.5]);
  const head = new Vector3();
  ribbonPoint(geometry, 3, 0, head);
  expect(head.distanceTo(new Vector3(1.8, 5.5, 2.4))).toBeLessThan(1e-6);
  ribbonPoint(geometry, 1.5, 1, head, 0);
  expect(head.toArray()).toEqual([3, 5.25, 4.5]);
  ribbonPoint(geometry, 1.5, 1, head, 1);
  expect(head.toArray()).toEqual([1.5, 5.75, 2]);
  ribbonPoint(geometry, 6, 1, head);
  expect(head.toArray()).toEqual([3, 6, 5]);
});

test('sharp turns have bounded miters and duplicate coordinates do not create zero length strips', () => {
  const origin = { x: 0, y: 3, z: 0 };
  expect(ribbonGeometry([origin, origin])).toBeNull();
  const geometry = ribbonGeometry([origin, origin, { x: 0.1, y: 2.9, z: 0 }, { x: 0, y: 0, z: 0.001 }]);
  const { channel, banks } = geometry.attributes;
  expect(channel.count).toBe(6);
  expect(channel.getW(0)).toBeCloseTo(0.5);
  expect(channel.getW(4)).toBe(1);
  expect(banks.getY(0)).toBe(1);
  expect(Math.hypot(banks.getX(2), banks.getY(2))).toBeCloseTo(2.2);
  expect([...banks.array].every(Number.isFinite)).toBe(true);
});

test('analytical GPU mmiAt matches mmiAW07 across magnitudes and distances', () => {
  const gpuMmi = (m, d) => {
    const r = Math.sqrt(d * d + 196), lr = Math.log(r) * 0.4342944819;
    const b = Math.max(0, lr - 1.6989700043), dm = m - 6;
    return Math.max(1, Math.min(10, 12.27 + 2.27 * dm + 0.1304 * dm * dm - 1.3 * lr - 0.000707 * r + 1.95 * b - 0.577 * m * lr));
  };
  for (const m of [5.0, 6.2, 7.1, 7.8, 8.6]) {
    for (const d of [0, 5, 25, 50, 120, 350, 790]) {
      const ref = Math.max(1, Math.min(10, mmiAW07(m, d)));
      expect(Math.abs(gpuMmi(m, d) - ref)).toBeLessThan(1e-5);
    }
  }
});
