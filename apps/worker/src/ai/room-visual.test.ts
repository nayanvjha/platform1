import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AiRegistry, FakeAdapter } from '@tatva/ai';
import {
  AiProviderError,
  DesignSceneV2,
  RoomVisualOutputChecks,
  type ImageEditRequest,
  type ImageResult,
  type RoomVisualLook,
  type RoomVisualSource,
} from '@tatva/contracts';
import { renderRoom, roomCameras, roomModel } from '@tatva/design';
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import {
  badness,
  judge,
  roomInstruction,
  runRoomVisual,
  type RoomVisualContext,
} from './room-visual';

/**
 * Room to real in the worker, with no database: the sql and storage are in memory, the models are
 * the fake ones. The "picture" is the exact drawing itself, or a drawing of a room where a piece was
 * moved, so the test knows the right answer.
 */
const scene = DesignSceneV2.parse(
  JSON.parse(
    readFileSync(
      join(__dirname, '../../../../packages/design/src/render/__fixtures__/living-room.json'),
      'utf8',
    ),
  ),
);
const camera = roomCameras(scene).find((c) => c.id === 'bottom_right')!;
const source: RoomVisualSource = {
  engine: 'room-visual@1',
  design_id: '00000000-0000-4000-8000-0000000000aa',
  version: 4,
  unsaved: false,
  scene_hash: 'a'.repeat(64),
  scene,
  camera,
  light: null,
  visual_key: 'b'.repeat(64),
  carried: { floor: 'tile-grey' },
  direction: null,
};

const drawn = (s: DesignSceneV2) => {
  const r = renderRoom(roomModel(s), camera, { width: 768, height: 512 });
  return sharp(Buffer.from(r.rgb), { raw: { width: 768, height: 512, channels: 3 } })
    .png()
    .toBuffer();
};
const sofaMoved: DesignSceneV2 = {
  ...scene,
  objects: scene.objects.map((o) => (o.id === 'sofa-1' ? { ...o, y_mm: o.y_mm + 900 } : o)),
};

function setup(pictures: Buffer[], look = true, slow = 0, on: () => boolean = () => true) {
  const asked: ImageEditRequest[] = [];
  class Painter extends FakeAdapter {
    override async editImage(req: ImageEditRequest): Promise<ImageResult> {
      if (slow-- > 0) throw new AiProviderError('timeout', 'picture_slow');
      asked.push(req);
      const out = await super.editImage({ ...req, images: req.images });
      const bytes = pictures[Math.min(asked.length, pictures.length) - 1]!;
      return { ...out, concepts: [{ ...out.concepts[0]!, bytes: new Uint8Array(bytes) }] };
    }
  }
  const objects = new Map<string, Buffer>();
  const rows: { text: string; values: unknown[] }[] = [];
  const answer = (text: string, values: unknown[]): unknown[] => {
    if (text.includes('FROM ai_prompts'))
      return [{ system: 'Answer JSON.', template: 'Make it real. Keep the room.' }];
    if (text.includes('FROM settings')) {
      if (values[1] === 'features.room_visualise') return [{ on: on() }];
      const key = values[0];
      if (key === 'ai.capabilities')
        return [
          {
            value: {
              room_analysis: false,
              design_brief: false,
              room_redesign: false,
              moodboard: false,
              design_spec: true,
              room_check: look,
              plan_render: true,
            },
          },
        ];
      if (key === 'ai.routes') {
        const r = { primary: 'fake', model_id: 'fake-1', region: 'local' };
        return [{ value: { design_spec: r, room_check: r, plan_render: r } }];
      }
      if (key === 'ai.providers') return [{ value: { fake: { enabled: true } } }];
      return [];
    }
    if (text.includes('INSERT INTO ai_run_outputs')) return [{ id: 'out-1' }];
    if (text.includes('cancel_requested_at')) return [{ cancel_requested_at: null }];
    return [];
  };
  const sql = Object.assign(
    (parts: TemplateStringsArray, ...values: unknown[]) => {
      const text = parts.join('?');
      rows.push({ text, values });
      return Promise.resolve(answer(text, values));
    },
    { begin: (fn: (tx: unknown) => Promise<unknown>) => fn(sql) },
  ) as never;
  const stages: string[] = [];
  const finish = vi.fn((f: { status: string }) => Promise.resolve(f));
  const provider = new Painter();
  const registry = new AiRegistry([provider]);
  const ctx = {
    deps: {
      sql,
      storage: {
        write: (k: string, b: Buffer) => Promise.resolve(void objects.set(k, b)),
        remove: (k: string) => Promise.resolve(void objects.delete(k)),
        signedRead: (k: string) => Promise.resolve({ url: `https://files.test/${k}` }),
      },
      registry,
      log: { info: vi.fn(), warn: vi.fn() },
    },
    runId: '00000000-0000-4000-8000-0000000000bb',
    userId: '00000000-0000-4000-8000-0000000000cc',
    promptVersion: 'room.v1',
    params: { kind: 'room_visual', source },
    route: { primary: provider, modelId: 'fake-image-1', region: 'local' },
    test: undefined,
    finish,
    event: () => Promise.resolve(),
    progress: (p: { stage: string }) => {
      if (stages.at(-1) !== p.stage) stages.push(p.stage);
      return Promise.resolve();
    },
    attempt: async (_s: string, call: (p: FakeAdapter) => Promise<unknown>) => ({
      result: await call(provider),
      provider,
    }),
    mapError: (e: unknown) => {
      if (e instanceof AiProviderError && e.kind === 'timeout')
        return { status: 'failed', code: 'TIMED_OUT' };
      throw e;
    },
  } as unknown as RoomVisualContext;
  const stored = () => {
    const r = rows.find((x) => x.text.includes('UPDATE ai_run_outputs SET checks'))!;
    return RoomVisualOutputChecks.parse(JSON.parse(String(r.values[0])));
  };
  return { ctx, asked, objects, stages, finish, stored };
}

describe('room to real: one run', () => {
  it('a run that waited while room pictures were switched off ends with nothing sent', async () => {
    const t = setup([await drawn(scene)], true, 0, () => false);
    await runRoomVisual(t.ctx);
    expect(t.asked).toHaveLength(0);
    expect(t.stages).toEqual([]);
    expect(t.finish.mock.calls[0]![0]).toMatchObject({ status: 'cancelled', cost: 0 });
  });

  it('draws the room, goes through six stages, checks the picture and keeps the drawing', async () => {
    const t = setup([await drawn(scene)]);
    await runRoomVisual(t.ctx);
    expect(t.stages).toEqual([
      'understanding',
      'measuring',
      'building',
      'styling',
      'generating',
      'checking',
    ]);
    expect(t.asked).toHaveLength(1);
    expect(t.asked[0]!.images.map((i) => i.role)).toEqual(['base', 'reference_layout']);
    expect(t.asked[0]!.instruction).toMatch(
      /^Make it real\. Keep the room\. This is a living room/,
    );
    // The grey tile of the earlier picture stays, so this view shows the same room.
    expect(t.asked[0]!.instruction).toContain('matt grey tile');
    const { room_visual: c, reference_file_id } = t.stored();
    expect(c).toMatchObject({ verdict: 'close', looked: true, pictures: 1 });
    expect(c.parts.every((p) => ['in_place', 'out_of_view'].includes(p.state))).toBe(true);
    expect([...t.objects.keys()]).toContain(`files/${reference_file_id}/original.png`);
    // The phone asks for the display copy by name.
    expect([...t.objects.keys()]).toContain(`files/${reference_file_id}/display.jpg`);
    expect([...t.objects.keys()].some((k) => k.startsWith('ai-port/'))).toBe(false);
    expect(t.finish).toHaveBeenCalledWith(expect.objectContaining({ status: 'done' }));
  });

  it('finds a moved sofa by measuring, asks once more and keeps the better picture', async () => {
    const t = setup([await drawn(sofaMoved), await drawn(scene)], false);
    await runRoomVisual(t.ctx);
    expect(t.asked).toHaveLength(2);
    expect(t.asked[1]!.instruction).toContain('three-seat sofa was not where the drawing has it');
    expect(t.stored().room_visual).toMatchObject({ verdict: 'close', looked: false, pictures: 2 });
  });

  it('asks once more for a picture that hangs, and gives up after the second', async () => {
    const one = setup([await drawn(scene)], true, 1);
    await runRoomVisual(one.ctx);
    expect(one.asked).toHaveLength(1);
    expect(one.stored().room_visual).toMatchObject({ verdict: 'close', pictures: 1 });
    const two = setup([await drawn(scene)], true, 2);
    await runRoomVisual(two.ctx);
    expect(two.asked).toHaveLength(0);
    expect(two.finish).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'failed', error_code: 'TIMED_OUT' }),
    );
  }, 30_000);

  it('says loose when the correction did not help, and never makes a third picture', async () => {
    const moved = await drawn(sofaMoved);
    const t = setup([moved, moved, moved], false);
    await runRoomVisual(t.ctx);
    expect(t.asked).toHaveLength(2);
    const c = t.stored().room_visual;
    expect(c.verdict).toBe('loose');
    expect(c.parts.find((p) => p.id === 'sofa-1')!.state).toBe('moved');
  }, 30_000);
});

describe('room to real: judging', () => {
  const outlines = [
    { id: 'structure', kind: 'structure' as const, label: 'Walls', share: 0.6, points: [] },
    { id: 'table-1', kind: 'piece' as const, label: 'Round coffee table', share: 0.1, points: [] },
  ];
  const place = (id: string, state: 'in_place' | 'moved' | 'unclear') => ({
    id,
    points: 200,
    match: 0.8,
    chance: 0.3,
    shift: 0,
    state,
  });
  const look = (over: Partial<RoomVisualLook> = {}): RoomVisualLook => ({
    same_camera: true,
    walls_same: true,
    walls_note: '',
    parts: [{ id: 'table-1', state: 'in_place', note: '' }],
    extras: [],
    materials_wrong: [],
    ...over,
  });
  const ok = [place('structure', 'in_place'), place('table-1', 'in_place')];

  it('is close only when code and the look agree', () => {
    expect(judge(outlines, ok, look(), true, 1).checks.verdict).toBe('close');
    expect(judge(outlines, ok, look(), false, 1).checks.verdict).toBe('not_checked');
    expect(judge(outlines, null, look(), true, 1).checks.verdict).toBe('not_checked');
  });

  it('reports a changed shape, an added thing and a moved wall', () => {
    const changed = judge(
      outlines,
      ok,
      look({ parts: [{ id: 'table-1', state: 'changed', note: 'It is square.' }] }),
      true,
      1,
    );
    expect(changed.checks.verdict).toBe('loose');
    expect(changed.problems[0]).toContain('round coffee table');
    const extra = judge(outlines, ok, look({ extras: ['a floor lamp'] }), true, 1);
    expect(extra.checks.verdict).toBe('loose');
    expect(badness(extra.checks)).toBeGreaterThan(0);
    const walls = judge(
      outlines,
      [place('structure', 'moved'), place('table-1', 'in_place')],
      look({ walls_same: false, walls_note: 'A window was added.' }),
      true,
      1,
    );
    expect(walls.checks.structure.state).toBe('changed');
  });

  it('calls a disagreement unclear instead of passing it', () => {
    const r = judge(
      outlines,
      [place('structure', 'in_place'), place('table-1', 'moved')],
      look(),
      true,
      1,
    );
    expect(r.checks.parts[0]!.state).toBe('unclear');
    expect(r.checks.verdict).toBe('loose');
  });

  it('never sends a size to the image model', () => {
    expect(roomInstruction('Keep it.', 'A sofa 2 m long.', '')).toBeNull();
    expect(roomInstruction('Keep it.', 'A sofa.', 'the sofa was 300 mm off')).toBe(
      'Keep it. A sofa.',
    );
  });
});
