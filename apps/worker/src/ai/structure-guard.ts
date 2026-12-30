import type { GenerationSpec, OpeningV3, ReadingSide, RoomReadingV3 } from '@tatva/contracts';

/**
 * AI-02 FR-1: what must stay where it is in a new design made from a photo, read from the room
 * reading the run already has (no new call), and the plain instruction lines that say so. With no
 * reading, or one that saw no openings, the strict default words are used.
 */

export interface GuardOpening {
  kind: OpeningV3['kind'];
  wall: OpeningV3['wall'];
  horizontal: OpeningV3['horizontal'];
}
export interface StructureGuard {
  source: 'reading' | 'default';
  walls: ReadingSide[];
  ceiling_line: true;
  floor_plane: true;
  openings: GuardOpening[];
}

const KIND_WORDS: Record<GuardOpening['kind'], [string, string]> = {
  window: ['window', 'windows'],
  door: ['door', 'doors'],
  archway: ['archway', 'archways'],
  balcony_door: ['balcony door', 'balcony doors'],
  ventilator: ['ventilator', 'ventilators'],
};

/**
 * Whether a run promises to keep the room. A bold idea may change the layout, and a sketch or a
 * plain 3D view is not a photo of a room (FR-10), so neither is guarded or checked.
 */
export const promisesRoom = (spec: Pick<GenerationSpec, 'preservation' | 'base_kind'>): boolean =>
  spec.preservation !== 'conceptual' && !spec.base_kind;

export function structureGuard(reading: RoomReadingV3 | null): StructureGuard {
  const base = { ceiling_line: true, floor_plane: true } as const;
  if (!reading) return { source: 'default', walls: [], ...base, openings: [] };
  return {
    source: 'reading',
    walls: [...new Set(reading.walls.map((w) => w.side))],
    ...base,
    openings: [...reading.windows, ...reading.doors].map(({ kind, wall, horizontal }) => ({
      kind,
      wall,
      horizontal,
    })),
  };
}

const list = (words: readonly string[]) =>
  words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;

/** One line for each opening, or one for several of a kind on one wall. */
function openingLines(openings: readonly GuardOpening[]): string[] {
  const groups = new Map<string, { kind: GuardOpening['kind']; where: string; n: number }>();
  for (const o of openings) {
    const where = o.wall === 'unclear' ? '' : ` on the ${o.wall} wall`;
    const g = groups.get(`${o.kind}${where}`);
    if (g) g.n += 1;
    else groups.set(`${o.kind}${where}`, { kind: o.kind, where, n: 1 });
  }
  return [...groups.values()].map(({ kind, where, n }) =>
    n === 1
      ? `Keep the ${KIND_WORDS[kind][0]}${where} exactly where it is.`
      : `Keep all ${n} ${KIND_WORDS[kind][1]}${where} exactly where they are.`,
  );
}

/** The instruction lines of a guard. */
export function guardLines(guard: StructureGuard): string[] {
  const walls = guard.walls.length
    ? `Keep the ${list(guard.walls)} ${guard.walls.length === 1 ? 'wall' : 'walls'} exactly where they are.`
    : 'Keep every wall exactly where it is.';
  return [
    guard.walls.length === 1 ? walls.replace('they are', 'it is') : walls,
    'Keep the line of the ceiling and the plane of the floor as they are in the photo.',
    ...(guard.openings.length
      ? openingLines(guard.openings)
      : ['Keep every window, door and opening exactly where it is.']),
  ];
}

/** FR-5: said once more, more firmly, when the first picture changed the room. */
export const STRONGER_KEEP_LINE =
  'Most important: the last picture changed the room. Change only the furniture, the finishes and the light. Do not move, resize, add or remove any wall, window, door or opening, and keep the same viewpoint.';
