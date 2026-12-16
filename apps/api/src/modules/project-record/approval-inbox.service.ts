import { Inject, Injectable } from '@nestjs/common';
import {
  CLIENT_FEATURE,
  APPROVAL_INBOX_HISTORY_MAX,
  APPROVAL_INBOX_MAX,
  type ApprovalInbox,
  type ApprovalInboxItem,
  type ProjectSide,
} from '@tatva/contracts';
import { clientHasFeature } from '../../common/request-context';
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
  kind: ApprovalInboxItem['kind'];
  version: number;
  total_paise: string | number | null;
  milestone_id: string | null;
  milestone_title: string | null;
  at: string;
}

/**
 * Design parity P2.17 (screen 073): one approvals inbox across every job and home project of the
 * caller, read on request from the sources that already exist; nothing is stored. Jobs (the project
 * record): the newest sent estimate not yet answered, milestones submitted but not confirmed, and a
 * handover whose every line is checked.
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

  /**
   * Sent estimates, submitted milestones and handovers ready to accept, on jobs where the caller
   * holds the `side` seat. Handovers go only to a client that can read them.
   */
  private async openOnJobs(me: string, side: ProjectSide): Promise<OpenRow[]> {
    const mine = side === 'homeowner' ? sql`p.homeowner_user_id = ${me}` : sql`pr.user_id = ${me}`;
    const withHandovers = clientHasFeature(CLIENT_FEATURE.handoverWaits);
    const [estimates, milestones, handovers] = await Promise.all([
      this.db.db.execute(sql`
        SELECT ${PROJECT_COLUMNS}, 'estimate' AS kind, e.version, e.total_paise, NULL::uuid AS milestone_id,
               NULL::text AS milestone_title, ${sql.raw(isoSql('e.sent_at'))} AS at
        ${PROJECT_JOINS}
        JOIN project_estimates e ON e.project_id = p.id AND e.status = 'sent'
         WHERE ${mine} AND p.status IN ('proposed', 'active')
         ORDER BY e.sent_at DESC
         LIMIT ${APPROVAL_INBOX_MAX}`),
      this.db.db.execute(sql`
        SELECT ${PROJECT_COLUMNS}, 'milestone' AS kind, m.estimate_version AS version, NULL::bigint AS total_paise,
               m.id AS milestone_id, m.title AS milestone_title,
               ${sql.raw(isoSql('m.submitted_at'))} AS at
        ${PROJECT_JOINS}
        JOIN project_milestones m ON m.project_id = p.id AND m.status = 'submitted'
         WHERE ${mine} AND p.status IN ('proposed', 'active')
         ORDER BY m.submitted_at DESC
         LIMIT ${APPROVAL_INBOX_MAX}`),
      withHandovers
        ? this.db.db.execute(sql`
        SELECT * FROM (
          SELECT ${PROJECT_COLUMNS}, 'handover' AS kind, p.accepted_estimate_version AS version,
                 NULL::bigint AS total_paise, NULL::uuid AS milestone_id,
                 NULL::text AS milestone_title, ${sql.raw(isoSql('p.handover_requested_at'))} AS at
          ${PROJECT_JOINS}
           WHERE ${mine} AND p.status = 'handover' AND p.accepted_estimate_version IS NOT NULL) j
         WHERE j.handover_ready
         ORDER BY j.at DESC
         LIMIT ${APPROVAL_INBOX_MAX}`)
        : Promise.resolve([]),
    ]);
    return [estimates, milestones, handovers].flatMap((rows) => rows as unknown as OpenRow[]);
  }

  /** `GET /me/approvals`. */
  async inbox(actor: UserActor): Promise<ApprovalInbox> {
    const me = actor.userId;
    const side: ProjectSide = actor.activeRole ?? 'homeowner';
    const jobs = await this.recordOn();
    const [lists, history] = await Promise.all([
      jobs ? this.lists(me, side) : Promise.resolve(null),
      this.approvals.inbox(me, side, { jobs, limit: APPROVAL_INBOX_HISTORY_MAX }),
    ]);
    if (lists === null && history === null) throw new ApiError('NOT_FOUND');
    return { side, waiting: lists?.waiting ?? null, open: lists?.open ?? null, history };
  }

  /** The inbox's `open` list alone (088 "Waiting on the client"); null while the record is off. */
  async openRequests(actor: UserActor): Promise<ApprovalInboxItem[] | null> {
    if (!(await this.recordOn())) return null;
    return (await this.lists(actor.userId, actor.activeRole ?? 'homeowner')).open;
  }

  private async lists(me: string, side: ProjectSide) {
    const lists: { waiting: ApprovalInboxItem[]; open: ApprovalInboxItem[] } = {
      waiting: [],
      open: [],
    };
    for (const r of await this.openOnJobs(me, side)) {
      const kind = r.kind;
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
    return { waiting: top(lists.waiting), open: top(lists.open) };
  }
}
