import type { PartBoardKind, PartEdgeBandKind } from '@tatva/contracts';
import { CABINET_FIGURES, CARCASS_LABEL } from '../../modules/library';
import type { FigureBasis } from '../india/sources';

/**
 * AHS-P09.1 (D-AHS-12, compliant alternative): Tatva's own generic board and edge-band data,
 * `boards@1`. Every value is a Tatva estimate from common Indian trade practice, labelled with its
 * basis. No maker's catalogue or price list was copied, no brand is named, and no product photo
 * or texture is held. The Indian Standards that grade these boards were not read for their size
 * tables (they are paid documents), so none is cited as a source. Licensed catalogue data is a
 * later upgrade; this file records no licence and no clearance.
 *
 * Boards and edge bands only. Hardware (hinges, runners, handles) is not here: AHS-P04.5 keeps its
 * own generic hardware data in a separate module.
 *
 * Thicknesses are a subset of the compiler's `STOCK_BOARD_MM` (the one PS-10 list; a test checks
 * it), and the sheet size is `CABINET_FIGURES.sheet_mm`, never a second copy.
 */
export const BOARD_DATA_VERSION = 'boards@1' as const;

const est = (reason: string): FigureBasis => ({
  source_id: 'tatva-assumption',
  reason: `estimate: ${reason}`,
});

export interface BoardKindData {
  kind: PartBoardKind;
  label: string;
  /** Stock thicknesses in whole mm, thinnest first. */
  thicknesses_mm: readonly number[];
  /** Sheet length and width in mm (the common 8 by 4 ft sheet for every board here). */
  sheet_mm: readonly [number, number];
  basis: FigureBasis;
}

const SHEET = CABINET_FIGURES.sheet_mm.value;

export const BOARD_KINDS: readonly BoardKindData[] = [
  {
    kind: 'bwp_ply',
    label: CARCASS_LABEL.bwp_ply,
    thicknesses_mm: [6, 9, 12, 16, 18, 19, 25],
    sheet_mm: SHEET,
    basis: est(
      'boiling-water-proof plywood thicknesses commonly stocked by Indian timber dealers; no maker sheet read',
    ),
  },
  {
    kind: 'mr_ply',
    label: CARCASS_LABEL.mr_ply,
    thicknesses_mm: [4, 6, 9, 12, 16, 18, 19],
    sheet_mm: SHEET,
    basis: est(
      'moisture-resistant plywood thicknesses commonly stocked by Indian timber dealers; no maker sheet read',
    ),
  },
  {
    kind: 'hdhmr',
    label: CARCASS_LABEL.hdhmr,
    thicknesses_mm: [6, 9, 12, 16, 18, 25],
    sheet_mm: SHEET,
    basis: est(
      'high-density high-moisture-resistance board thicknesses common in Indian modular kitchens; no maker sheet read',
    ),
  },
  {
    kind: 'particle_board',
    label: CARCASS_LABEL.particle_board,
    thicknesses_mm: [9, 12, 16, 18, 25],
    sheet_mm: SHEET,
    basis: est(
      'pre-laminated particle board thicknesses common in Indian flat-pack and modular work; no maker sheet read',
    ),
  },
  {
    kind: 'mdf',
    label: 'MDF board',
    thicknesses_mm: [3, 4, 6, 9, 12, 15, 16, 18, 25],
    sheet_mm: SHEET,
    basis: est(
      'medium-density fibreboard thicknesses common in Indian trade; not a cabinet carcass option yet; no maker sheet read',
    ),
  },
];

/** The generic data for a board kind (every kind in `PartBoardKind` has one; a test checks it). */
export function boardKind(kind: PartBoardKind): BoardKindData {
  return BOARD_KINDS.find((b) => b.kind === kind)!;
}

export interface EdgeBandKindData {
  kind: PartEdgeBandKind;
  label: string;
  /** Common tape thicknesses in whole micrometres (450 is 0.45 mm); empty for `match_face`. */
  thicknesses_um: readonly number[];
  basis: FigureBasis;
}

export const EDGE_BAND_KINDS: readonly EdgeBandKindData[] = [
  {
    kind: 'match_face',
    label: 'Matching edge band (follows the face finish)',
    thicknesses_um: [],
    basis: est(
      'doc 22 section 4: the edge band follows the face finish unless a part overrides it',
    ),
  },
  {
    kind: 'pvc',
    label: 'PVC edge band',
    thicknesses_um: [450, 800, 1_000, 2_000],
    basis: est(
      'PVC tape thicknesses in common use on Indian modular furniture (thin on carcass edges, 1 to 2 mm on fronts); no maker sheet read',
    ),
  },
  {
    kind: 'abs',
    label: 'ABS edge band',
    thicknesses_um: [1_000, 2_000],
    basis: est('ABS tape thicknesses in common use on fronts; no maker sheet read'),
  },
  {
    kind: 'veneer_tape',
    label: 'Veneer edge tape',
    thicknesses_um: [500],
    basis: est('natural veneer tape is commonly about 0.5 mm thick; no maker sheet read'),
  },
];

export function edgeBandKind(kind: PartEdgeBandKind): EdgeBandKindData {
  return EDGE_BAND_KINDS.find((b) => b.kind === kind)!;
}
