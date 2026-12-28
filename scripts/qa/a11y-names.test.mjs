// QA-07 AC-2 (OX-8), the part that can be read from source: every touch control on the phone and every
// link, button and form field on the web has a name a screen reader can say, and every web picture
// says what it is (an empty alt is a deliberate "decorative"). The on-screen check with the screen
// reader on a phone is still needed: a source read cannot see what a passed-in child renders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, sources, ts } from './source-words.mjs';

const CONTROL = /^(Pressable|TouchableOpacity|TouchableHighlight|button|a|Link)$/;
const FIELD = /^(TextInput|input|select|textarea)$/;
const PHONE_PICTURE = /^(Image|ImageBackground|Animated\.Image)$/;
const NAMING = [
  'accessibilityLabel',
  'aria-label',
  'aria-labelledby',
  'accessibilityLabelledBy',
  'title',
];
/** A self-closing child of one of these says nothing by itself. */
const SILENT = /(Icon|Svg|Image|^img$|^View$|ActivityIndicator)/;

export function unnamed(file, text) {
  const src = parse(file, text);
  const out = [];
  const speaks = (el) =>
    (el.children ?? []).some(
      (c) =>
        (ts.isJsxText(c) && c.text.trim() !== '') ||
        (ts.isJsxExpression(c) && c.expression !== undefined) ||
        ((ts.isJsxElement(c) || ts.isJsxFragment(c)) && speaks(c)) ||
        (ts.isJsxSelfClosingElement(c) && !SILENT.test(c.tagName.getText(src))),
    );
  const visit = (n, inLabel, inNamed) => {
    let labelled = inLabel;
    let spoken = inNamed;
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
      const open = ts.isJsxElement(n) ? n.openingElement : n;
      const tag = open.tagName.getText(src);
      const attrs = open.attributes.properties;
      const attr = (name) =>
        attrs.find((a) => ts.isJsxAttribute(a) && a.name.getText(src) === name);
      const spread = attrs.some(ts.isJsxSpreadAttribute);
      // Hidden from screen readers on purpose (a scrim, or a pointer shortcut with another way in).
      const hidden =
        attr('accessible')?.initializer?.getText(src) === '{false}' ||
        attr('aria-hidden') !== undefined;
      const named = spread || hidden || NAMING.some((a) => attr(a) !== undefined);
      const line = src.getLineAndCharacterOfPosition(n.getStart(src)).line + 1;
      const report = (what) => out.push(`${file}:${line} ${what} <${tag}>`);
      if (CONTROL.test(tag) && !named && !(ts.isJsxElement(n) && speaks(n))) report('control');
      // A field is named by its own label, a wrapping <label>, or an id a <label htmlFor> points at.
      const type = attr('type')?.initializer?.getText(src);
      if (FIELD.test(tag) && !named && !labelled && !attr('id') && type !== '"hidden"')
        report('field');
      // A phone picture is spoken by its own name or by the control or card it sits in.
      const aside = attr('importantForAccessibility') ?? attr('accessibilityElementsHidden');
      if (PHONE_PICTURE.test(tag) && !named && !aside && !spoken) report('phone picture');
      if (named || aside || CONTROL.test(tag)) spoken = true;
      if (tag === 'img' && !spread && !attr('alt') && !hidden) report('picture');
      // A component whose name ends in Field or Label wraps its child in a <label>.
      if (/^label$|Field$|Label$/.test(tag)) labelled = true;
    }
    ts.forEachChild(n, (c) => visit(c, labelled, spoken));
  };
  visit(src, false, false);
  return out;
}

/**
 * Phone pictures that say nothing by themselves on purpose, read one by one on 28 Dec 2026: the
 * words beside them, or the card around them in another file, say what they are.
 */
const SPOKEN_ELSEWHERE = {
  'components/ImageGrid.tsx': 2, // inside the grid's named button
  'components/ai/RoomExtraViews.tsx': 1, // "View 2" beside it
  'components/ai-workspace/ReferenceSlots.tsx': 1, // the upload's own progress line
  'components/canvas/BoardCard.tsx': 4, // the cover of a named card
  'components/canvas/BoardMessageCard.tsx': 3, // the pictures of a named card
  'components/editor/BoardCanvas.tsx': 1, // the part outside a crop, a shadow of the named picture
  'components/editor/PresentScreen.tsx': 1, // the source's title beside it
  'components/projects/ProjectThumb.tsx': 1, // the project's name beside it
};

test('the check finds an unnamed control, field and picture, and accepts named ones', () => {
  const bad = unnamed(
    'x.tsx',
    'const a = <><Pressable><Icon /></Pressable><input type="text" /><img src="a" /></>;',
  );
  assert.equal(bad.length, 3);
  assert.deepEqual(
    unnamed(
      'x.tsx',
      'const a = <><Pressable accessibilityLabel="Close"><Icon /></Pressable><button>Save</button>' +
        '<label>Name<input /></label><img src="a" alt="" /></>;',
    ),
    [],
  );
});

test('no control, field or web picture is without a name', () => {
  const files = ['apps/mobile/src/', 'apps/web/src/', 'packages/ui-web/src/']
    .flatMap(sources)
    .filter((f) => f.path.endsWith('.tsx'));
  assert.ok(files.length > 500, `only ${files.length} files read`);
  assert.deepEqual(
    files
      .flatMap((f) => unnamed(f.path, f.text))
      .filter((l) => !(l.includes(' phone picture ') && l.startsWith('apps/mobile/src/'))),
    [],
  );
});

test('a phone picture says what it is, or its words are beside it', () => {
  const phone = sources('apps/mobile/src/').filter((f) => f.path.endsWith('.tsx'));
  const found = {};
  for (const f of phone)
    for (const l of unnamed(f.path, f.text).filter((x) => x.includes(' phone picture '))) {
      const name = l.split(':')[0].replace('apps/mobile/src/', '');
      found[name] = (found[name] ?? 0) + 1;
    }
  assert.deepEqual(found, SPOKEN_ELSEWHERE);
});
