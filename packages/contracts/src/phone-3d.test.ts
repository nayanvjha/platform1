import { describe, expect, it } from 'vitest';
import { Phone3DToApp, Phone3DToPage, PHONE_3D_PATH, readPhone3D } from './phone-3d';

// A valid `show` is round-tripped in the web's bridge test, which has a real plan to send.

describe('AHS-P08.2 phone 3D bridge', () => {
  it('rejects a show without a valid plan, other versions and anything not a JSON string', () => {
    const show = { v: 1, type: 'show', scene: { nope: 1 }, level_id: 'l1' };
    expect(readPhone3D(Phone3DToPage, JSON.stringify(show))).toBeNull();
    expect(readPhone3D(Phone3DToPage, JSON.stringify({ v: 2, type: 'frame' }))).toBeNull();
    expect(
      readPhone3D(Phone3DToPage, JSON.stringify({ v: 1, type: 'frame', token: 'x' })),
    ).toBeNull();
    expect(readPhone3D(Phone3DToPage, '{not json')).toBeNull();
    expect(readPhone3D(Phone3DToPage, { v: 1, type: 'frame' })).toBeNull();
    expect(
      readPhone3D(Phone3DToPage, JSON.stringify({ v: 1, type: 'view', name: 'Sofa' })),
    ).toEqual({ v: 1, type: 'view', name: 'Sofa' });
    expect(readPhone3D(Phone3DToPage, JSON.stringify({ v: 1, type: 'view', name: '' }))).toBeNull();
    expect(readPhone3D(Phone3DToPage, JSON.stringify({ v: 1, type: 'frame' }))).toEqual({
      v: 1,
      type: 'frame',
    });
  });

  it('reads every page message', () => {
    for (const m of [
      { v: 1, type: 'listening' },
      { v: 1, type: 'drawn', ms: 412 },
      { v: 1, type: 'failed', reason: 'webgl' },
      { v: 1, type: 'failed', reason: 'context_lost' },
      { v: 1, type: 'use_iso' },
    ])
      expect(readPhone3D(Phone3DToApp, JSON.stringify(m))).toEqual(m);
    expect(readPhone3D(Phone3DToApp, JSON.stringify({ v: 1, type: 'drawn', ms: -1 }))).toBeNull();
    expect(
      readPhone3D(Phone3DToApp, JSON.stringify({ v: 1, type: 'failed', reason: 'memory' })),
    ).toBeNull();
  });

  it('the page address carries nothing but its path', () => {
    expect(PHONE_3D_PATH).toBe('/studio/plan/phone-3d');
  });
});
