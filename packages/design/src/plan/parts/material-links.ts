import {
  CabinetCarcass,
  elementSubjectId,
  isColourText,
  type DesignAssetStatus,
  type FinishScheduleFurnitureRow,
  type PartBoardKind,
  type PartEdgeBand,
  type PartMaterialLink,
  type PartRole,
  type PartSpecPart,
  type PlanCabinetRun,
  type PlanScene,
} from '@tatva/contracts';
import { furnitureFinishRows } from '../finish-schedule';
import { CODE_FINISHES, finishById, type FinishInfo } from '../finishes';
import { boardKind } from './board-data';
import { cabinetRunGeometry } from './cabinet-geometry';
import { STOCK_BOARD_MM } from './compile';
import { wardrobeRunGeometry } from './wardrobe-geometry';

/**
 * AHS-P09.1: each part's board, face finish and edge band (doc 22 section 4), from records that
 * already exist. No new material table and no second Material Intelligence:
 * - the face: `PartSpecPart.finish_id` through `finishById` (the finish list) first, else the
 *   text is a W3.01 code; a W3.01 line on `<furnitureId>:<partId>` (else on the piece) adds its
 *   code; with neither, "Choose a finish";
 * - the edge band: the part's own `edge_band`, else `match_face` (it follows the face finish);
 * - a texture: only a material asset that is approved or published, whose right allows display,
 *   is in force and has not expired (MAT-04), checked on every call, never cached.
 * No colour value is ever put in a link (the display colour is the finish's own), no price, no
 * order, and no manufacturing claim.
 */

/** A material texture a caller has read for a finish, with its rights answer (`asset_rights_v`). */
export interface MaterialTextureRight {
  /** The finish id (finish list id) the texture shows. */
  finish_id: string;
  asset_id: string;
  status: DesignAssetStatus;
  /** `asset_rights_v.display`: the right allows display. */
  display: boolean;
  /** `asset_rights_v.current`: the right is in force (started, not ended, not revoked). */
  current: boolean;
  /** The last calendar day (India) the right covers, or null when open-ended. */
  expires_on: string | null;
}

/** One W3.01 line on an `element` subject, as the caller read it. */
export interface MaterialSpecLine {
  subject_id: string;
  line_id: string;
  /** The line's code (maker SKU, variant code or colour code), when it has one. */
  code: string | null;
}

export interface MaterialLinkContext {
  /** The piece's furniture id (for the W3.01 subject ids); omitted for a run. */
  furniture_id?: string;
  /** The finish list (the catalogue's, else the code list). */
  finishes?: readonly FinishInfo[];
  spec_lines?: readonly MaterialSpecLine[];
  textures?: readonly MaterialTextureRight[];
  /** Today as an ISO date (India), for `expires_on`; without it only `current` is used. */
  today?: string;
}

export const CHOOSE_FINISH_LABEL = 'Choose a finish';
export const IMAGE_RIGHT_EXPIRED = 'Image right expired; the flat finish colour is shown.';
export const IMAGE_NOT_PERMITTED =
  'No recorded right to show this image; the flat finish colour is shown.';

const DEFAULT_BAND: PartEdgeBand = { kind: 'match_face', thickness_um: null, code: null };
const SHOWABLE: ReadonlySet<DesignAssetStatus> = new Set(['approved', 'published']);
/** Roles that are not cut from a board (hardware, glass): no board kind, no stock check. */
const NOT_BOARD: ReadonlySet<PartRole> = new Set([
  'handle',
  'hanging_rod',
  'hinge',
  'slide',
  'dowel',
  'glass',
]);

const inForce = (t: MaterialTextureRight, today: string | undefined) =>
  t.current && (t.expires_on === null || today === undefined || t.expires_on >= today);

/** The texture answer for one finish: shown, or why not (MAT-04). */
export function textureRights(
  finishId: string | null,
  textures: readonly MaterialTextureRight[],
  today?: string,
): Pick<PartMaterialLink, 'texture_asset_id' | 'rights_state' | 'rights_note'> {
  const mine = finishId
    ? textures
        .filter((t) => t.finish_id === finishId)
        .sort((a, b) => (a.asset_id < b.asset_id ? -1 : a.asset_id > b.asset_id ? 1 : 0))
    : [];
  if (!mine.length)
    return { texture_asset_id: null, rights_state: 'no_texture', rights_note: null };
  const ok = mine.find((t) => SHOWABLE.has(t.status) && t.display && inForce(t, today));
  if (ok) return { texture_asset_id: ok.asset_id, rights_state: 'shown', rights_note: null };
  const expired = mine.some((t) => SHOWABLE.has(t.status) && t.display && !inForce(t, today));
  return expired
    ? { texture_asset_id: null, rights_state: 'expired', rights_note: IMAGE_RIGHT_EXPIRED }
    : { texture_asset_id: null, rights_state: 'not_permitted', rights_note: IMAGE_NOT_PERMITTED };
}

function linkOf(
  p: PartSpecPart,
  board: PartBoardKind | null,
  ctx: MaterialLinkContext,
  lines: ReadonlyMap<string, MaterialSpecLine>,
): PartMaterialLink {
  const list = ctx.finishes ?? CODE_FINISHES;
  const finish = finishById(p.finish_id, list);
  const ownLine =
    ctx.furniture_id === undefined
      ? undefined
      : (lines.get(elementSubjectId(ctx.furniture_id, p.id)) ?? lines.get(ctx.furniture_id));
  // A part's own text that is not a finish id is a W3.01 code, unless it is a colour (PS-09).
  const ownCode =
    !finish && p.finish_id !== null && !isColourText(p.finish_id) ? p.finish_id : null;
  const face_code = ownCode ?? ownLine?.code ?? null;
  const face_state = finish ? 'finish' : face_code ? 'code' : 'choose';
  const band = p.edge_band ?? DEFAULT_BAND;
  const isBoard = !NOT_BOARD.has(p.role);
  const stock =
    p.board_mm === null || !isBoard
      ? null
      : (board ? boardKind(board).thicknesses_mm : STOCK_BOARD_MM).includes(p.board_mm);
  return {
    part_id: p.id,
    role: p.role,
    board: isBoard ? board : null,
    board_label: isBoard && board ? boardKind(board).label : null,
    board_mm: p.board_mm,
    board_stock: stock,
    face_state,
    face_finish: finish ? finish.id : null,
    face_label: finish ? finish.label : face_code ? `Code ${face_code}` : CHOOSE_FINISH_LABEL,
    face_code,
    spec_line_id: ownLine?.line_id ?? null,
    edge_band: {
      ...band,
      from: p.edge_band ? 'part' : 'default',
      finish_id: band.kind === 'match_face' && finish ? finish.id : null,
    },
    ...textureRights(finish?.id ?? null, ctx.textures ?? [], ctx.today),
  };
}

const lineMap = (lines: readonly MaterialSpecLine[] = []) => {
  const m = new Map<string, MaterialSpecLine>();
  // The first line per subject wins (the caller orders them; the service by created time).
  for (const l of lines) if (!m.has(l.subject_id)) m.set(l.subject_id, l);
  return m;
};

/**
 * The links of a modelled piece's parts, in part order. A free-standing piece names no board kind
 * yet, so `board` is null and the thickness is checked against the common stock list.
 */
export function materialLinks(
  spec: { parts: readonly PartSpecPart[] },
  ctx: MaterialLinkContext = {},
): PartMaterialLink[] {
  const lines = lineMap(ctx.spec_lines);
  return spec.parts.map((p) => linkOf(p, null, ctx, lines));
}

/** Roles cut from the run's carcass board; fronts, backs and fillers are not (doc 22 section 2). */
const CARCASS_ROLES: ReadonlySet<PartRole> = new Set(['side', 'top', 'bottom', 'shelf', 'rail']);

/**
 * The links of every panel of a cabinet or wardrobe run, in the run frame's part order (`m<k>_`
 * ids, as `cabinetRunGeometry`). Carcass panels take the run's carcass board; fronts carry the
 * run's shutter finish (as `moduleSolidParts` sets it). Empty when the run cannot be drawn.
 */
export function runMaterialLinks(
  run: PlanCabinetRun,
  ctx: Omit<MaterialLinkContext, 'furniture_id'> = {},
): PartMaterialLink[] {
  const g =
    run.family === 'wardrobe'
      ? wardrobeRunGeometry(run, { visual: false })
      : cabinetRunGeometry(run, { visual: false });
  if (!g.parts) return [];
  const carcass = CabinetCarcass.parse(run.carcass);
  const lines = lineMap();
  return g.parts.map((p) =>
    linkOf(p, CARCASS_ROLES.has(p.role) ? carcass : null, { ...ctx, spec_lines: [] }, lines),
  );
}

/**
 * AHS-P09.1 (doc 22 section 5): the furniture section of the finish schedule. The rows are
 * `furnitureFinishRows` (AHS-P05.7), each with its face state and W3.01 code from `materialLinks`,
 * so the schedule and the links never disagree. No colour value, no price.
 */
export function furnitureScheduleRows(
  scene: Pick<PlanScene, 'furniture' | 'levels'>,
  opts: { finishes?: readonly FinishInfo[]; spec_lines?: readonly MaterialSpecLine[] } = {},
): FinishScheduleFurnitureRow[] {
  const links = new Map<string, PartMaterialLink>();
  for (const f of scene.furniture)
    if (f.part_spec)
      for (const l of materialLinks(f.part_spec, {
        furniture_id: f.id,
        ...(opts.finishes ? { finishes: opts.finishes } : {}),
        ...(opts.spec_lines ? { spec_lines: opts.spec_lines } : {}),
      }))
        links.set(elementSubjectId(f.id, l.part_id), l);
  return furnitureFinishRows(scene, opts.finishes ? { finishes: opts.finishes } : {}).map((r) => {
    const l = links.get(r.ref);
    return { ...r, face_state: l?.face_state ?? 'choose', face_code: l?.face_code ?? null };
  });
}
