import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { compositeEdit, rgbOf } from '../media/composite';
import { maskBits } from '../media/mask-raster';

/**
 * AI-05 AC-1, AC-2 and AI-06 AC-2: twenty marked edits, five real room photos by four marks. The
 * stand-in model does the worst a real one can: it paints the WHOLE picture again, and sends it back
 * smaller and as a JPEG. The stored picture is decoded and counted here, not read from the checks.
 */
const PHOTOS = [
  'bathroom-stone-walnut',
  'bedroom-panelled-headboard',
  'cane-chair-corner',
  'dining-pendant-warm',
  'dining-wide-oak',
];
/** Marks in hundredths of the picture. */
const MARKS: Record<string, string> = {
  'a chair (box)': '<rect x="20" y="55" width="25" height="30" fill="#fff"/>',
  'a lamp (ellipse)': '<ellipse cx="60" cy="25" rx="9" ry="14" fill="#fff"/>',
  'a wall up to the edge': '<polygon points="0,0 55,0 48,60 0,78" fill="#fff"/>',
  'two things':
    '<rect x="8" y="60" width="14" height="20" fill="#fff"/><circle cx="78" cy="66" r="11" fill="#fff"/>',
};
const W = 640;
const FEATHER = 8;

describe('a marked edit keeps everything outside the mark (20 cases)', () => {
  for (const photo of PHOTOS)
    for (const [name, shape] of Object.entries(MARKS))
      it(`${photo}: ${name}`, async () => {
        const file = readFileSync(
          join(__dirname, '../../../../packages/db/sample-content/photos', `${photo}.jpg`),
        );
        const base = await sharp(file).resize({ width: W }).png().toBuffer();
        const b = await rgbOf(base);
        const mask = await sharp(
          Buffer.from(
            `<svg xmlns="http://www.w3.org/2000/svg" width="${b.width}" height="${b.height}" viewBox="0 0 100 100" preserveAspectRatio="none"><rect width="100" height="100" fill="#000"/>${shape}</svg>`,
          ),
        )
          .toColourspace('b-w')
          .threshold(128)
          .png()
          .toBuffer();
        const output = await sharp(base)
          .negate()
          .resize({ width: 480 })
          .jpeg({ quality: 80 })
          .toBuffer();

        const r = await compositeEdit({
          base,
          output,
          mask,
          featherPx: FEATHER,
          displayWidth: b.width,
          adapterMaskMode: 'none',
        });
        const o = await rgbOf(r.png);
        const g = await rgbOf(output);
        const m = await maskBits(mask, b.width, b.height);
        const differs = (a: Buffer, p: number) =>
          a[p * 3] !== b.data[p * 3] ||
          a[p * 3 + 1] !== b.data[p * 3 + 1] ||
          a[p * 3 + 2] !== b.data[p * 3 + 2];
        let outside = 0;
        let moved = 0;
        let repainted = 0;
        let edited = 0;
        for (let p = 0; p < b.width * b.height; p++) {
          if (m[p]) {
            if (differs(o.data, p)) edited++;
            continue;
          }
          outside++;
          if (differs(o.data, p)) moved++;
          if (differs(g.data, p)) repainted++;
        }
        // The case is a real one: the model did change nearly everything outside, and the edit landed.
        expect(repainted / outside).toBeGreaterThan(0.9);
        expect(edited / (b.width * b.height - outside)).toBeGreaterThan(0.5);
        // The limits are 5% changed outside, and 90% kept. What we hold to is none.
        expect(moved).toBe(0);
      });
});
