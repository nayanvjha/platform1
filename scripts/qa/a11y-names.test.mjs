// QA-07 AC-2 (OX-8), the part that can be read from source: every touch control on the phone and every
// link, button and form field on the web has a name a screen reader can say, and every web picture
// says what it is (an empty alt is a deliberate "decorative"). The on-screen check with the screen
// reader on a phone is still needed: a source read cannot see what a passed-in child renders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, sources, ts } from './source-words.mjs';

const CONTROL = /^(Pressable|TouchableOpacity|TouchableHighlight|button|a|Link)$/;
const FIELD = /^(TextInput|input|select|textarea)$/;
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
  const visit = (n, inLabel) => {
    let labelled = inLabel;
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
      if (tag === 'img' && !spread && !attr('alt') && !hidden) report('picture');
      // A component whose name ends in Field or Label wraps its child in a <label>.
      if (/^label$|Field$|Label$/.test(tag)) labelled = true;
    }
    ts.forEachChild(n, (c) => visit(c, labelled));
  };
  visit(src, false);
  return out;
}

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
    files.flatMap((f) => unnamed(f.path, f.text)),
    [],
  );
});
