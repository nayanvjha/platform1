// QA-07 AC-8: Tatva's own AI is named "Tatva AI" wherever a person reads it, never "AI" alone, in
// English and in Hindi. This reads every string literal and JSX text of the phone app, the web app and
// the words the server and the shared packages send to them, and fails on a bare "AI". The founder's
// exceptions are a third party's AI and legal text that speaks of AI in general; each line that uses
// one is listed below with its reason, and a new one fails here until a person has read it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sources, words } from './source-words.mjs';

/** "AI" or its Devanagari form, not preceded by "Tatva " and not part of a code (ai_concept). */
export const BARE = /(?<!Tatva[\s\u00a0])(?<![\w-])(AI(?![\w-])|ए\.?आई\.?)/;

const ROOTS = [
  'apps/mobile/src/',
  'apps/web/src/',
  'apps/api/src/',
  'apps/worker/src/',
  'packages/contracts/src/',
  'packages/core/src/',
  'packages/pdf/src/',
  'packages/design/src/',
  'packages/ui-web/src/',
];

/** Lines that may say "AI" alone, and why. Matched as whole strings. */
export const ALLOWED = new Map(
  Object.entries({
    // A third party's AI: another tool, a declared edit, or the outside provider.
    'This picture was made with another AI tool and has no label': 'another tool',
    'Made with AI by another tool': 'another tool',
    "This picture's file says AI was used. Tatva AI did not make it.": 'another tool',
    'Edited with AI by another tool': 'another tool',
    'Edited with AI': 'declared by the professional, not Tatva',
    'Edited or created with AI': 'declared by the professional, not Tatva',
    'AI से एडिट किया या बनाया गया': 'declared by the professional, not Tatva',
    'Edited or created with AI, as declared by the professional': 'declared by the professional',
    'On, but no AI provider key (D-EC-02)': 'the outside provider, staff screen',
    'AI providers': 'the outside providers, staff screen',
    'AI providers: whether a key is set, never the key': 'the outside providers, staff screen',
    'Missing: AI provider key (Gemini) and its adapter': 'the outside provider, staff screen',
    'May use to train AI': 'a source licence term about AI in general',
    'train AI': 'a source licence term about AI in general',
    'The photo looks like AI stock.': 'pictures from any AI, staff screen',
    'AI generated': 'pictures from any AI, staff screen',
    // Legal and privacy wording about AI in general.
    'Your photos and words may be processed outside India by an outside AI service chosen by Tatva.':
      'legal wording, outside provider',
    'An outside AI service chosen by Tatva. Legal text is being finalised; this is a test version.':
      'legal wording, outside provider',
    'Photos and words you use with AI are sent to an outside AI service and may be processed outside India.':
      'legal wording, outside provider',
    // Not shown to a person.
    'AI.tag': 'a key, not a sentence',
    'bare AI': 'the message of the check that refuses a bare "AI"',
  }),
);

/** Files that are developer documentation: the switch registry notes and the API description. */
const NOT_SHOWN = [
  'packages/contracts/src/feature-flags.ts',
  'packages/contracts/src/openapi/document.ts',
  'apps/web/src/components/plan-studio/honesty.ts',
  // Dev builds only: the component kit, with a section named for its folder.
  'apps/mobile/src/app/dev/kit.tsx',
];

export function bare(file, text) {
  return words(file, text).filter((s) => BARE.test(s) && !ALLOWED.has(s));
}

test('the check fails on a bare "AI" and passes the name', () => {
  assert.deepEqual(bare('x.tsx', 'const a = <Text>Ask AI for ideas</Text>;'), ['Ask AI for ideas']);
  assert.deepEqual(bare('x.ts', "const hi = 'एआई से पूछें';"), ['एआई से पूछें']);
  assert.deepEqual(bare('x.ts', "const a = 'Made with Tatva AI'; const b = 'ai_concept';"), []);
});

test('no string a person reads calls Tatva AI just "AI"', () => {
  const files = ROOTS.flatMap(sources).filter((f) => !NOT_SHOWN.includes(f.path));
  assert.ok(files.length > 1000, `only ${files.length} files read`);
  assert.ok(files.some((f) => /copy\.ts$/.test(f.path) && /[\u0900-\u097f]/.test(f.text)));
  assert.deepEqual(
    files.flatMap((f) => bare(f.path, f.text).map((s) => `${f.path}: ${s}`)),
    [],
  );
});
