// QA-01 AC-5: every journey script for QA-02 to QA-05 parses with no error.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { parseYaml, validateJourney } from './journey-format.mjs';

const dir = new URL('./journeys/', import.meta.url);

test('J1 to J6 and every other journey script parse with 0 errors', () => {
  const files = readdirSync(dir).filter((f) => f.endsWith('.yaml'));
  for (const id of ['J1', 'J2', 'J3', 'J4', 'J5', 'J6'])
    assert.ok(files.includes(`${id}.yaml`), id);
  for (const file of files) {
    const journey = parseYaml(readFileSync(new URL(file, dir), 'utf8'));
    assert.deepEqual(validateJourney(journey), [], file);
    assert.equal(journey.id, file.replace('.yaml', '').toUpperCase(), file);
  }
});
