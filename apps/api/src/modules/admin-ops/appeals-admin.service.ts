import { Inject, Injectable } from '@nestjs/common';
import type {
  AdminAppeal,
  AdminAppealCase,
  AdminAppealDecision,
  AdminAppealDecisionResult,
  AdminAppealList,
  AppealContentState,
  AppealRestoreRefusal,
} from '@tatva/contracts';
import { ntf66AppealDecided, ntf66DedupeKey } from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import {
  REMOVAL_RESTORE_JOB,
  removalRestoreJobId,
  type RemovalRestoreData,
  type Storage,
} from '@tatva/storage';
import type { Queue } from 'bullmq';
import { sql, type SQL } from 'drizzle-orm';
import { AuditService } from '../../common/audit/audit.service';
import type { StaffActor } from '../../common/access/current-user.decorator';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { DB, MEDIA_JOBS, STORAGE } from '../../infra/infra.module';
import { releasePublications } from '../publications/held';
import { NotificationService } from '../notifications/notification.service';
import { earlierRightsNoticesSql, removalStandsSql } from '../safety/removal-sql';
import { AccountActionsService } from './account-actions.service';
import { ModerationService, type RestoreTarget } from './moderation.service';

const LIST_MAX = 200;
/** Purposes whose public copies are J-12's plain ladder, which the worker can make again. */
const RESTORABLE_PURPOSES = ['portfolio', 'cover', 'board_photo'];

const iso = (d: string | Date) => new Date(d).toISOString();
const one = async <T>(tx: Pick<Tx, 'execute'>, query: SQL): Promise<T | undefined> =>
  ((await tx.execute(query)) as unknown as T[])[0];
const all = async <T>(tx: Pick<Tx, 'execute'>, query: SQL): Promise<T[]> =>
  (await tx.execute(query)) as unknown as T[];
const refuse = (reason: AppealRestoreRefusal) =>
  new ApiError('APPEAL_RESTORE_UNAVAILABLE', { reason });

interface AppealRow {
  id: string;
  removal_request_id: string | null;
  report_id: string | null;
  requested_by: string;
  original_staff_id: string | null;
  original_staff_name: string | null;
  decided_by_staff_id: string | null;
  decided_by_name: string | null;
  outcome: AdminAppeal['outcome'];
  decided_at: string | null;
  created_at: string;
  target_type: AdminAppeal['target_type'];
  target_id: string;
  decision_reason: string;
  case_decided_at: string;
  earlier_rights_notices: number | null;
}

/** `removal_requests.restore_snapshot`, written by `ContentOpsService.applyRemoval`. */
interface SnapshotFiles {
  files?: Record<string, string>;
}

/**
 * PT-10 part 3 (FR-7, AC-5, AC-6): staff decide appeals. A different staff member must decide; when
 * the record does not say who decided first, nobody can decide here. Overturning really puts the
 * content back or is refused with the reason: a report hide through `restoreTarget`, a board by
 * giving back exactly the shares the decision ended, and a removed photo or project through the
 * worker, which makes the public copies again before anything becomes visible.
 */
@Injectable()
export class AppealsAdminService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    @Inject(MEDIA_JOBS) private readonly media: Queue<RemovalRestoreData>,
    @Inject(STORAGE) private readonly storage: Storage,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    private readonly actions: AccountActionsService,
    private readonly moderation: ModerationService,
  ) {}

  private rows(runner: Pick<Tx, 'execute'>, where: SQL): Promise<AppealRow[]> {
    return all<AppealRow>(
      runner,
      sql`
        SELECT a.id, a.removal_request_id, a.report_id, a.requested_by, a.original_staff_id,
               a.decided_by_staff_id, a.outcome, a.decided_at, a.created_at,
               os.name AS original_staff_name, ds.name AS decided_by_name,
               coalesce(rr.target_kind::text, ma.target_type::text) AS target_type,
               coalesce(rr.target_id, ma.target_id) AS target_id,
               coalesce(rr.kind::text, ma.reason_code::text) AS decision_reason,
               coalesce(rr.resolved_at, ma.created_at) AS case_decided_at,
               CASE WHEN rr.id IS NOT NULL THEN ${earlierRightsNoticesSql('rr')} END
                 AS earlier_rights_notices
          FROM moderation_appeals a
          LEFT JOIN removal_requests rr ON rr.id = a.removal_request_id
          LEFT JOIN moderation_actions ma ON ma.report_id = a.report_id AND ma.action = 'hide'
          LEFT JOIN staff os ON os.id = a.original_staff_id
          LEFT JOIN staff ds ON ds.id = a.decided_by_staff_id
         WHERE ${where}
         ORDER BY (a.outcome IS NOT NULL), CASE WHEN a.outcome IS NULL THEN a.created_at END,
                  a.decided_at DESC, a.id
         LIMIT ${LIST_MAX}`,
    );
  }

  async list(staff: StaffActor): Promise<AdminAppealList> {
    const rows = await this.rows(this.db.db, sql`TRUE`);
    const open = await one<{ n: number }>(
      this.db.db,
      sql`SELECT count(*)::int AS n FROM moderation_appeals WHERE outcome IS NULL`,
    );
    return { data: rows.map((r) => toAppeal(r, staff)), open_count: open?.n ?? 0 };
  }

  /**
   * One appeal with the member's own words. Audited inside the transaction before anything is
   * returned, as a report case is; the row holds ids only, never the text.
   */
  async case(staff: StaffActor, id: string, reason: string): Promise<AdminAppealCase> {
    return this.db.db.transaction(async (tx) => {
      const [row] = await this.rows(tx, sql`a.id = ${id}`);
      if (!row) throw new ApiError('NOT_FOUND');
      await this.audit.write(tx, {
        actor: { actorType: 'staff', actorId: staff.staffId, reason },
        action: 'appeal.read_private',
        entityType: 'moderation_appeal',
        entityId: id,
        after: {
          case_id: row.removal_request_id ?? row.report_id,
          target_type: row.target_type,
          target_id: row.target_id,
        },
      });
      const words = await one<{
        reason: string | null;
        counter_text: string | null;
        counter_at: string | null;
      }>(
        tx,
        sql`SELECT a.reason, rr.counter_notice_text AS counter_text, rr.counter_notice_at AS counter_at
              FROM moderation_appeals a LEFT JOIN removal_requests rr ON rr.id = a.removal_request_id
             WHERE a.id = ${id}`,
      );
      return {
        ...toAppeal(row, staff),
        reason: words?.reason ?? null,
        counter_notice: words?.counter_at
          ? { text: words.counter_text, sent_at: iso(words.counter_at) }
          : null,
      };
    });
  }

  async decide(
    staff: StaffActor,
    id: string,
    body: AdminAppealDecision,
    reason: string,
  ): Promise<AdminAppealDecisionResult> {
    let restoreJob: string | null = null;
    const result = await this.db.db.transaction(async (tx) => {
      const locked = await one<{ removal_request_id: string | null }>(
        tx,
        sql`SELECT removal_request_id FROM moderation_appeals WHERE id = ${id} FOR UPDATE`,
      );
      if (!locked) throw new ApiError('NOT_FOUND');
      if (locked.removal_request_id) {
        await tx.execute(
          sql`SELECT id FROM removal_requests WHERE id = ${locked.removal_request_id} FOR UPDATE`,
        );
      }
      const a = (await this.rows(tx, sql`a.id = ${id}`))[0]!;
      if (a.outcome) throw new ApiError('APPEAL_DECIDED');
      if (!a.original_staff_id) throw new ApiError('APPEAL_ORIGINAL_STAFF_UNKNOWN');
      if (a.original_staff_id === staff.staffId) throw new ApiError('APPEAL_SAME_STAFF');

      let state: AppealContentState = 'hidden';
      let change: Record<string, unknown> = {};
      if (body.outcome === 'overturned') {
        const done = a.removal_request_id
          ? await this.overturnRemoval(tx, a)
          : await this.overturnHide(tx, a, staff, reason);
        ({ state, change } = done);
        if (state === 'restoring') restoreJob = a.removal_request_id;
      }
      await tx.execute(sql`
        UPDATE moderation_appeals
           SET outcome = ${body.outcome}, decided_by_staff_id = ${staff.staffId}, decided_at = now()
         WHERE id = ${id}`);
      if (a.removal_request_id) {
        await tx.execute(sql`
          UPDATE removal_requests
             SET appeal_state = ${body.outcome},
                 restored_at = ${state === 'restored' ? sql`now()` : sql`NULL`}
           WHERE id = ${a.removal_request_id}`);
      }
      await this.audit.write(tx, {
        actor: { actorType: 'staff', actorId: staff.staffId, reason },
        action: 'appeal.decide',
        entityType: 'moderation_appeal',
        entityId: id,
        before: { outcome: null },
        after: {
          outcome: body.outcome,
          content_state: state,
          case_id: a.removal_request_id ?? a.report_id,
          target_type: a.target_type,
          target_id: a.target_id,
          original_staff_id: a.original_staff_id,
          ...change,
        },
      });
      await this.tellOwner(tx, a, state);
      return { id, outcome: body.outcome, content_state: state };
    });
    // After commit; the worker's 15-minute sweep runs it if this add is lost.
    if (restoreJob) {
      await this.media.add(
        REMOVAL_RESTORE_JOB,
        { removalRequestId: restoreJob },
        { jobId: removalRestoreJobId(restoreJob) },
      );
    }
    return result;
  }

  // -------------------------------------------------------------------------------------------

  /**
   * True when another removal still keeps the photo, its project or the board down. An overturned one
   * counts until the worker has put its content back: approving a photo before its public copies
   * exist again would show nothing, and the worker would then skip it. So does an open rights case
   * that holds the content (PT-10 FR-6).
   */
  private async otherRemovalStands(
    tx: Tx,
    exceptId: string | null,
    targets: { files?: string[]; projects?: string[]; boards?: string[] },
  ): Promise<boolean> {
    const pairs = [
      ...(targets.files ?? []).map((t) => `file:${t}`),
      ...(targets.projects ?? []).map((t) => `portfolio_project:${t}`),
      ...(targets.boards ?? []).map((t) => `board:${t}`),
    ];
    if (pairs.length === 0) return false;
    const list = sql.join(
      pairs.map((p) => sql`${p}`),
      sql`, `,
    );
    return !!(await one(
      tx,
      sql`SELECT 1 FROM removal_requests o
           WHERE (${removalStandsSql('o')}
                  OR (o.rights_held_at IS NOT NULL AND o.status <> 'resolved')
                  OR (o.appeal_state = 'overturned' AND o.restored_at IS NULL
                      AND o.restore_snapshot IS NOT NULL)) AND o.id IS DISTINCT FROM ${exceptId}::uuid
             AND o.target_kind::text || ':' || o.target_id::text IN (${list}) LIMIT 1`,
    ));
  }

  /**
   * True when a hide other than the appealed one still holds the target: another staff hide nobody
   * lifted since, or an open report that held it by itself. Content already hidden can be reported
   * and hidden again. Ask only once the target's own row is locked, so a hide that just committed is
   * seen. Two standing hides are released by staff with the ordinary restore.
   */
  private async otherHideStands(
    tx: Tx,
    type: RestoreTarget | 'board',
    targetId: string,
    exceptReportId: string | null,
  ): Promise<boolean> {
    return !!(await one(
      tx,
      sql`SELECT 1 WHERE EXISTS (
            SELECT 1 FROM moderation_actions h
             WHERE h.target_type::text = ${type} AND h.target_id = ${targetId}
               AND h.action = 'hide' AND h.source = 'staff'
               AND h.report_id IS DISTINCT FROM ${exceptReportId}::uuid
               AND NOT EXISTS (SELECT 1 FROM moderation_actions r
                                WHERE r.target_type = h.target_type AND r.target_id = h.target_id
                                  AND r.action = 'restore' AND r.created_at > h.created_at))
         OR EXISTS (
            SELECT 1 FROM reports p
             WHERE p.target_type::text = ${type} AND p.target_id = ${targetId}
               AND p.auto_hidden_at IS NOT NULL AND p.status IN ('open', 'in_review'))`,
    ));
  }

  /**
   * Gives back the shares one decision ended: they carry its own timestamp. A conversation that got
   * a newer live share of the board keeps that one. Other decisions are looked for only after the
   * board is locked, which every removal and hide of a board does first.
   */
  private async reviveShares(
    tx: Tx,
    boardId: string,
    endedAt: SQL,
    appealed: { removalId: string | null; reportId: string | null },
  ) {
    const board = await one(
      tx,
      sql`SELECT 1 FROM boards WHERE id = ${boardId} AND deleted_at IS NULL FOR UPDATE`,
    );
    if (!board) throw refuse('content_gone');
    if (
      (await this.otherRemovalStands(tx, appealed.removalId, { boards: [boardId] })) ||
      (await this.otherHideStands(tx, 'board', boardId, appealed.reportId))
    ) {
      throw refuse('other_decision_stands');
    }
    const shares = await all(
      tx,
      sql`UPDATE board_shares s SET revoked_at = NULL
           WHERE s.board_id = ${boardId} AND s.revoked_at = ${endedAt}
             AND NOT EXISTS (SELECT 1 FROM board_shares n
                              WHERE n.board_id = s.board_id AND n.revoked_at IS NULL
                                AND n.conversation_id = s.conversation_id)
          RETURNING s.id`,
    );
    return { state: 'restored' as const, change: { shares_restored: shares.length } };
  }

  private async overturnRemoval(
    tx: Tx,
    a: AppealRow,
  ): Promise<{ state: AppealContentState; change: Record<string, unknown> }> {
    const id = a.removal_request_id!;
    if (a.target_type === 'board') {
      const done = await this.reviveShares(
        tx,
        a.target_id,
        sql`(SELECT resolved_at FROM removal_requests WHERE id = ${id})`,
        { removalId: id, reportId: null },
      );
      // PT-10 FR-6: the page a rights hold took down before the removal comes back with the shares.
      const held = await one<{ pages: string[] | null }>(
        tx,
        sql`SELECT rights_hold_snapshot->'publications' AS pages FROM removal_requests WHERE id = ${id}`,
      );
      await releasePublications(tx, held?.pages ?? []);
      return done;
    }
    const isProject = a.target_type === 'portfolio_project';
    if (isProject) {
      const project = await one(
        tx,
        sql`SELECT 1 FROM portfolio_projects WHERE id = ${a.target_id} AND deleted_at IS NULL`,
      );
      if (!project) throw refuse('content_gone');
    }
    const snapshot = (
      await one<{ restore_snapshot: SnapshotFiles | null }>(
        tx,
        sql`SELECT restore_snapshot FROM removal_requests WHERE id = ${id}`,
      )
    )?.restore_snapshot;
    if (!snapshot?.files) throw refuse('state_not_recorded');
    // Photos that were already down before this removal stay down; the rest must all come back.
    const back = Object.entries(snapshot.files)
      .filter(([, status]) => status !== 'removed' && status !== 'not_applicable')
      .map(([fileId]) => fileId);
    if (!isProject && snapshot.files[a.target_id] === 'removed') {
      throw refuse('other_decision_stands');
    }
    const projects = isProject
      ? [a.target_id]
      : (
          await all<{ project_id: string }>(
            tx,
            sql`SELECT DISTINCT project_id FROM portfolio_images WHERE file_id = ${a.target_id}`,
          )
        ).map((r) => r.project_id);
    if (await this.otherRemovalStands(tx, id, { files: back, projects })) {
      throw refuse('other_decision_stands');
    }
    for (const fileId of back) {
      const file = await one<{ purpose: string; original: string | null }>(
        tx,
        sql`SELECT purpose::text AS purpose, variants->>'original' AS original FROM files
             WHERE id = ${fileId} AND deleted_at IS NULL`,
      );
      // A photo its owner deleted from the project since then has nothing to come back to.
      if (!file && isProject) continue;
      if (file && !RESTORABLE_PURPOSES.includes(file.purpose)) throw refuse('kind_not_restorable');
      if (!file?.original || !(await this.storage.head(file.original))) {
        throw refuse('content_gone');
      }
    }
    const released = await all(
      tx,
      sql`DELETE FROM removed_fingerprints WHERE removal_request_id = ${id} RETURNING id`,
    );
    return {
      state: 'restoring',
      change: { files_to_restore: back.length, fingerprints_released: released.length },
    };
  }

  private async overturnHide(
    tx: Tx,
    a: AppealRow,
    staff: StaffActor,
    reason: string,
  ): Promise<{ state: AppealContentState; change: Record<string, unknown> }> {
    const type = a.target_type;
    let done: { state: AppealContentState; change: Record<string, unknown> };
    if (type === 'board') {
      done = await this.reviveShares(
        tx,
        a.target_id,
        sql`(SELECT created_at FROM moderation_actions
              WHERE report_id = ${a.report_id} AND action = 'hide')`,
        { removalId: null, reportId: a.report_id },
      );
    } else if (
      type === 'message' ||
      type === 'portfolio_project' ||
      type === 'portfolio_image' ||
      type === 'photo_question' ||
      type === 'photo_answer'
    ) {
      done = await this.liftHide(tx, type, a.target_id, a.report_id!);
    } else {
      // A Tatva AI design: its credits went back and its marked copies are not made by J-12.
      throw refuse('kind_not_restorable');
    }
    const actionId = await this.actions.moderationAction(tx, staff, {
      subjectUserId: a.requested_by,
      targetType: type,
      targetId: a.target_id,
      action: 'restore',
      reasonCode: 'no_violation',
      note: reason,
      reportId: a.report_id,
    });
    return { ...done, change: { ...done.change, moderation_action_id: actionId } };
  }

  private async liftHide(
    tx: Tx,
    type: Exclude<RestoreTarget, 'board_comment' | 'canvas_comment' | 'publication'>,
    id: string,
    reportId: string,
  ): Promise<{ state: AppealContentState; change: Record<string, unknown> }> {
    if (type === 'message') {
      const m = await one<{ hidden: boolean }>(
        tx,
        sql`SELECT moderation_hidden_at IS NOT NULL AS hidden FROM messages WHERE id = ${id} FOR UPDATE`,
      );
      if (!m) throw refuse('content_gone');
      if (await this.otherHideStands(tx, type, id, reportId)) throw refuse('other_decision_stands');
      if (m.hidden) await this.moderation.restoreTarget(tx, type, id);
      return { state: 'restored', change: {} };
    }
    // PT-09: a question, or its answer, by the question's id.
    if (type === 'photo_question' || type === 'photo_answer') {
      const column = type === 'photo_question' ? sql`question_hidden_at` : sql`answer_hidden_at`;
      const q = await one<{ hidden: boolean }>(
        tx,
        sql`SELECT ${column} IS NOT NULL AS hidden FROM photo_questions WHERE id = ${id} FOR UPDATE`,
      );
      if (!q) throw refuse('content_gone');
      if (await this.otherHideStands(tx, type, id, reportId)) throw refuse('other_decision_stands');
      if (q.hidden) await this.moderation.restoreTarget(tx, type, id);
      return { state: 'restored', change: {} };
    }
    const image = type === 'portfolio_image';
    const target = await one<{ project_id: string; file_id: string | null; hidden: boolean }>(
      tx,
      image
        ? sql`SELECT pp.id AS project_id, pi.file_id, pi.moderation_hidden_at IS NOT NULL AS hidden
                FROM portfolio_images pi JOIN portfolio_projects pp ON pp.id = pi.project_id
               WHERE pi.id = ${id} AND pp.deleted_at IS NULL FOR UPDATE OF pp`
        : sql`SELECT id AS project_id, NULL::uuid AS file_id, moderation_hidden_at IS NOT NULL AS hidden
                FROM portfolio_projects WHERE id = ${id} AND deleted_at IS NULL FOR UPDATE`,
    );
    if (!target) throw refuse('content_gone');
    const standing = await this.otherRemovalStands(tx, null, {
      files: target.file_id ? [target.file_id] : [],
      projects: [target.project_id],
    });
    if (standing || (await this.otherHideStands(tx, type, id, reportId))) {
      throw refuse('other_decision_stands');
    }
    if (target.hidden) await this.moderation.restoreTarget(tx, type, id);
    const now = await one<{ status: string; ready: boolean }>(
      tx,
      sql`SELECT pp.status::text AS status, ${
        image
          ? sql`(SELECT f.moderation_status = 'approved' FROM files f WHERE f.id = ${target.file_id})`
          : sql`TRUE`
      } AS ready FROM portfolio_projects pp WHERE pp.id = ${target.project_id}`,
    );
    return {
      state: now?.status === 'published' && now.ready ? 'restored' : 'restored_not_public',
      change: { project_status: now?.status },
    };
  }

  /** NTF-66 to the content's owner: the outcome only, never who reported, claimed or decided. */
  private async tellOwner(tx: Tx, a: AppealRow, state: AppealContentState): Promise<void> {
    const type = a.target_type;
    const content =
      type === 'file' || type === 'portfolio_image'
        ? 'photo'
        : type === 'portfolio_project'
          ? 'project'
          : type === 'ai_output'
            ? 'ai_design'
            : type;
    const owned = await one<{ project_id: string | null }>(
      tx,
      type === 'portfolio_project'
        ? sql`SELECT ${a.target_id}::uuid AS project_id`
        : sql`SELECT project_id FROM portfolio_images
               WHERE ${type === 'file' ? sql`file_id` : sql`id`} = ${a.target_id} LIMIT 1`,
    );
    const projectId = owned?.project_id ?? null;
    await this.notifications.emit(tx, {
      userId: a.requested_by,
      copy: ntf66AppealDecided(
        content,
        state,
        projectId ? `/pro/portfolio/${projectId}` : '/account/decisions',
      ),
      entity: projectId
        ? { type: 'portfolio_project', id: projectId }
        : { type: 'moderation_appeal', id: a.id },
      dedupeKey: ntf66DedupeKey(a.id),
    });
  }
}

function toAppeal(r: AppealRow, staff: StaffActor): AdminAppeal {
  const ref = (id: string | null, name: string | null) =>
    id ? { id, name: name ?? 'Staff' } : null;
  return {
    id: r.id,
    kind: r.removal_request_id ? 'removal' : 'report',
    case_id: (r.removal_request_id ?? r.report_id)!,
    target_type: r.target_type,
    target_id: r.target_id,
    decision_reason: r.decision_reason,
    decided_at: iso(r.case_decided_at),
    original_staff: ref(r.original_staff_id, r.original_staff_name),
    member_user_id: r.requested_by,
    created_at: iso(r.created_at),
    outcome: r.outcome,
    appeal_decided_at: r.decided_at ? iso(r.decided_at) : null,
    appeal_decided_by: ref(r.decided_by_staff_id, r.decided_by_name),
    can_decide:
      r.outcome === null &&
      r.original_staff_id !== null &&
      r.original_staff_id !== staff.staffId &&
      staff.role !== 'support',
    earlier_rights_notices: r.earlier_rights_notices,
  };
}
