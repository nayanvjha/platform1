import { EditRegionRequest } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { photoToolsEditOptions } from './edit-photo-tools';

/** AHS-P06.3: "Keep unchanged" and the soft edge on a region edit (no database). */
describe('photoToolsEditOptions', () => {
  const base = { keepList: ['sofa'], featherPx: 8 };

  it('ignores both fields while the switch is off', () => {
    expect(photoToolsEditOptions({ keep: ['walls'], soft_edge: false }, false, base)).toEqual(base);
  });

  it('puts the ticked surfaces first in the keep list and drops repeats', () => {
    expect(
      photoToolsEditOptions({ keep: ['walls', 'floor'] }, true, {
        keepList: ['floor', 'sofa'],
        featherPx: 8,
      }),
    ).toEqual({ keepList: ['walls', 'floor', 'sofa'], featherPx: 8 });
  });

  it('sends a hard edge only when the soft edge is turned off', () => {
    expect(photoToolsEditOptions({ soft_edge: false }, true, base).featherPx).toBe(0);
    expect(photoToolsEditOptions({ soft_edge: true }, true, base).featherPx).toBe(8);
    expect(photoToolsEditOptions({}, true, base)).toEqual(base);
  });

  it('the request accepts the fields and refuses an unknown surface', () => {
    const body = {
      base_version_id: '00000000-0000-4000-8000-000000000001',
      kind: 'material',
      instruction: 'TEST FIXTURE oak',
      nonce: 'a'.repeat(32),
    };
    expect(
      EditRegionRequest.safeParse({ ...body, keep: ['ceiling'], soft_edge: false }).success,
    ).toBe(true);
    expect(EditRegionRequest.safeParse({ ...body, keep: ['sofa'] }).success).toBe(false);
    expect(EditRegionRequest.safeParse(body).success).toBe(true);
  });
});
