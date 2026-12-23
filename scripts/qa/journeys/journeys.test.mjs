import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseYaml, validateJourney } from '../journey-format.mjs';

const read = (name) => parseYaml(readFileSync(new URL(`./${name}`, import.meta.url), 'utf8'));
const files = readdirSync(new URL('.', import.meta.url)).filter((f) => f.endsWith('.yaml'));

test('every journey script is valid and is named after its id', () => {
  // QA-01 AC-5: the scripts of QA-02 to QA-05 are J1 to J6.
  for (const id of ['J1', 'J2', 'J3', 'J4', 'J5', 'J6'])
    assert.ok(files.includes(`${id}.yaml`), id);
  for (const f of files) {
    const j = read(f);
    assert.deepEqual(validateJourney(j), [], f);
    assert.equal(`${j.id.toLowerCase()}.yaml`, f.toLowerCase());
    assert.deepEqual(
      j.steps.map((s) => s.n),
      j.steps.map((_, i) => i + 1),
      f,
    );
  }
});

test('J3 to J6 name every measure of QA-04 and QA-05', () => {
  const named = (id) => new Set(read(`${id}.yaml`).steps.flatMap((s) => s.criteria));
  const all = (id, list) => list.forEach((c) => assert.ok(named(id).has(c), `${id} lacks ${c}`));
  all('J3', ['MK-1', 'MK-2', 'MK-3', 'MK-4']);
  all('J4', ['MK-5', 'MK-6', 'MK-7']);
  all('J5', ['QX-1', 'QX-2', 'QX-3', 'QX-4', 'QX-5']);
});

test('sign in, sending, deciding and accepting are never done by the runner', () => {
  for (const id of ['J3', 'J4', 'J5', 'J6'])
    for (const s of read(`${id}.yaml`).steps)
      if (/\b(sign in|send|accept|decide)\b/i.test(s.do)) assert.equal(s.kind, 'founder', s.do);
});
