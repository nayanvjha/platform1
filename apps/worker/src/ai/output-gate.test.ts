import { drawSyntheticRoom, openingsFromSynthetic, syntheticPng } from '@tatva/ai';
import { PRESERVATION_PLACEHOLDER, PreservationGate } from '@tatva/contracts';
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { gateMode, gateVerdict, linesTell, retryFits, runOutputGate } from './output-gate';

const setting = { ...PRESERVATION_PLACEHOLDER, mode: 'block' as const };
const deps = { sql: null as never, log: { warn: vi.fn() } };
const room = (windowShiftPx = 0) => drawSyntheticRoom('living_box', 1, { windowShiftPx });
const png = async (r: ReturnType<typeof room>) =>
  sharp(Buffer.from(r.raster.data), {
    raw: { width: r.raster.width, height: r.raster.height, channels: 3 },
  })
    .png()
    .toBuffer();
const NONE = { before: null, after: null };
const gate = async (over: Partial<Parameters<typeof runOutputGate>[1]>) => {
  const photo = await png(room());
  const r = await runOutputGate(deps, {
    runId: 'r',
    photo,
    picture: photo,
    openings: NONE,
    linesTell: true,
    setting,
    mode: 'block',
    ...over,
  });
  expect(PreservationGate.parse(r.gate)).toEqual(r.gate);
  return r;
};

/** AI-02 FR-3: kept, drifted or unreadable, from what can be measured for free. */
describe('the output gate', () => {
  it('a window moved by 12 percent of the width is a drift', async () => {
    const moved = room(Math.round(room().raster.width * 0.12));
    const r = await gate({
      picture: await png(moved),
      openings: { before: openingsFromSynthetic(room()), after: openingsFromSynthetic(moved) },
    });
    expect(r.gate).toMatchObject({ verdict: 'drifted', reason: 'window_moved', mode: 'block' });
  });

  it('the same room is kept, by its openings and by its lines alone', async () => {
    const same = openingsFromSynthetic(room());
    expect((await gate({ openings: { before: same, after: same } })).gate).toMatchObject({
      verdict: 'kept',
      reason: null,
      checked: ['windows_doors', 'room_lines'],
    });
    expect((await gate({})).gate).toMatchObject({ verdict: 'kept', checked: ['room_lines'] });
  });

  it('a door that is gone is named as the door', () => {
    const before = openingsFromSynthetic(room());
    const after = { ...before, openings: before.openings.filter((o) => o.kind !== 'door') };
    expect(gateVerdict({ before, after }, null)).toMatchObject({
      verdict: 'drifted',
      reason: 'door_moved',
    });
  });

  it('a picture of another room is a changed layout', async () => {
    const other = await sharp({
      create: { width: 800, height: 600, channels: 3, background: '#808080' },
    })
      .composite([
        {
          input: Buffer.from(
            '<svg width="800" height="600">' +
              Array.from(
                { length: 40 },
                (_, i) => `<rect x="${i * 20}" width="10" height="600"/>`,
              ).join('') +
              '</svg>',
          ),
        },
      ])
      .png()
      .toBuffer();
    expect((await gate({ picture: other })).gate).toMatchObject({
      verdict: 'drifted',
      reason: 'layout_changed',
    });
  });

  it('is unreadable, never a pass, when nothing can be compared', async () => {
    expect((await gate({ photo: null })).gate.verdict).toBe('unreadable');
    expect((await gate({ picture: new Uint8Array([1, 2, 3]) })).gate.verdict).toBe('unreadable');
    // An emptied or furnished room: the lines are kept for staff but say nothing about the walls.
    const r = await gate({ linesTell: false });
    expect(r.gate).toMatchObject({ verdict: 'unreadable', checked: [] });
    expect(r.block.i01_f1).toBeGreaterThan(0);
  });

  it('reads the lines only where the room is meant to stay as it is', () => {
    expect(linesTell({ preservation: 'strict' })).toBe(true);
    expect(linesTell({ preservation: 'conceptual' })).toBe(false);
    expect(linesTell({ preservation: 'strict', photo_pass: 'clear' })).toBe(false);
    expect(linesTell({ preservation: 'strict', job: 'furnish' })).toBe(false);
  });

  it('the stand-in evaluation picture reads as a picture', () => {
    expect(syntheticPng(room())).toBeTruthy();
  });
});

describe('when it blocks', () => {
  const sql = (value: unknown) =>
    (() => Promise.resolve(value === undefined ? [] : [{ value }])) as never;
  it('needs both the mode and the switch', async () => {
    expect(await gateMode(sql({ enabled: true }), setting)).toBe('block');
    expect(await gateMode(sql({ enabled: false }), setting)).toBe('report');
    expect(await gateMode(sql(undefined), setting)).toBe('report');
    expect(await gateMode(sql({ enabled: true }), { ...setting, mode: 'report' })).toBe('report');
    expect(await gateMode((() => Promise.reject(new Error('down'))) as never, setting)).toBe(
      'report',
    );
  });

  it('draws again only while the whole run stays within its ceiling', () => {
    const run = { briefPaise: 0, picturePaise: 200, ceilingPaise: 500 };
    expect(retryFits({ ...run, pictures: 1 })).toBe(true);
    expect(retryFits({ ...run, pictures: 1, picturePaise: 300 })).toBe(false);
    expect(retryFits({ ...run, pictures: 3, picturePaise: 300 })).toBe(true);
    expect(retryFits({ ...run, pictures: 1, briefPaise: 150 })).toBe(false);
  });
});
