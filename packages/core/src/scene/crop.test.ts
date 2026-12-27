import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { NO_CROP } from '../canvas';
import {
  cropFields,
  cropOf,
  cropPixels,
  insetsFor,
  MIN_WINDOW,
  mirrorInsets,
  moveInsets,
  opacityOf,
  pictureBox,
  pictureKey,
  resizeInsets,
} from './crop';
import { editFields, scaleInsets } from './crop-edit';
import {
  applyOps,
  canvasSvg,
  conflicts,
  copyToClipboard,
  inverseOps,
  pasteAt,
  sceneFrom,
  sceneToYDoc,
  textRuns,
  yDocToElements,
  type SceneElement,
} from './index';

/** SMC-04: crop, flip and opacity maths, and what reaches a drawing. */
const el = (o: Partial<SceneElement> = {}): SceneElement => ({
  id: 'a',
  type: 'image',
  parent_id: null,
  z: 1,
  x: 100,
  y: 50,
  w: 400,
  h: 200,
  rotation: 0,
  props: { file_id: 'f' },
  locked: false,
  version: 1,
  ...o,
});
const crop = { t: 0.25, r: 0.25, b: 0.25, l: 0 };
const PALETTE = {
  ink: '#111',
  muted: '#222',
  accent: '#333',
  sage: '#444',
  clay: '#555',
  sand: '#666',
  sky: '#777',
  rose: '#888',
  white: '#fff',
  paper: '#fff',
  badgeBg: '#000',
  badgeFg: '#eee',
};
const draw = (e: SceneElement, images: Map<string, string | null>) =>
  canvasSvg([e], { x: 0, y: 0, w: 800, h: 600 }, { scale: 1, images, palette: PALETTE });

describe('reading what is stored', () => {
  it('a crop is read only when it is whole, and no cut at all is no crop', () => {
    expect(cropOf({ crop })).toEqual(crop);
    for (const bad of [null, undefined, 'x', { t: 0.1 }, { ...crop, t: NaN }, NO_CROP])
      expect(cropOf({ crop: bad })).toBeNull();
  });
  it('cuts that would leave nothing are held to a tenth of the picture', () => {
    const c = cropOf({ crop: { t: 0, b: 0, l: 0.9, r: 0.9 } })!;
    expect(1 - c.l - c.r).toBeCloseTo(0.1);
  });
  it('opacity is 1 unless it is a number, and stays between 0 and 1', () => {
    expect([{}, { opacity: '0.2' }, { opacity: 0.4 }, { opacity: 7 }].map(opacityOf)).toEqual([
      1, 1, 0.4, 1,
    ]);
  });
});

describe('placing a cropped picture', () => {
  it('the window fills the box and the whole picture lies around it', () => {
    expect(pictureBox({ w: 300, h: 100 }, crop)).toEqual({ x: 0, y: -50, w: 400, h: 200 });
    expect(pictureBox({ w: 300, h: 100 }, null)).toEqual({ x: 0, y: 0, w: 300, h: 100 });
  });
  it('the pixel window stays inside the picture', () => {
    expect(cropPixels({ w: 1000, h: 400 }, crop)).toEqual({
      left: 0,
      top: 100,
      width: 750,
      height: 200,
    });
    const tiny = cropPixels({ w: 3, h: 3 }, { t: 0.9, r: 0, b: 0, l: 0.9 });
    expect(tiny.left + tiny.width).toBeLessThanOrEqual(3);
    expect(tiny.top + tiny.height).toBeLessThanOrEqual(3);
  });
});

describe('moving and sizing the window', () => {
  it('moves without changing size and stops at the edge', () => {
    expect(moveInsets(crop, 0.1, 0.1)).toEqual({ t: 0.35, r: 0.15, b: 0.15, l: 0.1 });
    expect(moveInsets(crop, 5, -5)).toEqual({ t: 0, r: 0, b: 0.5, l: 0.25 });
  });
  it('an edge moves alone; the window never vanishes or leaves the picture', () => {
    expect(resizeInsets(NO_CROP, ['l'], 0.2, 0)).toEqual({ t: 0, r: 0, b: 0, l: 0.2 });
    expect(resizeInsets(NO_CROP, ['l'], 5, 0).l).toBeCloseTo(0.9);
    expect(resizeInsets(NO_CROP, ['r', 'b'], 5, 5)).toEqual(NO_CROP);
  });
  it('with a locked shape both sides follow and the opposite corner stays', () => {
    const c = resizeInsets(NO_CROP, ['l', 't'], 0.5, 0, 1);
    expect(c).toEqual({ t: 0.5, r: 0, b: 0, l: 0.5 });
  });
  it('a shape is centred, or placed at the part worth keeping, the same each time', () => {
    expect(insetsFor(2, 1)).toEqual({ t: 0, r: 0.25, b: 0, l: 0.25 });
    const focus = { x: 0.7, y: 0.2, w: 0.2, h: 0.4 };
    const first = insetsFor(2, 1, focus);
    expect(first).toEqual({ t: 0, r: 0, b: 0, l: 0.5 });
    expect(insetsFor(2, 1, focus)).toEqual(first);
  });
});

describe('applying a crop', () => {
  it('the pixels stay where they are and the box becomes the window', () => {
    const f = cropFields(el(), crop);
    expect(f).toEqual({
      props: { file_id: 'f', crop },
      x: 100,
      y: 100,
      w: 300,
      h: 100,
    });
    // Opening it again and taking the whole picture back gives the first box.
    const again = cropFields(el({ ...f }), NO_CROP);
    expect(again).toEqual({ props: { file_id: 'f', crop: null }, x: 100, y: 50, w: 400, h: 200 });
  });
  it('a flipped picture is cut where the person sees it', () => {
    const shown = { t: 0, r: 0, b: 0, l: 0.5 };
    const f = cropFields(el({ props: { file_id: 'f', flip_x: true } }), shown);
    expect(f.x).toBe(300);
    expect(f.props.crop).toEqual({ t: 0, r: 0.5, b: 0, l: 0 });
    expect(mirrorInsets(f.props.crop as typeof crop, { x: true, y: false })).toEqual(shown);
  });
  it('a turned picture turns the move with it; a product card keeps its box', () => {
    const f = cropFields(el({ rotation: 90 }), { t: 0, r: 0, b: 0, l: 0.5 });
    expect([f.x, f.y, f.w, f.h]).toEqual([100, 250, 200, 200]);
    expect(Object.keys(cropFields(el({ type: 'product' }), crop))).toEqual(['props']);
  });
  it('is one step: undo puts the box and the picture back', () => {
    const before = sceneFrom([el()]);
    const ops = [{ op: 'update' as const, id: 'a', fields: cropFields(el(), crop) }];
    const back = applyOps(applyOps(before, ops), inverseOps(before, ops)).get('a')!;
    expect({ ...back, version: 1 }).toEqual({ ...el(), props: expect.anything() as object });
    expect(cropOf(back.props)).toBeNull();
  });
});

describe('merging and keeping', () => {
  const props = { file_id: 'f', crop, flip_x: true, opacity: 0.5, decor: true };
  it('survives the live document and an older client that does not know the props', () => {
    const doc = new Y.Doc();
    sceneToYDoc(doc, [{ ...el({ props }), hidden: false, file_id: 'f' }]);
    expect(yDocToElements(doc)[0]!.props).toEqual(props);
    // An older client changes one prop it knows by spreading the rest.
    const s = sceneFrom([el({ props })]);
    const old = { op: 'update' as const, id: 'a', fields: { props: { ...props, alt: 'Sofa' } } };
    expect(applyOps(s, [old]).get('a')!.props).toEqual({ ...props, alt: 'Sofa' });
  });
  it('a crop and a move by two people merge; two crops clash', () => {
    const op = { op: 'update' as const, id: 'a', fields: { props } };
    expect(conflicts([op], new Map([['a', new Set(['x'])]]))).toEqual([]);
    expect(conflicts([op], new Map([['a', new Set(['props'])]]))).toEqual([
      { id: 'a', field: 'props' },
    ]);
  });
  it('the clipboard says which canvas it came from', () => {
    const s = sceneFrom([el()]);
    expect(copyToClipboard(s, ['a'], 'doc-1').from_document_id).toBe('doc-1');
    expect(copyToClipboard(s, ['a'])).not.toHaveProperty('from_document_id');
  });
});

describe('drawing', () => {
  const whole = new Map([['f', 'data:whole']]);
  it('the shared viewer places the whole picture behind a window', () => {
    const svg = draw(el({ w: 300, h: 100, props: { file_id: 'f', crop } }), whole);
    expect(svg).toContain('<svg x="100" y="50" width="300" height="100" viewBox="0 0 300 100"');
    expect(svg).toContain('<image x="0" y="-50" width="400" height="200"');
  });
  it('the export draws the cut pixels and never the whole picture', () => {
    const cut = new Map([[pictureKey('f', crop), 'data:cut']]);
    const svg = draw(el({ w: 300, h: 100, props: { file_id: 'f', crop } }), cut);
    expect(svg).toContain('<image x="100" y="50" width="300" height="100"');
    expect(svg).toContain('data:cut');
    // A cut that could not be read is not replaced by the whole picture.
    const lost = new Map<string, string | null>([...whole, [pictureKey('f', crop), null]]);
    const none = draw(el({ props: { file_id: 'f', crop } }), lost);
    expect(none).not.toContain('data:whole');
    expect(none).toContain('Image no longer available');
  });
  it('a flip turns the picture over and leaves the mark and credit readable', () => {
    const svg = draw(
      el({ props: { file_id: 'f', flip_x: true, made_with_ai: true, credit: 'Studio Rao' } }),
      whole,
    );
    const [flipped, rest] = svg.split('</g>', 2);
    expect(flipped).toContain('translate(600 0) scale(-1 1)');
    expect(flipped).not.toContain('Made with Tatva AI');
    expect(rest).toContain('Made with Tatva AI');
    expect(svg).toContain('Studio Rao');
  });
  it('writes the credit inside a picture whose frame would cut the line below it', () => {
    const page = el({ id: 'page', type: 'frame', x: 0, y: 0, w: 800, h: 600, props: {} });
    const place = { ...page, id: 'place', parent_id: 'page', x: 100, y: 100, w: 300, h: 200 };
    const pic = (o: object) =>
      el({
        id: 'pic',
        x: 0,
        y: 0,
        w: 300,
        h: 200,
        props: { file_id: 'f', credit: 'Studio Rao' },
        ...o,
      });
    const at = (els: SceneElement[]) => {
      const svg = canvasSvg(
        els,
        { x: 0, y: 0, w: 800, h: 600 },
        { scale: 1, images: whole, palette: PALETTE },
      );
      return Number(/y="([\d.]+)"[^>]*>Studio Rao/.exec(svg)![1]);
    };
    expect(at([page, place, pic({ parent_id: 'place' })])).toBeLessThan(300);
    expect(at([page, pic({ parent_id: 'page', y: 400 })])).toBeLessThan(600);
    expect(at([page, pic({ parent_id: 'page', y: 100 })])).toBeGreaterThan(300);
    // A frame that does not cut leaves the line where it was.
    expect(
      at([page, { ...place, props: { clip: false } }, pic({ parent_id: 'place' })]),
    ).toBeGreaterThan(300);
  });
  it('opacity fades the picture, never the mark or the credit', () => {
    const svg = draw(
      el({ props: { file_id: 'f', opacity: 0, made_with_ai: true, credit: 'Studio Rao' } }),
      whole,
    );
    const group = /<g opacity="0">(.*?)<\/g>/.exec(svg)![1]!;
    expect(group).toContain('<image');
    expect(group).not.toMatch(/Made with|Studio Rao/);
    expect(svg).toMatch(/Made with Tatva AI/);
    expect(draw(el(), whole)).not.toContain('opacity');
  });
  it('the box behind the mark holds its longest line, and the words stay inside its height', () => {
    const svg = draw(el({ props: { file_id: 'f', made_with_ai: true } }), whole);
    const mark =
      /<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"[^>]*\/><text x="([\d.]+)"[^>]*>Made with Tatva AI<\/text>(.*?)<\/g>/.exec(
        svg,
      )!;
    const [x, y, w, h, textX] = mark.slice(1, 6).map(Number) as [
      number,
      number,
      number,
      number,
      number,
    ];
    // 'Tatva AI concept, not measured' is 14.32 em wide in IBM Plex Sans, drawn at 12.
    expect(x + w).toBeGreaterThanOrEqual(textX + 14.32 * 12);
    const last = Number(/y="([\d.]+)"[^>]*>Tatva AI concept/.exec(mark[6]!)![1]);
    expect(last).toBeLessThan(y + h);
  });
  it('faded words keep their opacity in a PDF', () => {
    const t = el({ type: 'text', props: { text: 'Sofa', opacity: 0.3 } });
    expect(textRuns([t], { x: 0, y: 0, w: 800, h: 600 })[0]!.opacity).toBe(0.3);
  });
});

describe('one crop in progress', () => {
  const box = (c: { t: number; r: number; b: number; l: number }) => [1 - c.l - c.r, 1 - c.t - c.b];
  it('scales about the middle, stops at the picture and at the smallest window', () => {
    const c = { t: 0.25, r: 0.25, b: 0.25, l: 0.25 };
    expect(scaleInsets(c, 0.5)).toEqual({ t: 0.375, r: 0.375, b: 0.375, l: 0.375 });
    expect(scaleInsets(c, 10)).toEqual({ t: 0, r: 0, b: 0, l: 0 });
    expect(Math.min(...box(scaleInsets(c, 0)))).toBeCloseTo(MIN_WINDOW);
    // In a corner it grows away from the edge and keeps its shape.
    expect(scaleInsets({ t: 0, r: 0.8, b: 0.6, l: 0 }, 2)).toEqual({ t: 0, r: 0.6, b: 0.2, l: 0 });
  });
  it('sends nothing when nothing changed, and only the flip when only that did', () => {
    const crop = { t: 0, r: 0, b: 0, l: 0.5 };
    const e = { ...el(), w: 200.4, props: { file_id: 'f', crop } };
    expect(editFields(e, crop, { x: false, y: false })).toBeNull();
    expect(editFields(e, { t: 0, r: 0.5, b: 0, l: 0 }, { x: true, y: false })).toEqual({
      props: { file_id: 'f', crop, flip_x: true },
    });
    const both = editFields(e, { t: 0, r: 0.75, b: 0, l: 0 }, { x: true, y: false })!;
    expect(both.props).toMatchObject({ flip_x: true, crop: { t: 0, r: 0, b: 0, l: 0.75 } });
    expect(both.w).toBeCloseTo(100.2);
  });
  it('a paste lands in the middle of the view with its layout and nesting kept', () => {
    const at = pasteAt(
      [
        { op: 'create', element: { ...el(), id: 'f', x: 5000, y: 5000, w: 100, h: 100 } },
        { op: 'create', element: { ...el(), id: 'c', parent_id: 'f', x: 10, y: 10 } },
        { op: 'create', element: { ...el(), id: 'g', x: 5200, y: 5000, w: 100, h: 100 } },
      ],
      { x: 0, y: 0 },
    );
    expect(at.map((e) => [e.id, e.x, e.y])).toEqual([
      ['f', -150, -50],
      ['c', 10, 10],
      ['g', 50, -50],
    ]);
  });
});
