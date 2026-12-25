// QA-08 FR-6: every surface that shows a Tatva AI concept carries the label; one without it is flagged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scan, SURFACES } from './label-scan.mjs';

const root = new URL('../../', import.meta.url);
const read = (file) => readFileSync(decodeURIComponent(new URL(file, root).pathname), 'utf8');
const missing = (reader) => scan(reader).filter((r) => !r.ok);

test('every surface says it, in the words of the one label', () => {
  assert.deepEqual(missing(read), []);
});

test('a surface that stops drawing it is flagged, whichever one it is', () => {
  for (const [surface, file, draws] of SURFACES) {
    const without = (f) => (f === file ? read(f).replace(new RegExp(draws, 'g'), ' ') : read(f));
    assert.ok(
      missing(without).some((r) => r.surface === surface),
      `${surface} went unnoticed`,
    );
  }
});

test('an import, a comment or other words do not count, and neither does a file that is gone', () => {
  const [surface, file] = SURFACES[0];
  for (const text of [
    "import { AI_CONCEPT_LABEL } from '@tatva/contracts';",
    '/* <WsText>{AI_CONCEPT_LABEL}</WsText> */\n// <WsText>{AI_CONCEPT_LABEL}</WsText>',
    '<WsText>Made with Tatva AI</WsText>',
  ])
    assert.ok(missing((f) => (f === file ? text : read(f))).some((r) => r.surface === surface));
  const gone = (f) => {
    if (f === file) throw new Error('ENOENT');
    return read(f);
  };
  assert.ok(missing(gone).some((r) => r.surface === surface));
});
