import { describe, expect, it } from 'vitest';
import { EditRegionRequest, ReferencePlacement } from './workspace';

const id = '00000000-0000-4000-8000-000000000001';
const nonce = 'n'.repeat(20);
const base = { base_version_id: id, kind: 'add', instruction: 'this chair here', nonce };

describe('ReferencePlacement (AHS-P06.5)', () => {
  it('takes a box inside the picture', () => {
    expect(ReferencePlacement.safeParse({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }).success).toBe(true);
    expect(ReferencePlacement.safeParse({ x: 0, y: 0, w: 1, h: 1 }).success).toBe(true);
  });
  it('refuses a box past the edge, a tiny box, a negative value and an extra key', () => {
    const past = ReferencePlacement.safeParse({ x: 0.8, y: 0, w: 0.3, h: 0.3 });
    expect(past.success).toBe(false);
    expect(JSON.stringify(past.error?.issues)).toContain('placement_outside_picture');
    expect(ReferencePlacement.safeParse({ x: 0, y: 0, w: 0.01, h: 0.3 }).success).toBe(false);
    expect(ReferencePlacement.safeParse({ x: -0.1, y: 0, w: 0.3, h: 0.3 }).success).toBe(false);
    expect(ReferencePlacement.safeParse({ x: 0, y: 0, w: 0.3, h: 0.3, r: 1 }).success).toBe(false);
  });
});

describe('EditRegionRequest placement (AHS-P06.5)', () => {
  const placement = { x: 0.1, y: 0.5, w: 0.3, h: 0.3 };
  it('takes a placement with exactly one reference for add or replace', () => {
    expect(EditRegionRequest.safeParse({ ...base, reference_ids: [id], placement }).success).toBe(
      true,
    );
    expect(
      EditRegionRequest.safeParse({ ...base, kind: 'replace', reference_ids: [id], placement })
        .success,
    ).toBe(true);
  });
  it('refuses a placement without a reference, with a mask source, or for another kind', () => {
    const none = EditRegionRequest.safeParse({ ...base, placement });
    expect(none.success).toBe(false);
    expect(JSON.stringify(none.error?.issues)).toContain('placement_needs_one_reference');
    expect(
      EditRegionRequest.safeParse({
        ...base,
        reference_ids: [id],
        placement,
        selection: { kind: 'box', x: 0, y: 0, w: 0.5, h: 0.5, mode: 'paint' },
      }).success,
    ).toBe(false);
    expect(
      EditRegionRequest.safeParse({ ...base, reference_ids: [id], placement, mask_file_id: id })
        .success,
    ).toBe(false);
    const colour = EditRegionRequest.safeParse({
      ...base,
      kind: 'colour',
      reference_ids: [id],
      placement,
    });
    expect(colour.success).toBe(false);
    expect(JSON.stringify(colour.error?.issues)).toContain('placement_kind');
  });
  it('leaves a request without a placement exactly as before', () => {
    const r = EditRegionRequest.parse({ ...base, reference_ids: [id] });
    expect('placement' in r).toBe(false);
  });
});
