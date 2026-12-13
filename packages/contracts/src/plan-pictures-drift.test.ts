import { describe, expect, it } from 'vitest';
import { PictureDrift, PlanPictureChecks, PlanPictureList } from './plan-pictures';

/** AHS-P07.3: drift on a picture output is optional, so outputs stored before it still parse. */
const source = {
  plan_id: '00000000-0000-4000-8000-000000000001',
  plan_version: 2,
  spec_hashes: [],
  camera_hash: 'a'.repeat(64),
  render_sha256: 'b'.repeat(64),
  line_ref_sha256: 'c'.repeat(64),
  width_px: 1536,
  height_px: 1024,
  fov_deg: 45,
};
const drift = {
  method: 'line_align_v2',
  threshold_version: 'placeholder-p07.3-1',
  tolerance_px: 3,
  angle_deg: 30,
  per_kind: {
    wall: { samples: 10, recall: 0.4, shifted_recall: 0.5, gap: -0.1 },
    opening: null,
    furniture: null,
  },
  gap: -0.1,
  verdict: 'loose',
};

describe('AHS-P07.3 contracts', () => {
  it('checks with and without drift parse; v1 drift without furniture stays readable', () => {
    expect(PlanPictureChecks.safeParse({ source, render_delivered: true }).success).toBe(true);
    expect(PlanPictureChecks.safeParse({ source, render_delivered: true, drift }).success).toBe(
      true,
    );
    const v1 = {
      ...drift,
      method: 'line_align_v1',
      per_kind: { wall: drift.per_kind.wall, opening: null },
    };
    expect(PictureDrift.safeParse(v1).success).toBe(true);
    expect(PictureDrift.safeParse({ ...drift, method: 'edge_f1_v1' }).success).toBe(false);
  });

  it('a list item carries the label, drift summary and staleness', () => {
    const ok = PlanPictureList.safeParse({
      current_version: 3,
      items: [
        {
          run_id: '00000000-0000-4000-8000-000000000002',
          status: 'done',
          created_at: '2026-12-13T00:00:00.000Z',
          file_id: null,
          plan_version: 2,
          camera: null,
          label: 'Tatva AI visual idea',
          render_delivered: true,
          drift: { verdict: 'loose', gap: -0.1, method: 'line_align_v2', threshold_version: 'p' },
          staleness: 'stale_piece',
        },
      ],
    });
    expect(ok.success).toBe(true);
  });
});
