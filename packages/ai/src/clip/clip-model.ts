import type { VisualSearchCrop } from '@tatva/contracts';
import sharp from 'sharp';

/** The model id recorded with every vector (file_embeddings.model), so a model change can re-embed. */
export const CLIP_MODEL_VERSION = 'openclip-vit-b32-laion2b-s34b-b79k';
export const CLIP_DIMENSIONS = 512;
export const CLIP_SIZE = 224;

// OpenCLIP's published image normalisation for ViT-B-32.
const MEAN = [0.48145466, 0.4578275, 0.40821073] as const;
const STD = [0.26862954, 0.26130258, 0.27577711] as const;

/** Scale to unit length, so a dot product is the cosine similarity. Zero vectors stay zero. */
export function l2Normalize(v: ArrayLike<number>): number[] {
  let sum = 0;
  for (let i = 0; i < v.length; i += 1) sum += (v[i] as number) ** 2;
  const norm = Math.sqrt(sum);
  return Array.from(v, (x) => (norm > 0 ? x / norm : 0));
}

/**
 * A photo into the encoder's input: optional crop, resize so the short side is 224 (bicubic), centre
 * crop 224 x 224, RGB, 0 to 1, per channel mean and standard deviation, channels first.
 */
export async function preprocessClip(
  image: Buffer,
  crop?: VisualSearchCrop,
): Promise<Float32Array> {
  let pipeline = sharp(image, { failOn: 'none' }).rotate();
  if (crop) {
    const meta = await sharp(image, { failOn: 'none' }).rotate().metadata();
    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    const left = Math.min(Math.floor(crop.x * width), Math.max(width - 1, 0));
    const top = Math.min(Math.floor(crop.y * height), Math.max(height - 1, 0));
    pipeline = sharp(await pipeline.toBuffer(), { failOn: 'none' }).extract({
      left,
      top,
      width: Math.max(1, Math.min(Math.round(crop.w * width), width - left)),
      height: Math.max(1, Math.min(Math.round(crop.h * height), height - top)),
    });
  }
  const { data } = await pipeline
    .removeAlpha()
    .resize(CLIP_SIZE, CLIP_SIZE, { fit: 'cover', position: 'centre', kernel: 'cubic' })
    .raw()
    .toColourspace('srgb')
    .toBuffer({ resolveWithObject: true });
  const plane = CLIP_SIZE * CLIP_SIZE;
  const out = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i += 1) {
    for (let c = 0; c < 3; c += 1) {
      out[c * plane + i] = ((data[i * 3 + c] as number) / 255 - MEAN[c]!) / STD[c]!;
    }
  }
  return out;
}
