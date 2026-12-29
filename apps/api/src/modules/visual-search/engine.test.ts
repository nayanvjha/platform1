import type { DbHandle } from '@tatva/db';
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { CLIP_DIMENSIONS, CLIP_MODEL_VERSION, CLIP_SIZE, l2Normalize } from './clip-model';
import { selectEmbedder } from './engine';
import { OnnxClipEmbedder, type OnnxLoader } from './onnx-clip-embedder';
import { PgVisualIndex, vectorLiteral } from './pg-visual-index';

/** PT-07 part 2: which encoder is chosen, the encoder around a stand-in session, the guarded index. */
describe('selectEmbedder', () => {
  it('is null with no model path, so the route stays index_not_ready', () => {
    expect(selectEmbedder({ VISUAL_SEARCH_MODEL_PATH: undefined })).toBeNull();
    expect(selectEmbedder({ VISUAL_SEARCH_MODEL_PATH: '   ' })).toBeNull();
  });

  it('is the OpenCLIP adapter once a model path is set, without loading it yet', () => {
    const e = selectEmbedder({ VISUAL_SEARCH_MODEL_PATH: '/models/clip.onnx' });
    expect(e).toBeInstanceOf(OnnxClipEmbedder);
    expect(e?.modelVersion).toBe(CLIP_MODEL_VERSION);
    expect(e?.dimensions).toBe(CLIP_DIMENSIONS);
  });
});

describe('l2Normalize', () => {
  it('gives unit length and leaves a zero vector at zero', () => {
    const v = l2Normalize([3, 4]);
    expect(v[0]).toBeCloseTo(0.6);
    expect(v[1]).toBeCloseTo(0.8);
    expect(l2Normalize([0, 0])).toEqual([0, 0]);
  });
});

describe('OnnxClipEmbedder', () => {
  const png = () =>
    sharp({ create: { width: 40, height: 30, channels: 3, background: '#a0522d' } })
      .png()
      .toBuffer();

  it('feeds a 1x3x224x224 tensor and returns a unit 512 vector; loads the model once', async () => {
    const run = vi.fn().mockResolvedValue({ out: { data: new Float32Array(512).fill(2) } });
    const load: OnnxLoader = vi.fn().mockResolvedValue({
      runtime: {
        Tensor: class {
          constructor(
            readonly type: string,
            readonly data: Float32Array,
            readonly dims: number[],
          ) {}
        },
      },
      session: { inputNames: ['in'], outputNames: ['out'], run },
    });
    const e = new OnnxClipEmbedder('/models/clip.onnx', load);
    const image = await png();
    const a = await e.embed(image, 'image/png');
    await e.embed(image, 'image/png', { x: 0, y: 0, w: 0.5, h: 0.5 });
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith('/models/clip.onnx');
    const tensor = run.mock.calls[0]![0].in as { dims: number[]; data: Float32Array };
    expect(tensor.dims).toEqual([1, 3, CLIP_SIZE, CLIP_SIZE]);
    expect(tensor.data.length).toBe(3 * CLIP_SIZE * CLIP_SIZE);
    expect(a).toHaveLength(512);
    expect(Math.hypot(...a)).toBeCloseTo(1);
  });

  it('retries loading after a failure, such as weights not yet in place', async () => {
    const load: OnnxLoader = vi
      .fn()
      .mockRejectedValueOnce(new Error('no weights'))
      .mockResolvedValue({
        runtime: { Tensor: class {} as never },
        session: {
          inputNames: ['in'],
          outputNames: ['out'],
          run: () => Promise.resolve({ out: { data: [1, 0] } }),
        },
      });
    const e = new OnnxClipEmbedder('/models/clip.onnx', load);
    const image = await png();
    await expect(e.embed(image, 'image/png')).rejects.toThrow('no weights');
    await expect(e.embed(image, 'image/png')).resolves.toEqual([1, 0]);
  });
});

describe('PgVisualIndex', () => {
  const handle = (rows: unknown[]) => {
    const execute = vi.fn().mockResolvedValue(rows);
    return { handle: { db: { execute } } as unknown as DbHandle, execute };
  };

  it('is not ready, and answers null without querying vectors, while the table is missing', async () => {
    const { handle: h, execute } = handle([{ ok: false }]);
    const index = new PgVisualIndex(h);
    expect(await index.count('m', [])).toBeNull();
    expect(await index.nearest([0.1, 0.2], 'm', 5, 'viewer', [])).toBeNull();
    expect(execute).toHaveBeenCalledTimes(2); // only the to_regclass check, twice
  });

  it('queries the nearest photos once the table exists', async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce([{ ok: true }])
      .mockResolvedValueOnce([{ design_id: 'd1' }]);
    const index = new PgVisualIndex({ db: { execute } } as unknown as DbHandle);
    expect(await index.nearest([0.1, 0.2], 'm', 5, 'viewer', [])).toEqual([{ design_id: 'd1' }]);
  });

  it('writes a pgvector literal', () => {
    expect(vectorLiteral([0.5, -1, 2])).toBe('[0.5,-1,2]');
  });
});
