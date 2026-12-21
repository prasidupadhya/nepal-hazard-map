import { it, expect, vi } from 'vitest';
import fs from 'node:fs';
import { parseAst } from 'vite';
import { SOURCES } from '../src/sources.js';
vi.stubGlobal('document', { documentElement: {} });
const { setLang, when, num, age, t, T } = await import('../src/i18n.js');
it('dates are Nepal Time (UTC+05:45) in both languages', () => {
  setLang('en'); expect(when('2025-04-25T06:11:26Z')).toBe('25 Apr 2025, 11:56 NPT');
  expect(when('2026-11-22T18:20:00Z')).toBe('23 Nov 2026, 00:05 NPT');       // crosses midnight
  setLang('ne'); expect(when('2025-04-25T06:11:26Z')).toBe('२०२५ अप्रिल २५, ११:५६ (नेपाली समय)');
});
it('numbers and ages use Devanagari digits in Nepali', () => {
  setLang('ne'); expect(num(1234.5, 1)).toBe('१,२३४.५'); expect(age('2026-11-22T10:00:00Z', Date.parse('2026-11-22T12:30:00Z'))).toBe('२ घण्टा अघि');
  setLang('en'); expect(num(1234.5, 1)).toBe('1,234.5');
});
it('every English UI string has a Nepali translation', () => {
  const walk = (en, ne, path) => { for (const k of Object.keys(en)) { const p = path + '.' + k; if (typeof en[k] === 'object') walk(en[k], ne[k] || {}, p); else expect(ne[k], p).toBeTruthy(); } };
  walk(T.en, T.ne, '');
});
it('no string is defined twice (the second would silently replace the first)', () => {
  const twice = [], walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.type === 'ObjectExpression') { const keys = n.properties.map((p) => p.key?.name ?? p.key?.value); twice.push(...keys.filter((k, i) => k != null && keys.indexOf(k) !== i)); }
    for (const v of Object.values(n)) Array.isArray(v) ? v.forEach(walk) : walk(v);
  };
  walk(parseAst(fs.readFileSync(new URL('../src/i18n.js', import.meta.url), 'utf8')));
  expect(twice).toEqual([]);
});
it('every source has a name, a secure link and its use in both languages', () => {
  const items = SOURCES.flatMap((g) => { for (const l of ['en', 'ne']) expect(T[l].src[g.id], `${l} ${g.id}`).toBeTruthy(); return g.items; });
  for (const s of items) {
    expect(s.name.en && s.use.en && s.use.ne, s.url).toBeTruthy();
    for (const u of [s.url, s.termsUrl].filter(Boolean)) expect(new URL(u).protocol, u).toBe('https:');
  }
  expect(new Set(items.map((s) => s.url)).size).toBe(items.length);
});
