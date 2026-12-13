import { Inject, Injectable } from '@nestjs/common';
import {
  APPROVAL_INBOX_HISTORY_MAX,
  APPROVAL_INBOX_MAX,
  type ApprovalInbox,
  type ApprovalInboxItem,
  type ProjectSide,
} from '@tatva/contracts';
import { type DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { isoSql } from '../discovery/cards';
import { ApprovalsService } from '../projects/approvals.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { byNewest, inboxListOf } from './approval-inbox.rules';
import {
  homeownerNameOf,
  PROJECT_COLUMNS,
  PROJECT_JOINS,
  proNameOf,
  type ProjectRow,
} from './project-record.views';

interface OpenRow extends ProjectRow {
  version: number;
  total_paise: string | number | null;
  milestone_id: string | null;
  milestone_title: string | null;
  at: string;
}

/**
 * Design parity P2.17 (screen 073): one approvals inbox across every job and home project of the
 * caller, read on request from the sources that already exist; nothing is stored. Jobs (the project
 * record): the newest sent estimate not yet answered and milestones submitted but not confirmed.
 * Recorded decisions: the approvals record (`ApprovalsService.inbox`). Each source keeps its own
 * switch and access rule: jobs only on the active role's seat while `features.project_record` is
 * on, the approvals record only while `features.project_spine` is on. Both off is 404 NOT_FOUND, as
 * the project record answers while it is off. The decisions themselves stay on the job's screens.
 */
@Injectable()
export class ApprovalInboxService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly settings: SettingsService,
    private readonly approvals: ApprovalsService,
  ) {}

  private async recordOn(): Promise<boolean> {
    const flag = await this.settings.get(
      SETTING.projectRecordFeatures.key,
      SETTING.projectRecordFeatures.schema,
    );
    return flag.enabled;
  }

  /** Sent estimates and submitted milestones on jobs where the caller holds the `side` seat. */
  private async openOnJobs(me: string, side: ProjectSide): Promise<OpenRow[]> {
    const mine = side === 'homeowner' ? sql`p.homeowner_user_id = ${me}` : sql`pr.user_id = ${me}`;
    const [estimates, milestones] = await Promise.all([
      this.db.db.execute(sql`
        SELECT ${PROJECT_COLUMNS}, e.version, e.total_paise, NULL::uuid AS milestone_id,
               NULL::text AS milestone_title, ${sql.raw(isoSql('e.sent_at'))} AS at
        ${PROJECT_JOINS}
        JOIN project_estimates e ON e.project_id = p.id AND e.status = 'sent'
         WHERE ${mine} AND p.status IN ('proposed', 'active')
         ORDER BY e.sent_at DESC
         LIMIT ${APPROVAL_INBOX_MAX}`),
      this.db.db.execute(sql`
        SELECT ${PROJECT_COLUMNS}, m.estimate_version AS version, NULL::bigint AS total_paise,
               m.id AS milestone_id, m.title AS milestone_title,
               ${sql.raw(isoSql('m.submitted_at'))} AS at
        ${PROJECT_JOINS}
        JOIN project_milestones m ON m.project_id = p.id AND m.status = 'submitted'
         WHERE ${mine} AND p.status IN ('proposed', 'active')
         ORDER BY m.submitted_at DESC
         LIMIT ${APPROVAL_INBOX_MAX}`),
    ]);
    return [...(estimates as unknown as OpenRow[]), ...(milestones as unknown as OpenRow[])];
  }

  /** `GET /me/approvals`. */
  async inbox(actor: UserActor): Promise<ApprovalInbox> {
    const me = actor.userId;
    const side: ProjectSide = actor.activeRole ?? 'homeowner';
    const jobs = await this.recordOn();
    const [open, history] = await Promise.all([
      jobs ? this.openOnJobs(me, side) : Promise.resolve(null),
      this.approvals.inbox(me, side, { jobs, limit: APPROVAL_INBOX_HISTORY_MAX }),
    ]);
    if (open === null && history === null) throw new ApiError('NOT_FOUND');
    const lists: { waiting: ApprovalInboxItem[]; open: ApprovalInboxItem[] } = {
      waiting: [],
      open: [],
    };
    for (const r of open ?? []) {
      const kind = r.milestone_id ? 'milestone' : 'estimate';
      const list = inboxListOf(
        {
          kind,
          status: r.status,
          blocked: r.blocked,
          left: r.ho_status === 'deleted' || r.pro_deleted || r.pro_user_status === 'deleted',
        },
        side,
      );
      if (!list) continue;
      lists[list].push({
        kind,
        job_id: r.id,
        job_title: r.title,
        counterpart_name: side === 'homeowner' ? proNameOf(r) : homeownerNameOf(r).name,
        version: Number(r.version),
        change: kind === 'estimate' && r.accepted_estimate_version !== null,
        total_paise: r.total_paise === null ? null : Number(r.total_paise),
        milestone_id: r.milestone_id,
        milestone_title: r.milestone_title,
        at: r.at,
      });
    }
    const top = (items: ApprovalInboxItem[]) => items.sort(byNewest).slice(0, APPROVAL_INBOX_MAX);
    return {
      side,
      waiting: open === null ? null : top(lists.waiting),
      open: open === null ? null : top(lists.open),
      history,
    };
  }
}
