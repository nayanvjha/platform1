import { createTempDatabase } from '@tatva/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SETTING } from '../src/modules/settings/keys';
import { requirementsStandard } from '../src/modules/verification/requirements';

/**
 * Every settings key the API reads parses against its schema as seeded (seeds 001 to 006), so a
 * seed and its schema cannot drift apart (P6-PLAN T02).
 */
type Temp = Awaited<ReturnType<typeof createTempDatabase>>;
let temp: Temp;

beforeAll(async () => {
  temp = await createTempDatabase();
});

afterAll(async () => {
  await temp?.drop();
});

/**
 * Keys deliberately left unseeded until a founder decision; the reader treats absence as "no cap"
 * (D-MB8-03, OD-08). `ai.limits` has a row for every capability (seeds 028, 030, 034)
 * and EC-020 seeded `ai.envelope_paise_month` with the budget's hard cap (seed 052, D-EC-2004).
 * SMC-09: `canvas.board_check_essentials` is stored only when staff
 * replace the code default. SMC-10: the budget band windows wait for the founder's figures
 * (D-SMC-12); without them an amount in a sentence stays left out. AI-10: `ai.run_ceiling_paise`
 * (absent means no ceiling, so production is unchanged until the founder stores one, D-MVX-02) and
 * `ai.envelope_alert_pct` (absent means 80).
 */
const UNSEEDED = new Set<string>([
  'canvas.board_check_essentials',
  'search.budget_amount_bands',
  'ai.run_ceiling_paise',
  'ai.envelope_alert_pct',
  // AI-03: written by the AI-11 decision step; absent means no style is tested yet.
  'ai.styles_tested',
  // AI-06: absent means the code default (12).
  'ai.surface.max_delta_e',
  // LAB-22: how long backups are kept is a founder decision; until then no date is promised.
  'deletion.backup_days',
]);

describe('settings keys', () => {
  it.each(Object.entries(SETTING))('%s parses as seeded', async (_name, { key, schema }) => {
    const [row] = await temp.sql<
      { value: unknown }[]
    >`SELECT value FROM settings WHERE key = ${key}`;
    if (UNSEEDED.has(key)) {
      expect(row, `${key} is not seeded`).toBeUndefined();
      return;
    }
    expect(row, `seed for ${key}`).toBeDefined();
    const parsed = schema.safeParse(row!.value);
    expect(parsed.error?.issues ?? []).toEqual([]);
  });

  it('reads the portfolio limits and switches with pairing off', async () => {
    const read = async <K extends keyof typeof SETTING>(name: K) => {
      const { key, schema } = SETTING[name];
      const [row] = await temp.sql<
        { value: unknown }[]
      >`SELECT value FROM settings WHERE key = ${key}`;
      return schema.parse(row!.value);
    };
    expect(await read('portfolioLimits')).toMatchObject({ max_images_per_project: 20 });
    expect(await read('portfolioFeatures')).toEqual({ pairing: false });
    expect(await read('professionalLimits')).toMatchObject({ min_onboarding_images: 3 });
  });

  it('reads the FD-1 verification standard and the 24-hour clock (D-P7-05, D-P7-38)', async () => {
    const value = async (key: string) => {
      const [row] = await temp.sql<
        { value: unknown }[]
      >`SELECT value FROM settings WHERE key = ${key}`;
      return row!.value;
    };
    const { verificationRequirements: req, verificationSlaHours: sla } = SETTING;
    const standard = requirementsStandard(req.schema.parse(await value(req.key)));
    expect(standard.version).toBe('fd1-default-1');
    expect(standard.slots.map((s) => [s.slot, s.required])).toEqual([
      ['photo_id', 'always'],
      ['business_proof', 'when_business_name'],
    ]);
    expect(standard.referencesRequired).toBe(2);
    expect(sla.schema.parse(await value(sla.key))).toBe(24);
  });
});
