import {
  ROOM_PRESET_BY_TYPE,
  type PresetRoomType,
  type ProtectedItem,
  type RoomPreset,
} from './room-presets';
import { WORKSPACE_ROOM_TYPE_LABELS, type WorkspaceRoomType } from './room-types';
import { swatchLabel } from './colour-names';
import { STYLE_SPECS, type StyleSlug, type StyleSpec } from './style-specs';
import type { WorkspaceBudgetBand, WorkspaceSettings } from './workspace';

/*
 * AI-03 (FR-1 to FR-6; behind `mvx_ai_looks`): the looks gallery and the room presets as the phone
 * and the web both show them. Pure functions over the bundled `STYLE_SPECS` and `ROOM_PRESETS`, so
 * the gallery works with no connection. A preset only fills choices: every value stays visible and
 * changeable, it never loosens Strict preservation, and it never replaces a style already chosen.
 */

/** AI-03 copy, one place for both apps (Hindi keys come with UX-09). No price is ever named. */
export const LOOKS_COPY = {
  title: 'Looks',
  lede: 'Fifteen looks for homes in India. Open one to see its materials, furniture and light.',
  seeAll: (n: number) => `See all ${n}`,
  testedTitle: 'Tested looks',
  earlyTitle: 'More looks (early)',
  presetChosen: (room: string) => `We chose these for ${room}. Change anything.`,
  allSettings: 'See all settings',
  poojaProtected: 'Mandir and idols stay as they are.',
  sacredRefused: 'Tatva AI does not change religious items.',
  tested: 'Tested',
  early: 'Early',
  earlyHint: 'Not yet checked on Tatva AI pictures.',
  bestFor: (rooms: string) => `Best for: ${rooms}`,
  notWith: (items: string) => `Usually not with: ${items}`,
  materials: 'Materials',
  furniture: 'Furniture',
  lighting: 'Light',
  india: 'In homes in India',
  use: 'Use this look',
  using: 'You are using this look',
  tryIt: 'Try it on my room',
  startPhoto: 'Start with a photo of my room',
  backToAll: 'Back to all looks',
  about: (name: string) => `About ${name}`,
  close: 'Close',
  offline: 'Looks could not load. You can read about them here. Try again to choose one.',
  retry: 'Try again',
  budgetTitle: 'Budget feel (optional)',
  budgetHelp: 'A feel for finishes and furniture. No amounts are used.',
  entryBody: 'See the looks Tatva AI can use, then try one on a photo of your room.',
} as const;

export const presetFor = (room: WorkspaceRoomType | undefined): RoomPreset | null =>
  room && room !== 'auto' ? (ROOM_PRESET_BY_TYPE.get(room) ?? null) : null;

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
  styles: readonly { id: string; slug: string }[],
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

/**
 * FR-3: the budget feel to save after choosing `to`, or null to leave it as it is. A room's preset
 * fills it when nothing is set, or when it is still the feel the room before filled; a feel the
 * person chose themselves stays.
 */
export function presetBand(
  from: WorkspaceRoomType | undefined,
  to: WorkspaceRoomType | undefined,
  current: WorkspaceBudgetBand | null,
): WorkspaceBudgetBand | null {
  const next = presetFor(to)?.budget_band ?? null;
  if (!next || next === current) return null;
  return current === null || current === presetFor(from)?.budget_band ? next : null;
}

/** FR-1: tested looks first (in library order), then the early ones, each marked. */
export function orderLooks<T extends { slug: string }>(
  items: readonly T[],
  tested: readonly StyleSlug[],
): { item: T; early: boolean }[] {
  const ok = new Set<string>(tested);
  const first = items.filter((i) => ok.has(i.slug)).map((item) => ({ item, early: false }));
  const rest = items.filter((i) => !ok.has(i.slug)).map((item) => ({ item, early: true }));
  return [...first, ...rest];
}

/** How many looks the row shows before "See all". */
export const LOOKS_FIRST = 6;

const words = (slug: string) => slug.replace(/[-_]+/g, ' ');
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const list = (items: readonly string[]) =>
  items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

/** What one look says, on its card and in its detail sheet. Everything comes from its spec. */
export interface Look {
  slug: StyleSlug;
  name: string;
  early: boolean;
  /** Five colours of its palette. */
  strip: readonly string[];
  summary: string;
  bestFor: string;
  notWith: string;
  materials: readonly string[];
  furniture: readonly string[];
  lighting: readonly string[];
  india: readonly string[];
  /** "Japandi, tested, best for living room and dining, palette ivory, oak". */
  label: string;
}

/** The first sentence of a summary; the whole text when it is one sentence. */
const firstSentence = (s: string) => /^.*?[.!?](?=\s|$)/.exec(s)?.[0] ?? s;

export function lookOf(spec: StyleSpec, tested: readonly StyleSlug[]): Look {
  const early = !tested.includes(spec.slug);
  const rooms = spec.best_room_types.map((r) => WORKSPACE_ROOM_TYPE_LABELS[r]);
  const strip = spec.palette.slice(0, 5);
  return {
    slug: spec.slug,
    name: spec.display_name,
    early,
    strip,
    summary: firstSentence(spec.summary),
    bestFor: rooms.join(', '),
    notWith: spec.avoid.slice(0, 2).join(', '),
    materials: spec.materials.slice(0, 6).map((m) => capital(words(m))),
    furniture: spec.furniture_language.slice(0, 3).map(capital),
    lighting: spec.lighting_approach.slice(0, 2).map(capital),
    india: spec.indian_context,
    label: `${spec.display_name}, ${early ? 'early' : 'tested'}, best for ${list(
      rooms.map((r) => r.toLowerCase()),
    )}, palette ${swatchLabel(strip)}`,
  };
}

/** Every look, tested first. The specs are in the app, so this never waits for the server. */
export const allLooks = (tested: readonly StyleSlug[]): Look[] =>
  orderLooks(STYLE_SPECS, tested).map(({ item }) => lookOf(item, tested));

/** The row: the first looks, and always the chosen one, so a choice is never hidden. */
export function firstLooks(looks: readonly Look[], chosen: StyleSlug | null): Look[] {
  const first = looks.slice(0, LOOKS_FIRST);
  const mine = chosen ? looks.find((l) => l.slug === chosen) : undefined;
  return mine && !first.includes(mine) ? [mine, ...first.slice(0, LOOKS_FIRST - 1)] : first;
}

const PROTECTED_WORDS: Readonly<Record<ProtectedItem, string>> = {
  mandir: 'the mandir',
  idols: 'the idols',
  sacred_symbols: 'sacred symbols',
};

/** FR-4: a room's protected items in the keep list's words (none for most rooms). */
export const protectedKeepItems = (room: WorkspaceRoomType | undefined): string[] =>
  (presetFor(room)?.protected ?? []).map((p) => PROTECTED_WORDS[p]);
