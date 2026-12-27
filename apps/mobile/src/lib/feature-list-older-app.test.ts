import { FeatureFlagId, FLAGS_BUILD_0_4_0_READS, FLAGS_OLD_BUILDS_READ } from '@tatva/contracts';
import { z } from 'zod';

/**
 * INT-08 FR-2, AC-3: the feature list against the reader inside installed app 0.4.0 (build 15, commit
 * d0418726, 14 Dec 2026). A new install runs that code until its first update. The schemas below are
 * copied from `packages/contracts/src/feature-flags.ts` at that commit and must never be changed; the
 * names are the frozen `FLAGS_BUILD_0_4_0_READS`, whose hash `app-features.test.ts` keeps. That the
 * server answers exactly those names to a request without the client-features header is proved
 * against the real route in `apps/api/test/feature-flags.e2e.test.ts`.
 */
const FeatureNeed = z.enum(['ai_key', 'rate_source', 'vastu_source']);
const FeatureState = z.enum(['on', 'off', 'not_set_up']);
const AppFeature = z.object({ state: FeatureState, missing: z.array(FeatureNeed) });
const reader = z.object({
  flags: z.partialRecord(z.enum([...FLAGS_BUILD_0_4_0_READS]), AppFeature),
});

const on = { state: 'on', missing: [] };
const answer = (names: Iterable<string>) => ({
  flags: Object.fromEntries([...names].map((id) => [id, on])),
});

it('app 0.4.0 reads the whole answer it is given', () => {
  const read = reader.parse(answer(FLAGS_BUILD_0_4_0_READS));
  expect(Object.keys(read.flags)).toHaveLength(FLAGS_BUILD_0_4_0_READS.size);
});

it('any switch added since makes it refuse the whole list, so none may be named to it', () => {
  const later = FeatureFlagId.options.filter((id) => !FLAGS_BUILD_0_4_0_READS.has(id));
  expect(later).toEqual(expect.arrayContaining(['smc_nav_v3', 'quotation_studio', 'smc_journey']));
  const accepted = later.filter(
    (id) => reader.safeParse(answer([...FLAGS_BUILD_0_4_0_READS, id])).success,
  );
  expect(accepted).toEqual([]);
  // The list sent to it before 27 Dec 2026, which was release A's, was refused for this reason.
  expect(reader.safeParse(answer(FLAGS_OLD_BUILDS_READ)).success).toBe(false);
});
