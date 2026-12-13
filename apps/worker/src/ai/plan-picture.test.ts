import { describe, expect, it } from 'vitest';
import { isPlanPicture, pictureChecks, pictureSource, renderDelivered } from './plan-picture';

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
