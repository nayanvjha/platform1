import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { loadFonts } from '../src/jobs/board-export';

/**
 * pdf-lib's subsetting drops most letters of Spectral: "Design specification" printed as "o"
 * (28 Dec 2026). The text of the file is still right, so only the letters' shapes show it.
 */
const EXPORTS = join(__dirname, '../src/exports');
const SHOWN = 'Design specification';

async function lettersDrawn(subset: boolean) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(loadFonts().spectral, { subset });
  pdf.addPage().drawText(SHOWN, { font });
  const saved = await PDFDocument.load(await pdf.save());
  const file = saved.context
    .enumerateIndirectObjects()
    .flatMap(([, o]) => (o instanceof PDFRawStream ? [decodePDFRawStream(o).decode()] : []))
    .find((b) => b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0);
  return file?.length ?? 0;
}

describe('the title font of every PDF', () => {
  it('is embedded whole when it is not subset', async () => {
    expect(await lettersDrawn(false)).toBe(loadFonts().spectral.length);
  });

  it('is never subset', () => {
    expect(existsSync(EXPORTS)).toBe(true);
    const files = readdirSync(EXPORTS).filter((f) => f.endsWith('.ts'));
    const embeds = files.flatMap((f) =>
      [...readFileSync(join(EXPORTS, f), 'utf8').matchAll(/embedFont\([^)]*spectral[^)]*\)/gi)].map(
        (m) => `${f}: ${m[0]}`,
      ),
    );
    expect(embeds.length).toBeGreaterThanOrEqual(5);
    expect(embeds.filter((e) => !e.includes('subset: false'))).toEqual([]);
  });
});
