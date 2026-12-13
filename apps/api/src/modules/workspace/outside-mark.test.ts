import { PRESERVATION_PLACEHOLDER, WorkspaceEdit } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { outsideMark } from './outside-mark';

const block = (outside_mark: 'unchanged' | 'repainted' | null) => ({
  i01_f1: 0.97,
  i01_f1_final: 1,
  i02_ssim: outside_mark === 'repainted' ? 0.5 : 0.99,
  i02_ssim_final: 1,
  i03_mad: 30,
  method: { i01: 'edge_f1_v1', i02: 'ssim_v1', i03: 'mad_v1', work_width: 512, band_px: 3 },
  thresholds_version: PRESERVATION_PLACEHOLDER.thresholds_version,
  verdict: { i01: 'pass', i02: outside_mark === 'repainted' ? 'below' : 'pass', i03: 'pass' },
  outside_mark,
  compared_with: 'base_master',
  elapsed_ms: 120,
  computed_at: '2026-12-13T00:00:00.000Z',
});

describe('AHS-P06.7 outsideMark', () => {
  it('reads the worded result from the staff block (object or JSON text)', () => {
    expect(outsideMark({ scope: 'local', preservation: block('unchanged') })).toEqual({
      outside_mark: 'unchanged',
    });
    expect(outsideMark(JSON.stringify({ preservation: block('repainted') }))).toEqual({
      outside_mark: 'repainted',
    });
  });

  it('is empty without a block, for a whole edit, or for a block that does not parse', () => {
    expect(outsideMark(null)).toEqual({});
    expect(outsideMark({ scope: 'whole' })).toEqual({});
    expect(outsideMark({ preservation: block(null) })).toEqual({});
    expect(outsideMark({ preservation: { ...block('unchanged'), extra: 1 } })).toEqual({});
    expect(outsideMark('not json')).toEqual({});
  });

  it('the payload field is optional: an edit without it still parses', () => {
    const edit = {
      id: '00000000-0000-4000-8000-000000000001',
      base_version_id: '00000000-0000-4000-8000-000000000002',
      kind: 'replace',
      scope: 'local',
      instruction: 'a green sofa',
      status: 'done',
      stage: 'done',
      run_id: null,
      result_version_id: null,
      failure_code: null,
      use_returned: false,
      current_moved: false,
      created_at: '2026-12-13T00:00:00.000Z',
    };
    const plain = WorkspaceEdit.safeParse(edit);
    if (!plain.success) throw new Error(JSON.stringify(plain.error.issues));
    expect(WorkspaceEdit.safeParse({ ...edit, outside_mark: 'unchanged' }).success).toBe(true);
    expect(WorkspaceEdit.safeParse({ ...edit, outside_mark: 'maybe' }).success).toBe(false);
  });
});
