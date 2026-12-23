import { deltaE, hexToLab } from '../colour';
import { absoluteRect, sceneFrom, type SceneElement, type SceneOp } from './index';

/**
 * MB-05 (FR-4): "Recolour this board". Each shape, plain swatch, page and word takes the nearest
 * colour of the chosen palette. Photographs, products, notes and lines are never touched. A swatch
 * that names a real finish keeps its colour: another colour would be a lie about the finish. Words
 * stay readable: one that would fall below 4.5 to 1 on what is behind it takes the nearest palette
 * colour that does not, or keeps its own. Pure, so the phone and the web show the same preview
 * without a server, offline too.
 */
export interface PaletteColour {
  hex: string;
  /** The family name ("Warm beige"); a recoloured swatch takes it as its name. */
  name: string;
}
export interface Recolour {
  ops: SceneOp[];
  /** Items that take a new colour, and locked items that would have but are kept. */
  changed: number;
  kept: number;
}

export const HEX_COLOUR = /^#[0-9a-f]{6}$/i;

/** WCAG contrast of two hex colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const light = (hex: string) => {
    const c = [1, 3, 5].map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  };
  const [x, y] = [light(a), light(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const READABLE = 4.5;

export function recolour(
  els: readonly SceneElement[],
  palette: readonly PaletteColour[],
  /** What the named colours (ink, sage, white...) look like where the board is drawn. */
  named: Readonly<Record<string, string>>,
): Recolour {
  const colours = palette
    .filter((c) => HEX_COLOUR.test(c.hex))
    .map((c) => ({ hex: c.hex.toLowerCase(), name: c.name, lab: hexToLab(c.hex.toLowerCase()) }));
  const out: Recolour = { ops: [], changed: 0, kept: 0 };
  if (!colours.length) return out;
  const sc = sceneFrom([...els]);
  const hexOf = (v: unknown, fallback: string): string | null =>
    v === 'none'
      ? null
      : typeof v === 'string' && HEX_COLOUR.test(v)
        ? v.toLowerCase()
        : ((named[typeof v === 'string' && v in named ? v : fallback] ?? null)?.toLowerCase() ??
          null);
  const nearest = (hex: string, ok: (c: string) => boolean = () => true) => {
    const lab = hexToLab(hex);
    return colours
      .filter((c) => ok(c.hex))
      .sort((a, b) => deltaE(a.lab, lab) - deltaE(b.lab, lab))[0];
  };
  const locked = (e: SceneElement): boolean => {
    for (let at: SceneElement | undefined = e, n = 0; at && n < 64; n++) {
      if (at.locked) return true;
      at = at.parent_id ? sc.get(at.parent_id) : undefined;
    }
    return false;
  };
  /** The fill each shape and page has once this is done: what words are read against. */
  const fills = new Map<string, string>();
  const set = (e: SceneElement, was: string, next: { hex: string }, props: object) => {
    if (was === next.hex) return;
    if (locked(e)) {
      out.kept += 1;
      return;
    }
    out.changed += 1;
    out.ops.push({ op: 'update', id: e.id, fields: { props: { ...e.props, ...props } } });
  };

  for (const e of els) {
    if (e.type !== 'shape' && e.type !== 'frame' && e.type !== 'swatch') continue;
    if (e.type === 'frame' && (e.props.generated || e.props.slot)) continue;
    const key = e.type === 'swatch' ? 'hex' : 'fill';
    const was = hexOf(e.props[key], e.type === 'frame' ? 'white' : 'sage');
    if (!was) continue;
    fills.set(e.id, was);
    if (e.type === 'swatch' && (e.props.finish || e.props.finish_id)) continue;
    const next = nearest(was)!;
    if (!locked(e)) fills.set(e.id, next.hex);
    set(
      e,
      was,
      next,
      e.type === 'swatch'
        ? { hex: next.hex, name: next.name, family: next.name }
        : { fill: next.hex },
    );
  }
  const paper = named.white ?? '#ffffff';
  for (const e of els) {
    if (e.type !== 'text') continue;
    const was = hexOf(e.props.colour, 'ink');
    if (!was) continue;
    const behind = backgroundOf(sc, e, fills) ?? paper;
    const next = nearest(was, (c) => contrast(c, behind) >= READABLE);
    if (next) set(e, was, next, { colour: next.hex });
  }
  return out;
}

/** The fill under the middle of an item: the topmost shape below it, else the page it is on. */
function backgroundOf(
  sc: ReturnType<typeof sceneFrom>,
  e: SceneElement,
  fills: ReadonlyMap<string, string>,
): string | null {
  const r = absoluteRect(sc, e.id);
  if (!r) return null;
  const [x, y] = [r.x + r.w / 2, r.y + r.h / 2];
  const under = [...sc.values()]
    .filter((o) => {
      if (o.id === e.id || !fills.has(o.id) || o.type === 'swatch') return false;
      if (o.type === 'shape' && (o.parent_id !== e.parent_id || o.z >= e.z)) return false;
      const b = absoluteRect(sc, o.id);
      return !!b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
    })
    // A shape beside the words is nearer to them than the page.
    .sort((a, b) => Number(b.type === 'shape') - Number(a.type === 'shape') || b.z - a.z);
  return under[0] ? fills.get(under[0].id)! : null;
}
