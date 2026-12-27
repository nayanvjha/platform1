import { DECLARED_AI_COPY } from './provenance';
import { RoomType } from './portfolio';
import { z } from './zod';

/**
 * PT-08 publishing with rights and sharing out (`mvx_publish_v2` and `mvx_member_publish`, both off).
 * A member publishes a board by ticking the items to show (none ticked by default), confirming a
 * rights statement, and choosing a display name. The published page is a frozen snapshot of the
 * ticked items; withdrawing hides it everywhere and keeps the proof. Everything has its own path
 * and shape: installed phones never read these.
 *
 * A board publishes its notes, colour swatches and labels. Photos, ideas from other professionals,
 * products and Tatva AI pictures on it are not republishable and are refused item by item with a
 * reason. One of the member's own Tatva AI pictures is published by itself (`ai_concept`, FR-5): it
 * always carries its label and shows only on its own page and in the "Made with Tatva AI" collection.
 */

const id = z.uuid();

export const PUBLICATION_KINDS = ['board', 'ai_concept'] as const;
export const PublicationKind = z.enum(PUBLICATION_KINDS);
export type PublicationKind = z.infer<typeof PublicationKind>;

export const PublicationStatus = z.enum(['published', 'held', 'withdrawn']);
export type PublicationStatus = z.infer<typeof PublicationStatus>;

/** A board needs at least this many ticked items (FR-9) and at most this many. */
export const PUBLICATION_MIN_ITEMS = 3;
export const PUBLICATION_MAX_ITEMS = 50;
export const PUBLICATION_DISPLAY_NAME_MAX = 40;
export const PUBLICATION_TITLE_MAX = 80;

/**
 * The statement the member confirms, by version. PROPOSED wording from the PT-08 prompt: counsel
 * confirms it (CQ-05) before member publishing is switched on in production.
 */
export const PUBLICATION_STATEMENT_VERSION = 'member-board-1';
export const PUBLICATION_STATEMENTS: Readonly<Record<string, string>> = {
  'member-board-1':
    'I took these photos or have the right to show them, and no one in them can be recognised without their agreement.',
  // FR-2: what the picture is, in plain words; not a rights claim.
  'ai-concept-1': 'This is a Tatva AI concept. It is not a measured design or a real project.',
};
export const PUBLICATION_CONCEPT_STATEMENT_VERSION = 'ai-concept-1';
/** The label a published concept always carries, everywhere it is shown. */
export const PUBLICATION_CONCEPT_LABEL = DECLARED_AI_COPY.tatva_ai.label;

export const PublishBoard = z
  .object({
    kind: z.literal('board'),
    board_id: id,
    /** The board items the member ticked; nothing is ticked by default. */
    item_ids: z.array(id).min(1).max(PUBLICATION_MAX_ITEMS),
    statement_version: z.string().min(1).max(40),
    statement_accepted: z.literal(true),
    /** How the member is shown ("Asha K."), never a phone number, email or link. */
    display_name: z.string().trim().min(1).max(PUBLICATION_DISPLAY_NAME_MAX),
  })
  .strict();
export type PublishBoard = z.infer<typeof PublishBoard>;

/**
 * `PUT /publications/{id}/items` (FR-8): what a published board shows from now on. The link stays the
 * same. Every item to show is ticked again and the statement confirmed again: the edit is a new proof,
 * and the proof of what was shown before is kept.
 */
export const EditPublishedBoard = PublishBoard.omit({ kind: true, board_id: true }).strict();
export type EditPublishedBoard = z.infer<typeof EditPublishedBoard>;

/** One of the caller's own Tatva AI pictures, by its version, once its check has passed. */
export const PublishConcept = z
  .object({
    kind: z.literal('ai_concept'),
    version_id: id,
    title: z.string().trim().min(1).max(PUBLICATION_TITLE_MAX),
    statement_version: z.string().min(1).max(40),
    statement_accepted: z.literal(true),
    display_name: z.string().trim().min(1).max(PUBLICATION_DISPLAY_NAME_MAX),
  })
  .strict();
export type PublishConcept = z.infer<typeof PublishConcept>;

export const PublishRequest = z.discriminatedUnion('kind', [PublishBoard, PublishConcept]);
export type PublishRequest = z.infer<typeof PublishRequest>;

/**
 * `GET /publications`: boards unless concepts are asked for, so an app that knows only boards never
 * reads a kind it cannot parse.
 */
export const PublicationsQuery = z.object({ kind: PublicationKind.optional() }).strict();
export type PublicationsQuery = z.infer<typeof PublicationsQuery>;

export const IneligibleReason = z.enum([
  'not_yours',
  'kind_not_supported',
  'gone',
  'not_on_board',
  'contact_detail',
]);
export type IneligibleReason = z.infer<typeof IneligibleReason>;

export const Publication = z
  .object({
    id,
    kind: PublicationKind,
    /** The published thing (the board's id, or the picture's version), so its owner can find its page. */
    item_id: id,
    status: PublicationStatus,
    title: z.string(),
    display_name: z.string(),
    item_count: z.number().int().min(0),
    statement_version: z.string(),
    published_at: z.iso.datetime({ offset: false }),
    withdrawn_at: z.iso.datetime({ offset: false }).nullable(),
    /** The page anyone with the link can open while it is published. */
    share_path: z.string(),
  })
  .strict();
export type Publication = z.infer<typeof Publication>;

export const PublicationList = z.object({ data: z.array(Publication) }).strict();
export type PublicationList = z.infer<typeof PublicationList>;

/** A picture anyone may see: a short-lived address of a reduced copy, never the original file. */
const PublicPicture = z
  .object({
    url: z.string(),
    width: z.number().int().positive().nullable(),
    height: z.number().int().positive().nullable(),
  })
  .strict();

/** One frozen item on the public page: the owner's own words and colours, or their concept. */
export const PublicItem = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('note'), text: z.string() }).strict(),
  z.object({ kind: z.literal('swatch'), hex: z.string(), name: z.string() }).strict(),
  z.object({ kind: z.literal('label'), text: z.string() }).strict(),
  PublicPicture.extend({
    kind: z.literal('picture'),
    label: z.literal(PUBLICATION_CONCEPT_LABEL),
  }).strict(),
]);
export type PublicItem = z.infer<typeof PublicItem>;

/**
 * `GET /publications/{id}/public` (no sign-in): the display name and the ticked items only, never a
 * phone number, email, address or the owner's id. A private, withdrawn, held or unknown page all
 * read the same 404.
 */
export const PublicPublication = z
  .object({
    id,
    kind: PublicationKind,
    title: z.string(),
    display_name: z.string(),
    published_at: z.iso.datetime({ offset: false }),
    items: z.array(PublicItem),
  })
  .strict();
export type PublicPublication = z.infer<typeof PublicPublication>;

export const PUBLISHED_CONCEPTS_PAGE = 24;
export const PublishedConceptsQuery = z
  .object({ room: RoomType.optional(), cursor: z.string().min(1).max(512).optional() })
  .strict();
export type PublishedConceptsQuery = z.infer<typeof PublishedConceptsQuery>;

/**
 * `GET /publications/concepts` (FR-5): members' published concepts, newest first, for the "Made with
 * Tatva AI" collection only. No other feed reads them. `id` is the publication's.
 */
export const PublishedConcept = z
  .object({
    id,
    title: z.string(),
    display_name: z.string(),
    label: z.literal(PUBLICATION_CONCEPT_LABEL),
    published_at: z.iso.datetime({ offset: false }),
    image: PublicPicture,
  })
  .strict();
export type PublishedConcept = z.infer<typeof PublishedConcept>;
export const PublishedConceptList = z
  .object({ data: z.array(PublishedConcept), next_cursor: z.string().nullable() })
  .strict();
export type PublishedConceptList = z.infer<typeof PublishedConceptList>;

/** Why an item cannot be published, for the 422 `CANNOT_PUBLISH` details. */
export const PUBLISH_REFUSAL_COPY: Record<IneligibleReason, string> = {
  not_yours: 'Only items you added yourself can be published.',
  contact_detail: 'Take out phone numbers, emails, links and addresses. Anyone can read this page.',
  kind_not_supported: 'Photos, ideas and products cannot be published yet. Notes and colours can.',
  gone: 'This item is no longer on the board.',
  not_on_board: 'This item is not on that board.',
};

/** A display name may not carry contact details. Returns the rule it breaks, or null. */
export function displayNameProblem(name: string): 'contact_detail' | null {
  const t = name.trim();
  if (/@|https?:|www\./i.test(t)) return 'contact_detail';
  if (/\d{6,}/.test(t.replace(/[\s-]/g, ''))) return 'contact_detail';
  return null;
}
