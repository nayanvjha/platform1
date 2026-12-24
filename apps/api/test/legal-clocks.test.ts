import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * PT-10 AC-8: the clocks of reports, removals, rights notices and appeals come from settings. This
 * is the recorded search: every period written as a number in the safety and staff moderation code
 * is listed below with what it is. None of them is a legal period. A new one fails here.
 */
const ROOT = join(__dirname, '../src/modules');
const PERIOD =
  /interval '\d+ *(?:minute|hour|day|week|month|year)s?'|make_interval\([a-z]+ *=> *\d+\)|\b\d[\d_]*(?=,? *(?:\/\/ *)?(?:ms|seconds)\b)|\b(?:86_?400(?:_?000)?|3_?600(?:_?000)?)\b|\b[A-Z_]*(?:HOURS|DAYS)\b *= *\d+/g;

const KNOWN: Record<string, string[]> = {
  // Rate limits and request windows.
  'safety/rights-notices.controller.ts': ['3_600'],
  'safety/reports.service.ts': ['86_400_000', "interval '24 hours'"],
  'safety/blocks.service.ts': ['86_400_000', "interval '24 hours'"],
  'admin-ops/admin-ops.controller.ts': ['3_600'],
  // The unit a number of hours from settings is multiplied by.
  'admin-ops/moderation-queue.service.ts': ["interval '1 hour'"],
  // The dashboard's "due soon" count of account deletions; it changes no deadline.
  'admin-ops/dashboard.service.ts': ["interval '48 hours'"],
};

describe('moderation clocks (PT-10 AC-8)', () => {
  it('holds no period written in code beyond the recorded rate limits and units', () => {
    const found: Record<string, string[]> = {};
    for (const dir of ['safety', 'admin-ops'])
      for (const name of readdirSync(join(ROOT, dir))) {
        if (!name.endsWith('.ts') || name.endsWith('.test.ts')) continue;
        const hits = readFileSync(join(ROOT, dir, name), 'utf8').match(PERIOD);
        if (hits) found[`${dir}/${name}`] = [...new Set(hits)].sort();
      }
    const sorted = Object.fromEntries(Object.entries(KNOWN).map(([k, v]) => [k, [...v].sort()]));
    expect(found).toEqual(sorted);
  });
});
