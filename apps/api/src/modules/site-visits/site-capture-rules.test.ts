import { describe, expect, it } from 'vitest';
import { captureState, orderMeasurements, roomSize, weakerState } from './site-capture-rules';

describe('site capture rules (P2.10, D-TB-03)', () => {
  it('only a tape or laser reading taken in the room is site verified', () => {
    expect(captureState('tape', true)).toBe('site_verified');
    expect(captureState('laser', true)).toBe('site_verified');
    expect(captureState('tape', false)).toBe('estimated');
    expect(captureState('laser', false)).toBe('estimated');
    expect(captureState('assumed', true)).toBe('estimated');
    expect(captureState('assumed', false)).toBe('estimated');
  });

  it('a size is as trusted as its weaker side, and needs both sides', () => {
    expect(weakerState('site_verified', 'estimated')).toBe('estimated');
    expect(weakerState('calibrated', 'site_verified')).toBe('calibrated');
    const length = { kind: 'length', value_mm: 4_200, state: 'site_verified' } as const;
    const width = { kind: 'width', value_mm: 3_600, state: 'estimated' } as const;
    expect(roomSize([length, width])).toEqual({
      length_mm: 4_200,
      width_mm: 3_600,
      size_state: 'estimated',
    });
    expect(roomSize([length])).toEqual({ length_mm: 4_200, width_mm: null, size_state: null });
    expect(roomSize([])).toEqual({ length_mm: null, width_mm: null, size_state: null });
  });

  it('lists length, width and height first, then the rest oldest first', () => {
    const at = (s: number) => `2026-12-14T10:00:0${s}.000Z`;
    const rows = [
      { id: 'a', kind: 'wall', measured_at: at(1) },
      { id: 'b', kind: 'height', measured_at: at(5) },
      { id: 'c', kind: 'opening', measured_at: at(0) },
      { id: 'd', kind: 'length', measured_at: at(9) },
      { id: 'e', kind: 'width', measured_at: at(2) },
    ] as const;
    expect(orderMeasurements(rows).map((r) => r.id)).toEqual(['d', 'e', 'b', 'c', 'a']);
  });
});
