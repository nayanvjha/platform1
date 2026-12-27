import { WORKSPACE_ROOM_TYPE_LABELS, WorkspaceRoomType } from './room-types';
import { z } from './zod';

const id = z.uuid();
const isoInstant = z.iso.datetime({ offset: false });

/**
 * INT-02 (`mvx_ai_project_records`): Tatva AI pictures and products a member chose, as records on
 * their home project. Every route answers 404 FEATURE_OFF while the switch is off. The household
 * reads them (never the professional role); owner and editor write. Choosing is a member's act and
 * never an approval: the approvals record is not touched, and the words are "Chosen by you".
 */
export const AI_SELECTION_NOTE_MAX = 140;
/** Live records on one project. An estimate of far more than a home needs, so a list stays small. */
export const AI_SELECTION_LIMIT = 100;
export const AI_SELECTION_UNDO_DAYS = 30;

/** `concept`: a picture they like. `selected`: the one direction for a room. `product`: an item picked. */
export const AiSelectionRole = z.enum(['concept', 'selected', 'product']);
export type AiSelectionRole = z.infer<typeof AiSelectionRole>;

/**
 * Where a choice belongs: `r:<plan room id>` for a room on the project's plan, `t:<room type>` when
 * the plan does not name it, and null for the whole home.
 */
export const AiSelectionRoomKey = z.string().regex(/^(r:[A-Za-z0-9_-]{1,64}|t:[a-z_]{1,40})$/);
export type AiSelectionRoomKey = z.infer<typeof AiSelectionRoomKey>;

const note = z
  .string()
  .trim()
  .max(AI_SELECTION_NOTE_MAX)
  .transform((s) => s || null)
  .nullable();

/**
 * `POST /home-projects/{id}/ai-selections`. Names exactly one picture or product. A missing
 * `room_key` takes the design's own room. A room that already has a chosen picture answers 409
 * AI_SELECTION_ROOM_TAKEN unless `replace` is true; the old choice then stays as a concept.
 */
export const AiSelectionCreate = z
  .object({
    asset_id: id.optional(),
    redesign_version_id: id.optional(),
    ai_run_output_id: id.optional(),
    catalogue_product_id: id.optional(),
    room_key: AiSelectionRoomKey.nullable().optional(),
    role: AiSelectionRole.default('selected'),
    note: note.optional(),
    replace: z.boolean().default(false),
  })
  .strict()
  .refine(
    (b) =>
      [b.asset_id, b.redesign_version_id, b.ai_run_output_id, b.catalogue_product_id].filter(
        Boolean,
      ).length === 1,
    { message: 'Name exactly one picture or product.', path: ['asset_id'] },
  );
export type AiSelectionCreate = z.infer<typeof AiSelectionCreate>;
export type AiSelectionCreateInput = z.input<typeof AiSelectionCreate>;

/** `PATCH /home-projects/{id}/ai-selections/{selectionId}`: the room, the note, or concept to chosen. */
export const AiSelectionPatch = z
  .object({
    room_key: AiSelectionRoomKey.nullable().optional(),
    role: z.enum(['concept', 'selected']).optional(),
    note: note.optional(),
    replace: z.boolean().default(false),
  })
  .strict()
  .refine((b) => b.room_key !== undefined || b.role !== undefined || b.note !== undefined, {
    message: 'Nothing to change.',
  });
export type AiSelectionPatch = z.infer<typeof AiSelectionPatch>;
export type AiSelectionPatchInput = z.input<typeof AiSelectionPatch>;

/**
 * AI-12 FR-3: how the picture was made, read from what was stored when it was made. Structured words
 * only: never the member's own typed description, and never a size, a cost or a scale.
 */
export const AiSelectionFacts = z
  .object({
    style: z.string().min(1).max(120).nullable(),
    /** "Colour mood: Warm neutrals". Only the settings that were chosen. */
    settings: z.array(z.string().min(1).max(120)).max(10),
    /** What Tatva AI was asked to change, the same lines Design details lists. */
    changed: z.array(z.string().min(1).max(200)).max(5),
    /** The room photo it was made from while it can be shown (`?of=source` on the asset's picture). */
    source_file_id: id.nullable(),
    /** When the picture was made, for its label. */
    made_at: isoInstant,
  })
  .strict();
export type AiSelectionFacts = z.infer<typeof AiSelectionFacts>;

/**
 * INT-02 FR-4: where the picture was made, for the person who made it (nobody else can open it):
 * their design in the workspace, a room redesign run, or a run of pictures made from an idea.
 */
export const AiSelectionSource = z
  .object({ kind: z.enum(['design', 'room', 'idea']), id })
  .strict();
export type AiSelectionSource = z.infer<typeof AiSelectionSource>;

export const AiSelection = z
  .object({
    id,
    asset_id: id,
    role: AiSelectionRole,
    room_key: z.string().nullable(),
    /** "Living room", or "Whole home". Written by the server from the plan or the room list. */
    room_name: z.string().min(1).max(120),
    title: z.string().min(1).max(200),
    /** The honest label is part of the record. A product picked from the catalogue has none. */
    label_key: z.literal('ai_concept').nullable(),
    version_number: z.number().int().min(1).nullable(),
    /** The Tatva AI run that made the picture, when it is known. */
    run_id: id.nullable(),
    /** Set for a room design version, so the picture can be opened where it was made. */
    redesign_version_id: id.nullable(),
    note: z.string().max(AI_SELECTION_NOTE_MAX).nullable(),
    /** False once the picture is gone, being checked or taken down: the record stays, the picture does not. */
    available: z.boolean(),
    file_id: id.nullable(),
    created_at: isoInstant,
    /** AI-12 FR-3: a room design only, and only for a client that lists `selection_facts`. */
    facts: AiSelectionFacts.optional(),
    /** INT-02 FR-4: only for the maker, and only for a client that lists `selection_source`. */
    source: AiSelectionSource.optional(),
  })
  .strict();
export type AiSelection = z.infer<typeof AiSelection>;

export const AiSelectionRoom = z
  .object({ key: AiSelectionRoomKey, name: z.string().min(1).max(120) })
  .strict();
export type AiSelectionRoom = z.infer<typeof AiSelectionRoom>;

export const AiSelectionList = z
  .object({
    project_id: id,
    project_name: z.string().min(1).max(120),
    selections: z.array(AiSelection).max(AI_SELECTION_LIMIT),
    /** The rooms to choose from. "Whole home" is `room_key: null` and is not listed. */
    rooms: z.array(AiSelectionRoom).max(300),
    can_edit: z.boolean(),
  })
  .strict();
export type AiSelectionList = z.infer<typeof AiSelectionList>;

/** Every write answers the record it made or changed and the whole list as it now stands. */
export const AiSelectionWrite = z.object({ selection_id: id, list: AiSelectionList }).strict();
export type AiSelectionWrite = z.infer<typeof AiSelectionWrite>;

/** `GET /me/ai-selections/target?redesign_version_id=`: where one press would put this picture. */
export const AiSelectionTargetQuery = z.object({ redesign_version_id: id }).strict();
export type AiSelectionTargetQuery = z.infer<typeof AiSelectionTargetQuery>;
export const AiSelectionTarget = z
  .object({
    /**
     * The project the picture is already in, else the design's own project, else the only one the
     * member can change. Null: they have none, or more than one and must say which.
     */
    project: z
      .object({ id, name: z.string().min(1).max(120) })
      .strict()
      .nullable(),
    /** The live record for this picture in that project, if there is one. */
    selection: AiSelection.nullable(),
    rooms: z.array(AiSelectionRoom).max(300),
    /** The projects this member may change, the latest first. */
    projects: z.array(z.object({ id, name: z.string().min(1).max(120) }).strict()).max(50),
  })
  .strict();
export type AiSelectionTarget = z.infer<typeof AiSelectionTarget>;

export const WHOLE_HOME = 'Whole home';

/** The room list when the plan names no rooms. */
export const AI_SELECTION_TYPE_ROOMS: readonly AiSelectionRoom[] = WorkspaceRoomType.options
  .filter((t) => t !== 'auto')
  .map((t) => ({ key: `t:${t}`, name: WORKSPACE_ROOM_TYPE_LABELS[t] }));

/**
 * INT-02 FR-2: a product picked from Shop the look, for the kind of room the picture shows. A picture
 * whose room is not known files it under the whole home.
 */
export const shopChoice = (
  catalogue_product_id: string,
  room: WorkspaceRoomType,
): AiSelectionCreateInput => ({
  catalogue_product_id,
  role: 'product',
  room_key: room === 'auto' ? null : `t:${room}`,
});

/** The words for the action, the hub section and its messages, one place for phone and web. */
export const AI_SELECTION_COPY = {
  use: 'Use in my project',
  save: 'Save to my project',
  inProject: (project: string) => `In ${project}`,
  changeRoom: 'Change room',
  roomTitle: 'Which room is this for?',
  replaceTitle: (room: string) => `Replace the chosen concept for ${room}?`,
  replaceBody: 'The one chosen now stays in your project as a concept.',
  replaceConfirm: 'Replace',
  cancel: 'Cancel',
  sectionTitle: 'From Tatva AI',
  empty: 'Nothing chosen yet. Create a Tatva AI concept to start.',
  emptyAction: 'Create a concept',
  chosen: 'Chosen by you',
  chosenViewer: 'Chosen',
  concept: 'Concept',
  product: 'Product',
  choose: 'Choose for this room',
  details: 'How it was made',
  openSource: 'Open the design',
  style: 'Style',
  settings: 'Settings',
  changed: 'What changed',
  before: 'Your photo before',
  remove: 'Remove',
  removed: 'No longer chosen. It is still saved in this project, where its members can see it.',
  undo: 'Undo',
  note: 'Note',
  notePlaceholder: 'What you like about it',
  noteSave: 'Save note',
  gone: 'This picture is no longer available.',
  loadFailed: 'We could not load what you chose.',
  retry: 'Try again',
  failed: 'That did not save. Try again.',
  offline: 'You are offline. Connect to change what is chosen.',
  checking: 'This picture is still being checked. You can use it once the check is done.',
  noProject: 'Create a home project first, then choose this picture for it.',
  readOnly: 'You can look at this project but not change it.',
} as const;

/** What a screen reader says for a card: "Living room concept, Tatva AI concept, not measured, version 3". */
export function aiSelectionName(
  s: Pick<AiSelection, 'room_name' | 'role' | 'label_key' | 'version_number' | 'title'>,
  label: string,
): string {
  const what = s.role === 'product' ? `${s.room_name}, ${s.title}` : `${s.room_name} concept`;
  return [what, s.label_key ? label : null, s.version_number ? `version ${s.version_number}` : null]
    .filter(Boolean)
    .join(', ');
}
