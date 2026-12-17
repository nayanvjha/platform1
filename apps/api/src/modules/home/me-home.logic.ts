import {
  HOME_BLOCKS_DEFAULT,
  HomeBlocksSetting,
  type HomeBlockId,
  type HomeProjectRef,
  type MeHomeWaitingItem,
  type ProjectSide,
  type ProjectStatus,
} from '@tatva/contracts';
import {
  handoverWaits,
  needsOf,
  waitingCountOf,
  type WaitingCountRow,
} from '../project-record/project-record.views';

/**
 * R-05-home: the rules of `GET /me/home` that need no database, kept apart so each is tested on its
 * own. The service only reads rows and hands them here.
 */

export type Face = 'homeowner' | 'professional';

/** The block order for one face: the setting when it parses, else the reference order. */
export function orderFor(face: Face, raw: unknown): HomeBlockId[] {
  const parsed = HomeBlocksSetting.safeParse(raw);
  const list = parsed.success ? parsed.data[face] : HOME_BLOCKS_DEFAULT[face];
  const seen = new Set<HomeBlockId>();
  const out: HomeBlockId[] = [];
  for (const id of list) {
    // Jobs in progress is the professional's block only (UXP-06 s9); duplicates are dropped.
    if (face === 'homeowner' && id === 'jobs') continue;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/** One open job the caller is party to, as read for the waiting list. */
export interface WaitingJobRow extends WaitingCountRow {
  id: string;
  title: string;
  status: ProjectStatus;
  created_at: string;
  updated_at: string;
  sent_total_paise: number | string | null;
}

/**
 * The rows one job contributes to Waiting on you, for the caller's side. Built from the same
 * pieces as `waitingCountOf`, so the counts always add up to that number: the job's own badge, the
 * hub's badge (#180) and this list can never disagree.
 *
 * `homeProject` is the job's home project only where the caller may see it (the homeowner side,
 * and only when they can view the project). The professional side gets null (DEV-04, FC-17).
 */
export function jobWaitingItems(
  row: WaitingJobRow,
  side: ProjectSide,
  homeProject: HomeProjectRef | null,
  /** The client can draw `accept_handover`; an older build fails on a kind it does not know. */
  readsHandover = true,
): MeHomeWaitingItem[] {
  if (waitingCountOf(row, side) === 0) return [];
  const base = {
    id: row.id,
    subject_id: row.id,
    actor_first_name: null,
    job_title: row.title,
    home_project: side === 'homeowner' ? homeProject : null,
    created_at: row.updated_at,
  };
  if (handoverWaits(row, side))
    return readsHandover
      ? [{ ...base, kind: 'accept_handover', count: 1, amount_paise: null }]
      : [];
  const amount =
    side === 'homeowner' && row.sent_total_paise !== null ? Number(row.sent_total_paise) : null;
  const items: MeHomeWaitingItem[] = needsOf(
    row.status,
    side,
    row.has_sent,
    row.accepted_estimate_version !== null,
    row.blocked,
  ).map((need) => ({
    ...base,
    kind: need,
    count: 1,
    amount_paise: need === 'send_estimate' ? null : amount,
  }));
  const add = (kind: 'confirm_milestones' | 'check_snags', n: number | string | undefined) => {
    const count = Number(n ?? 0);
    if (count > 0) items.push({ ...base, kind, count, amount_paise: null });
  };
  if (side === 'homeowner') {
    add('confirm_milestones', row.submitted_milestones);
    add('check_snags', row.fixed_for_ho);
  } else {
    add('check_snags', row.fixed_for_pro);
  }
  return items;
}

/** Newest first; the total counts every item, not only the rows shown. */
export function waitingBlock(all: MeHomeWaitingItem[], limit: number) {
  const sorted = [...all].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return {
    status: 'ok' as const,
    items: sorted.slice(0, limit),
    total: all.reduce((n, i) => n + i.count, 0),
  };
}

/** Each project's pill: the waiting items that name it. */
export function waitingByProject(all: MeHomeWaitingItem[]): Map<string, number> {
  const by = new Map<string, number>();
  for (const i of all) {
    if (!i.home_project) continue;
    by.set(i.home_project.id, (by.get(i.home_project.id) ?? 0) + i.count);
  }
  return by;
}

/** The first word of a stored name, for "Ananya invited you"; null when there is none. */
export function firstName(name: string | null | undefined): string | null {
  const first = name?.trim().split(/\s+/)[0];
  return first ? first.slice(0, 60) : null;
}
