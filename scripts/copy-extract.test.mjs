import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { filesOf, hindiCount, JOURNEY_SCREENS, report, scanSource } from './copy-extract.mjs';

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

test('a catalogue id is in the catalogue, not a word typed on the screen', () => {
  const r =
    scanSource(`const C = catalogued({ title: 'create.title', alone: 'create.plan.title_alone' });
    const n = t('nav.inbox.unread', { n: 2 });`);
  assert.deepEqual(r, { outside: [], english: 3, noHindi: 1 });
});

test('counts at least 153 Hindi entries in the shared namespaces, none reviewed yet (AC-2)', () => {
  assert.deepEqual(
    hindiCount([
      { namespace: 'a', hi: 'घर', review: 'reviewed' },
      { namespace: 'a', hi: 'Verified', review: 'draft' },
      { namespace: 'a', review: 'draft' },
    ]),
    { a: { hindi: 1, reviewed: 1 } },
  );
  const counts = hindiCount();
  assert.deepEqual(Object.keys(counts).sort(), [
    'ai',
    'create',
    'errors',
    'home',
    'job',
    'journey',
    'labels',
    'nav',
    'quote',
    'states',
  ]);
  // 153 is what these words counted before they moved here from the phone's own files.
  const total = Object.values(counts).reduce((n, c) => n + c.hindi, 0);
  assert.ok(total >= 153, `${total} Hindi entries`);
  assert.ok(Object.values(counts).every((c) => c.reviewed === 0));
});
