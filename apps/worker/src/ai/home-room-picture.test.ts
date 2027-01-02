import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { FakeAdapter } from '@tatva/ai';
import {
  AiCapabilitiesSetting,
  AiProviderError,
  RoomPictureState,
  type ImageEditRequest,
  type ImageResult,
  type StructuredRequest,
} from '@tatva/contracts';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import steps from '../../../../packages/core/testing/bedroom-steps.json';
import { isHomeRoomPicture, runHomeRoomPicture } from './home-room-picture';
import type { RoomVisualContext } from './room-visual';

/**
 * A picture of a planned bedroom in the worker, without a database: the room service is a stand-in
 * that answers as told, and so is the image model. Nothing is paid and no picture is judged here.
 */
const KEY = 'k'.repeat(40);
const v = steps.start.project.versions[0]!;
const room = { scene: v.scene, finish: v.options.finish };
const note = 'For the look only. Not in your plan and not in the price:';
const blank = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: 'white' } })
    .png()
    .toBuffer();
let made: object;
let said: unknown;
let judged: unknown[] = [];
let status = 200;
let asked: { url?: string; key?: string; body: unknown }[] = [];
let service: Server;
let roomEngine: { url: string; key: string };

beforeAll(async () => {
  made = {
    drawing: (await blank(1536, 1024)).toString('base64'),
    above: (await blank(640, 960)).toString('base64'),
    instruction: 'Make it real. Written by the room service.',
    note,
    added: ['bedside tables', 'curtains'],
  };
  service = createServer((req, res) => {
    let raw = '';
    req.on('data', (d: Buffer) => (raw += d.toString()));
    req.on('end', () => {
      asked.push({ url: req.url, key: req.headers.authorization, body: JSON.parse(raw) });
      const out = req.url === '/v1/judge' ? judged.shift() : said;
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(out));
    });
  });
  await new Promise<void>((r) => service.listen(0, '127.0.0.1', r));
  roomEngine = {
    url: `http://127.0.0.1:${(service.address() as AddressInfo).port}`,
    key: KEY,
  };
});
afterAll(() => void service.close());
beforeEach(() => {
  asked = [];
  status = 200;
  said = { picture: made };
});

const SETTINGS = (looker: boolean): Record<string, unknown> => ({
  'ai.capabilities': { ...CAPS, room_check: looker },
  'ai.routes': {},
  'ai.providers': {},
});
const CAPS = Object.fromEntries(Object.keys(AiCapabilitiesSetting.shape).map((k) => [k, false]));

function setup({
  on = true,
  engine = true,
  slow = false,
  looker = true,
  answer = '{"ideas":[]}',
}: {
  on?: boolean;
  engine?: boolean;
  slow?: boolean;
  looker?: boolean;
  answer?: string | null;
} = {}) {
  const sent: ImageEditRequest[] = [];
  const looked: StructuredRequest[] = [];
  class Painter extends FakeAdapter {
    override estimate() {
      return { paise: 700, basis: 'stand-in' };
    }
    override analyseImage(req: StructuredRequest) {
      looked.push(req);
      return Promise.resolve({
        output: { parts: {}, faults: [] },
        usage: { tokens_in: 1, tokens_out: 1, images_out: 0 },
        latency_ms: 1,
        billed_paise: 90,
        provider: 'fake',
        model_id: req.model_id,
        region: 'local',
      });
    }
    override editImage(req: ImageEditRequest): Promise<ImageResult> {
      sent.push(req);
      return slow
        ? Promise.reject(new AiProviderError('timeout', 'picture_slow'))
        : super.editImage(req);
    }
  }
  const objects = new Set<string>();
  const rows: { text: string; values: unknown[] }[] = [];
  const sql = Object.assign(
    (parts: TemplateStringsArray, ...values: unknown[]) => {
      const text = parts.join('?');
      rows.push({ text, values });
      if (text.includes('idea_answer')) return Promise.resolve([{ answer }]);
      if (text.includes('SELECT value FROM settings'))
        return Promise.resolve([{ value: SETTINGS(looker)[values[0] as string] }]);
      if (text.includes('FROM settings')) return Promise.resolve([{ on }]);
      if (text.includes('INSERT INTO ai_run_outputs')) return Promise.resolve([{ id: 'out-1' }]);
      return Promise.resolve([]);
    },
    { begin: (fn: (tx: unknown) => Promise<unknown>) => fn(sql) },
  ) as never;
  const events: unknown[] = [];
  const finish = vi.fn((f: { status: string }) => Promise.resolve(f));
  const provider = new Painter();
  const ctx = {
    deps: {
      sql,
      storage: {
        write: (k: string) => Promise.resolve(void objects.add(k)),
        remove: (k: string) => Promise.resolve(void objects.delete(k)),
        signedRead: (k: string) => Promise.resolve({ url: `https://files.test/${k}` }),
      },
      registry: { resolve: () => ({ primary: provider, modelId: 'fake-eye-1', region: 'local' }) },
      log: { info: vi.fn(), warn: vi.fn() },
      ...(engine ? { roomEngine } : {}),
    },
    runId: '00000000-0000-4000-8000-0000000000bb',
    userId: '00000000-0000-4000-8000-0000000000cc',
    promptVersion: 'home-room-picture-1',
    params: { kind: 'home_room_picture', source: room },
    route: { primary: provider, modelId: 'fake-image-1', region: 'local' },
    finish,
    event: (...e: unknown[]) => Promise.resolve(void events.push(e)),
    progress: () => Promise.resolve(),
    attempt: async (_s: string, call: (p: FakeAdapter) => Promise<unknown>) => ({
      result: await call(provider),
      provider,
    }),
    mapError: (e: unknown) => {
      if (e instanceof AiProviderError) return { status: 'failed', code: 'TIMED_OUT' };
      throw e;
    },
  } as unknown as RoomVisualContext;
  return { ctx, sent, looked, objects, rows, events, finish };
}

describe('a picture of a planned bedroom', () => {
  it('is a plan picture of its own kind', () => {
    expect(isHomeRoomPicture('plan_render', { kind: 'home_room_picture' })).toBe(true);
    expect(isHomeRoomPicture('plan_render', { kind: 'room_visual' })).toBe(false);
  });

  it('has the room drawn, asks once, and keeps the names of what is only for the look', async () => {
    const t = setup();
    await runHomeRoomPicture(t.ctx);
    expect(asked).toEqual([{ url: '/v1/picture', key: `Bearer ${KEY}`, body: room }]);
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]!.images.map((i) => i.role)).toEqual(['base', 'reference_layout']);
    expect(t.finish).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'done', cost: 700, imagesOut: 1 }),
    );
    const checks = JSON.parse(
      String(t.rows.find((r) => r.text.includes('SET checks'))!.values[0]),
    ) as { room_picture: unknown };
    expect(checks.room_picture).toEqual({ note, added: ['bedside tables', 'curtains'] });
    expect(
      RoomPictureState.pick({ note: true, added: true }).safeParse(checks.room_picture).success,
    ).toBe(true);
    // The drawing stays with the picture; the view from above was only for the asking.
    expect([...t.objects].some((k) => k.startsWith('ai-port/'))).toBe(false);
  });

  describe('of a design the person chose', () => {
    const design = {
      words: 'deep green',
      budget_paise: 30_000_000,
      price_paise: null,
      round: 2,
      furnish: true,
      pick: 1,
      title: 'Moss and oak',
    };
    const answer = (title: string) => ({
      designs: [{ title: 'Another', idea: 'x' }, { title }, { title: 'A third' }],
      previews: [],
      furnished: { memory: { left_behind: true } },
      picture: { ...made, instruction: 'w'.repeat(6_000), viewer: { system: 's', text: 't' } },
    });

    it('asks for the same designs again and has that one drawn', async () => {
      said = answer(design.title);
      const t = setup();
      (t.ctx as { params: unknown }).params = {
        kind: 'home_room_picture',
        source: { ...room, design },
      };
      await runHomeRoomPicture(t.ctx);
      expect(asked).toHaveLength(1);
      expect(asked[0]!.url).toBe('/v1/design');
      expect(asked[0]!.body).toEqual({
        ...room,
        words: 'deep green',
        budget_paise: 30_000_000,
        price_paise: null,
        seed: 'round-2',
        draw: 1,
        furnish: { shell: true, at: expect.any(String) as string },
      });
      // Long words reach the model whole.
      expect(t.sent.map((s) => s.instruction.length)).toEqual([6_000]);
      expect(t.finish).toHaveBeenCalledWith(expect.objectContaining({ status: 'done' }));
      expect(JSON.stringify(t.rows)).not.toContain('left_behind');
    });

    it('makes nothing when the service now gives another design in its place', async () => {
      said = answer('Something else');
      const t = setup();
      (t.ctx as { params: unknown }).params = {
        kind: 'home_room_picture',
        source: { ...room, design },
      };
      await runHomeRoomPicture(t.ctx);
      expect(t.sent).toHaveLength(0);
      expect(t.finish.mock.calls[0]![0]).toMatchObject({ error_code: 'INPUT_UNAVAILABLE' });
    });
  });

  describe('of an idea that Tatva AI wrote', () => {
    const design = { words: 'after rain', budget_paise: null, price_paise: null, round: 0, pick: 1, title: 'Two readers', ideas: '00000000-0000-4000-8000-0000000000dd' }; // prettier-ignore
    const drawn = (id = 'written.idea-writer-1.1') => ({
      designs: [],
      ideas: [
        { id: 'written.idea-writer-1.0', name: 'One' },
        { id, name: 'Two readers' },
      ],
      picture: { ...made, viewer: { system: 'Look closely.', text: '{}' } },
    });
    const make = async (verdicts: string[], how: Parameters<typeof setup>[0] = {}) => {
      said = drawn();
      judged = verdicts.map((d) => ({ do: d, mend: d === 'again' ? ['keep the window'] : [] }));
      const t = setup(how);
      (t.ctx as { params: unknown }).params = { kind: 'home_room_picture', source: { ...room, design } }; // prettier-ignore
      await runHomeRoomPicture(t.ctx);
      return t;
    };

    it('is shown once a second model found the room in it', async () => {
      const t = await make(['show']);
      expect(asked.map((a) => a.url)).toEqual(['/v1/design', '/v1/judge']);
      expect(asked[0]!.body).toEqual({ ...room, words: 'after rain', budget_paise: null, price_paise: null, seed: 'ideas', draw: 1, picture: 'idea', idea_answer: '{"ideas":[]}', mend: [] }); // prettier-ignore
      expect(asked[1]!.body).toMatchObject({ shape: null, tries: 1, viewer: '{"parts":{},"faults":[]}', design: { draw: 1, picture: 'idea' } }); // prettier-ignore
      // Exactly 240 by 160 pixels of three bytes.
      expect((asked[1]!.body as { rgb_base64: string }).rgb_base64).toHaveLength(153_600);
      expect(t.looked).toHaveLength(1);
      expect(t.looked[0]!.system).toBe('Look closely.');
      expect(t.looked[0]!.images).toHaveLength(2);
      expect(t.finish).toHaveBeenCalledWith(expect.objectContaining({ status: 'done', cost: 790, imagesOut: 1 })); // prettier-ignore
      expect([...t.objects].some((k) => k.startsWith('ai-port/'))).toBe(false);
    });

    it('is made once more with what went wrong, and both are counted', async () => {
      const t = await make(['again', 'show']);
      expect(t.sent).toHaveLength(2);
      expect((asked[2]!.body as { mend: string[] }).mend).toEqual(['keep the window']);
      expect(t.finish.mock.calls).toHaveLength(1);
      expect(t.finish).toHaveBeenCalledWith(expect.objectContaining({ status: 'done', cost: 1_580, imagesOut: 2 })); // prettier-ignore
    });

    it.each([
      [['drawing'], 1],
      [['again', 'again'], 2],
      [['again', 'drawing'], 2],
      [[], 1],
    ] as [string[], number][])(
      // prettier-ignore
      'is never shown when it is doubtful or unseen: %j',
      async (verdicts, n) => {
        const t = await make(verdicts);
        expect(t.sent).toHaveLength(n);
        expect(t.finish.mock.calls).toHaveLength(1);
        expect(t.finish.mock.calls[0]![0]).toMatchObject({ status: 'failed', error_code: 'CHECK_FAILED', imagesOut: n }); // prettier-ignore
        expect(t.rows.some((r) => r.text.includes('INSERT INTO ai_run_outputs'))).toBe(false);
      },
    );

    it('pays for nothing when nobody could look, or the ideas are not this person’s', async () => {
      const blind = await make([], { looker: false });
      expect(blind.sent).toHaveLength(0);
      expect(blind.finish.mock.calls[0]![0]).toMatchObject({ error_code: 'PROVIDER_UNAVAILABLE' });
      const none = await make([], { answer: null });
      expect(none.sent).toHaveLength(0);
      expect(none.finish.mock.calls[0]![0]).toMatchObject({ error_code: 'INPUT_UNAVAILABLE' });
    });

    it('buys no picture of an idea that the service put in the place of a missing one', async () => {
      said = drawn('own-list.2');
      const t = setup();
      (t.ctx as { params: unknown }).params = { kind: 'home_room_picture', source: { ...room, design } }; // prettier-ignore
      await runHomeRoomPicture(t.ctx);
      expect(t.sent).toHaveLength(0);
      expect(t.finish.mock.calls[0]![0]).toMatchObject({ error_code: 'INPUT_UNAVAILABLE' });
    });
  });

  it('never writes down what the model was told', async () => {
    const t = setup();
    await runHomeRoomPicture(t.ctx);
    expect(t.sent[0]!.instruction).toContain('Written by the room service');
    const kept = JSON.stringify([t.rows, t.events, t.finish.mock.calls]);
    expect(kept).not.toContain('Written by the room service');
  });

  it.each([
    ['the service is not set up', { engine: false }, (): void => undefined, 'PROVIDER_UNAVAILABLE'],
    ['the service is away', {}, (): void => void (status = 503), 'PROVIDER_UNAVAILABLE'],
    [
      'the answer is not one',
      {},
      (): void => void (said = { picture: {} }),
      'PROVIDER_UNAVAILABLE',
    ],
    [
      'the room has no such view',
      {},
      (): void => void (said = { picture: null }),
      'INPUT_UNAVAILABLE',
    ],
    ['the switch went off meanwhile', { on: false }, (): void => undefined, 'CANCELLED'],
    [
      'the words hold a price',
      {},
      (): void => void (said = { picture: { ...made, instruction: 'It costs Rs 40,000.' } }),
      'POLICY_BLOCKED',
    ],
  ])('sends nothing and costs nothing when %s', async (_n, how, before, code) => {
    before();
    const t = setup(how);
    await runHomeRoomPicture(t.ctx);
    expect(t.sent).toHaveLength(0);
    expect(t.finish.mock.calls).toHaveLength(1);
    expect(t.finish.mock.calls[0]![0]).toMatchObject({ error_code: code });
    expect(t.finish.mock.calls[0]![0]).not.toHaveProperty('cost', 700);
  });

  it('counts a picture that hung, because it may still be charged', async () => {
    const t = setup({ slow: true });
    await runHomeRoomPicture(t.ctx);
    expect(t.sent).toHaveLength(1);
    expect(t.finish.mock.calls[0]![0]).toMatchObject({ error_code: 'TIMED_OUT', cost: 700 });
  });
});
