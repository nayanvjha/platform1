import {
  partOpBoxMm,
  type CabinetEdges,
  type CabinetPart,
  type PartMaterialLink,
  type PartRole,
  type PartSpec,
  type PartSpecPart,
} from '@tatva/contracts';
import { moduleParts } from '../../modules/parts';
import { freeCabinetFamily, freeCabinetRun, freeCabinetSize } from './families/free-cabinet';
import { partGeometryKey } from './spec-hash';

/**
 * AHS-P09.3: the modelled pieces (table, desk, shelf unit, storage, free cabinet) as rows of the
 * existing cut list (`CabinetPart`, `cutListCsv`'s columns), so one cut list covers runs and pieces.
 * Rows come from the part spec and the AHS-P09.1 links, never the mesh. AHS-P09.2's quantity lines
 * read the same rows (`quantities.ts` imports this module), so the board area of the piece rows is
 * Q-BOARD-AREA by construction.
 *
 * A draft, never production-approved: no nesting, CNC, boring pattern, toolpath or machine file
 * (D-RM-06), no supplier format, no price, no manufacturing or structural claim. A cut-out or bevel
 * is a note in words, never machining data. Run output is unchanged: `cutListCsv` and `runParts`
 * are called, never edited.
 */

/** Roles that are not cut panels (hardware, glass, and a drawer box as one solid tray, AHS-P04.7). */
export const NOT_BOARD: ReadonlySet<PartRole> = new Set([
  'handle',
  'hanging_rod',
  'hinge',
  'slide',
  'dowel',
  'glass',
  'drawer_box',
]);

/** Hardware roles: counted on the hardware list (AHS-P09.2 quantity lines), never cut. */
const HARDWARE_ROLES: ReadonlySet<PartRole> = new Set(['handle', 'hinge', 'slide', 'dowel']);

const NO_EDGES: CabinetEdges = { l1: false, l2: false, w1: false, w2: false };

/** One copy's box size (solid ops only; cuts never grow it) and the copies its arrays make. */
export function copyBox(
  p: PartSpecPart,
): { size: [number, number, number]; copies: number } | null {
  let min: number[] | null = null;
  let max: number[] | null = null;
  let copies = 1;
  for (const op of p.ops) {
    if (op.op === 'array') {
      copies *= op.n;
      continue;
    }
    const b = partOpBoxMm(op);
    if (!b) continue;
    min = min ? min.map((v, i) => Math.min(v, b.min[i]!)) : [...b.min];
    max = max ? max.map((v, i) => Math.max(v, b.max[i]!)) : [...b.max];
  }
  if (!min || !max) return null;
  return { size: [max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!], copies };
}

/** The face of a board part (the box without the board side), longer side first, or null. */
export function boardFace(
  p: PartSpecPart,
): { length: number; width: number; copies: number } | null {
  const b = copyBox(p);
  if (!b || p.board_mm === null) return null;
  const k = b.size.indexOf(p.board_mm);
  if (k < 0) return null;
  const [length, width] = b.size.filter((_, a) => a !== k).sort((x, y) => y - x);
  return { length: length!, width: width!, copies: b.copies };
}

/** True when the stored free cabinet is exactly what its generator writes for its params. */
export function freeCabinetMatch(spec: PartSpec) {
  if (spec.family !== 'free_cabinet' || spec.family_version !== freeCabinetFamily.version)
    return null;
  const { params } = freeCabinetFamily.resolve(spec.params);
  if (!params) return null;
  const gen = freeCabinetFamily.parts(params);
  const key = (p: PartSpecPart) => `${p.id}|${p.role}|${p.board_mm}|${partGeometryKey(p)}`;
  const want = gen.map(key).sort().join('\n');
  return spec.parts.map(key).sort().join('\n') === want ? params : null;
}

/** A part that is not a sheet good (a solid leg, a rail, glass, a drawer tray): role and size only. */
export interface SpecOtherPart {
  object_id: string;
  part_id: string;
  role: PartRole;
  /** One copy's box, largest side first (mm). */
  size_mm: [number, number, number];
  quantity: number;
  /** The face finish id, or the code text, or null when none is chosen. */
  finish: string | null;
}

/** A note in words on a piece or one of its parts (never a size, position or machining figure). */
export interface SpecPartNote {
  object_id: string;
  /** Empty for a note on the whole piece. */
  part_id: string;
  note: string;
}

export interface SpecCutList {
  /** Board rows in the cut list's own shape (`run` is the piece id). */
  parts: CabinetPart[];
  other: SpecOtherPart[];
  notes: SpecPartNote[];
  /** Board parts with no side equal to their board thickness: their face is not known. */
  unmeasured: string[];
  /** True when the rows are the free cabinet's own cabinet cut list (real edge flags). */
  cabinet: boolean;
}

export const EDGES_NOT_RECORDED_NOTE =
  'Banded edges are not recorded for this piece; its edge columns read no until they are.';
const CUT_NOTE = (what: string) => `${what}, size and position to be confirmed by the maker.`;
const BEVEL_NOTE = 'Bevelled or rounded edges, to be confirmed by the maker.';
const UNMEASURED_NOTE =
  'Board part with no side equal to its board thickness; its size is not measured, so it has no row.';

/**
 * Identical board parts of one piece on one row, as the cabinet cut list groups them: six equal
 * shelves are one row with quantity 6. The module column lists the part ids, space separated (a
 * part id holds no space), so every row still traces to its parts.
 */
function groupRows(rows: readonly CabinetPart[]): CabinetPart[] {
  const by = new Map<string, CabinetPart>();
  for (const r of rows) {
    const k = [r.name, r.material, r.thickness_mm, r.length_mm, r.width_mm, r.grain].join('|');
    const had = by.get(k);
    if (had)
      by.set(k, {
        ...had,
        module_id: `${had.module_id} ${r.module_id}`,
        quantity: had.quantity + r.quantity,
      });
    else by.set(k, { ...r });
  }
  return [...by.values()];
}

/** The part ids a piece row was made from (its module column). */
export const rowPartIds = (r: CabinetPart): string[] => r.module_id.split(' ');

/**
 * The cut list of one modelled piece. One row per board part (an array part is one row with
 * quantity n, and identical parts share a row). Length is the larger face side, width the smaller (the spec does not say which axis
 * its grain runs along, so P09.2's convention is kept and a width grain is read as length on the
 * turned face). Thickness is `board_mm`. A family piece records no banded edges, so its edge flags
 * are no and a note says so; a free cabinet that is exactly its generator's output uses the
 * cabinet's own cut list (`moduleParts`), flags included.
 */
export function specCutList(
  objectId: string,
  spec: PartSpec,
  links: readonly PartMaterialLink[] = [],
): SpecCutList {
  const byId = new Map(links.map((l) => [l.part_id, l]));
  const out: SpecCutList = { parts: [], other: [], notes: [], unmeasured: [], cabinet: false };
  const fc = freeCabinetMatch(spec);
  if (fc) {
    const run = freeCabinetRun(fc);
    out.parts = moduleParts(run, run.modules[0]!, freeCabinetSize(fc)).map((r) => ({
      ...r,
      run_id: objectId,
    }));
    out.cabinet = true;
  }
  for (const p of spec.parts) {
    const link = byId.get(p.id);
    const board = !NOT_BOARD.has(p.role) && p.board_mm !== null;
    if (board && !fc) {
      const f = boardFace(p);
      if (!f) {
        out.unmeasured.push(p.id);
        out.notes.push({ object_id: objectId, part_id: p.id, note: UNMEASURED_NOTE });
      } else {
        const label = link?.board_label ?? 'Board, kind not chosen';
        out.parts.push({
          run_id: objectId,
          module_id: p.id,
          name: p.role,
          material: `${label} ${p.board_mm} mm`,
          thickness_mm: p.board_mm!,
          length_mm: f.length,
          width_mm: f.width,
          quantity: f.copies,
          // The cut list knows length grain or none; a width grain is read as length (the face is turned).
          grain: p.grain === 'none' ? 'none' : 'length',
          edges: NO_EDGES,
        });
      }
    }
    if (!board && !HARDWARE_ROLES.has(p.role)) {
      const b = copyBox(p);
      if (b)
        out.other.push({
          object_id: objectId,
          part_id: p.id,
          role: p.role,
          size_mm: [...b.size].sort((x, y) => y - x) as [number, number, number],
          quantity: b.copies,
          finish: link?.face_finish ?? link?.face_code ?? p.finish_id,
        });
    }
    if (board && link?.edge_band.from === 'part') {
      const t = link.edge_band.thickness_um;
      out.notes.push({
        object_id: objectId,
        part_id: p.id,
        note: `Edge band ${link.edge_band.kind.replace('_', ' ')}${t ? `, ${t / 1000} mm thick` : ''}; which edges carry it is to be confirmed.`,
      });
    }
    // A drawer box's own cut is its hollow (one solid tray), not a cut-out, so it has no note.
    if (p.role === 'drawer_box') continue;
    const cuts = p.ops.filter((o) => o.op === 'cut_box' || o.op === 'cut_cyl');
    if (cuts.some((o) => o.op === 'cut_box'))
      out.notes.push({ object_id: objectId, part_id: p.id, note: CUT_NOTE('Cut-out') });
    if (cuts.some((o) => o.op === 'cut_cyl'))
      out.notes.push({ object_id: objectId, part_id: p.id, note: CUT_NOTE('Round cut-out') });
    if (p.ops.some((o) => o.op === 'bevel'))
      out.notes.push({ object_id: objectId, part_id: p.id, note: BEVEL_NOTE });
  }
  if (!fc && out.parts.length) {
    out.parts = groupRows(out.parts);
    out.notes.unshift({ object_id: objectId, part_id: '', note: EDGES_NOT_RECORDED_NOTE });
  }
  return out;
}

/** The board rows of one modelled piece in the cut list's own shape (`CabinetPart`). */
export function specToCabinetParts(
  objectId: string,
  spec: PartSpec,
  links: readonly PartMaterialLink[] = [],
): CabinetPart[] {
  return specCutList(objectId, spec, links).parts;
}
