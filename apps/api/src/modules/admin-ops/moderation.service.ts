import { Inject, Injectable } from '@nestjs/common';
import type {
  AdminHide,
  AdminHideResult,
  AdminRestore,
  AdminRestoreResult,
} from '@tatva/contracts';
import {
  ntf15DedupeKey,
  ntf15PortfolioProjectHidden,
  ntf33DedupeKey,
  ntf33PortfolioPhotoHidden,
  reasonText,
} from '@tatva/core';
import {
  type DbHandle,
  refreshPortfolioCompleteness,
  reopenPortfolioProject,
  withholdPortfolioImage,
} from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { StaffActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { runnerOf, type Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { NTF, type InAppCopy } from '../notifications/catalogue';
import { NotificationService } from '../notifications/notification.service';
import type { PushInput } from '@tatva/core';
import { holdPublication, publicationHeld, releasePublication } from '../publications/held';
import { rightsHoldStandsSql } from '../safety/removal-sql';
import { AccountActionsService } from './account-actions.service';
import { refundRunAfterTakedown } from '../credits/refund';
import { ServerEventsService } from '../../common/analytics/server-events.service';

export type HideTarget =
  | 'message'
  | 'portfolio_project'
  | 'portfolio_image'
  | 'board'
  | 'ai_output'
  | 'library_design'
  | 'photo_question'
  | 'photo_answer'
  | 'board_comment'
  | 'canvas_comment'
  | 'publication';
export type RestoreTarget =
  | 'message'
  | 'portfolio_project'
  | 'portfolio_image'
  | 'photo_question'
  | 'photo_answer'
  | 'board_comment'
  | 'canvas_comment'
  | 'publication';

/** Where a comment and its hold are kept. */
const COMMENT_TABLE = {
  board_comment: sql.raw('board_comments'),
  canvas_comment: sql.raw('canvas_comments'),
} as const;

/** The hold column of each half of a photo question. */
const PHOTO_QUESTION_HOLD = {
  photo_question: sql.raw('question_hidden_at'),
  photo_answer: sql.raw('answer_hidden_at'),
} as const;

/** What a hide or restore changed, for the audit row and the subject's notice. */
export interface TargetChange {
  subjectUserId: string | null;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  /** The subject's notice; the caller emits it with the moderation action's dedupe key. */
  notice: { copy: InAppCopy; entity: { type: string; id: string }; push?: PushInput } | null;
}

const one = async <T>(tx: Tx, query: ReturnType<typeof sql>): Promise<T | undefined> =>
  ((await tx.execute(query)) as unknown as T[])[0];

const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : null);

/**
 * Staff hide and restore (08 §4.6.4 hide branch, §4.6.6, §4.6.7; REQ-SAFE-004, REQ-SAFE-007). The
 * target changes reuse the P6 and P10 paths: a project is hidden with `moderation_hidden_at` and
 * `status = hidden`; a photo with `portfolio_images.moderation_hidden_at` and the shared hold rule;
 * a message with `messages.moderation_hidden_at`. A board has no hidden state, so hiding it ends
 * every live share (its owner keeps it); an AI design's file is removed (D-P14-47). Restore lifts a
 * staff hide or the three-reporter hold; a project goes back to `published` only with a ready
 * photo and publishing open, else `hidden` (D-P14-48).
 */
@Injectable()
export class ModerationService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    private readonly actions: AccountActionsService,
    private readonly events: ServerEventsService,
  ) {}

  // -------------------------------------------------------------------------------------------
  // Routes: POST /admin/moderation/hide and /restore

  async hide(staff: StaffActor, body: AdminHide, reason: string): Promise<AdminHideResult> {
    return this.db.db.transaction(async (tx) => {
      const change = await this.hideTarget(tx, body.target_type, body.target_id, body.reason_code);
      const actionId = await this.actions.moderationAction(tx, staff, {
        subjectUserId: change.subjectUserId,
        targetType: body.target_type,
        targetId: body.target_id,
        action: 'hide',
        reasonCode: body.reason_code,
        note: body.note,
      });
      await this.audit.write(tx, {
        actor: { actorType: 'staff', actorId: staff.staffId, reason },
        action: 'moderation.hide',
        entityType: body.target_type,
        entityId: body.target_id,
        before: change.before,
        after: { ...change.after, moderation_action_id: actionId, reason_code: body.reason_code },
      });
      await this.notify(tx, change, actionId);
      if (body.reason_code === 'copyright' && change.subjectUserId) {
        await this.actions.applyCopyrightRule(tx, staff.staffId, change.subjectUserId, reason);
      }
      return {
        target_type: body.target_type,
        target_id: body.target_id,
        moderation_action_id: actionId,
      };
    });
  }

  async restore(
    staff: StaffActor,
    body: AdminRestore,
    reason: string,
  ): Promise<AdminRestoreResult> {
    return this.db.db.transaction(async (tx) => {
      if (body.report_id) {
        const report = await one<{ id: string }>(
          tx,
          sql`SELECT id FROM reports WHERE id = ${body.report_id}
               AND target_type = ${body.target_type}::report_target AND target_id = ${body.target_id}`,
        );
        if (!report) throw new ApiError('NOT_FOUND');
      }
      const change = await this.restoreTarget(tx, body.target_type, body.target_id);
      const actionId = await this.actions.moderationAction(tx, staff, {
        subjectUserId: change.subjectUserId,
        targetType: body.target_type,
        targetId: body.target_id,
        action: 'restore',
        reasonCode: body.reason_code,
        note: body.note,
        reportId: body.report_id ?? null,
      });
      await this.audit.write(tx, {
        actor: { actorType: 'staff', actorId: staff.staffId, reason },
        action: 'moderation.restore',
        entityType: body.target_type,
        entityId: body.target_id,
        before: change.before,
        after: { ...change.after, moderation_action_id: actionId },
      });
      return {
        target_type: body.target_type,
        target_id: body.target_id,
        status: typeof change.after.status === 'string' ? change.after.status : 'visible',
      };
    });
  }

  /** Emits the subject's notice with the action's dedupe key (11 §3.2). */
  async notify(tx: Tx, change: TargetChange, actionId: string): Promise<void> {
    if (!change.notice || !change.subjectUserId) return;
    const key =
      change.notice.copy.code === 'NTF-15' ? ntf15DedupeKey(actionId) : ntf33DedupeKey(actionId);
    await this.notifications.emit(tx, {
      userId: change.subjectUserId,
      copy: change.notice.copy,
      entity: change.notice.entity,
      dedupeKey: key,
      ...(change.notice.push ? { push: change.notice.push } : {}),
    });
  }

  // -------------------------------------------------------------------------------------------
  // Target changes, inside the caller's transaction

  /** Hides one target. 409 `INVALID_STATE` when staff already hid it (08 §4.6.6). */
  async hideTarget(
    tx: Tx,
    type: HideTarget,
    id: string,
    reasonCode: string,
  ): Promise<TargetChange> {
    switch (type) {
      case 'message': {
        const m = await one<{
          sender_user_id: string | null;
          conversation_id: string;
          moderation_hidden_at: Date | null;
        }>(
          tx,
          sql`SELECT sender_user_id, conversation_id, moderation_hidden_at FROM messages
               WHERE id = ${id} FOR UPDATE`,
        );
        if (!m) throw new ApiError('NOT_FOUND');
        // A message held by reports is already hidden; the decision makes the hide final.
        await tx.execute(sql`
          UPDATE messages SET moderation_hidden_at = coalesce(moderation_hidden_at, now())
           WHERE id = ${id}`);
        return {
          subjectUserId: m.sender_user_id,
          before: { moderation_hidden_at: iso(m.moderation_hidden_at) },
          after: { moderation_hidden_at: 'set' },
          notice: {
            copy: NTF.contentHidden('message', reasonCode, `/messages/${m.conversation_id}`),
            entity: { type: 'conversation', id: m.conversation_id },
          },
        };
      }
      case 'portfolio_project': {
        const p = await one<{
          status: string;
          title: string;
          moderation_hidden_at: Date | null;
          professional_id: string;
          owner: string;
        }>(
          tx,
          sql`SELECT pp.status::text AS status, pp.title, pp.moderation_hidden_at,
                     pp.professional_id, pr.user_id AS owner
                FROM portfolio_projects pp JOIN professionals pr ON pr.id = pp.professional_id
               WHERE pp.id = ${id} AND pp.deleted_at IS NULL
               FOR UPDATE OF pp`,
        );
        if (!p) throw new ApiError('NOT_FOUND');
        if (p.moderation_hidden_at) throw new ApiError('INVALID_STATE', { hidden: true });
        await tx.execute(sql`
          UPDATE portfolio_projects SET moderation_hidden_at = now(), status = 'hidden'
           WHERE id = ${id}`);
        await refreshPortfolioCompleteness(runnerOf(tx), p.professional_id);
        return {
          subjectUserId: p.owner,
          before: { status: p.status, moderation_hidden_at: null },
          after: { status: 'hidden', moderation_hidden_at: 'set' },
          notice: {
            copy: ntf15PortfolioProjectHidden(p.title, id, reasonText(reasonCode)),
            entity: { type: 'portfolio_project', id },
            // The project title is the one name NTF-15 may carry (D-P10, C-3).
            push: { code: 'NTF-15', projectTitle: p.title },
          },
        };
      }
      case 'portfolio_image': {
        // Lock order as the owner API and the worker: the project row, then the image and file.
        const i = await one<{
          project_id: string;
          file_id: string;
          moderation_hidden_at: Date | null;
          file_status: string;
          professional_id: string;
          owner: string;
        }>(
          tx,
          sql`SELECT pp.id AS project_id, pi.file_id, pi.moderation_hidden_at,
                     f.moderation_status::text AS file_status, pp.professional_id, pr.user_id AS owner
                FROM portfolio_images pi
                JOIN portfolio_projects pp ON pp.id = pi.project_id
                JOIN professionals pr ON pr.id = pp.professional_id
                JOIN files f ON f.id = pi.file_id
               WHERE pi.id = ${id} AND pp.deleted_at IS NULL
               FOR UPDATE OF pp`,
        );
        if (!i) throw new ApiError('NOT_FOUND');
        if (i.moderation_hidden_at) throw new ApiError('INVALID_STATE', { hidden: true });
        await tx.execute(sql`
          UPDATE portfolio_images SET moderation_hidden_at = now() WHERE id = ${id}`);
        // A photo held by reports or the scanner leaves the Held images tab once it is decided.
        if (i.file_status === 'flagged') {
          await tx.execute(
            sql`UPDATE files SET moderation_status = 'removed' WHERE id = ${i.file_id}`,
          );
        }
        const run = runnerOf(tx);
        await withholdPortfolioImage(run, id, { moveCover: true });
        await refreshPortfolioCompleteness(run, i.professional_id);
        return {
          subjectUserId: i.owner,
          before: { moderation_hidden_at: null, file_moderation_status: i.file_status },
          after: {
            moderation_hidden_at: 'set',
            file_moderation_status: i.file_status === 'flagged' ? 'removed' : i.file_status,
          },
          notice: {
            copy: ntf33PortfolioPhotoHidden(i.project_id),
            entity: { type: 'portfolio_project', id: i.project_id },
          },
        };
      }
      case 'board': {
        const b = await one<{ owner: string }>(
          tx,
          sql`SELECT owner_user_id AS owner FROM boards WHERE id = ${id} FOR UPDATE`,
        );
        if (!b) throw new ApiError('NOT_FOUND');
        const ended = (await tx.execute(sql`
          UPDATE board_shares SET revoked_at = now()
           WHERE board_id = ${id} AND revoked_at IS NULL
          RETURNING id`)) as unknown as { id: string }[];
        return {
          subjectUserId: b.owner,
          before: { live_shares: ended.length },
          after: { live_shares: 0 },
          notice: {
            copy: NTF.contentHidden('board', reasonCode, null),
            entity: { type: 'board', id },
          },
        };
      }
      case 'ai_output': {
        const o = await one<{ owner: string; file_id: string | null; file_status: string | null }>(
          tx,
          sql`SELECT r.user_id AS owner, o.file_id, f.moderation_status::text AS file_status
                FROM ai_run_outputs o JOIN ai_runs r ON r.id = o.run_id
                LEFT JOIN files f ON f.id = o.file_id
               WHERE o.id = ${id}
               FOR UPDATE OF o`,
        );
        if (!o) throw new ApiError('NOT_FOUND');
        if (o.file_id) {
          await tx.execute(
            sql`UPDATE files SET moderation_status = 'removed' WHERE id = ${o.file_id}`,
          );
        }
        // G-24 gap: the run's credits go back once no picture from it is left to the member.
        const refund = await refundRunAfterTakedown(tx, id);
        if (refund) {
          await this.events.write(
            tx,
            { system: true, subjectUserId: refund.userId },
            'credits_refunded',
            {
              run_id: refund.runId,
              amount: refund.amount,
            },
          );
        }
        const refunded = refund?.amount ?? 0;
        return {
          subjectUserId: o.owner,
          before: { file_moderation_status: o.file_status },
          after: {
            file_moderation_status: o.file_id ? 'removed' : null,
            ...(refunded ? { credits_refunded: refunded } : {}),
          },
          notice: {
            copy: NTF.contentHidden('Tatva AI design', reasonCode, null),
            entity: { type: 'ai_output', id },
          },
        };
      }
      case 'photo_question':
      case 'photo_answer': {
        // PT-09: the reported half only. Held by a report already: the decision makes it final.
        const q = await this.lockPhotoQuestion(tx, type, id);
        await tx.execute(sql`
          UPDATE photo_questions SET ${PHOTO_QUESTION_HOLD[type]} = coalesce(${PHOTO_QUESTION_HOLD[type]}, now())
           WHERE id = ${id}`);
        return {
          subjectUserId: q.subject,
          before: { hidden_at: iso(q.hidden_at) },
          after: { hidden_at: 'set' },
          notice: {
            copy: NTF.contentHidden(
              type === 'photo_question' ? 'question' : 'photo answer',
              reasonCode,
              null,
            ),
            entity: { type: 'photo_question', id },
          },
        };
      }
      case 'board_comment':
      case 'canvas_comment': {
        // PT-05 and MB-07: held by a report already: the decision makes it final. The words are never quoted.
        const c = await this.lockComment(tx, type, id);
        await tx.execute(
          sql`UPDATE ${COMMENT_TABLE[type]} SET hidden_at = coalesce(hidden_at, now()) WHERE id = ${id}`,
        );
        return {
          subjectUserId: c.subject,
          before: { hidden_at: iso(c.hidden_at) },
          after: { hidden_at: 'set' },
          notice: {
            copy: NTF.contentHidden('comment', reasonCode, null),
            entity: { type, id },
          },
        };
      }
      case 'publication': {
        // PT-10: hidden for good. The board or picture itself is untouched; the title is never quoted.
        const p = await this.lockPublication(tx, id);
        if (!p.held) await tx.execute(holdPublication(id));
        return {
          subjectUserId: p.subject,
          before: { held: p.held },
          after: { held: true },
          notice: {
            copy: NTF.contentHidden('page', reasonCode, null),
            entity: { type: 'publication', id },
          },
        };
      }
      case 'library_design': {
        // TC-15 (D-EV-01): the library file is removed, so `library_designs_eligible` drops the
        // design everywhere (feeds, detail, boards) at once. Nobody authored it: no notice. The
        // licence and the asset stay for the takedown record (admin/removal-requests).
        const d = await one<{ file_id: string | null; file_status: string | null }>(
          tx,
          sql`SELECT d.file_id, f.moderation_status::text AS file_status
                FROM studio_designs d LEFT JOIN files f ON f.id = d.file_id
               WHERE d.id = ${id} AND d.source_kind = 'licensed'
               FOR UPDATE OF d`,
        );
        if (!d) throw new ApiError('NOT_FOUND');
        if (d.file_status === 'removed') throw new ApiError('INVALID_STATE', { hidden: true });
        if (d.file_id) {
          await tx.execute(
            sql`UPDATE files SET moderation_status = 'removed' WHERE id = ${d.file_id}`,
          );
        }
        return {
          subjectUserId: null,
          before: { file_moderation_status: d.file_status },
          after: { file_moderation_status: d.file_id ? 'removed' : null },
          notice: null,
        };
      }
    }
  }

  /**
   * Lifts a staff hide or the three-reporter hold, and releases the auto-hide on the target's
   * open reports (they stay open for a decision). 409 `INVALID_STATE` when nothing is hidden.
   */
  async restoreTarget(tx: Tx, type: RestoreTarget, id: string): Promise<TargetChange> {
    let change: TargetChange;
    switch (type) {
      case 'message': {
        const m = await one<{ sender_user_id: string | null; moderation_hidden_at: Date | null }>(
          tx,
          sql`SELECT sender_user_id, moderation_hidden_at FROM messages WHERE id = ${id} FOR UPDATE`,
        );
        if (!m) throw new ApiError('NOT_FOUND');
        if (!m.moderation_hidden_at) throw new ApiError('INVALID_STATE', { hidden: false });
        await tx.execute(sql`UPDATE messages SET moderation_hidden_at = NULL WHERE id = ${id}`);
        change = {
          subjectUserId: m.sender_user_id,
          before: { moderation_hidden_at: iso(m.moderation_hidden_at) },
          after: { moderation_hidden_at: null, status: 'visible' },
          notice: null,
        };
        break;
      }
      case 'portfolio_project': {
        const p = await one<{
          status: string;
          moderation_hidden_at: Date | null;
          professional_id: string;
          owner: string;
        }>(
          tx,
          sql`SELECT pp.status::text AS status, pp.moderation_hidden_at, pp.professional_id,
                     pr.user_id AS owner
                FROM portfolio_projects pp JOIN professionals pr ON pr.id = pp.professional_id
               WHERE pp.id = ${id} AND pp.deleted_at IS NULL
               FOR UPDATE OF pp`,
        );
        if (!p) throw new ApiError('NOT_FOUND');
        if (!p.moderation_hidden_at && p.status !== 'held_for_review') {
          throw new ApiError('INVALID_STATE', { hidden: false });
        }
        await this.clearAutoHide(tx, 'portfolio_project', id);
        const status = await reopenPortfolioProject(runnerOf(tx), id, { force: true });
        await refreshPortfolioCompleteness(runnerOf(tx), p.professional_id);
        change = {
          subjectUserId: p.owner,
          before: { status: p.status, moderation_hidden_at: iso(p.moderation_hidden_at) },
          after: { status, moderation_hidden_at: null },
          notice: null,
        };
        break;
      }
      case 'portfolio_image': {
        const i = await one<{
          project_id: string;
          file_id: string;
          moderation_hidden_at: Date | null;
          file_status: string;
          professional_id: string;
          owner: string;
          rights_held: boolean;
        }>(
          tx,
          sql`SELECT pp.id AS project_id, pi.file_id, pi.moderation_hidden_at,
                     f.moderation_status::text AS file_status, pp.professional_id, pr.user_id AS owner,
                     ${rightsHoldStandsSql('file', sql`pi.file_id`)} AS rights_held
                FROM portfolio_images pi
                JOIN portfolio_projects pp ON pp.id = pi.project_id
                JOIN professionals pr ON pr.id = pp.professional_id
                JOIN files f ON f.id = pi.file_id
               WHERE pi.id = ${id} AND pp.deleted_at IS NULL
               FOR UPDATE OF pp`,
        );
        if (!i) throw new ApiError('NOT_FOUND');
        const autoHeld = i.file_status === 'flagged';
        if (!i.moderation_hidden_at && !autoHeld) {
          throw new ApiError('INVALID_STATE', { hidden: false });
        }
        await tx.execute(sql`
          UPDATE portfolio_images SET moderation_hidden_at = NULL WHERE id = ${id}`);
        // Restoring an automatically flagged photo approves it (REQ-SAFE-007 acceptance).
        // PT-10 FR-6: an open rights case still holds it; resolving the case lets it go.
        const fileStatus = !['flagged', 'removed'].includes(i.file_status)
          ? i.file_status
          : i.rights_held
            ? 'flagged'
            : 'approved';
        if (fileStatus !== i.file_status) {
          await tx.execute(sql`
            UPDATE files SET moderation_status = ${fileStatus}::moderation_status
             WHERE id = ${i.file_id}`);
        }
        await this.clearAutoHide(tx, 'portfolio_image', id);
        await reopenPortfolioProject(runnerOf(tx), i.project_id, { force: false });
        await refreshPortfolioCompleteness(runnerOf(tx), i.professional_id);
        change = {
          subjectUserId: i.owner,
          before: {
            moderation_hidden_at: iso(i.moderation_hidden_at),
            file_moderation_status: i.file_status,
          },
          after: {
            moderation_hidden_at: null,
            file_moderation_status: fileStatus,
            status: i.rights_held ? 'held_for_review' : 'visible',
          },
          notice: null,
        };
        break;
      }
      case 'photo_question':
      case 'photo_answer': {
        const q = await this.lockPhotoQuestion(tx, type, id);
        if (!q.hidden_at) throw new ApiError('INVALID_STATE', { hidden: false });
        await tx.execute(
          sql`UPDATE photo_questions SET ${PHOTO_QUESTION_HOLD[type]} = NULL WHERE id = ${id}`,
        );
        await this.clearAutoHide(tx, type, id);
        change = {
          subjectUserId: q.subject,
          before: { hidden_at: iso(q.hidden_at) },
          after: { hidden_at: null, status: 'visible' },
          notice: null,
        };
        break;
      }
      case 'board_comment':
      case 'canvas_comment': {
        const c = await this.lockComment(tx, type, id);
        if (!c.hidden_at) throw new ApiError('INVALID_STATE', { hidden: false });
        await tx.execute(sql`UPDATE ${COMMENT_TABLE[type]} SET hidden_at = NULL WHERE id = ${id}`);
        await this.clearAutoHide(tx, type, id);
        change = {
          subjectUserId: c.subject,
          before: { hidden_at: iso(c.hidden_at) },
          after: { hidden_at: null, status: 'visible' },
          notice: null,
        };
        break;
      }
      case 'publication': {
        const p = await this.lockPublication(tx, id);
        if (!p.held) throw new ApiError('INVALID_STATE', { hidden: false });
        // PT-10 FR-6: an open rights case still holds its board; resolving the case lets the page go.
        const rights = await one<{ held: boolean }>(
          tx,
          sql`SELECT p.item_kind::text = 'board'
                     AND ${rightsHoldStandsSql('board', sql`p.item_id`)} AS held
                FROM publications p WHERE p.id = ${id}`,
        );
        const rightsHeld = rights?.held === true;
        if (!rightsHeld) await tx.execute(releasePublication(id));
        await this.clearAutoHide(tx, type, id);
        change = {
          subjectUserId: p.subject,
          before: { held: true },
          after: { held: rightsHeld, ...(rightsHeld ? { status: 'held_for_review' } : {}) },
          notice: null,
        };
        break;
      }
    }
    if (type === 'message') await this.clearAutoHide(tx, 'message', id);
    // PT-10 FR-8: a hide on a report may have kept fingerprints; a restore releases them.
    await tx.execute(sql`
      DELETE FROM removed_fingerprints rf USING reports r
       WHERE r.id = rf.report_id AND r.target_type = ${type}::report_target AND r.target_id = ${id}`);
    return change;
  }

  /**
   * PT-10 FR-8: fingerprints of the photos a report decision hid, so J-12 holds a re-upload. Photos
   * only: a message or a board has no picture of its own, and a Tatva AI design cannot be uploaded.
   */
  async keepFingerprints(tx: Tx, reportId: string, type: string, id: string): Promise<void> {
    if (type !== 'portfolio_image' && type !== 'portfolio_project') return;
    await tx.execute(sql`
      INSERT INTO removed_fingerprints (sha256, phash, report_id)
      SELECT DISTINCT ON (f.sha256) f.sha256, f.phash, ${reportId}::uuid
        FROM portfolio_images pi JOIN files f ON f.id = pi.file_id
       WHERE ${type === 'portfolio_image' ? sql`pi.id` : sql`pi.project_id`} = ${id}
         AND f.sha256 IS NOT NULL
       ORDER BY f.sha256, f.phash NULLS LAST
      ON CONFLICT DO NOTHING`);
  }

  /** A question or its answer (PT-09), locked, with its author: the asker or the professional. */
  private async lockPhotoQuestion(tx: Tx, type: 'photo_question' | 'photo_answer', id: string) {
    const q = await one<{ subject: string; hidden_at: Date | null }>(
      tx,
      sql`SELECT ${type === 'photo_question' ? sql`q.asker_user_id` : sql`pr.user_id`} AS subject,
                 q.${PHOTO_QUESTION_HOLD[type]} AS hidden_at
            FROM photo_questions q JOIN professionals pr ON pr.id = q.professional_id
           WHERE q.id = ${id} ${type === 'photo_answer' ? sql`AND q.answer_body IS NOT NULL` : sql``}
             FOR UPDATE OF q`,
    );
    if (!q) throw new ApiError('NOT_FOUND');
    return q;
  }

  /** A page a member published (PT-10), locked, with its owner and whether it is held. */
  private async lockPublication(tx: Tx, id: string) {
    const locked = await one<{ subject: string }>(
      tx,
      sql`SELECT owner_user_id AS subject FROM publications WHERE id = ${id} FOR UPDATE`,
    );
    if (!locked) throw new ApiError('NOT_FOUND');
    // Read after the lock: a hold that was waiting for it is seen.
    const state = await one<{ held: boolean }>(
      tx,
      sql`SELECT ${publicationHeld(sql`${id}::uuid`)} AS held`,
    );
    return { subject: locked.subject, held: state?.held === true };
  }

  /** A comment on a shared board (PT-05) or a moodboard (MB-07), locked, with its author (null once their account is erased). */
  private async lockComment(tx: Tx, type: keyof typeof COMMENT_TABLE, id: string) {
    const c = await one<{ subject: string | null; hidden_at: Date | null }>(
      tx,
      sql`SELECT author_user_id AS subject, hidden_at FROM ${COMMENT_TABLE[type]} WHERE id = ${id} FOR UPDATE`,
    );
    if (!c) throw new ApiError('NOT_FOUND');
    return c;
  }

  /** The three-reporter hold is released: open reports on the target keep their high severity. */
  private async clearAutoHide(tx: Tx, type: RestoreTarget, id: string): Promise<void> {
    await tx.execute(sql`
      UPDATE reports SET auto_hidden_at = NULL
       WHERE target_type = ${type}::report_target AND target_id = ${id}
         AND status IN ('open', 'in_review')`);
  }
}
