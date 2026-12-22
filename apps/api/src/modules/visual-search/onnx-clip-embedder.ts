import type { VisualSearchCrop, VisualSearchMime } from '@tatva/contracts';
import {
  CLIP_DIMENSIONS,
  CLIP_MODEL_VERSION,
  CLIP_SIZE,
  l2Normalize,
  preprocessClip,
} from './clip-model';
import type { ImageEmbedder } from './ports';

/** The slice of onnxruntime-node this adapter uses, so tests can plug in a stand-in session. */
export interface ClipSession {
  readonly inputNames: readonly string[];
  readonly outputNames: readonly string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, { data: ArrayLike<number> }>>;
}
export interface OnnxRuntime {
  Tensor: new (type: 'float32', data: Float32Array, dims: number[]) => unknown;
}

export type OnnxLoader = (
  modelPath: string,
) => Promise<{ runtime: OnnxRuntime; session: ClipSession }>;

/** Loads onnxruntime-node only when a real model is configured; the package is not touched otherwise. */
export const loadOnnx: OnnxLoader = async (modelPath) => {
  const ort = await import('onnxruntime-node');
  const session = await ort.InferenceSession.create(modelPath, { executionProviders: ['cpu'] });
  return { runtime: ort as unknown as OnnxRuntime, session: session as unknown as ClipSession };
};

/**
 * PT-07: OpenCLIP ViT-B/32 (laion2B-s34B-b79K, MIT) image encoder on onnxruntime-node, CPU, in this
 * process. No provider call and no copy of the photo leaves the server. The weights are a file at
 * `VISUAL_SEARCH_MODEL_PATH`, fetched at deploy time and never committed.
 */
export class OnnxClipEmbedder implements ImageEmbedder {
  readonly modelVersion = CLIP_MODEL_VERSION;
  readonly dimensions = CLIP_DIMENSIONS;
  private loaded: Promise<{ runtime: OnnxRuntime; session: ClipSession }> | null = null;

  constructor(
    private readonly modelPath: string,
    private readonly load: OnnxLoader = loadOnnx,
  ) {}

  async embed(image: Buffer, _mime: VisualSearchMime, crop?: VisualSearchCrop): Promise<number[]> {
    this.loaded ??= this.load(this.modelPath);
    let engine;
    try {
      engine = await this.loaded;
    } catch (err) {
      this.loaded = null; // try again on the next request, e.g. after the weights are put in place
      throw err;
    }
    const { runtime, session } = engine;
    const input = await preprocessClip(image, crop);
    const tensor = new runtime.Tensor('float32', input, [1, 3, CLIP_SIZE, CLIP_SIZE]);
    const inputName = session.inputNames[0];
    const outputName = session.outputNames[0];
    if (!inputName || !outputName) throw new Error('the image encoder has no input or output');
    const result = await session.run({ [inputName]: tensor });
    return l2Normalize(result[outputName]!.data);
  }
}
