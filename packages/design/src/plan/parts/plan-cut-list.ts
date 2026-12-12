import {
  CUT_LIST_COLUMNS,
  DRAFT_CUT_LIST_LABEL,
  type PartSpec,
  type PlanCabinetRun,
  type PartMaterialLink,
} from '@tatva/contracts';
import { cutListCsv } from '../../modules/cutlist';
import { runParts } from '../../modules/parts';
import { csvCell } from '../boq';
import { specRuleFindings } from './checks';
import { specCutList, type SpecOtherPart, type SpecPartNote } from './spec-parts';

/**
 * AHS-P09.3: the plan cut list, runs and modelled pieces in one file. Kept apart from
 * `spec-parts.ts` because the layer 1 gate (`specRuleFindings`) reaches the compiler, and the
 * quantity lines (which import `spec-parts.ts`) must import no executor or export code (MAT-06).
 */

/** A modelled piece for the plan cut list. */
export interface CutListPiece {
  object_id: string;
  spec: PartSpec;
  links?: readonly PartMaterialLink[];
}

/** Why a piece has no rows: the layer 1 checks (PS-01 to PS-05 and the compiler) found an error. */
export const NOT_INCLUDED_ERRORS = 'Not included: design has errors.';

/** True when the piece's layer 1 checks (the family rules and the compiler) report no error. */
export function pieceCutListReady(objectId: string, spec: PartSpec): boolean {
  return !specRuleFindings(objectId, spec).some((f) => f.severity === 'error');
}

export const OTHER_PART_COLUMNS = [
  'piece',
  'part',
  'role',
  'size_1_mm',
  'size_2_mm',
  'size_3_mm',
  'quantity',
  'finish',
] as const;

const line = (cells: readonly (string | number)[]) =>
  cells.map((c) => csvCell(String(c))).join(',');

/**
 * The plan cut list. `runs` (the default) is `cutListCsv(runs.flatMap(runParts))`, byte for byte.
 * `all` heads the file with `DRAFT_CUT_LIST_LABEL`, then the same columns with the run rows first and
 * the piece rows after, then sections for parts that are not sheet goods, notes, and pieces not
 * included (a piece with a layer 1 error gives no rows).
 */
export function planCutListCsv(
  runs: readonly PlanCabinetRun[],
  pieces: readonly CutListPiece[] = [],
  scope: 'runs' | 'all' = 'runs',
): string {
  const runRows = runs.flatMap(runParts);
  if (scope === 'runs') return cutListCsv(runRows);
  const rows = [...runRows];
  const other: SpecOtherPart[] = [];
  const notes: SpecPartNote[] = [];
  const excluded: string[] = [];
  for (const piece of pieces) {
    if (!pieceCutListReady(piece.object_id, piece.spec)) {
      excluded.push(piece.object_id);
      continue;
    }
    const c = specCutList(piece.object_id, piece.spec, piece.links);
    rows.push(...c.parts);
    other.push(...c.other);
    notes.push(...c.notes);
  }
  const out = [line([DRAFT_CUT_LIST_LABEL]), cutListCsv(rows).replace(/\r\n$/, '')];
  if (other.length) {
    out.push('', line(['Not sheet goods']), OTHER_PART_COLUMNS.join(','));
    for (const o of other)
      out.push(line([o.object_id, o.part_id, o.role, ...o.size_mm, o.quantity, o.finish ?? '']));
  }
  if (notes.length) {
    out.push('', line(['Notes']), 'piece,part,note');
    for (const n of notes) out.push(line([n.object_id, n.part_id, n.note]));
  }
  if (excluded.length) {
    out.push('', line(['Not included']), 'piece,reason');
    for (const id of excluded) out.push(line([id, NOT_INCLUDED_ERRORS]));
  }
  return `${out.join('\r\n')}\r\n`;
}

/** The header columns of every section `planCutListCsv` writes (for the no-machining check). */
export const PLAN_CUT_LIST_HEADERS: readonly string[] = [
  ...CUT_LIST_COLUMNS,
  ...OTHER_PART_COLUMNS,
  'note',
  'reason',
];
