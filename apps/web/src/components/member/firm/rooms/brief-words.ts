import type { BriefId, FactValues, Side } from '../../../room-view/types';
import { money } from '../../../room/room-model';

/** Names of the rows of a brief, and of the codes in them, as a designer reads them. */
export const ROW: Record<BriefId, string> = {
  size: 'Room size',
  height: 'Ceiling height',
  openings: 'Door and window',
  bed: 'Bed',
  pieces: 'To be made',
  holds: 'Wardrobe must hold',
  doors: 'Wardrobe doors',
  wardrobe_width: 'Wardrobe width',
  drawers: 'Drawers',
  budget: 'Budget, GST included',
  style: 'Style',
  colours: 'Colours',
  avoid: 'Does not want',
  keep: 'Stays in the room',
  people: 'Who uses it',
  vastu: 'Vastu',
};
export const FROM = {
  client: 'Client’s words',
  corrected: 'Set by you',
  assumed: 'Tatva’s reading, please check',
  missing: 'Not said',
} as const;
export const PIECES = [
  ['wardrobe', 'Wardrobe'],
  ['study_table', 'Study table'],
  ['storage', 'Storage unit'],
] as const;
export const HOLDS = [
  'hanging', 'long_hanging', 'sarees', 'shelves', 'drawers', 'locker', 'shoes', 'bedding', 'bags', 'loft', 'mirror', 'dressing',
] as const; // prettier-ignore
export const BEDS = [
  ['none', 'No bed'],
  ['single', 'Single'],
  ['double', 'Double'],
  ['queen', 'Queen'],
  ['king', 'King'],
] as const;
export const WALLS: readonly (readonly [Side, string])[] = [
  ['top', 'Top wall of the drawing'],
  ['right', 'Right wall'],
  ['bottom', 'Bottom wall'],
  ['left', 'Left wall'],
];
/** "long_hanging" as "Long hanging". */
export const word = (code: string) => {
  const s = code.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** Feet and inches of a length, for the two boxes of a side. Whole inches stay whole. */
export function feet(mm: number | undefined): { ft: string; in: string } {
  if (mm === undefined) return { ft: '', in: '' };
  const tenths = Math.round((mm / 25.4) * 10);
  const ft = Math.floor(tenths / 120);
  const inch = (tenths - ft * 120) / 10;
  return { ft: String(ft), in: inch ? String(inch) : '' };
}

const feetText = (mm: number) => {
  const f = feet(mm);
  return `${f.ft} ft${f.in ? ` ${f.in} in` : ''}`;
};

/** What the brief asks for, one line each, for the proposal. */
export function needsOf(v: Partial<FactValues>): string[] {
  const bed = BEDS.find(([k]) => k === v.bed)?.[1];
  return [
    v.room_width && v.room_depth
      ? `A room of ${feetText(v.room_width)} by ${feetText(v.room_depth)}`
      : '',
    bed
      ? v.bed === 'none'
        ? 'No bed'
        : `${bed} bed${v.bed_keep ? ', the client’s own' : ''}`
      : '',
    ...PIECES.filter(([k]) => v.pieces?.includes(k)).map(([k, w]) =>
      k === 'wardrobe' && v.doors ? `${w} with ${v.doors} doors` : w,
    ),
    v.holds?.length ? `Space for ${v.holds.map((h) => word(h).toLowerCase()).join(', ')}` : '',
    v.vastu === 'follow'
      ? 'Vastu followed'
      : v.vastu === 'practical'
        ? 'Vastu where it is practical'
        : '',
    v.budget ? `Budget of ${money(v.budget * 100)}` : '',
  ].filter(Boolean);
}
