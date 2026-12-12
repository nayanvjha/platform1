import type { CabinetHardwareLine, PartSpecPart, PlanCabinetRun } from '@tatva/contracts';
import { cabinetHardware, drawerRunnerLengthMm, hingesFor } from '../../modules/hardware';
import { HARDWARE_GENERIC_FIGURES as G } from '../../modules/hardware-generic';
import { CABINET_FIGURES as F, MODULE_LIBRARY, moduleSize } from '../../modules/library';
import type { PartJoin } from './families/types';

/**
 * AHS-P04.5: visual hardware on the AHS-P04.2 and AHS-P04.3 cabinet geometry, at positions taken
 * from the parts already placed. Counts are never decided here: every hinge, channel pair, handle,
 * leg and hanger drawn follows the existing count rules (`hingesFor`, `cabinetHardware`,
 * `wardrobeHardware`), and a test holds the drawn counts equal to the hardware list.
 *
 * - Hinge cups: one `cyl` part per hinged shutter, `array`ed up its hinge edge, inside the
 *   shutter's back face. A joint with its shutter (excluded from G-06). No boring pattern.
 * - Drawer channels: a runner box each side of a drawer (`array` of two), against the carcass
 *   sides, as long as `drawerRunnerLengthMm`; an even stack shares one part. A joint with each
 *   drawer box it carries.
 * - Handles: a bar on the face of each front that has no handle recess. A front that already
 *   carries the AHS-P04.2 recess shows its handle as that recess, so no bar is added.
 * - Legs: one part per floor carcass, a grid of columns under the bottom, behind the plinth.
 * - Wall hangers: one part per wall unit, a body in each top back corner.
 *
 * Every size is a `hardware-generic@1` estimate, for drawing only (D-AHS-12). Nothing here is a
 * fitting, load, strength, safety or manufacturing figure. Off by default: only
 * `cabinetRunGeometry` with `hardware: true` calls it, and only callers behind
 * `features.part_model` compile.
 */

/** A hardware finding. Kept apart from `PartCheckFinding`, whose rule ids are `PS-nn` only. */
export interface HardwareFinding {
  /** HW-GAP-01 count gap; HW-01 cup outside the shutter; HW-02 runner outside the carcass. */
  rule: 'HW-GAP-01' | 'HW-01' | 'HW-02';
  severity: 'warning' | 'error';
  part_id: string | null;
  message: string;
}

export type HardwareItem = CabinetHardwareLine['item'];

/** One placed hardware entry: `n` of `item` shown by `part_id`, or by the front's recess. */
export interface PlacedHardware {
  item: HardwareItem;
  n: number;
  part_id: string | null;
  shown: 'part' | 'recess';
}

export interface ModuleHardware {
  parts: PartSpecPart[];
  joins: PartJoin[];
  placed: PlacedHardware[];
  findings: HardwareFinding[];
}

const BACK = F.back_mm.value;
const LEG_H = F.leg_height_mm.value;

const boxOf = (p: PartSpecPart): [number, number, number] | null =>
  p.ops[0]?.op === 'box' ? p.ops[0].size : null;
const exact = (id: string) => `^${id}$`;

function hw(
  id: string,
  role: PartSpecPart['role'],
  at: [number, number, number],
  ops: PartSpecPart['ops'],
  parent?: string,
): PartSpecPart {
  return {
    id,
    ...(parent ? { parent } : {}),
    role,
    frame: { at, rot_z_deg: 0 },
    ops,
    finish_id: null,
    board_mm: null,
    grain: 'none',
  };
}

/**
 * HW-GAP-01: where common practice would count hinges differently from Tatva's height rule. A
 * shutter wider than `wide_shutter_mm` (estimate) commonly takes an extra hinge; `hingesFor`
 * counts by height only. The count stays Tatva's until a later decision; this only says so.
 */
export function hingeCountGap(
  part_id: string,
  width_mm: number,
  height_mm: number,
  count: number,
): HardwareFinding | null {
  const wide = G.wide_shutter_mm.value;
  if (width_mm <= wide) return null;
  return {
    rule: 'HW-GAP-01',
    severity: 'warning',
    part_id,
    message: `This shutter is ${width_mm} mm wide. Common practice adds a hinge to a shutter over ${wide} mm wide or a heavy one (estimate); Tatva counts ${count} by its ${height_mm} mm height only. The count is unchanged; a professional checks it.`,
  };
}

/**
 * The hardware of one module, in its local frame L (the `moduleSolidParts` frame: x across the
 * front from the left side, y from the wall to the room, z up from the carcass bottom). `parts`
 * are the module's parts as its layer placed them; `bottom_mm` is the carcass height above the
 * floor in the run. `plinth_back_mm`, when given, is the y of the run's plinth back face: a
 * plinth runs in line with the shallowest carcass front of its stretch, so the legs of a deeper
 * module stay behind it.
 */
export function moduleHardware(
  run: PlanCabinetRun,
  moduleId: string,
  parts: readonly PartSpecPart[],
  bottom_mm: number,
  plinth_back_mm?: number,
): ModuleHardware {
  const out: ModuleHardware = { parts: [], joins: [], placed: [], findings: [] };
  const m = run.modules.find((x) => x.id === moduleId);
  if (!m || !MODULE_LIBRARY[m.kind].carcass) return out;
  const wardrobe = run.family === 'wardrobe' && m.kind === 'wardrobe';
  const sliding = wardrobe && run.shutter === 'sliding';
  const sideL = parts.find((p) => p.id === 'side_l');
  const sideR = parts.find((p) => p.id === 'side_r');
  const sideBox = sideL && boxOf(sideL);
  if (!sideL || !sideR || !sideBox) return out;
  const W = sideR.frame.at[0] + sideBox[0];
  const t = run.board_mm;
  const { depth_mm: D, height_mm: H } = moduleSize(m.kind, run.tier, run);

  for (const p of parts) {
    const size = boxOf(p);
    if (!size) continue;
    const [w, th, h] = size;
    const [x, y, z] = p.frame.at;
    const isDoor = p.role === 'door';
    const isFront = p.role === 'front';
    if (!isDoor && !isFront) continue;
    const loft = p.id.startsWith('loft_door');
    const hingeLeft = (x + w / 2) * 2 <= W;

    // Hinges: on every hinged shutter; a sliding wardrobe's own shutters have none (its loft
    // shutters do). The count is `hingesFor` of the shutter height, two on a wardrobe loft
    // shutter, as `wardrobeHardware` counts them.
    if (isDoor && !(sliding && !loft)) {
      const n = wardrobe && loft ? 2 : hingesFor(h);
      const gap = hingeCountGap(p.id, w, h, n);
      if (gap) out.findings.push(gap);
      const r = Math.floor(G.hinge_cup_diameter_mm.value / 2);
      const depth = G.hinge_cup_depth_mm.value;
      const edge = G.hinge_cup_edge_mm.value;
      const id = `${p.id}_hinges`;
      if (depth >= th || 2 * (edge + r) > w) {
        out.findings.push({
          rule: 'HW-01',
          severity: 'error',
          part_id: p.id,
          message: `The ${2 * r} mm hinge cups do not fit inside this ${th} mm shutter, so none are drawn.`,
        });
      } else {
        const off = Math.min(G.hinge_end_offset_mm.value, Math.floor(h / 4));
        const step = n > 1 ? Math.floor((h - 2 * off) / (n - 1)) : 0;
        const cx = hingeLeft ? x + edge : x + w - edge;
        const ops: PartSpecPart['ops'] = [{ op: 'cyl', r, h: depth, axis: 'y', segments: 32 }];
        if (n > 1) ops.push({ op: 'array', n, step: [0, 0, step] });
        out.parts.push(hw(id, 'hinge', [cx - r, y, z + off - r], ops, p.id));
        out.joins.push({ a: exact(id), b: exact(p.id), kind: 'joint' });
        out.placed.push({ item: 'hinge', n, part_id: id, shown: 'part' });
      }
    }

    // Handles: one per front, as the hardware list counts; a sliding shutter's recessed pull is
    // counted per section below, not drawn.
    if (isDoor && sliding && !loft) continue;
    const recessed = p.ops.some((o) => o.op === 'cut_box');
    if (recessed) {
      out.placed.push({ item: 'handle', n: 1, part_id: p.id, shown: 'recess' });
    } else {
      const s = G.handle_section_mm.value;
      const proj = G.handle_projection_mm.value;
      const inset = G.handle_edge_inset_mm.value;
      const id = `${p.id}_handle`;
      const len = Math.min(G.handle_length_mm.value, (isDoor ? h : w) - 2 * s);
      if (len >= s) {
        // A shutter's bar stands up its opening edge, a drawer front's lies across its middle.
        const at: [number, number, number] = isDoor
          ? [hingeLeft ? x + w - inset - s : x + inset, y + th, z + Math.floor((h - len) / 2)]
          : [x + Math.floor((w - len) / 2), y + th, z + Math.floor((h - s) / 2)];
        const sz: [number, number, number] = isDoor ? [s, proj, len] : [len, proj, s];
        out.parts.push(hw(id, 'handle', at, [{ op: 'box', size: sz }], p.id));
        out.joins.push({ a: exact(id), b: exact(p.id), kind: 'contact' });
        out.placed.push({ item: 'handle', n: 1, part_id: id, shown: 'part' });
      }
    }
  }

  // Drawer channels: a runner each side of each drawer box, from the carcass sides, as long as
  // the channel the hardware list names, ending at the drawer box front. Equal boxes at an even
  // pitch (every drawer stack today) share one part, `array`ed up the stack, so a long run keeps
  // under the part cap; any other stack gets a part per drawer.
  const len = drawerRunnerLengthMm(D);
  const rw = G.runner_width_mm.value;
  const boxes = parts
    .filter((p) => p.role === 'drawer_box' && boxOf(p))
    .sort((p, q) => p.frame.at[2] - q.frame.at[2]);
  const stacks: PartSpecPart[][] = [];
  const same = (p: PartSpecPart, q: PartSpecPart) =>
    p.frame.at[1] === q.frame.at[1] && boxOf(p)!.every((v, i) => v === boxOf(q)![i]);
  const pitch = boxes.length > 1 ? boxes[1]!.frame.at[2] - boxes[0]!.frame.at[2] : 0;
  const even = boxes.every(
    (p, k) => same(p, boxes[0]!) && p.frame.at[2] === boxes[0]!.frame.at[2] + k * pitch,
  );
  if (boxes.length > 1 && even && pitch > 0) stacks.push(boxes);
  else stacks.push(...boxes.map((p) => [p]));
  for (const stack of stacks) {
    const first = stack[0]!;
    const [, d, h] = boxOf(first)!;
    const [, y, z] = first.frame.at;
    const y0 = y + d - len;
    const id = stack.length > 1 ? 'runners' : `${first.id}_runners`;
    if (y0 < BACK || y0 + len > BACK + D) {
      out.findings.push({
        rule: 'HW-02',
        severity: 'error',
        part_id: first.id,
        message: `The ${len} mm drawer channels do not fit inside the ${D} mm carcass depth, so none are drawn.`,
      });
      continue;
    }
    const rh = Math.min(G.runner_height_mm.value, h);
    const ops: PartSpecPart['ops'] = [
      { op: 'box', size: [rw, len, rh] },
      { op: 'array', n: 2, step: [W - 2 * t - rw, 0, 0] },
    ];
    if (stack.length > 1) ops.push({ op: 'array', n: stack.length, step: [0, 0, pitch] });
    out.parts.push(hw(id, 'slide', [t, y0, z + Math.floor((h - rh) / 2)], ops, first.id));
    for (const b of stack) out.joins.push({ a: exact(id), b: exact(b.id), kind: 'joint' });
    out.joins.push({ a: exact(id), b: '^side_[lr]$', kind: 'contact' });
    out.placed.push({ item: 'drawer_channel', n: stack.length, part_id: id, shown: 'part' });
  }

  if (run.tier === 'wall') {
    // Two hangers, one in each top back corner, against the side, the back and the top.
    const [hw_, hd, hh] = [
      G.hanger_width_mm.value,
      G.hanger_depth_mm.value,
      G.hanger_height_mm.value,
    ];
    out.parts.push(
      hw(
        'hangers',
        'other',
        [t, BACK, H - t - hh],
        [
          { op: 'box', size: [hw_, hd, hh] },
          { op: 'array', n: 2, step: [W - 2 * t - hw_, 0, 0] },
        ],
      ),
    );
    out.joins.push({ a: '^hangers$', b: '^side_[lr]$', kind: 'contact' });
    out.placed.push({ item: 'wall_hanger', n: 2, part_id: 'hangers', shown: 'part' });
  } else if (bottom_mm >= LEG_H) {
    // Legs: a grid under the carcass bottom, inset from the sides and the back, and from the
    // plinth behind the front (the plinth stands in line with the carcass front). A carcass with
    // no bottom board (an appliance housing) stands its outer legs under its sides.
    const onBottom = parts.some((p) => p.id === 'bottom');
    const nx = m.width_mm >= 900 ? 3 : 2;
    const dia = G.leg_diameter_mm.value;
    const r = Math.floor(dia / 2);
    const inset = G.leg_inset_mm.value;
    const ix = onBottom ? inset : 0;
    const y0 = BACK + inset;
    const plinth = Math.min(BACK + D - F.shutter_mm.value, plinth_back_mm ?? Infinity);
    const y1 = plinth - inset - 2 * r;
    const sx = Math.floor((W - 2 * ix - 2 * r) / (nx - 1));
    out.parts.push(
      hw(
        'legs',
        'leg',
        [ix, y0, -LEG_H],
        [
          { op: 'cyl', r, h: LEG_H, axis: 'z', segments: 16 },
          { op: 'array', n: nx, step: [sx, 0, 0] },
          { op: 'array', n: 2, step: [0, y1 - y0, 0] },
        ],
      ),
    );
    out.joins.push({
      a: '^legs$',
      b: onBottom ? '^bottom$' : '^side_[lr]$',
      kind: 'contact',
      load_path: true,
    });
    out.placed.push({ item: 'leg', n: 2 * nx, part_id: 'legs', shown: 'part' });
  }
  return out;
}

/** Per item: what the hardware list counts, and how much of it is drawn. */
export interface HardwareCount {
  item: HardwareItem;
  counted: number;
  drawn: number;
  /** Handles shown by the front's own recess (AHS-P04.2), not by a part. */
  recess: number;
  /** Counted but not drawn (a sliding track, a recessed pull, a leg under a low carcass). */
  not_drawn: number;
}

/**
 * The run's counts by item. `counted` is `cabinetHardware` for the run, unchanged. Hanging rails
 * are the AHS-P04.3 rail parts already in the run.
 */
export function hardwareCounts(
  run: PlanCabinetRun,
  placed: readonly PlacedHardware[],
  parts: readonly PartSpecPart[],
): HardwareCount[] {
  const counted = new Map<HardwareItem, number>();
  for (const l of cabinetHardware([run]))
    counted.set(l.item, (counted.get(l.item) ?? 0) + l.quantity);
  const rails = parts.filter((p) => p.role === 'hanging_rod').length;
  const items = [...counted.keys()];
  return items.map((item) => {
    const drawn =
      item === 'hanging_rail'
        ? rails
        : placed.filter((p) => p.item === item && p.shown === 'part').reduce((a, p) => a + p.n, 0);
    const recess = placed
      .filter((p) => p.item === item && p.shown === 'recess')
      .reduce((a, p) => a + p.n, 0);
    const c = counted.get(item)!;
    return { item, counted: c, drawn, recess, not_drawn: c - drawn - recess };
  });
}
