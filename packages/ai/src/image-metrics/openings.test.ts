import { OpeningCheck, type OpeningElement } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import {
  OPENINGS_METHOD,
  OPENING_MOVE_MAX,
  compareOpenings,
  openingsFromReading,
  openingsFromSynthetic,
} from './openings';
import { drawSyntheticRoom } from './synthetic';

/** AI-11 (FR-3): windows and doors by count and place, and never a silent pass. */
const win = (x: number): OpeningElement => ({ kind: 'window', box: [x, 0.2, x + 0.2, 0.6] });
const door = (x: number): OpeningElement => ({ kind: 'door', box: [x, 0.3, x + 0.1, 0.9] });
const read = (...openings: OpeningElement[]) => ({ openings, sure: true });

describe('openings_v1', () => {
  it('the same windows and doors, slightly off, are the same', () => {
    const r = compareOpenings(
      read(win(0.1), win(0.6), door(0.4)),
      read(win(0.63), door(0.42), win(0.12)),
    );
    expect(OpeningCheck.parse(r)).toEqual({
      result: 'same',
      reason: null,
      windows: { before: 2, after: 2 },
      doors: { before: 1, after: 1 },
      moved: 0,
      method_version: OPENINGS_METHOD,
    });
  });

  it('a window that went, one that was added and a door that moved are changes', () => {
    expect(compareOpenings(read(win(0.1), win(0.6)), read(win(0.1)))).toMatchObject({
      result: 'changed',
      windows: { before: 2, after: 1 },
      moved: 1,
    });
    expect(compareOpenings(read(), read(win(0.1)))).toMatchObject({ result: 'changed' });
    expect(compareOpenings(read(door(0.1)), read(door(0.1 + OPENING_MOVE_MAX * 2)))).toMatchObject({
      result: 'changed',
      doors: { before: 1, after: 1 },
      moved: 1,
    });
  });

  it('a window that became a door is a change, never a pair', () => {
    const r = compareOpenings(
      read({ kind: 'window', box: [0.4, 0.2, 0.6, 0.8] }),
      read({ kind: 'door', box: [0.4, 0.2, 0.6, 0.8] }),
    );
    expect(r.result).toBe('changed');
  });

  it('two windows cannot both be matched by one', () => {
    const r = compareOpenings(read(win(0.1), win(0.12)), read(win(0.11), win(0.6)));
    expect(r).toMatchObject({ result: 'changed', moved: 1 });
  });

  it('without elements for both pictures, or with an unsure reading, it says not checked', () => {
    expect(compareOpenings(null, read(win(0.1)))).toMatchObject({
      result: 'not_checked',
      reason: 'no_input_elements',
      windows: { before: null, after: 1 },
      moved: null,
    });
    expect(compareOpenings(read(win(0.1)), null)).toMatchObject({
      result: 'not_checked',
      reason: 'no_output_elements',
    });
    expect(compareOpenings(read(win(0.1)), { openings: [win(0.1)], sure: false })).toMatchObject({
      result: 'not_checked',
      reason: 'reading_unsure',
    });
  });

  it('equal counts with an unknown place are not checked, different counts are still a change', () => {
    const nowhere: OpeningElement = { kind: 'window', box: null };
    expect(compareOpenings(read(win(0.1)), read(nowhere))).toMatchObject({
      result: 'not_checked',
      reason: 'no_positions',
    });
    expect(compareOpenings(read(win(0.1), win(0.6)), read(nowhere))).toMatchObject({
      result: 'changed',
      moved: null,
    });
  });

  it('a drawn room knows its own window and door, and a shifted window is found', () => {
    const at = (windowShiftPx: number) =>
      openingsFromSynthetic(drawSyntheticRoom('living_box', 1, { windowShiftPx }));
    expect(compareOpenings(at(0), at(8)).result).toBe('same');
    expect(compareOpenings(at(0), at(160))).toMatchObject({ result: 'changed', moved: 1 });
  });

  it('a stored reading gives its windows and doors, a balcony door as a door', () => {
    const sureness = (level: 'high' | 'low') => ({ level, score: level === 'high' ? 0.9 : 0.2 });
    const reading = (level: 'high' | 'low') =>
      ({
        windows: [
          { kind: 'window', box: [0.1, 0.1, 0.3, 0.5] },
          { kind: 'balcony_door', box: [0.6, 0.1, 0.8, 0.9] },
        ],
        doors: [{ kind: 'archway', box: null }],
        field_confidence: { openings: sureness(level) },
      }) as unknown as Parameters<typeof openingsFromReading>[0];
    expect(openingsFromReading(reading('high'))).toEqual({
      sure: true,
      openings: [
        { kind: 'window', box: [0.1, 0.1, 0.3, 0.5] },
        { kind: 'door', box: [0.6, 0.1, 0.8, 0.9] },
        { kind: 'door', box: null },
      ],
    });
    expect(openingsFromReading(reading('low')).sure).toBe(false);
  });
});
