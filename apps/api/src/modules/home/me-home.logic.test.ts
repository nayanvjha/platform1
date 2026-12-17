import { HOME_BLOCKS_DEFAULT, type MeHomeWaitingItem, type ProjectStatus } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { waitingCountOf } from '../project-record/project-record.views';
import {
  type WaitingJobRow,
  firstName,
  jobWaitingItems,
  orderFor,
  waitingBlock,
  waitingByProject,
} from './me-home.logic';

const HP = { id: '11111111-1111-4111-8111-111111111111', name: 'Rao residence' };

const job = (over: Partial<WaitingJobRow> = {}): WaitingJobRow => ({
  id: '22222222-2222-4222-8222-222222222222',
  title: 'Kitchen',
  status: 'active',
  blocked: false,
  accepted_estimate_version: null,
  has_sent: false,
  submitted_milestones: 0,
  fixed_for_ho: 0,
  fixed_for_pro: 0,
  created_at: '2026-12-01T10:00:00.000Z',
  updated_at: '2026-12-14T10:00:00.000Z',
  sent_total_paise: null,
  ...over,
});

const sum = (items: MeHomeWaitingItem[]) => items.reduce((n, i) => n + i.count, 0);

describe('orderFor', () => {
  it('uses the reference order when the setting is missing or does not parse', () => {
    expect(orderFor('homeowner', null)).toEqual(HOME_BLOCKS_DEFAULT.homeowner);
    expect(orderFor('professional', { homeowner: ['nope'] })).toEqual(
      HOME_BLOCKS_DEFAULT.professional,
    );
  });

  it('016: the professional default puts Jobs in progress straight after Continue', () => {
    expect(orderFor('professional', null).slice(0, 2)).toEqual(['continue', 'jobs']);
  });

  it('follows a valid setting, never gives the homeowner Jobs, and drops repeats', () => {
    const raw = {
      homeowner: ['saved', 'jobs', 'continue', 'saved'],
      professional: ['waiting', 'jobs'],
    };
    expect(orderFor('homeowner', raw)).toEqual(['saved', 'continue']);
    expect(orderFor('professional', raw)).toEqual(['waiting', 'jobs']);
  });
});

describe('jobWaitingItems: one definition of waiting', () => {
  const statuses: ProjectStatus[] = ['proposed', 'active', 'handover', 'closed', 'cancelled'];
  const cases: WaitingJobRow[] = [];
  for (const status of statuses)
    for (const has_sent of [false, true])
      for (const accepted of [null, 1])
        for (const blocked of [false, true])
          cases.push(
            job({
              status,
              has_sent,
              accepted_estimate_version: accepted,
              blocked,
              submitted_milestones: 2,
              fixed_for_ho: 1,
              fixed_for_pro: 3,
              handover_ready: status === 'handover',
            }),
          );

  it.each(cases.map((c, i) => [i, c] as const))(
    'case %i: the rows add up to waitingCountOf on both sides',
    (_i, row) => {
      expect(sum(jobWaitingItems(row, 'homeowner', HP))).toBe(waitingCountOf(row, 'homeowner'));
      expect(sum(jobWaitingItems(row, 'professional', HP))).toBe(
        waitingCountOf(row, 'professional'),
      );
    },
  );

  it('names the home project to the homeowner only, never to the professional (DEV-04)', () => {
    const row = job({ has_sent: true, fixed_for_ho: 1, fixed_for_pro: 1 });
    expect(jobWaitingItems(row, 'homeowner', HP).every((i) => i.home_project?.id === HP.id)).toBe(
      true,
    );
    const pro = jobWaitingItems(row, 'professional', HP);
    expect(pro.length).toBeGreaterThan(0);
    expect(pro.every((i) => i.home_project === null)).toBe(true);
  });

  it('carries the sent estimate amount to the homeowner side only', () => {
    const row = job({ status: 'proposed', has_sent: true, sent_total_paise: '124000000' });
    const ho = jobWaitingItems(row, 'homeowner', HP);
    expect(ho).toEqual([
      expect.objectContaining({ kind: 'review_estimate', count: 1, amount_paise: 124000000 }),
    ]);
    const pro = jobWaitingItems(
      job({ status: 'proposed', sent_total_paise: '5' }),
      'professional',
      null,
    );
    expect(pro).toEqual([expect.objectContaining({ kind: 'send_estimate', amount_paise: null })]);
  });

  it('lists a handover ready to accept, and leaves it out for an app that cannot draw it', () => {
    const row = job({ status: 'handover', accepted_estimate_version: 1, handover_ready: true });
    expect(jobWaitingItems(row, 'homeowner', HP)).toEqual([
      expect.objectContaining({ kind: 'accept_handover', count: 1, amount_paise: null }),
    ]);
    expect(jobWaitingItems(row, 'homeowner', HP, false)).toEqual([]);
    expect(jobWaitingItems(row, 'professional', null)).toEqual([]);
  });

  it('splits milestones and snags into their own counted rows', () => {
    const row = job({ submitted_milestones: 2, fixed_for_ho: '3' });
    expect(jobWaitingItems(row, 'homeowner', null).map((i) => [i.kind, i.count])).toEqual([
      ['confirm_milestones', 2],
      ['check_snags', 3],
    ]);
  });

  it('gives nothing for a frozen or closed job', () => {
    expect(jobWaitingItems(job({ blocked: true, fixed_for_ho: 4 }), 'homeowner', HP)).toEqual([]);
    expect(jobWaitingItems(job({ status: 'closed', fixed_for_ho: 4 }), 'homeowner', HP)).toEqual(
      [],
    );
  });
});

describe('waitingBlock and waitingByProject', () => {
  const item = (over: Partial<MeHomeWaitingItem>): MeHomeWaitingItem => ({
    kind: 'invite',
    id: '33333333-3333-4333-8333-333333333333',
    subject_id: '33333333-3333-4333-8333-333333333333',
    count: 1,
    actor_first_name: null,
    job_title: null,
    home_project: null,
    amount_paise: null,
    created_at: '2026-12-10T00:00:00.000Z',
    ...over,
  });

  it('lists the newest first and totals every count, not only the rows shown', () => {
    const all = [
      item({ created_at: '2026-12-01T00:00:00.000Z', count: 3 }),
      item({ created_at: '2026-12-09T00:00:00.000Z' }),
      item({ created_at: '2026-12-05T00:00:00.000Z', count: 2 }),
    ];
    const b = waitingBlock(all, 2);
    expect(b.total).toBe(6);
    expect(b.items.map((i) => i.created_at)).toEqual([
      '2026-12-09T00:00:00.000Z',
      '2026-12-05T00:00:00.000Z',
    ]);
  });

  it('counts a project pill only from items that name that project', () => {
    const by = waitingByProject([
      item({ home_project: HP, count: 2 }),
      item({ home_project: HP }),
      item({ home_project: null, count: 5 }),
    ]);
    expect(by.get(HP.id)).toBe(3);
    expect(by.size).toBe(1);
  });
});

describe('firstName', () => {
  it('takes the first word, or null', () => {
    expect(firstName('Ananya Rao')).toBe('Ananya');
    expect(firstName('  ')).toBeNull();
    expect(firstName(null)).toBeNull();
  });
});
