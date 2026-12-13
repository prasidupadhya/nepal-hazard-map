import { BufferGeometry, Float32BufferAttribute } from 'three';

const ground = (from, to) => Math.hypot(to.x - from.x, to.z - from.z);
const discharge = (point) => point.peak ? (point.peak[0] + point.peak[1]) / 2 : 0;

function bank(points, index) {
  const centre = points[index], before = points[index - 1] || centre, after = points[index + 1] || centre;
  const incoming = ground(before, centre) || 1, outgoing = ground(centre, after) || 1;
  let dx = (centre.x - before.x) / incoming + (after.x - centre.x) / outgoing;
  let dz = (centre.z - before.z) / incoming + (after.z - centre.z) / outgoing;
  const length = Math.hypot(dx, dz);
  if (length < 1e-6) return [(centre.z - after.z) / outgoing, (after.x - centre.x) / outgoing];
  const miter = before === centre || after === centre ? 1 : Math.min(2.2, 2 / length);
  const scale = miter / length;
  return [-dz * scale, dx * scale];
}

function smooth(points, index) {
  if (!index || index === points.length - 1) return points[index];
  if (ground(points[index - 1], points[index]) > 1 || ground(points[index], points[index + 1]) > 1) return points[index];
  const centre = { x: 0, y: 0, z: 0 };
  for (let offset = -3; offset <= 3; offset++) {
    const point = points[Math.min(points.length - 1, Math.max(0, index + offset))];
    const weight = [12, 9, 4, 1][Math.abs(offset)] / 40;
    centre.x += weight * point.x; centre.y += weight * point.y; centre.z += weight * point.z;
  }
  return centre;
}

export function ribbonGeometry(samples) {
  const points = samples.filter((point, index) => !index || ground(samples[index - 1], point) > 1e-6);
  if (points.length < 2) return null;
  const broad = points.map((_, index) => smooth(points, index));
  const maximum = Math.max(1, ...points.map(discharge));
  const position = [], filtered = [], banks = [], channel = [], arrival = [], indices = [];
  let distKm = 0, flowKm = 0;
  points.forEach((point, index) => {
    const from = points[index - 1] || point, to = index ? point : points[1];
    const step = ground(from, to), slope = Math.min(1, Math.max(0, (from.y - to.y) / Math.max(step, 0.2)));
    if (index) {
      distKm += step;
      flowKm += step * 10 / (10 + 22 * slope);
      const base = 2 * index;
      indices.push(base - 2, base - 1, base, base, base - 1, base + 1);
    }
    const wide = broad[index], normal = bank(points, index), wideNormal = bank(broad, index);
    const width = Math.sqrt(discharge(point) / maximum);
    for (const side of [-1, 1]) {
      position.push(point.x, point.y, point.z);
      filtered.push(wide.x, wide.y, wide.z);
      banks.push(...normal, ...wideNormal);
      channel.push(side, distKm, flowKm, slope);
      arrival.push(...(point.arrivalH || [0, 0]), width);
    }
  });
  const geometry = new BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('filtered', new Float32BufferAttribute(filtered, 3));
  geometry.setAttribute('banks', new Float32BufferAttribute(banks, 4));
  geometry.setAttribute('channel', new Float32BufferAttribute(channel, 4));
  geometry.setAttribute('arrival', new Float32BufferAttribute(arrival, 3));
  geometry.userData.totalKm = distKm;
  return geometry;
}

export function ribbonPoint(geometry, value, blend, target, front = -1) {
  const { position, filtered, channel, arrival } = geometry.attributes;
  const coordinate = front < 0 ? channel : arrival, component = front < 0 ? 1 : front;
  let low = 0, high = channel.count / 2 - 1;
  while (low + 1 < high) {
    const mid = (low + high) >> 1;
    if (coordinate.getComponent(2 * mid, component) < value) low = mid; else high = mid;
  }
  low *= 2; high *= 2;
  const first = coordinate.getComponent(low, component), last = coordinate.getComponent(high, component);
  const fraction = Math.max(0, Math.min(1, (value - first) / Math.max(1e-8, last - first)));
  for (let axis = 0; axis < 3; axis++) {
    const start = low * 3 + axis, end = high * 3 + axis;
    const raw = position.array[start] * (1 - fraction) + position.array[end] * fraction;
    const wide = filtered.array[start] * (1 - fraction) + filtered.array[end] * fraction;
    target.setComponent(axis, raw + (wide - raw) * blend);
  }
}
