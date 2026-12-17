import { describe, expect, it } from 'vitest';
import { AddCaptureMeasurement, PutCaptureNote, SITE_CAPTURE_LIMITS } from './site-capture';

describe('site capture contracts (P2.10)', () => {
  it('length, width and height carry no name; walls, openings and other readings need one', () => {
    const base = { value_mm: 3_200, method: 'tape', on_site_confirmed: true } as const;
    expect(AddCaptureMeasurement.safeParse({ ...base, kind: 'length' }).success).toBe(true);
    expect(AddCaptureMeasurement.safeParse({ ...base, kind: 'height', label: 'x' }).success).toBe(
      false,
    );
    expect(AddCaptureMeasurement.safeParse({ ...base, kind: 'wall' }).success).toBe(false);
    expect(
      AddCaptureMeasurement.safeParse({ ...base, kind: 'wall', label: 'North wall' }).success,
    ).toBe(true);
  });

  it('accepts only tape, laser or a best guess, whole millimetres, and no state from the client', () => {
    const m = { kind: 'length', value_mm: 3_200, on_site_confirmed: false } as const;
    expect(AddCaptureMeasurement.safeParse({ ...m, method: 'assumed' }).success).toBe(true);
    expect(AddCaptureMeasurement.safeParse({ ...m, method: 'pdf_scaled' }).success).toBe(false);
    expect(AddCaptureMeasurement.safeParse({ ...m, method: 'tape', value_mm: 3.5 }).success).toBe(
      false,
    );
    expect(
      AddCaptureMeasurement.safeParse({ ...m, method: 'tape', state: 'site_verified' }).success,
    ).toBe(false);
  });

  it('a note is at most 500 characters and may be cleared', () => {
    expect(PutCaptureNote.safeParse({ note: null }).success).toBe(true);
    expect(PutCaptureNote.safeParse({ note: 'a'.repeat(501) }).success).toBe(false);
    expect(SITE_CAPTURE_LIMITS.photos_per_room).toBeGreaterThan(0);
  });
});
