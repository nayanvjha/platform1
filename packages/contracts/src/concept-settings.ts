import { SURFACE_COPY } from './workspace-surfaces';
import type { EditKind, GenerationSpec } from './workspace';

/**
 * AI-12 FR-3: the settings a Tatva AI picture was made with, in the words of the settings panel.
 * Only what was chosen: a row left on Auto is not listed. The member's own typed words are never
 * part of it, so a project the household shares does not repeat them.
 */
type Chosen = Pick<
  GenerationSpec,
  | 'preservation'
  | 'colour_mood'
  | 'lighting'
  | 'furnishing'
  | 'plants'
  | 'accessories'
  | 'materials'
>;

/** `facts.settings` never holds more rows than there are settings here. */
export const CONCEPT_SETTINGS_MAX = 10;

const words = (s: string) => {
  const flat = s.replace(/_/g, ' ');
  return flat.charAt(0).toUpperCase() + flat.slice(1);
};
const MOODS: Partial<Record<Chosen['colour_mood'], string>> = {
  light_airy: 'Light and airy',
  deep_moody: 'Deep and moody',
};

export function conceptSettings(s: Chosen): string[] {
  const rows: [string, string | null][] = [
    ['What stays', words(s.preservation)],
    [
      'Colour mood',
      s.colour_mood === 'auto' ? null : (MOODS[s.colour_mood] ?? words(s.colour_mood)),
    ],
    [
      SURFACE_COPY.timeOfDay,
      s.lighting.time_of_day === 'auto' ? null : SURFACE_COPY.times[s.lighting.time_of_day],
    ],
    ['Lights', s.lighting.fixtures === 'auto' ? null : SURFACE_COPY.lamps[s.lighting.fixtures]],
    ['Furnishing', s.furnishing === 'auto' ? null : words(s.furnishing)],
    ['Plants', s.plants === 'auto' ? null : words(s.plants)],
    ['Decor', s.accessories === 'auto' ? null : words(s.accessories)],
    ['Floor', s.materials.floor && floorWord(s.materials.floor)],
    ['Walls', s.materials.walls && wallWord(s.materials.walls)],
  ];
  return rows.filter((r): r is [string, string] => !!r[1]).map(([k, v]) => `${k}: ${v}`);
}
const KEPT = 'As it was';
const floorWord = (f: NonNullable<Chosen['materials']['floor']>) =>
  f === 'keep' ? KEPT : SURFACE_COPY.floors[f];
const wallWord = (w: NonNullable<Chosen['materials']['walls']>) =>
  w === 'keep' ? 'As they were' : SURFACE_COPY.walls[w];

/** What a marked edit did, when it is not a "Surfaces and light" one (those have their own words). */
export const EDIT_DID: Record<EditKind, string> = {
  material: 'New material on one part',
  colour: 'New colour on one part',
  replace: 'One item replaced',
  remove: 'One item removed',
  add: 'One item added',
  lighting: 'The light changed',
};
