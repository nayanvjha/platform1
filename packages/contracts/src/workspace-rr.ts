import { CatalogueCategory } from './catalogue';
import { CATALOGUE_MATERIAL_LABEL, CatalogueCard, CataloguePriceDisplay } from './catalogue-browse';
import { WorkspaceBudgetBand } from './workspace';
import { z } from './zod';

/*
 * RR-7 and RR-8 (Room Redesign v2): data that travels on NEW routes only. `WorkspaceProject`,
 * `WorkspaceRun`, `WorkspaceConcept` and the versions payload are unchanged, because installed
 * phones parse them strictly.
 */

// ---- RR-8: room options (budget band and the wall's direction) ---------------------------------

/**
 * RR-8: which way the photographed wall faces, as the member says it (never read from the photo):
 * the eight directions, or "Not sure".
 */
export const VastuWallFacing = z.enum(['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw', 'unsure']);
export type VastuWallFacing = z.infer<typeof VastuWallFacing>;

/** RR-8: shown under every Vastu panel that uses the wall's direction. */
export const VASTU_INTERPRETATIONS_NOTE =
  'Vastu interpretations differ; this is guidance, not certification.';

/**
 * RR-8: the Vastu guidance for this room and wall. `lines` come from the shared Vastu rules in
 * `@tatva/design` (room placement, then the rules that name a direction for this wall); `note` is
 * always `VASTU_INTERPRETATIONS_NOTE`; `footer` is the shared `VASTU_GUIDANCE_LINE`.
 */
export const WorkspaceVastuGuidance = z
  .object({
    facing: VastuWallFacing.nullable(),
    lines: z.array(z.string().min(1).max(240)).max(12),
    note: z.string().max(200),
    footer: z.string().max(200),
  })
  .strict();
export type WorkspaceVastuGuidance = z.infer<typeof WorkspaceVastuGuidance>;

/**
 * RR-8: `GET` and `PATCH /workspace/projects/{id}/room-options`. `vastu` is null while the Vastu
 * switch (`settings.vastu`) is off.
 */
export const WorkspaceRoomOptions = z
  .object({
    budget_band: WorkspaceBudgetBand.nullable(),
    wall_facing: VastuWallFacing.nullable(),
    vastu: WorkspaceVastuGuidance.nullable(),
  })
  .strict();
export type WorkspaceRoomOptions = z.infer<typeof WorkspaceRoomOptions>;

/** RR-8: the `PATCH` body; null clears a choice. At least one key. */
export const UpdateWorkspaceRoomOptions = z
  .object({
    budget_band: WorkspaceBudgetBand.nullable().optional(),
    wall_facing: VastuWallFacing.nullable().optional(),
  })
  .strict()
  .refine((b) => b.budget_band !== undefined || b.wall_facing !== undefined, {
    message: 'nothing_to_change',
  });
export type UpdateWorkspaceRoomOptions = z.infer<typeof UpdateWorkspaceRoomOptions>;

// ---- RR-7: similar real products for one concept ----------------------------------------------

/** RR-7: at most this many similar products per concept. */
export const CONCEPT_SIMILAR_PRODUCTS_MAX = 6;

/** Why a product counts as similar: it shares the concept's style or one of its materials. */
export const ConceptSimilarReason = z.enum(['style', 'material']);
export type ConceptSimilarReason = z.infer<typeof ConceptSimilarReason>;

/**
 * RR-7: one listed catalogue product that resembles the concept. Always `similar`: the picture was
 * made by AI and never shows this exact item. No price (D-EC-0601).
 */
export const ConceptSimilarProduct = z
  .object({
    label: z.literal('similar'),
    category: CatalogueCategory,
    category_label: z.string().max(60),
    reasons: z.array(ConceptSimilarReason).min(1).max(2),
    product: CatalogueCard,
  })
  .strict();
export type ConceptSimilarProduct = z.infer<typeof ConceptSimilarProduct>;

/**
 * RR-7: `GET /workspace/projects/{id}/concepts/{outputId}/products`. Only approved, listed products
 * from a real maker (never the demo templates) with a photo under a permission in force. Empty when
 * nothing matches or product matching is off; the phone then shows nothing.
 */
export const ConceptSimilarProducts = z
  .object({
    output_id: z.uuid(),
    products: z.array(ConceptSimilarProduct).max(CONCEPT_SIMILAR_PRODUCTS_MAX),
    price_display: CataloguePriceDisplay,
  })
  .strict();
export type ConceptSimilarProducts = z.infer<typeof ConceptSimilarProducts>;

/** AI-09: "Shop the look" shows at most this many items, each with at most this many matches. */
export const SHOP_ITEMS_MAX = 6;
export const SHOP_MATCHES_PER_ITEM = 3;

/** AI-09: one item of the concept (a sofa, a rug) and the similar listed products for it. */
export const ConceptShopItem = z
  .object({
    category: CatalogueCategory,
    label: z.string().max(60),
    products: z.array(ConceptSimilarProduct).max(SHOP_MATCHES_PER_ITEM),
  })
  .strict();
export type ConceptShopItem = z.infer<typeof ConceptShopItem>;

/**
 * AI-09: `GET /workspace/projects/{id}/concepts/{outputId}/shop-the-look?category=`. The items the
 * concept names, each with similar listed products (never a price; sizes only where the maker
 * confirmed them, on the product card). `matching: off` is an empty list, not an error. A new route,
 * so the answer of `.../products` that older apps read is unchanged.
 */
export const ShopTheLook = z
  .object({
    output_id: z.uuid(),
    matching: z.enum(['on', 'off']),
    items: z.array(ConceptShopItem).max(SHOP_ITEMS_MAX),
    price_display: CataloguePriceDisplay,
  })
  .strict();
export type ShopTheLook = z.infer<typeof ShopTheLook>;

/** AI-09: `GET` and `PUT /workspace/shop-preferences`. Stored only: no message is sent today. */
export const ShopPreferences = z.object({ notify_when_listed: z.boolean() }).strict();
export type ShopPreferences = z.infer<typeof ShopPreferences>;

/** AI-09: the words the member agrees to when a picture goes with a question to a maker. */
export const SHOP_PICTURE_CONSENT_VERSION = 'ai09-picture-1';
/** AI-09: how long a maker can open a shared picture. */
export const SHOP_PICTURE_DAYS = 7;

/** AI-09: the one set of words for Shop the look, on the phone and the web. */
export const SHOP_COPY = {
  title: 'Shop the look',
  free: 'Free',
  note: 'Similar products. The picture was made by Tatva AI and does not show these exact items.',
  similar: 'Similar product',
  sameStyle: 'Same style',
  sameMaterial: 'Same material',
  sizeUnknown: 'Size not confirmed',
  tapPicture: 'Tap an item in the picture to see only that kind of product.',
  tapUnknown: 'We could not match that part of the picture, so every item is shown.',
  actions: 'More for {name}',
  save: 'Save to moodboard',
  saveProject: 'Save to project',
  savedProject: 'Saved to {name}',
  chooseProject: 'Choose a project',
  noProjects: 'You have no project to save to yet.',
  projectFailed: 'This could not be saved to your project. Try again.',
  ask: 'Ask the maker',
  askStart:
    'This looks similar to the product I liked in my design. Can you tell me more about it?',
  askNotTaken: 'This maker does not take questions on Tatva yet.',
  sharePicture: 'Share this picture with the maker',
  sharePictureHelp:
    'Off unless you tick it. The maker can open this one picture for 7 days, and none of your other designs.',
  pictureHeld:
    'This picture is still being checked, so it cannot be shared yet. You can ask without it.',
  notify: 'Tell me when makers list more',
  notifyHelp: 'We keep your choice. Messages are not sent yet.',
  noneAll: 'No similar listed products yet. Save the picture and look again when makers list more.',
  shareList: 'Share this list',
  lastUpdated: 'Last updated {when}. Connect to the internet to refresh.',
  makerTitle: 'Picture the member shared',
  makerNote: 'Made by Tatva AI. It does not show your product. You can open it until {date}.',
} as const;

/** The size line of a card: numbers only while the maker confirmed every size (`verified`). */
export function shopSizeLine(card: CatalogueCard): string {
  if (card.data_state !== 'verified') return SHOP_COPY.sizeUnknown;
  const cm = (mm: number) => String(Math.round(mm / 10));
  const span = (a: number, b: number) => (cm(a) === cm(b) ? cm(a) : `${cm(a)} to ${cm(b)}`);
  const s = card.size;
  return `W ${span(s.min_width_mm, s.max_width_mm)} x D ${span(s.min_depth_mm, s.max_depth_mm)} x H ${span(s.min_height_mm, s.max_height_mm)} cm, confirmed by the maker`;
}

/** The product's first material in words, or null. */
export const shopMaterial = (card: CatalogueCard): string | null =>
  card.materials[0] ? CATALOGUE_MATERIAL_LABEL[card.materials[0]] : null;

export const shopReasons = (reasons: readonly ConceptSimilarReason[]): string[] =>
  reasons.map((r) => (r === 'style' ? SHOP_COPY.sameStyle : SHOP_COPY.sameMaterial));

/** Words an object label may use for a catalogue category, beyond the category's own name. */
const SEGMENT_WORDS: Readonly<Record<string, readonly string[]>> = {
  sofa: ['couch', 'settee', 'loveseat'],
  rug: ['carpet', 'dhurrie'],
  coffee_table: ['centre table', 'center table'],
  side_table: ['bedside table', 'nightstand', 'end table'],
  tv_unit: ['tv stand', 'television unit', 'tv cabinet'],
  bookshelf: ['bookcase', 'shelving unit'],
  wardrobe: ['closet', 'almirah'],
  desk: ['study table'],
  chair: ['armchair', 'accent chair'],
};

/**
 * AI-09: the item a tapped object belongs to, among the items on the sheet; null when it cannot be
 * told (the whole list stays). The longest matching name wins, so "coffee table" is not a "table".
 */
export function shopCategoryOf(
  label: string,
  items: readonly Pick<ConceptShopItem, 'category' | 'label'>[],
): CatalogueCategory | null {
  const said = ` ${label.toLowerCase().replace(/[_-]+/g, ' ').trim()} `;
  let best: { category: CatalogueCategory; length: number } | null = null;
  for (const item of items) {
    const names = [item.category.replace(/_/g, ' '), ...(SEGMENT_WORDS[item.category] ?? [])];
    for (const name of names)
      if (
        (said.includes(` ${name} `) || said.includes(` ${name}s `)) &&
        name.length > (best?.length ?? 0)
      )
        best = { category: item.category, length: name.length };
  }
  return best?.category ?? null;
}

/** FR-8: the list as plain text for a client: names, makers and reasons. Never a price. */
export function shopListText(items: readonly ConceptShopItem[]): string {
  const lines: string[] = [SHOP_COPY.title, SHOP_COPY.note];
  for (const item of items) {
    if (item.products.length === 0) continue;
    lines.push('', item.label);
    for (const p of item.products)
      lines.push(
        `- ${p.product.name}, by ${p.product.brand}. ${SHOP_COPY.similar}: ${shopReasons(p.reasons).join(', ')}. ${shopSizeLine(p.product)}.`,
      );
  }
  return lines.join('\n');
}

// ---- T2 lock elements: keep parts of a chosen design, change the rest ---------------------------

/**
 * T2 lock elements (0.162.0): the parts of a generated design a member can lock by name. Any other
 * part is free text (2 to 40 characters, letters, numbers, spaces and `' - , & /`).
 */
export const LOCK_ELEMENTS = [
  'sofa',
  'bed',
  'flooring',
  'walls',
  'ceiling',
  'curtains',
  'lighting',
  'rug',
  'storage',
  'table',
  'chairs',
  'decor',
] as const;
export type LockElementName = (typeof LOCK_ELEMENTS)[number];

/** At most this many locks per project. */
export const ELEMENT_LOCKS_MAX = 8;
/** The longest free-text element name. */
export const LOCK_ELEMENT_TEXT_MAX = 40;

/** A named element, or the member's own words for one (trimmed, lower case, spaces collapsed). */
export const LockElement = z
  .string()
  .transform((s) => s.trim().replace(/\s+/g, ' ').toLowerCase())
  .pipe(
    z
      .string()
      .min(2)
      .max(LOCK_ELEMENT_TEXT_MAX)
      .regex(/^[\p{L}\p{N}][\p{L}\p{N} '\-,&/]*$/u),
  );

/**
 * One lock: the element, and the generated version (a `redesign_versions` id of this project, made
 * with AI, the same id space as `EditRegionRequest.base_version_id`) whose picture it is kept from.
 */
export const ElementLock = z
  .object({
    element: LockElement,
    source_version_id: z.uuid(),
  })
  .strict();
export type ElementLock = z.infer<typeof ElementLock>;

/**
 * `GET` and `PUT /workspace/projects/{id}/locks`. Every lock comes from one version (a regenerate
 * keeping locks uses that one picture as its base), so `source_version_id` is that version, or
 * null with no locks. `regenerate_available` is true while the lock-aware instruction set is on
 * (`room_redesign c12`); while it is false, `POST .../locks/generations` answers 503.
 */
export const WorkspaceLocks = z
  .object({
    source_version_id: z.uuid().nullable(),
    locks: z.array(ElementLock).max(ELEMENT_LOCKS_MAX),
    regenerate_available: z.boolean(),
    updated_at: z.iso.datetime({ offset: false }).nullable(),
  })
  .strict();
export type WorkspaceLocks = z.infer<typeof WorkspaceLocks>;

/**
 * The `PUT` body: the whole lock list (an empty list clears it). Every lock names the same
 * version (400 `one_source_version`); the same element twice is one lock.
 */
export const UpdateWorkspaceLocks = z
  .object({
    locks: z.array(ElementLock).max(ELEMENT_LOCKS_MAX),
  })
  .strict();
export type UpdateWorkspaceLocks = z.infer<typeof UpdateWorkspaceLocks>;
