import fs from 'node:fs';
import path from 'node:path';
import { STYLE_SPECS, TasteBudgetBand, TasteRoom } from '@tatva/contracts';
import { PROGRESS } from '@/components/ProgressSteps';
import { setLocaleOverride } from '@/lib/i18n';
import { FEED_WHY, TASTE, TASTE_BUDGET, TASTE_ROOM, TASTE_STYLE } from './taste-copy';

/** PT-01 AC-6: every room, budget and active style a person can pick has its own words. */
const SEEDS = path.join(__dirname, '../../../../../packages/db/seeds');
const seeded = ['010_mb4_ideas.sql', '064_ard_design_intelligence.sql'].flatMap((f) => {
  const sql = fs.readFileSync(path.join(SEEDS, f), 'utf8');
  const block = /INSERT INTO styles \(slug[\s\S]*?ON CONFLICT/.exec(sql)?.[0] ?? '';
  return [...block.matchAll(/^\s*\('([a-z0-9-]+)',/gm)].map((m) => m[1]!);
});

it('has a key for every room and budget tile', () => {
  expect(Object.keys(TASTE_ROOM).sort()).toEqual([...TasteRoom.options].sort());
  expect(Object.keys(TASTE_BUDGET).sort()).toEqual([...TasteBudgetBand.options].sort());
});

it('has a key for every seeded style and every style with a spec', () => {
  expect(seeded.length).toBeGreaterThan(10);
  const missing = [...new Set([...seeded, ...STYLE_SPECS.map((s) => s.slug as string)])].filter(
    (s) => !TASTE_STYLE[s],
  );
  expect(missing).toEqual([]);
});

/** UX-05 walk 8 (29 Dec): the taste step stayed in English for a person who had chosen Hindi. */
it('has Hindi words for every line of the taste step, its tiles and the step counter', async () => {
  const words = (o: object) =>
    Object.entries(o).map(
      ([k, v]) =>
        [
          k,
          typeof v === 'function' ? (v as (a: number, b: number) => string)(1, 3) : (v as string),
        ] as const,
    );
  await setLocaleOverride('hi');
  try {
    const left = [TASTE, TASTE_ROOM, TASTE_STYLE, TASTE_BUDGET, FEED_WHY, PROGRESS]
      .flatMap(words)
      .filter(([, v]) => !/[\u0900-\u097F]/.test(v))
      .map(([k]) => k);
    expect(left).toEqual([]);
  } finally {
    await setLocaleOverride(null);
  }
});
