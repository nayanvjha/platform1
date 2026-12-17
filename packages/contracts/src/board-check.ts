import { CatalogueCategory } from './catalogue';
import { RoomType } from './portfolio';
import { z } from './zod';

/**
 * SMC-09 (F-65): "Check this board". Named findings about one canvas, worked out by code
 * (`@tatva/core` `scene.checkBoard`). Reading only: nothing on the board changes and nothing is
 * stored. There is no score on purpose. Behind `features.smc_board_check` (404 FEATURE_OFF).
 */
export const BoardFindingKind = z.enum([
  'off_palette',
  'duplicate_image',
  'missing_essential',
  'cannot_check_essential',
  'no_credit',
  'tatva_ai_unlabelled',
  'declared_ai_unlabelled',
  'product_unavailable',
]);
export type BoardFindingKind = z.infer<typeof BoardFindingKind>;

export const BoardCheckArea = z.enum([
  'colours',
  'duplicates',
  'essentials',
  'credits',
  'tatva_ai_labels',
  'catalogue',
]);
export type BoardCheckArea = z.infer<typeof BoardCheckArea>;

export const BoardCheckBody = z.object({ room_type: RoomType.optional() }).strict();
export type BoardCheckBody = z.infer<typeof BoardCheckBody>;

export const BoardFinding = z
  .object({
    id: z.string(),
    kind: BoardFindingKind,
    /** The items it is about; empty only for the two essentials kinds, which name a slot instead. */
    element_ids: z.array(z.uuid()),
    /** The computed values behind the finding. Every number on screen comes from here. */
    facts: z.record(z.string(), z.union([z.string(), z.number()])),
  })
  .strict()
  .refine(
    (f) =>
      f.kind === 'missing_essential' || f.kind === 'cannot_check_essential'
        ? f.element_ids.length === 0 && typeof f.facts.slot === 'string'
        : f.element_ids.length > 0,
    'A finding names its items, or its essential',
  );
export type BoardFinding = z.infer<typeof BoardFinding>;

export const BoardCheckResult = z
  .object({
    findings: z.array(BoardFinding),
    /** Findings above the limit of one answer. */
    left_out: z.number().int().min(0),
    palette: z.array(z.object({ hex: z.string(), name: z.string() }).strict()),
    /** `images`: the board has too few swatches, so its own pictures made the palette. */
    palette_source: z.enum(['swatches', 'images']).nullable(),
    /** The room the essentials were checked for; null when none is known. */
    room_type: RoomType.nullable(),
    counted: z.number().int().min(0),
    not_counted: z.number().int().min(0),
    /** The rules that ran: an empty result may name only these. */
    checked: z.array(BoardCheckArea),
    rules_version: z.string(),
  })
  .strict();
export type BoardCheckResult = z.infer<typeof BoardCheckResult>;

/** `settings.canvas.board_check_essentials`: staff's own essentials per room, in place of the default. */
export const BoardCheckEssentialsSetting = z.partialRecord(
  RoomType,
  z
    .array(
      z
        .object({
          slot: z.string().regex(/^[a-z_]{2,40}$/),
          label: z.string().trim().min(2).max(60),
          /** Empty: the catalogue has no category for it yet ("can't be checked yet"). */
          categories: z.array(CatalogueCategory).max(12),
        })
        .strict(),
    )
    .max(12),
);
export type BoardCheckEssentialsSetting = z.infer<typeof BoardCheckEssentialsSetting>;

// ---- the words, shared by the web panel and the phone sheet --------------------------------------

export const BOARD_CHECK_WORDS = {
  title: 'Check this board',
  intro: 'Tatva reads this board and lists what to look at. It never moves or changes anything.',
  room: 'Room',
  chooseRoom: 'Choose a room to check essentials',
  again: 'Check again',
  none: 'Nothing to fix on this board',
  stricter: 'Add colour swatches for a stricter colour check.',
  failed: 'The board could not be checked. Try again.',
  retry: 'Try again',
  checking: 'Checking this board',
  replace: 'Find a replacement',
  gone: 'That item is no longer on this board. Check it again.',
  selected: (n: number) => (n === 1 ? '1 item selected' : `${n} items selected`),
  leftOut: (n: number) => `${n} more not shown. Fix some of these, then check again.`,
  offline: "You're offline. Try again when connected.",
} as const;

const AREA_WORDS: Readonly<Record<BoardCheckArea, string>> = {
  colours: 'colours',
  duplicates: 'duplicates',
  essentials: 'essentials',
  credits: 'credits',
  tatva_ai_labels: 'Tatva AI labels',
  catalogue: 'catalogue',
};

/** "Checked colours, duplicates and credits." Only the rules that ran. */
export function boardCheckedLine(checked: readonly BoardCheckArea[]): string {
  const words = checked.map((c) => AREA_WORDS[c]);
  if (!words.length) return '';
  const last = words[words.length - 1]!;
  return `Checked ${words.length === 1 ? last : `${words.slice(0, -1).join(', ')} and ${last}`}.`;
}

/** Items the essentials could not read, said plainly; null when every item was counted. */
export function boardNotCountedLine(n: number): string | null {
  if (n <= 0) return null;
  return n === 1
    ? '1 item has no product category, so essentials leave it out.'
    : `${n} items have no product category, so essentials leave them out.`;
}

const lower = (v: string | number | undefined) => {
  const s = String(v ?? '');
  return s.charAt(0).toLowerCase() + s.slice(1);
};

/** One group's heading. `n` is the number of findings of that kind. */
export function boardGroupTitle(kind: BoardFindingKind, n: number): string {
  switch (kind) {
    case 'off_palette':
      return n === 1
        ? "1 item doesn't match the board's colours"
        : `${n} items don't match the board's colours`;
    case 'duplicate_image':
      return 'Repeated pictures';
    case 'missing_essential':
      return 'Not on the board yet';
    case 'cannot_check_essential':
      return "Can't be checked yet";
    case 'no_credit':
      return 'Credit or licence missing';
    case 'tatva_ai_unlabelled':
    case 'declared_ai_unlabelled':
      return 'Label missing';
    case 'product_unavailable':
      return 'Products to replace';
  }
}

/** The findings by kind, in the order they are shown; kinds with none are left out. */
export function boardGroups(
  findings: readonly BoardFinding[],
): { kind: BoardFindingKind; title: string; items: BoardFinding[] }[] {
  return BoardFindingKind.options.flatMap((kind) => {
    const items = findings.filter((f) => f.kind === kind);
    return items.length ? [{ kind, title: boardGroupTitle(kind, items.length), items }] : [];
  });
}

/** One finding in words; every number and colour name in it comes from its `facts`. */
export function boardFindingText(f: Pick<BoardFinding, 'kind' | 'facts'>): string {
  const { facts } = f;
  switch (f.kind) {
    case 'off_palette':
      return `${facts.item_colour}. The nearest board colour is ${lower(facts.nearest_colour)}.`;
    case 'duplicate_image':
      if (facts.match === 'near') return `${facts.copies} pictures are near duplicates`;
      return facts.copies === 2
        ? 'The same picture appears twice'
        : `The same picture appears ${facts.copies} times`;
    case 'missing_essential':
      return `No ${lower(facts.label)} yet`;
    case 'cannot_check_essential':
      return `${facts.label} can't be checked yet`;
    case 'no_credit':
      return facts.reason === 'rights'
        ? 'This picture has no licence record'
        : 'This picture has no credit';
    case 'tatva_ai_unlabelled':
      return 'This Tatva AI picture has no label';
    case 'declared_ai_unlabelled':
      return 'This picture was made with another AI tool and has no label';
    case 'product_unavailable':
      return facts.reason === 'picture'
        ? "The maker withdrew this product's picture"
        : 'This product is no longer in the catalogue';
  }
}
