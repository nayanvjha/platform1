import { Inject, Injectable } from '@nestjs/common';
import type {
  AppealRequested,
  AppealState,
  MemberDecisionContent,
  MemberRemovalList,
  RequestAppeal,
} from '@tatva/contracts';
import { hideReasonText, removalReasonText } from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import { sql, type SQL } from 'drizzle-orm';
import { AuditService } from '../../common/audit/audit.service';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { removalOwnerSql } from './removal-sql';

const LIST_MAX = 100;
const iso = (d: string | Date) => new Date(d).toISOString();

interface DecisionRow {
  id: string;
  source: 'removal' | 'report';
  content: MemberDecisionContent;
  title: string | null;
  code: string;
  decided_at: string;
  original_staff_id: string | null;
  /** The content is still down because of this decision. */
  still_down: boolean;
  appeal_state: AppealState | null;
  appeal_at: string | null;
  appeal_decided_at: string | null;
}

/**
 * PT-10 part 3 (FR-7): decisions against a member's own content, and the one appeal each allows.
 * A decision is a removal request resolved `removed` (never the member's own withdrawal), or a
 * staff hide on a report. One report decision closes every open report on the target; only the
 * report the hide action names stands for it, so there is one entry and one appeal. Nothing here
 * reads the reporter, the claimant, a reference or a staff note (AC-7).
 */
@Injectable()
export class AppealsService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly audit: AuditService,
  ) {}

  private async decisions(
    runner: Pick<Tx, 'execute'>,
    userId: string,
    id: string | null,
  ): Promise<DecisionRow[]> {
    const only = (column: SQL) => (id ? sql`AND ${column} = ${id}` : sql``);
    return (await runner.execute(sql`
      SELECT * FROM (
        SELECT rr.id, 'removal' AS source,
               CASE rr.target_kind WHEN 'file' THEN 'photo' WHEN 'board' THEN 'board'
                                   ELSE 'project' END AS content,
               CASE rr.target_kind
                 WHEN 'board' THEN (SELECT name FROM boards WHERE id = rr.target_id)
                 WHEN 'portfolio_project' THEN
                   (SELECT title FROM portfolio_projects WHERE id = rr.target_id)
                 ELSE (SELECT pp.title FROM portfolio_images pi
                         JOIN portfolio_projects pp ON pp.id = pi.project_id
                        WHERE pi.file_id = rr.target_id ORDER BY pp.created_at, pp.id LIMIT 1)
               END AS title,
               rr.kind::text AS code, rr.resolved_at AS decided_at,
               -- Who resolved it is in the audit log only; staff_id is who opened the case.
               (SELECT l.actor_id FROM audit_log l
                 WHERE l.action = 'removal.resolve' AND l.entity_id = rr.id
                   AND l.actor_type = 'staff' ORDER BY l.created_at DESC LIMIT 1) AS original_staff_id,
               CASE rr.target_kind
                 WHEN 'file' THEN EXISTS (SELECT 1 FROM files
                   WHERE id = rr.target_id AND deleted_at IS NULL AND moderation_status = 'removed')
                 WHEN 'portfolio_project' THEN EXISTS (SELECT 1 FROM portfolio_projects
                   WHERE id = rr.target_id AND deleted_at IS NULL AND moderation_hidden_at IS NOT NULL)
                 ELSE EXISTS (SELECT 1 FROM boards WHERE id = rr.target_id AND deleted_at IS NULL)
               END AS still_down,
               a.id AS appeal_id, a.outcome, a.created_at AS appeal_at,
               a.decided_at AS appeal_decided_at
          FROM removal_requests rr
          LEFT JOIN moderation_appeals a ON a.removal_request_id = rr.id
         WHERE rr.status = 'resolved' AND rr.resolution = 'removed' AND rr.kind <> 'owner_withdrawal'
           AND ${removalOwnerSql('rr')} = ${userId} ${only(sql`rr.id`)}
        UNION ALL
        SELECT ma.report_id, 'report',
               CASE ma.target_type::text WHEN 'portfolio_image' THEN 'photo' WHEN 'board' THEN 'board'
                 WHEN 'message' THEN 'message' WHEN 'ai_output' THEN 'ai_design'
                 WHEN 'photo_question' THEN 'photo_question'
                 WHEN 'photo_answer' THEN 'photo_answer' ELSE 'project' END,
               CASE ma.target_type::text
                 WHEN 'board' THEN (SELECT name FROM boards WHERE id = ma.target_id)
                 WHEN 'portfolio_project' THEN
                   (SELECT title FROM portfolio_projects WHERE id = ma.target_id)
                 WHEN 'portfolio_image' THEN (SELECT pp.title FROM portfolio_images pi
                   JOIN portfolio_projects pp ON pp.id = pi.project_id WHERE pi.id = ma.target_id)
               END,
               ma.reason_code::text, ma.created_at, ma.staff_id,
               NOT EXISTS (SELECT 1 FROM moderation_actions later
                            WHERE later.target_type = ma.target_type AND later.target_id = ma.target_id
                              AND later.action = 'restore' AND later.created_at > ma.created_at)
               AND CASE ma.target_type::text
                 WHEN 'message' THEN EXISTS (SELECT 1 FROM messages
                   WHERE id = ma.target_id AND moderation_hidden_at IS NOT NULL)
                 WHEN 'portfolio_project' THEN EXISTS (SELECT 1 FROM portfolio_projects
                   WHERE id = ma.target_id AND deleted_at IS NULL AND moderation_hidden_at IS NOT NULL)
                 WHEN 'portfolio_image' THEN EXISTS (SELECT 1 FROM portfolio_images pi
                   JOIN portfolio_projects pp ON pp.id = pi.project_id AND pp.deleted_at IS NULL
                   WHERE pi.id = ma.target_id AND pi.moderation_hidden_at IS NOT NULL)
                 WHEN 'board' THEN EXISTS (SELECT 1 FROM boards
                   WHERE id = ma.target_id AND deleted_at IS NULL)
                 WHEN 'photo_question' THEN EXISTS (SELECT 1 FROM photo_questions
                   WHERE id = ma.target_id AND question_hidden_at IS NOT NULL)
                 WHEN 'photo_answer' THEN EXISTS (SELECT 1 FROM photo_questions
                   WHERE id = ma.target_id AND answer_hidden_at IS NOT NULL)
                 ELSE EXISTS (SELECT 1 FROM ai_run_outputs o JOIN files f ON f.id = o.file_id
                   WHERE o.id = ma.target_id AND f.deleted_at IS NULL
                     AND f.moderation_status = 'removed')
               END,
               a.id, a.outcome, a.created_at, a.decided_at
          FROM moderation_actions ma
          LEFT JOIN moderation_appeals a ON a.report_id = ma.report_id
         WHERE ma.action = 'hide' AND ma.source = 'staff' AND ma.report_id IS NOT NULL
           AND ma.target_type::text IN
               ('message', 'portfolio_project', 'portfolio_image', 'board', 'ai_output',
                'photo_question', 'photo_answer')
           AND ma.subject_user_id = ${userId} ${only(sql`ma.report_id`)}
      ) d
      CROSS JOIN LATERAL (SELECT CASE WHEN d.appeal_id IS NULL THEN NULL
                                      ELSE coalesce(d.outcome, 'requested') END AS appeal_state) s
      ORDER BY d.decided_at DESC, d.id LIMIT ${LIST_MAX}`)) as unknown as DecisionRow[];
  }

  async list(userId: string): Promise<MemberRemovalList> {
    const rows = await this.decisions(this.db.db, userId, null);
    return {
      data: rows.map((r) => ({
        id: r.id,
        content: r.content,
        title: r.title,
        reason: r.source === 'removal' ? removalReasonText(r.code) : hideReasonText(r.code),
        decided_at: iso(r.decided_at),
        can_appeal: r.appeal_state === null && r.still_down,
        appeal: r.appeal_state
          ? {
              state: r.appeal_state,
              requested_at: iso(r.appeal_at!),
              decided_at: r.appeal_decided_at ? iso(r.appeal_decided_at) : null,
            }
          : null,
      })),
    };
  }

  /** One appeal per decision. Someone else's decision answers as an unknown one. */
  async request(userId: string, id: string, body: RequestAppeal): Promise<AppealRequested> {
    return this.db.db.transaction(async (tx) => {
      const [decision] = await this.decisions(tx, userId, id);
      if (!decision) throw new ApiError('NOT_FOUND');
      if (decision.appeal_state) throw new ApiError('APPEAL_EXISTS');
      if (!decision.still_down) throw new ApiError('APPEAL_NOT_POSSIBLE');
      const removal = decision.source === 'removal';
      const [row] = (await tx.execute(sql`
        INSERT INTO moderation_appeals (removal_request_id, report_id, requested_by, reason,
                                        original_staff_id)
        VALUES (${removal ? id : null}, ${removal ? null : id}, ${userId}, ${body.reason},
                ${decision.original_staff_id})
        ON CONFLICT DO NOTHING
        RETURNING id, created_at`)) as unknown as { id: string; created_at: string }[];
      // A second request at the same moment loses on the unique index.
      if (!row) throw new ApiError('APPEAL_EXISTS');
      if (removal) {
        await tx.execute(
          sql`UPDATE removal_requests SET appeal_state = 'requested' WHERE id = ${id}`,
        );
      }
      // The member's words stay out of the audit log.
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: userId },
        action: 'appeal.request',
        entityType: 'moderation_appeal',
        entityId: row.id,
        after: { case_id: id, source: decision.source },
      });
      return { removal_id: id, state: 'requested', requested_at: iso(row.created_at) };
    });
  }
}
