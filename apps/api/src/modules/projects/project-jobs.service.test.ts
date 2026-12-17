import { HomeProjectJobList, type ProjectStatus } from '@tatva/contracts';
import { describe, expect, it, vi } from 'vitest';
import { runWithContext } from '../../common/request-context';
import type { FeatureFlagsService } from '../settings/feature-flags.service';
import { ProjectJobsService } from './project-jobs.service';

/**
 * 104 V1 (option 1): the privacy-bearing half of the jobs list, over a stubbed database.
 *
 * `GET /home-projects/{id}/jobs` is reachable by every member who passes `view` in the project CAN
 * table, which includes `professional`, `editor`, `commenter` and `viewer`, and only two of those
 * people are party to any one job. What this pins is that the service resolves the side **per row,
 * against the calling user**, and omits the count rather than sending a confident wrong badge. The
 * e2e covers the SQL; this runs without Postgres, so it can be removal-checked here.
 */

const HOME = '0000000a-0000-4000-8000-00000000000a';
const HO = '11111111-1111-4111-8111-111111111111';
const PRO = '22222222-2222-4222-8222-222222222222';
const BYSTANDER = '33333333-3333-4333-8333-333333333333';

/** One job row as the query returns it: an estimate is sent, and each side raised a fixed snag. */
const jobRow = (over: Record<string, unknown> = {}) => ({
  id: '0000000b-0000-4000-8000-00000000000b',
  title: 'Kitchen',
  status: 'active' as ProjectStatus,
  professional_name: 'Meera Nair',
  accepted_estimate_version: null,
  updated_at: '2026-12-14T05:00:00.000Z',
  homeowner_user_id: HO,
  pro_user_id: PRO,
  blocked: false,
  has_sent: true,
  submitted_milestones: 1,
  fixed_for_ho: 1,
  fixed_for_pro: 2,
  accepted_total_paise: '124000000',
  ...over,
});

/**
 * `execute` answers the access check first (the home project row `projectAccess` reads), then the
 * job rows. Nothing here touches a real database.
 */
function serviceWith(rows: Record<string, unknown>[]) {
  const execute = vi
    .fn()
    .mockResolvedValueOnce([
      { id: HOME, name: 'Rao residence', owner_user_id: HO, archived: false, role: 'owner' },
    ])
    .mockResolvedValueOnce(rows);
  const handle = { db: { execute } } as never;
  const features = { isOn: vi.fn().mockResolvedValue(true) } as unknown as FeatureFlagsService;
  return { service: new ProjectJobsService(handle, features), execute };
}

/** A client that named `waiting_count` in `x-tatva-job-fields`, as this build's app does. */
const listFor = async (userId: string, rows = [jobRow()]) => {
  const { service } = serviceWith(rows);
  const out = await runWithContext({ requestId: 'r', jobFields: ['waiting_count'] }, () =>
    service.list({ userId } as never, HOME),
  );
  return out.data;
};

/** A client that named nothing, which is every build installed before this change. */
const listForOldClient = async (userId: string, rows = [jobRow()]) => {
  const { service } = serviceWith(rows);
  const out = await runWithContext({ requestId: 'r' }, () =>
    service.list({ userId } as never, HOME),
  );
  return out.data;
};

describe('007: the agreed total each viewer gets on the jobs list', () => {
  const totals = async (
    userId: string,
    over = {},
    fields = ['waiting_count', 'agreed_total_paise'],
  ) => {
    const { service } = serviceWith([jobRow(over)]);
    const out = await runWithContext({ requestId: 'r', jobFields: fields }, () =>
      service.list({ userId } as never, HOME),
    );
    return HomeProjectJobList.parse(out).data[0]!;
  };

  it('is the accepted total for the two parties to the job, and nobody else', async () => {
    expect((await totals(HO)).agreed_total_paise).toBe(124_000_000);
    expect((await totals(PRO)).agreed_total_paise).toBe(124_000_000);
    expect((await totals(BYSTANDER)).agreed_total_paise).toBeNull();
  });

  it('is null until an estimate is accepted', async () => {
    expect((await totals(HO, { accepted_total_paise: null })).agreed_total_paise).toBeNull();
  });

  it('goes only to a client that named it, beside or without the count', async () => {
    expect(await totals(HO, {}, ['waiting_count'])).not.toHaveProperty('agreed_total_paise');
    const only = await totals(HO, {}, ['agreed_total_paise']);
    expect(only.agreed_total_paise).toBe(124_000_000);
    expect(only).not.toHaveProperty('waiting_count');
  });
});

describe('the waiting count each viewer gets on the jobs list', () => {
  it('gives the homeowner the homeowner-side count', async () => {
    // review_estimate (1) + one submitted milestone + the one fixed snag they raised.
    expect((await listFor(HO))[0]!.waiting_count).toBe(3);
  });

  it('gives the job professional the professional-side count', async () => {
    // Nothing waits on them over the estimate; the two fixed snags they raised do.
    expect((await listFor(PRO))[0]!.waiting_count).toBe(2);
  });

  it('gives a member who is party to neither side null, not a number', async () => {
    const [row] = await listFor(BYSTANDER);
    expect(row!.waiting_count).toBeNull();
    // The rest of the row still arrives: this is about the count, not about hiding the job.
    expect(row!.title).toBe('Kitchen');
  });

  it('resolves the side per row, not once for the whole list', async () => {
    const other = '44444444-4444-4444-8444-444444444444';
    const rows = [
      jobRow(),
      jobRow({ id: '0000000c-0000-4000-8000-00000000000c', pro_user_id: other }),
    ];
    // The caller is the professional on the first job and party to neither side of the second.
    const data = await listFor(PRO, rows);
    expect(data.map((r) => r.waiting_count)).toEqual([2, null]);
  });

  it('never puts the home project name on a job row', async () => {
    for (const who of [HO, PRO, BYSTANDER]) {
      expect((await listFor(who))[0]).not.toHaveProperty('home_project_name');
    }
  });

  it('sends no count at all to a client that did not say it reads one', async () => {
    // The guard that keeps already-installed builds working. Both clients parse a job row with
    // `.strict()` and `apps/mobile/src/lib/api/client.ts:151` throws UNEXPECTED_RESPONSE on any
    // unknown key, so a build that has never heard of `waiting_count` would fail the whole hub
    // read, not just miss a badge. `.optional()` in the schema does not help: the old build's own
    // copy of the schema has no such key.
    const [row] = await listForOldClient(HO);
    expect(Object.keys(row!).sort()).toEqual([
      'accepted_estimate_version',
      'id',
      'professional_name',
      'status',
      'title',
      'updated_at',
    ]);
    expect(row).not.toHaveProperty('waiting_count');
    expect(row).not.toHaveProperty('agreed_total_paise');
  });

  it('sends the key to a client that asked, even when the answer is null', async () => {
    const [row] = await listFor(BYSTANDER);
    expect(Object.prototype.hasOwnProperty.call(row!, 'waiting_count')).toBe(true);
    expect(row!.waiting_count).toBeNull();
  });
});
