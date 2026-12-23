import { describe, expect, it } from 'vitest';
import { LookQuery } from './look-filters';

const id = '00000000-0000-4000-8000-000000000001';

describe('LookQuery', () => {
  it('takes one source and code-like filters only', () => {
    expect(LookQuery.safeParse({ board_id: id, city: 'gurugram' }).success).toBe(true);
    expect(LookQuery.safeParse({ board_id: id, portfolio_image_id: id }).success).toBe(false);
    expect(LookQuery.safeParse({ concept_id: id }).success).toBe(true);
    expect(LookQuery.safeParse({ concept_id: id, board_id: id }).success).toBe(false);
    expect(LookQuery.safeParse({ city: '14 MG Road, Gurugram' }).success).toBe(false);
    for (const key of ['pincode', 'address', 'home_project_id', 'q'])
      expect(LookQuery.safeParse({ [key]: 'x' }).success).toBe(false);
    expect(LookQuery.safeParse({ style_ids: [id, id, id, id, id, id] }).success).toBe(false);
  });
});
