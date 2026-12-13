import { describe, expect, it } from 'vitest';
import { MEASUREMENT_RE, MONEY_RE } from '@tatva/ai';
import {
  PICTURE_BENCH_CASES,
  PICTURE_BENCH_FRAME as PICTURE_FRAME,
  pictureInstruction,
} from '@tatva/design';
import {
  isPlanPicture,
  pictureChecks,
  pictureInstructionFor,
  pictureSource,
  renderDelivered,
} from './plan-picture';

const hex = (c: string) => c.repeat(64);
const source = {
  plan_id: '11111111-1111-4111-8111-111111111111',
  plan_version: 3,
  spec_hashes: [hex('a'), hex('b')],
  camera_hash: hex('c'),
  render_sha256: hex('d'),
  line_ref_sha256: hex('e'),
  width_px: 1536,
  height_px: 1024,
  fov_deg: 45,
};

describe('AHS-P07.1: the picture branch of J-30', () => {
  it('only a plan_render run with kind plan_picture takes the branch', () => {
    expect(isPlanPicture('plan_render', { kind: 'plan_picture' })).toBe(true);
    expect(isPlanPicture('plan_render', { instruction: 'Warm daylight' })).toBe(false);
    expect(isPlanPicture('room_redesign', { kind: 'plan_picture' })).toBe(false);
  });

  it('a guide_dropped or reference_dropped note marks the render not delivered', () => {
    expect(renderDelivered([])).toBe(true);
    expect(renderDelivered(['seed_ignored'])).toBe(true);
    expect(renderDelivered(['guide_dropped'])).toBe(false);
    expect(renderDelivered(['reference_dropped', 'seed_ignored'])).toBe(false);
    expect(pictureChecks(source, ['guide_dropped'])).toEqual({ source, render_delivered: false });
    expect(pictureChecks(source, [])).toEqual({ source, render_delivered: true });
  });

  it('the source must be complete or the run has none', () => {
    expect(pictureSource({ source })).toEqual(source);
    const { camera_hash: _drop, ...partial } = source;
    expect(pictureSource({ source: partial })).toBeNull();
    expect(pictureSource({ source: { ...source, render_sha256: 'not-a-hash' } })).toBeNull();
    expect(pictureSource({})).toBeNull();
  });
});

describe('AHS-P07.2: the compiled words of a picture run', () => {
  const p1 = { template: ' Keep every wall where it is. ', schema: {} };
  const p2 = { template: 'Keep every wall where it is.', schema: { compiler: 'pic-prompt@1' } };
  const params = (picture_prompt: unknown, v: unknown = 'pic-prompt@1') => ({
    kind: 'plan_picture',
    prompt_compiler_version: v,
    picture_prompt,
  });

  it('a row without a compiler sends its fixed words only, as P07.1 did', () => {
    expect(pictureInstructionFor(p1, params('This is a kitchen.'))).toEqual({
      ok: true,
      instruction: 'Keep every wall where it is.',
      compiler_version: null,
    });
  });

  it('a compiler row sends the fixed words first, then the compiled words', () => {
    expect(pictureInstructionFor(p2, params('This is a kitchen.'))).toEqual({
      ok: true,
      instruction: 'Keep every wall where it is. This is a kitchen.',
      compiler_version: 'pic-prompt@1',
    });
    // A stored schema read back as text works the same.
    expect(
      pictureInstructionFor({ ...p2, schema: JSON.stringify(p2.schema) }, params('A room.')).ok,
    ).toBe(true);
  });

  it('refuses another compiler version or missing words', () => {
    expect(pictureInstructionFor(p2, params('A room.', 'pic-prompt@0'))).toEqual({
      ok: false,
      reason: 'compiler_mismatch',
    });
    expect(pictureInstructionFor(p2, params(undefined))).toEqual({
      ok: false,
      reason: 'compiler_mismatch',
    });
  });

  it('refuses a digit, a measurement or a money figure, and never cuts a sentence', () => {
    for (const bad of ['A table 2 m long.', 'A sofa about Rs 5 lakh.', 'Unit 3.'])
      expect(pictureInstructionFor(p2, params(bad))).toEqual({ ok: false, reason: 'policy' });
    expect(pictureInstructionFor(p2, params('a'.repeat(4_000)))).toEqual({
      ok: false,
      reason: 'too_long',
    });
  });

  it('the compiled words of the bench-ie-v0 goldens pass the hooks and fit the cap', async () => {
    for (const make of Object.values(PICTURE_BENCH_CASES)) {
      const c = make();
      const r = await pictureInstruction(c.plan, c.camera, { frame: PICTURE_FRAME });
      expect(MEASUREMENT_RE.test(r.text)).toBe(false);
      expect(MONEY_RE.test(r.text)).toBe(false);
      const out = pictureInstructionFor(p2, params(r.text, r.compiler_version));
      expect(out.ok && out.instruction.length <= 4_000).toBe(true);
    }
  });
});
