import type { RoomVisualItem } from '@tatva/contracts';
import { DesignSceneV2 } from '@tatva/contracts';
import scene from '../../../../packages/design/src/render/__fixtures__/living-room.json';
import {
  checkLine,
  draftLayout,
  freeView,
  pictureFrom,
  readRoomPage,
  roomMesh,
  roomPage,
  setDraftLayout,
} from './room-visual';

jest.mock('./api', () => ({ api: { request: jest.fn() } }));

const room = DesignSceneV2.parse(scene);
const item = (over: Partial<RoomVisualItem>) =>
  ({
    run_id: 'a',
    status: 'done',
    file_id: 'f',
    current: true,
    camera: { id: 'door' },
    ...over,
  }) as RoomVisualItem;
const checks = (over: object) =>
  ({
    verdict: 'loose',
    structure: { state: 'in_place' },
    parts: [{ label: 'Three-seat sofa', state: 'moved' }],
    extras: [],
    ...over,
  }) as unknown as RoomVisualItem['checks'];

describe('room to real on the phone', () => {
  it('sends every part of the stored room to the 3D page, sized in millimetres', () => {
    const m = roomMesh(room);
    expect([m.w, m.d]).toEqual([room.room.width.value_mm, room.room.depth.value_mm]);
    for (const p of m.parts) for (const q of p.s) expect(q.p.length).toBe(q.n.length * 3);
    expect(JSON.stringify(m).length).toBeLessThan(600_000);
  });

  it('has a page with no network address in it', () => {
    expect(roomPage('#F2EEE4')).not.toMatch(/https?:/);
  });

  it('takes a turned view from the page and nothing it does not know', () => {
    const says = readRoomPage(
      JSON.stringify({ type: 'turned', eye: [1, 2, 1500], target: [3, 4, 900], fov_deg: 58 }),
    );
    expect(says?.type).toBe('turned');
    expect(freeView(says as never)).toMatchObject({ id: 'free', eye: [1, 2, 1500] });
    expect(readRoomPage('{"type":"other"}')).toBeNull();
    expect(readRoomPage('not json')).toBeNull();
  });

  it('shows an earlier picture only when the room is still the same', () => {
    expect(pictureFrom([item({ current: false })], 'door')).toBeNull();
    expect(pictureFrom([item({ current: false }), item({ run_id: 'b' })], 'door')?.run_id).toBe(
      'b',
    );
  });

  it('says what looks different and never calls a picture exact', () => {
    const loose = checkLine(item({ checks: checks({}) }))!;
    expect(loose).toMatchObject({ tone: 'warning' });
    expect(loose.line).toContain('three-seat sofa');
    const close = checkLine(item({ checks: checks({ verdict: 'close', parts: [] }) }))!;
    expect(close.line).not.toMatch(/exact/i);
    expect(checkLine(item({ checks: null }))).toBeNull();
  });

  it('keeps a layout card until the room page has used it', () => {
    setDraftLayout('d', { title: 'Gather round', version: 3, scene: room });
    expect(draftLayout('d')?.title).toBe('Gather round');
    setDraftLayout('d', null);
    expect(draftLayout('d')).toBeNull();
  });
});
