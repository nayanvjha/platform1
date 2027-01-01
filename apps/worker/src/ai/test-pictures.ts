import type { StoredOpenings } from '@tatva/ai';
import type { ImageConcept } from '@tatva/contracts';
import type { Sql } from 'postgres';
import { z } from 'zod';
import type { GateOpenings } from './output-gate';
import { readSetting } from './settings';

/**
 * Stand-in pictures for a run on the test adapter (local and test only; `ctx.allowTestHooks`). They
 * come from `params.test_output`, or from the setting `ai.test.workspace_output` so a person can see
 * each answer on a phone. A key is the picture's place in the run ("1"), or "1:again" for the second
 * drawing. No environment that a member reaches reads either one.
 */
export const TEST_OUTPUT_SETTING = 'ai.test.workspace_output';

export async function testOutputs(
  sql: Sql,
  allowed: boolean,
  fromParams: unknown,
): Promise<Record<string, unknown>> {
  if (!allowed) return {};
  if (fromParams && typeof fromParams === 'object') return fromParams as Record<string, unknown>;
  const stored = await readSetting(
    sql,
    TEST_OUTPUT_SETTING,
    z.record(z.string(), z.string()),
  ).catch(() => undefined);
  return stored ?? {};
}

/** AI-02: how far the `window_moved` stand-in goes sideways, as a share of its width. */
const MOVED = 0.12;

/** Stand-in places of one window, for `window_moved`. */
export function testOpenings(kind: unknown): GateOpenings | null {
  if (kind !== 'window_moved') return null;
  const at = (x: number): StoredOpenings => ({
    openings: [{ kind: 'window', box: [x, 0.2, x + 0.2, 0.6] }],
    sure: true,
  });
  return { before: at(0.1), after: at(0.1 + MOVED) };
}

/** What a picture's bytes become. */
export async function testBytes(
  kind: unknown,
  concept: ImageConcept,
  inputBytes: Buffer | null,
  referenceBytes: Buffer | null = null,
): Promise<ImageConcept> {
  const sharp = (await import('sharp')).default;
  // ARD 08: the concept comes back as the first reference picture (the copy check must catch it).
  if (kind === 'reference' && referenceBytes) {
    const meta = await sharp(referenceBytes).metadata();
    return {
      bytes: referenceBytes,
      mime: 'image/jpeg',
      width: meta.width ?? concept.width,
      height: meta.height ?? concept.height,
    };
  }
  if (kind === 'blank') {
    const bytes = await sharp({
      create: { width: concept.width, height: concept.height, channels: 3, background: '#808080' },
    })
      .png()
      .toBuffer();
    return { ...concept, bytes, mime: 'image/png' };
  }
  if (kind === 'square') {
    const bytes = await sharp(Buffer.from(concept.bytes))
      .resize(800, 800, { fit: 'fill' })
      .png()
      .toBuffer();
    return { bytes, mime: 'image/png', width: 800, height: 800 };
  }
  if (kind === 'input' && inputBytes) {
    const meta = await sharp(inputBytes).metadata();
    return {
      bytes: inputBytes,
      mime: 'image/jpeg',
      width: meta.width ?? concept.width,
      height: meta.height ?? concept.height,
    };
  }
  // AI-02: the member's own photo with one side in shade (the room stays), seen from closer up (the
  // walls and openings no longer match), or moved sideways (one window in another place).
  if ((kind === 'kept' || kind === 'drifted' || kind === 'window_moved') && inputBytes) {
    const { data, info } = await sharp(inputBytes)
      .removeAlpha()
      .toBuffer({ resolveWithObject: true });
    const { width, height } = info;
    const part = (share: number, at: number) => ({
      left: Math.round(width * at),
      top: Math.round(height * at),
      width: Math.round(width * share),
      height: Math.round(height * share),
    });
    let picture = sharp(data);
    if (kind === 'kept') {
      const shade = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="g"><stop offset="0" stop-opacity="0.85"/><stop offset="0.5" stop-opacity="0"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`;
      picture = picture.composite([{ input: Buffer.from(shade) }]);
    } else if (kind === 'drifted') {
      picture = picture.extract(part(0.4, 0.35)).resize(width, height, { fit: 'fill' });
    } else {
      const left = Math.round(width * MOVED);
      const rest = await picture
        .extract({ left: 0, top: 0, width: width - left, height })
        .toBuffer();
      picture = sharp(rest).extend({ left, extendWith: 'mirror' });
    }
    return { bytes: await picture.png().toBuffer(), mime: 'image/png', width, height };
  }
  return concept;
}
