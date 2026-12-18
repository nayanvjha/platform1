/*
 * AI-03 (FR-1, FR-3 to FR-5, FR-10; behind `mvx_ai_looks`): room presets and the order of the looks
 * on the phone. Pure functions over the bundled `ROOM_PRESETS`, so they work offline. A preset only
 * fills choices: every value stays visible and changeable, it never loosens Strict preservation,
 * and it never replaces a style the member already chose.
 */
import {
  ROOM_PRESET_BY_TYPE,
  WORKSPACE_ROOM_TYPE_LABELS,
  type PresetRoomType,
  type RoomPreset,
  type StyleSlug,
  type WorkspaceRoomType,
  type WorkspaceSettings,
  type WorkspaceStyleItem,
} from '@tatva/contracts';

/** AI-03 copy (PROPOSED; Hindi-ready keys come with UX-09). No price is ever named. */
export const LOOKS_COPY = {
  presetChosen: (room: string) => `We chose these for ${room}. Change anything.`,
  poojaProtected: 'Mandir and idols stay as they are.',
  early: 'Early',
  earlyHint: 'Not yet checked on Tatva AI pictures.',
  bestFor: (rooms: string) => `Best for: ${rooms}`,
} as const;

export const presetFor = (room: WorkspaceRoomType | undefined): RoomPreset | null =>
  room && room !== 'auto' ? (ROOM_PRESET_BY_TYPE.get(room as PresetRoomType) ?? null) : null;

/** "your living room", "your balcony": the room label in lower case after "for". */
const ROOM_PHRASE_OVERRIDE: Partial<Record<PresetRoomType, string>> = {
  dining: 'dining area',
  utility: 'utility area',
};
export const roomPhrase = (room: PresetRoomType): string =>
  `your ${ROOM_PHRASE_OVERRIDE[room] ?? WORKSPACE_ROOM_TYPE_LABELS[room].toLowerCase()}`;

/**
 * The draft after choosing `room`: its preset fills colour mood, furnishing, Vastu and, when no
 * style is chosen yet, the first default style the library has. Preservation only ever moves to
 * Strict, never away from it (FR-10). With no preset (Auto) only the room changes.
 */
export function applyRoomPreset(
  draft: WorkspaceSettings,
  room: WorkspaceRoomType | undefined,
  styles: readonly Pick<WorkspaceStyleItem, 'id' | 'slug'>[],
): WorkspaceSettings {
  const preset = presetFor(room);
  if (!preset) return { ...draft, room_type: room };
  const next: WorkspaceSettings = {
    ...draft,
    room_type: room,
    colour_mood: preset.colour_mood,
    furnishing: preset.furnishing,
    vastu: preset.vastu_default ? 'on' : (draft.vastu ?? 'off'),
  };
  if (preset.preservation === 'strict') next.preservation = 'strict';
  if (!draft.style_id) {
    const bySlug = new Map(styles.map((s) => [s.slug, s.id]));
    const first = preset.default_styles.map((s) => bySlug.get(s)).find(Boolean);
    if (first) next.style_id = first;
  }
  return next;
}

/** FR-1: tested looks first (in library order), then the early ones, each marked. */
export function orderLooks<T extends Pick<WorkspaceStyleItem, 'slug'>>(
  items: readonly T[],
  tested: readonly StyleSlug[],
): { item: T; early: boolean }[] {
  const ok = new Set(tested);
  const first = items.filter((i) => ok.has(i.slug)).map((item) => ({ item, early: false }));
  const rest = items.filter((i) => !ok.has(i.slug)).map((item) => ({ item, early: true }));
  return [...first, ...rest];
}
