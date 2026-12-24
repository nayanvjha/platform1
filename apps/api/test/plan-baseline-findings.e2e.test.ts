import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PlanDetail, type PlanFinding, type PlanScene } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * PS-01 AC-6: every baseline plan (benchmark home, golden and angled plans) is saved through the
 * real route, and the findings stored for it in the database are compared with the rule ids the
 * committed baseline records. The one explained difference: a save also runs the extended checks
 * (DS-053: `PL-CIRC-*`, `PL-ACC-*`), which the baseline does not. A plan whose stored rules differ
 * from the baseline's plus exactly those fails here by name.
 */

type Fixture = { name: string; scene: PlanScene };

const DESIGN = join(__dirname, '..', '..', '..', 'packages', 'design');

let h: Harness;
let k: ReturnType<typeof conversationKit>;
let fixtures: Fixture[];
type Validate = (s: PlanScene, a?: undefined, o?: { extended: boolean }) => { rule_id: string }[];
let validatePlan: Validate;
const EXTENDED = /^PL-(CIRC|ACC)-/;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13 });
  k = conversationKit(h, '9897');
  await h.db.sql`UPDATE settings SET value = '{"enabled":true}'::jsonb
                  WHERE key = 'features.plan_studio'`;
  // The design package's own fixtures, read from source: paths in variables, so the API's type
  // check does not pull another package's sources into its root.
  const load = async <T>(file: string) =>
    (await import(/* @vite-ignore */ join(DESIGN, 'src', file))) as T;
  ({ validatePlan } = await load<{ validatePlan: Validate }>('plan/validate.ts'));
  const golden = await load<{ goldenPlanFixtures(): Fixture[] }>('plan/baseline/plan-fixtures.ts');
  const run = await load<{ angledPlanFixtures(): Fixture[] }>('plan/baseline/run-baseline.ts');
  const { BENCHMARK_HOME } = await load<{ BENCHMARK_HOME: PlanScene }>('plan/benchmark-home.ts');
  fixtures = [
    { name: 'benchmark-home', scene: BENCHMARK_HOME },
    ...golden.goldenPlanFixtures(),
    ...run.angledPlanFixtures(),
  ];
}, 120_000);

afterAll(async () => {
  await h?.close();
});

describe('PS-01 AC-6: stored findings match the baseline', () => {
  it('0 plans with a difference between the stored findings and the recorded rule ids', async () => {
    const baseline = JSON.parse(
      readFileSync(join(DESIGN, 'benchmark', 'baseline-ps', 'baseline.json'), 'utf8'),
    ) as { plans: { plan_id: string; rule_ids: string[] }[] };
    expect(fixtures.map((f) => f.name).sort()).toEqual(baseline.plans.map((p) => p.plan_id));
    expect(baseline.plans.flatMap((p) => p.rule_ids).filter((id) => EXTENDED.test(id))).toEqual([]);
    const differences: string[] = [];
    let token = '';
    for (const [i, f] of fixtures.entries()) {
      // One account holds 20 designs at most; a new test member before that.
      if (i % 15 === 0)
        token = (await k.homeowner(`Test Homeowner ${'ABCDEFGH'[i / 15]}`, 'homeowner')).token;
      const res = await request(k.server())
        .post('/api/v1/plans')
        .set(bearer(token))
        .send({ scene: f.scene });
      expect(res.status, `${f.name} ${JSON.stringify(res.body)}`).toBe(201);
      const plan = PlanDetail.parse(res.body);
      const [row] = await h.db.sql<{ findings: PlanFinding[] }[]>`
        SELECT findings FROM home_plan_versions WHERE plan_id = ${plan.id} AND version = 1`;
      const stored = [...new Set(row!.findings.map((x) => x.rule_id))].sort();
      const recorded = baseline.plans.find((p) => p.plan_id === f.name)!.rule_ids;
      const extended = validatePlan(f.scene, undefined, { extended: true })
        .map((x) => x.rule_id)
        .filter((id) => EXTENDED.test(id));
      const explained = [...new Set([...recorded, ...extended])].sort();
      if (stored.join() !== explained.join())
        differences.push(`${f.name}: stored [${stored.join()}] recorded [${recorded.join()}]`);
    }
    expect(differences).toEqual([]);
  }, 180_000);
});
