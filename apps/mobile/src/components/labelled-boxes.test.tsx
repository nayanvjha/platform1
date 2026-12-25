import fs from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react-native';
import ts from 'typescript';
import { TotalsBand } from '@/components/project-record/parts';

/**
 * TalkBack walk, 25 Dec 2026: a plain box with a spoken name takes the reading stop, and the plain
 * words inside it are then passed over ("Tatva AI concept, not measured" was never read). A box that
 * holds words may carry a name only when it is one stop (`accessible`), has a role that names a set
 * of choices, or its name says the words itself (listed here, each checked by hand).
 */
const SAYS_ITS_WORDS = new Set([
  'components/ai/RedesignProducts.tsx',
  'components/ai/RoomPhoto.tsx',
  'components/canvas/CanvasImage.tsx',
  'components/messaging/EnquiryScreen.tsx',
  'components/messaging/ProjectShareSheet.tsx',
  'components/products/ProductCompareScreen.tsx',
  'components/studio/ProjectPhotos.tsx',
  // The moodboard page: each item says its own name, and Layers lists them all.
  'components/canvas/SceneView.tsx',
  // The name is the 3D model's; its waiting line is also said by the page's own status.
  'components/plans/Plan3DViewer.tsx',
  // Two chat sides: "You: ..." says the message.
  'components/ai-workspace/ChatPanel.tsx',
]);
const SETS = /radiogroup|tablist|toolbar|progressbar|image|list/;
const WORDS = /^(Text|WsText)$/;
const CONTROL = /Pressable|Button|Chip|Tile|TouchableOpacity/;

function boxesHidingWords(file: string): number[] {
  const src = ts.createSourceFile(
    file,
    fs.readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found: number[] = [];
  const looseWords = (n: ts.Node): boolean => {
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
      const tag = (ts.isJsxElement(n) ? n.openingElement : n).tagName.getText();
      if (WORDS.test(tag)) return true;
      if (CONTROL.test(tag)) return false;
    }
    return ts.forEachChild(n, (k) => looseWords(k) || undefined) ?? false;
  };
  const visit = (n: ts.Node) => {
    if (ts.isJsxElement(n)) {
      const open = n.openingElement;
      const tag = open.tagName.getText();
      const attr = (name: string) =>
        open.attributes.properties.find((a) => a.name?.getText() === name)?.getText();
      if (
        /View$/.test(tag) &&
        attr('accessibilityLabel') &&
        !attr('accessible') &&
        !SETS.test(attr('accessibilityRole') ?? '') &&
        n.children.some(looseWords)
      )
        found.push(src.getLineAndCharacterOfPosition(open.getStart()).line + 1);
    }
    ts.forEachChild(n, visit);
  };
  visit(src);
  return found;
}

function screens(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return screens(p);
    return e.name.endsWith('.tsx') && !e.name.includes('.test.') ? [p] : [];
  });
}

it('lets a screen reader reach the words inside every named box', () => {
  const root = path.resolve(__dirname, '..');
  const files = screens(root);
  expect(files.length).toBeGreaterThan(300);
  const hiding = files
    .filter((f) => !SAYS_ITS_WORDS.has(path.relative(root, f)))
    .flatMap((f) => boxesHidingWords(f).map((l) => `${path.relative(root, f)}:${l}`));
  expect(hiding).toEqual([]);
});

it("reads each of a quote's totals as one phrase, with nothing around them taking their place", async () => {
  await render(
    <TotalsBand
      by="Oakline"
      gst={{ gst_mode: null, gst_rate_percent: null }}
      totals={{ subtotal_paise: 600000, gst_paise: null, total_paise: 600000 }}
    />,
  );
  const said = screen
    .getAllByLabelText(/, /)
    .map((n) => String(n.props.accessibilityLabel).replace(/\u00a0/g, ' '));
  expect(said).toHaveLength(3);
  expect(said[0]).toMatch(/, Rs 6,000/);
  expect(said[2]).toMatch(/, Rs 6,000/);
  expect(screen.getByTestId('totals').props.accessibilityLabel).toBeUndefined();
});
