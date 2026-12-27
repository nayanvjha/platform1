import { bedroom } from '@tatva/core';
import type { Project, Version } from '../room-view/types';

/** The words and rules the phone app shares (`packages/core/src/bedroom.ts`). */
export const { NEEDS, BUDGETS, FIRST, toggle, side, startWords } = bedroom;
export const { money, lakh, said, signed, tries, wayOf, stays, answersOf, assumedLine } = bedroom;
export const { onlyColours, hasLook, LOOK_STAYS, OTHER_PLANS, inFeet, makingOf } = bedroom;
export type Need = bedroom.Need;
export type Start = bedroom.Start;
export type Size = bedroom.Size;

const KEY = 'tatva-room-1';
const SCHEMA: Project['schema'] = 'tatva-intelligence-project-1';
type Box = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
/** The room last worked on in this browser. A stored room that cannot be read is left out. */
export function loadRoom(box: Box): Project | null {
  try {
    const p = JSON.parse(box.getItem(KEY) ?? 'null') as Project | null;
    return p?.schema === SCHEMA && p.versions.length ? p : null;
  } catch {
    return null;
  }
}
/** False when the browser refused, so that the page can say the room is not kept. */
export function keepRoom(box: Box, p: Project | null): boolean {
  try {
    if (p) box.setItem(KEY, JSON.stringify(p));
    else box.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}

export const currentVersion = (p: Project): Version | null =>
  p.versions.find((v) => v.n === p.current) ?? null;

/** Whose rates a price stands on. */
export const rateWords = (e: { rates: 'synthetic' | 'firm' }) =>
  e.rates === 'firm' ? 'At the firm’s own rates' : 'Example rates';
export const mmText = (mm: number) => `${mm.toLocaleString('en-IN')} mm`;
