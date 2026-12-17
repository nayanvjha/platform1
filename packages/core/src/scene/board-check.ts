import { deltaE, hexToLab } from '../colour';
import {
  buildPalette,
  colourDistance,
  colourWord,
  NEAR_DISTANCE,
  PALETTE_MIN,
  type PaletteChip,
} from './interior';

/**
 * SMC-09 (F-65): "Check this board". A pure, deterministic reading of one canvas: it takes facts and
 * rules, returns findings, and does no I/O. It never moves, adds, removes or scores anything, and
 * every number a person sees comes from a finding's `facts`.
 */
export const BOARD_CHECK_RULES_VERSION = 'board-check-1';

/**
 * PROPOSED (D-SMC-09): the CIELAB delta E 1976 above which an item's main colour is called off the
 * board's palette. An estimate until the SMC-27 baseline sets it.
 */
export const OFF_PALETTE_DELTA_E = 25;

/** Findings returned at most; the rest are counted in `left_out`, never dropped in silence. */
export const BOARD_FINDINGS_MAX = 200;

export const BOARD_FINDING_KINDS = [
  'off_palette',
  'duplicate_image',
  'missing_essential',
  'cannot_check_essential',
  'no_credit',
  'tatva_ai_unlabelled',
  'declared_ai_unlabelled',
  'product_unavailable',
] as const;
export type BoardFindingKind = (typeof BOARD_FINDING_KINDS)[number];

export type BoardCheckArea =
  'colours' | 'duplicates' | 'essentials' | 'credits' | 'tatva_ai_labels' | 'catalogue';

export interface BoardElementFact {
  id: string;
  /** Any element type, so a later type (SMC-21 `decor`) needs no change here. */
  type: string;
  parent_id?: string | null;
  hidden?: boolean;
  file_id?: string | null;
  product_id?: string | null;
  /** A product card whose picture the maker has since withdrawn. */
  picture_withdrawn?: boolean;
  made_with_ai?: boolean;
  /** A Tatva AI picture's own marker (`props.generated`). */
  generated?: boolean;
  credit?: string | null;
  /** The picture came from someone else (a published idea, a collection, a library design). */
  third_party?: boolean;
  hex?: string | null;
  /** SMC-21 decoration: never a colour source, a duplicate or an essential. Its rights still count. */
  decor?: boolean;
  /** SMC-21 picture frame: a design token, so never read as the item's colour. */
  frame_style?: string | null;
}

export interface BoardFileFact {
  source_kind: string;
  rights_present: boolean;
  /** The 64-bit perceptual hash as a decimal string (signed, as PostgreSQL sends a bigint). */
  phash?: string | null;
  colours?: readonly { hex: string; weight: number }[];
  /** SMC-07 `file_provenance`; absent until it exists, and then the rule is skipped. */
  declared_ai?: boolean;
}

export interface BoardProductFact {
  category: string | null;
  visible: boolean;
}

export interface BoardEssentialSlot {
  slot: string;
  label: string;
  /** Empty: the catalogue has no category for it, so it cannot be checked (never "missing"). */
  categories: readonly string[];
}

export interface BoardFacts {
  elements: readonly BoardElementFact[];
  files: ReadonlyMap<string, BoardFileFact>;
  products: ReadonlyMap<string, BoardProductFact>;
  room_type: string | null;
}

export interface BoardCheckRules {
  off_palette_delta_e: number;
  phash_hamming_max: number;
  essentials: Readonly<Record<string, readonly BoardEssentialSlot[]>>;
}

export interface BoardFinding {
  id: string;
  kind: BoardFindingKind;
  element_ids: string[];
  facts: Record<string, string | number>;
}

export interface BoardCheck {
  findings: BoardFinding[];
  left_out: number;
  palette: PaletteChip[];
  palette_source: 'swatches' | 'images' | null;
  /** Items whose catalogue category is known, and items with none (never guessed). */
  counted: number;
  not_counted: number;
  /** The rules that ran, so an empty result names only those. */
  checked: BoardCheckArea[];
  rules_version: string;
}

const LIGHTING: BoardEssentialSlot = { slot: 'lighting', label: 'Lighting', categories: [] };
const CURTAINS: BoardEssentialSlot = { slot: 'curtains', label: 'Curtains', categories: [] };
const BEDROOM: readonly BoardEssentialSlot[] = [
  { slot: 'bed', label: 'Bed', categories: ['bed', 'cot'] },
  { slot: 'storage', label: 'Storage', categories: ['wardrobe', 'dresser', 'cabinet'] },
  { slot: 'bedside', label: 'Bedside table', categories: ['side_table'] },
  LIGHTING,
  CURTAINS,
];

/**
 * PROPOSED: what a room usually needs, by room type. Staff replace it with the setting
 * `canvas.board_check_essentials`. `other` has no list on purpose.
 */
export const BOARD_ESSENTIALS_DEFAULT: Readonly<Record<string, readonly BoardEssentialSlot[]>> = {
  living: [
    { slot: 'seating', label: 'Seating', categories: ['sofa', 'chair', 'bench'] },
    { slot: 'rug', label: 'Rug', categories: ['rug'] },
    {
      slot: 'storage',
      label: 'Storage',
      categories: ['tv_unit', 'cabinet', 'bookshelf', 'console_table'],
    },
    LIGHTING,
  ],
  bedroom: BEDROOM,
  master_bedroom: BEDROOM,
  kids_bedroom: [
    { slot: 'bed', label: 'Bed', categories: ['bed', 'cot'] },
    { slot: 'storage', label: 'Storage', categories: ['wardrobe', 'dresser', 'cabinet'] },
    { slot: 'study_desk', label: 'Study desk', categories: ['desk'] },
    LIGHTING,
  ],
  kitchen: [
    { slot: 'base_units', label: 'Base units', categories: ['kitchen_base'] },
    { slot: 'wall_units', label: 'Wall units', categories: ['kitchen_wall'] },
    { slot: 'appliances', label: 'Appliances', categories: ['appliance'] },
    LIGHTING,
  ],
  dining: [
    { slot: 'table', label: 'Dining table', categories: ['dining_table', 'dining_set'] },
    {
      slot: 'seating',
      label: 'Dining seating',
      categories: ['dining_chair', 'dining_set', 'chair', 'bench'],
    },
    LIGHTING,
  ],
  bathroom: [{ slot: 'vanity', label: 'Vanity', categories: ['vanity'] }, LIGHTING],
  balcony: [{ slot: 'seating', label: 'Seating', categories: ['chair', 'bench'] }, LIGHTING],
  study: [
    { slot: 'desk', label: 'Desk', categories: ['desk'] },
    { slot: 'seating', label: 'Chair', categories: ['chair'] },
    { slot: 'storage', label: 'Storage', categories: ['bookshelf', 'cabinet'] },
    LIGHTING,
  ],
  pooja: [{ slot: 'pooja_unit', label: 'Pooja unit', categories: ['pooja_unit'] }, LIGHTING],
  foyer: [
    { slot: 'shoe_storage', label: 'Shoe storage', categories: ['shoe_rack', 'cabinet'] },
    { slot: 'surface', label: 'Console or bench', categories: ['console_table', 'bench'] },
    LIGHTING,
  ],
  utility: [
    { slot: 'storage', label: 'Storage', categories: ['cabinet', 'kitchen_base'] },
    { slot: 'appliances', label: 'Appliances', categories: ['appliance'] },
  ],
};

const HEX = /^#[0-9a-f]{6}$/i;
/** Types that are an item on the board but carry no category, so essentials say "not counted". */
const NO_CATEGORY = new Set(['image', 'swatch', 'text', 'sticky', 'video', 'plan_snapshot']);
const round1 = (n: number) => Math.round(n * 10) / 10;
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export const isDecoration = (e: Pick<BoardElementFact, 'type' | 'decor'>) =>
  e.type === 'decor' || e.decor === true;

/** The elements a person can see: not hidden, and not inside a hidden frame or group. */
function visibleOnly(elements: readonly BoardElementFact[]): BoardElementFact[] {
  const all = new Map(elements.map((e) => [e.id, e]));
  const hidden = (e: BoardElementFact): boolean => {
    const seen = new Set<string>();
    let at: BoardElementFact | undefined = e;
    while (at && !seen.has(at.id)) {
      if (at.hidden) return true;
      seen.add(at.id);
      at = at.parent_id ? all.get(at.parent_id) : undefined;
    }
    return false;
  };
  return elements.filter((e) => !hidden(e)).sort(byId);
}

const topColour = (f: BoardFileFact | undefined): string | null => {
  const ok = (f?.colours ?? []).filter((c) => HEX.test(c.hex) && c.weight > 0);
  if (!ok.length) return null;
  return [...ok]
    .sort((a, b) => b.weight - a.weight || (a.hex < b.hex ? -1 : 1))[0]!
    .hex.toLowerCase();
};

/** Colours closer than the palette's near distance become one, with their weights added. */
function boardColours(pictures: readonly BoardElementFact[], files: BoardFacts['files']) {
  const all = pictures
    .flatMap((e) => files.get(e.file_id ?? '')?.colours ?? [])
    .filter((c) => HEX.test(c.hex) && c.weight > 0)
    .map((c) => ({ hex: c.hex.toLowerCase(), weight: c.weight }))
    .sort((a, b) => b.weight - a.weight || (a.hex < b.hex ? -1 : 1));
  const merged: { hex: string; weight: number }[] = [];
  for (const c of all) {
    const near = merged.find((m) => colourDistance(m.hex, c.hex) < NEAR_DISTANCE);
    if (near) near.weight += c.weight;
    else merged.push({ ...c });
  }
  return merged;
}

type Words = readonly [number, number];
const hashWords = (v: string | null | undefined): Words | null => {
  if (!v || !/^-?\d+$/.test(v)) return null;
  const n = BigInt.asUintN(64, BigInt(v));
  const low = BigInt(0x1_0000_0000);
  return [Number(n / low), Number(n % low)];
};
const bits = (x: number): number => {
  let n = x >>> 0;
  n -= (n >>> 1) & 0x55555555;
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return Math.imul((n + (n >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
};
const hamming = (a: Words, b: Words) => bits(a[0] ^ b[0]) + bits(a[1] ^ b[1]);

export function checkBoard(facts: BoardFacts, rules: BoardCheckRules): BoardCheck {
  const visible = visibleOnly(facts.elements);
  const items = visible.filter((e) => !isDecoration(e));
  const pictures = items.filter((e) => (e.type === 'image' || e.type === 'product') && e.file_id);
  const found: Omit<BoardFinding, 'id'>[] = [];
  const add = (
    kind: BoardFindingKind,
    element_ids: string[],
    f: Record<string, string | number> = {},
  ) => found.push({ kind, element_ids, facts: f });
  const checked: BoardCheckArea[] = [];

  // Colours. The palette is the board's own swatches when there are enough of them.
  const swatches = items.filter((e) => e.type === 'swatch' && HEX.test(e.hex ?? ''));
  const coloured = pictures.flatMap((e) => {
    const hex = topColour(facts.files.get(e.file_id!));
    return hex ? [{ id: e.id, hex }] : [];
  });
  const fromSwatches =
    swatches.length >= PALETTE_MIN ? buildPalette(swatches.map((s) => ({ hex: s.hex! }))) : null;
  const palette = fromSwatches ?? buildPalette(boardColours(pictures, facts.files));
  const palette_source = !palette ? null : fromSwatches ? 'swatches' : 'images';
  if (palette && swatches.length + coloured.length >= 3) {
    checked.push('colours');
    // Against every swatch on the board, not only the (at most seven) chips shown.
    const against = fromSwatches
      ? [...new Set(swatches.map((s) => s.hex!.toLowerCase()))].sort()
      : palette.map((c) => c.hex);
    for (const item of coloured) {
      const lab = hexToLab(item.hex);
      let nearest = against[0]!;
      let best = Infinity;
      for (const hex of against) {
        const d = deltaE(lab, hexToLab(hex));
        if (d < best) [best, nearest] = [d, hex];
      }
      if (best > rules.off_palette_delta_e)
        add('off_palette', [item.id], {
          item_hex: item.hex,
          item_colour: colourWord(item.hex),
          nearest_colour: colourWord(nearest),
          nearest_chip_hex: nearest,
          delta_e: round1(best),
          threshold: rules.off_palette_delta_e,
          palette_source: palette_source!,
        });
    }
  }

  // Duplicates: every copy of one file is one finding; two different files that look alike are another.
  checked.push('duplicates');
  const byFile = new Map<string, string[]>();
  for (const e of pictures) byFile.set(e.file_id!, [...(byFile.get(e.file_id!) ?? []), e.id]);
  const fileIds = [...byFile.keys()].sort();
  for (const f of fileIds) {
    const ids = byFile.get(f)!;
    if (ids.length > 1) add('duplicate_image', ids, { match: 'same_file', copies: ids.length });
  }
  const hashes = fileIds.flatMap((f) => {
    const words = hashWords(facts.files.get(f)?.phash);
    return words ? [{ f, words }] : [];
  });
  for (let i = 0; i < hashes.length; i++)
    for (let j = i + 1; j < hashes.length; j++) {
      const d = hamming(hashes[i]!.words, hashes[j]!.words);
      if (d > rules.phash_hamming_max) continue;
      const ids = [...byFile.get(hashes[i]!.f)!, ...byFile.get(hashes[j]!.f)!].sort();
      add('duplicate_image', ids, {
        match: 'near',
        copies: ids.length,
        hamming: d,
        threshold: rules.phash_hamming_max,
      });
    }

  // Essentials: only from a product's catalogue category. Everything else is "not counted".
  const categories = new Set<string>();
  let counted = 0;
  let not_counted = 0;
  for (const e of items) {
    const category =
      e.type === 'product' ? (facts.products.get(e.product_id ?? '')?.category ?? null) : null;
    if (category) {
      counted += 1;
      categories.add(category);
    } else if (e.type === 'product' || NO_CATEGORY.has(e.type)) not_counted += 1;
  }
  const slots = facts.room_type ? (rules.essentials[facts.room_type] ?? []) : [];
  if (slots.length) checked.push('essentials');
  for (const s of slots) {
    const f = { slot: s.slot, label: s.label, room_type: facts.room_type! };
    if (!s.categories.length) add('cannot_check_essential', [], f);
    else if (!s.categories.some((c) => categories.has(c))) add('missing_essential', [], f);
  }

  // Credit and licence. Decoration is included: its files must carry a rights record too.
  checked.push('credits');
  for (const e of visible) {
    if (!e.file_id) continue;
    const file = facts.files.get(e.file_id);
    const licensed = file?.source_kind === 'licensed' || file?.source_kind === 'tatva_owned';
    if (file && !file.rights_present && (licensed || isDecoration(e)))
      add('no_credit', [e.id], { reason: 'rights', source_kind: file.source_kind });
    else if (
      e.type === 'image' &&
      !isDecoration(e) &&
      (e.third_party || file?.source_kind === 'licensed') &&
      // Tatva's own pictures and Tatva AI pictures have no outside maker to credit.
      file?.source_kind !== 'tatva_owned' &&
      file?.source_kind !== 'ai_output' &&
      !e.credit?.trim()
    )
      add('no_credit', [e.id], {
        reason: 'credit',
        source_kind: file?.source_kind ?? 'unknown',
      });
  }

  // Labels on Tatva AI pictures. Expected to find nothing: a finding is a sign of a bug.
  checked.push('tatva_ai_labels');
  for (const e of items) {
    if (e.type !== 'image' || e.made_with_ai === true) continue;
    const file = facts.files.get(e.file_id ?? '');
    if (file?.source_kind === 'ai_output' || e.generated)
      add('tatva_ai_unlabelled', [e.id], { source_kind: file?.source_kind ?? 'unknown' });
    else if (file?.declared_ai) add('declared_ai_unlabelled', [e.id]);
  }

  checked.push('catalogue');
  for (const e of items) {
    if (e.type !== 'product' || !e.product_id) continue;
    const p = facts.products.get(e.product_id);
    if (!p?.visible) add('product_unavailable', [e.id], { reason: 'not_listed' });
    else if (e.picture_withdrawn) add('product_unavailable', [e.id], { reason: 'picture' });
  }

  const rank = new Map(BOARD_FINDING_KINDS.map((k, i) => [k, i]));
  const ordered = found
    .map((f, i) => ({ f, i }))
    .sort((a, b) => rank.get(a.f.kind)! - rank.get(b.f.kind)! || a.i - b.i)
    .map(({ f }, i): BoardFinding => ({ id: `${f.kind}-${i + 1}`, ...f }));
  return {
    findings: ordered.slice(0, BOARD_FINDINGS_MAX),
    left_out: Math.max(0, ordered.length - BOARD_FINDINGS_MAX),
    palette: palette ?? [],
    palette_source,
    counted,
    not_counted,
    checked,
    rules_version: BOARD_CHECK_RULES_VERSION,
  };
}
