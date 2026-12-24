import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import {
  filesOf,
  hindiCount,
  hindiEntries,
  JOURNEY_SCREENS,
  report,
  scanSource,
} from './copy-extract.mjs';

test('finds words a person reads and leaves ids, imports and styles alone', () => {
  const { outside } = scanSource(`
    import { X } from 'Some module name';
    const id = 'room_designer';
    const s = { variant: 'body', title: 'Rooms' };
    export const A = () => <View testID="Home Screen Root"><Text>Your rooms</Text>
      <Button label="Save" kind="primary" /><T>{\`Hello \${name}\`}</T></View>;`);
  assert.deepEqual(
    outside.map((o) => o.text),
    ['Rooms', 'Your rooms', 'Save', 'Hello …'],
  );
});

test('words inside localised() are in the catalogue, and keys with no Hindi are counted', () => {
  const r = scanSource(`const C = localised({
    en: { a: 'One thing', b: { c: 'Two things' }, d: (n) => \`\${n} More things\` } as const,
    hi: { b: { c: 'दो' } } });`);
  assert.deepEqual(r, { outside: [], english: 3, noHindi: 2 });
});

test('reports each of the twelve journey screens, and every route exists', () => {
  assert.equal(Object.keys(JOURNEY_SCREENS).length, 12);
  for (const route of Object.values(JOURNEY_SCREENS))
    assert.ok(existsSync(filesOf(route)[0]), route);
  const rows = report();
  assert.equal(rows.length, 12);
  for (const r of rows) assert.ok(r.outside.length + r.english > 0, `${r.screen} has no words`);
});

test('counts at least 150 Hindi entries in the shared parts of the catalogue (AC-2)', () => {
  assert.equal(hindiEntries("const a = { b: 'घर', c: (n) => `${n} कमरे`, d: 'Home' };"), 2);
  const total = Object.values(hindiCount()).reduce((a, b) => a + b, 0);
  assert.ok(total >= 150, `${total} Hindi entries`);
});
