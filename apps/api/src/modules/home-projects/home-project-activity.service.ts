import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type {
  ApprovalDecision,
  ApprovalSubjectKind,
  HomeProjectActivity,
  HomeProjectActivityGroup,
  HomeProjectActivityKind,
  HomeProjectActivityQuery,
  ProjectMemberRole,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql, type SQL } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { decodeCursor, encodeCursor, inputHash } from '../../common/pagination/cursor';
import { ENV, type Env } from '../../config/env';
import { DB } from '../../infra/infra.module';
import { approvalSeenVersionSql } from '../ai/version-seen-number';
import { notReported } from '../safety/reported-sql';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { projectAccess, projectRoleCan } from '../projects/project-access';
import { HomeProjectsService } from './home-projects.service';

const SEEN_VERSION = sql.raw(approvalSeenVersionSql('x'));
const PAGE = 20;
const GROUP: Record<HomeProjectActivityKind, HomeProjectActivityGroup> = {
  project_created: 'changes',
  plan_saved: 'changes',
  drawing_issued: 'changes',
  item_added: 'changes',
  step_done: 'changes',
  comment_added: 'comments',
  approval: 'approvals',
  person_joined: 'people',
};
const firstName = (name: string | null) => name?.trim().split(/\s+/)[0] || null;
const iso = (v: string) => new Date(v).toISOString();

interface Row {
  id: string;
  kind: HomeProjectActivityKind;
  sort_at: string;
  who_id: string | null;
  who_name: string | null;
  title: string | null;
  version: number | null;
  revision: string | null;
  plan_id: string | null;
  role: ProjectMemberRole | null;
  subject_kind: ApprovalSubjectKind | null;
  decision: ApprovalDecision | null;
}

/**
 * Screens 023 and 026: `GET /home-projects/:id/activity`. No event is written for it: each line is
 * read from the dated record that already says it happened, so the feed is right for the past too
 * and cannot disagree with the record. It is only as complete as those records: a name change or a
 * person who left keeps no date, so neither is listed.
 */
@Injectable()
export class HomeProjectActivityService {
  private readonly cursorKey: Buffer;

  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    @Inject(ENV) env: Env,
    private readonly projects: HomeProjectsService,
    private readonly features: FeatureFlagsService,
  ) {
    this.cursorKey = env.DISCOVERY_CURSOR_KEY
      ? Buffer.from(env.DISCOVERY_CURSOR_KEY, 'base64')
      : randomBytes(32);
  }

  async read(
    actor: UserActor,
    projectId: string,
    q: HomeProjectActivityQuery,
  ): Promise<HomeProjectActivity> {
    await this.projects.assertOn();
    const me = actor.userId;
    const head = await projectAccess(this.handle.db, me, projectId, 'view', {
      missing: 'NOT_FOUND',
    });
    const spine = await this.features.isOn('project_spine');
    const hash = inputHash({
      a: 'home-project-activity',
      projectId,
      group: q.group ?? null,
      kind: q.kind ?? null,
    });
    const after = q.cursor ? decodeCursor(this.cursorKey, q.cursor, hash) : null;
    const limit = q.limit ?? PAGE;

    const parts = (Object.keys(GROUP) as HomeProjectActivityKind[])
      .filter((k) => !q.group || GROUP[k] === q.group)
      .filter((k) => !q.kind || k === q.kind)
      // The approvals record and the items are project spine reads.
      .filter((k) => spine || (k !== 'approval' && k !== 'item_added'))
      // A viewer cannot open a plan's comments (`planAccess` `comment`), so is not told of one.
      .filter((k) => k !== 'comment_added' || projectRoleCan(head.role, 'comment'))
      .map((k) => this.part(k, projectId, me));
    if (parts.length === 0) return { data: [], next_cursor: null };
    const rows = (await this.handle.db.execute(sql`
      SELECT e.id, e.kind, e.who_id, coalesce(e.who_snapshot, u.name) AS who_name, e.title,
             e.version, e.revision, e.plan_id, e.role, e.subject_kind, e.decision,
             to_char(e.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS sort_at
        FROM (${sql.join(parts, sql` UNION ALL `)})
             AS e(id, kind, at, who_id, who_snapshot, title, version, revision, plan_id, role,
                  subject_kind, decision)
        LEFT JOIN users u ON u.id = e.who_id AND u.status <> 'deleted'
       ${after ? sql`WHERE (e.at, e.id) < (${String(after.k[0])}::timestamptz, ${after.id})` : sql``}
       ORDER BY e.at DESC, e.id DESC
       LIMIT ${limit + 1}`)) as unknown as Row[];

    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      data: page.map((r) => ({
        id: r.id,
        kind: r.kind,
        group: GROUP[r.kind],
        at: iso(r.sort_at),
        actor: { first_name: firstName(r.who_name), is_me: r.who_id === me },
        title: r.title?.slice(0, 120) || null,
        version: r.version,
        plan_id: r.plan_id,
        role: r.role,
        revision: r.revision,
        approval:
          r.subject_kind && r.decision
            ? { subject_kind: r.subject_kind, decision: r.decision }
            : null,
      })),
      next_cursor:
        rows.length > limit && last
          ? encodeCursor(this.cursorKey, { k: [last.sort_at], id: last.id }, hash)
          : null,
    };
  }

  /**
   * One kind as `id, kind, at, who_id, who_snapshot, title, version, revision, plan_id, role, subject_kind,
   * decision`.
   */
  private part(kind: HomeProjectActivityKind, projectId: string, me: string): SQL {
    const none = sql`NULL::text, NULL::text, NULL::text`;
    const noPlan = sql`NULL::uuid`;
    const plans = sql`home_plans p ON p.project_id = ${projectId} AND p.deleted_at IS NULL`;
    switch (kind) {
      case 'project_created':
        return sql`
          SELECT 'project_created:' || hp.id, 'project_created', hp.created_at, hp.owner_user_id,
                 NULL::text, NULL::text, NULL::int, NULL::text, ${noPlan}, ${none}
            FROM home_projects hp WHERE hp.id = ${projectId}`;
      case 'plan_saved':
        return sql`
          SELECT 'plan_saved:' || v.plan_id || ':' || v.version, 'plan_saved', v.created_at,
                 v.created_by, NULL::text, p.title, v.version, NULL::text, p.id, ${none}
            FROM home_plan_versions v JOIN ${plans} AND p.id = v.plan_id`;
      case 'drawing_issued':
        return sql`
          SELECT 'drawing_issued:' || d.id, 'drawing_issued', d.created_at, d.issued_by,
                 d.issued_by_name_snapshot, p.title, d.version, d.revision, p.id, ${none}
            FROM drawing_issues d JOIN ${plans} AND p.id = d.plan_id`;
      case 'item_added':
        return sql`
          SELECT 'item_added:' || a.id, 'item_added', a.created_at, a.added_by, NULL::text,
                 a.title, NULL::int, NULL::text, ${noPlan}, ${none}
            FROM project_assets a
           WHERE a.project_id = ${projectId} AND a.deleted_at IS NULL`;
      case 'step_done':
        return sql`
          SELECT 'step_done:' || s.id, 'step_done', s.done_at, s.done_by, NULL::text, s.title,
                 NULL::int, NULL::text, ${noPlan}, ${none}
            FROM home_project_steps s WHERE s.project_id = ${projectId} AND s.done_at IS NOT NULL`;
      case 'comment_added':
        // As the comment list: a comment removed, hidden, across a block or reported by me says nothing.
        return sql`
          SELECT 'comment_added:' || c.id, 'comment_added', c.created_at, c.author_user_id,
                 NULL::text, p.title, NULL::int, NULL::text, p.id, ${none}
            FROM plan_comments c
            JOIN plan_threads t ON t.id = c.thread_id
            JOIN ${plans} AND p.id = t.plan_id
           WHERE c.deleted_at IS NULL AND c.hidden_at IS NULL
             AND NOT EXISTS (
               SELECT 1 FROM blocks k
                WHERE (k.blocker_user_id = ${me} AND k.blocked_user_id = c.author_user_id)
                   OR (k.blocker_user_id = c.author_user_id AND k.blocked_user_id = ${me}))
             AND ${notReported(me, 'plan_comment', sql`c.id`)}`;
      case 'approval':
        // A superseded row is bookkeeping for the decision that replaced it.
        return sql`
          SELECT 'approval:' || x.id, 'approval', x.decided_at, x.approver_user_id,
                 x.approver_name_snapshot, p.title, ${SEEN_VERSION}, i.revision, p.id, NULL::text,
                 x.subject_kind, x.decision
            FROM approvals x
            LEFT JOIN drawing_issues i ON x.subject_kind = 'drawing_issue' AND i.id = x.subject_id
            LEFT JOIN home_plans p ON p.project_id = x.home_project_id AND p.deleted_at IS NULL
                 AND p.id = CASE WHEN x.subject_kind = 'plan_version' THEN x.subject_id ELSE i.plan_id END
           WHERE x.home_project_id = ${projectId} AND x.decision <> 'superseded'`;
      case 'person_joined':
        return sql`
          SELECT 'person_joined:' || m.id, 'person_joined', coalesce(m.responded_at, m.created_at),
                 m.user_id, NULL::text, NULL::text, NULL::int, NULL::text, ${noPlan}, m.role,
                 NULL::text, NULL::text
            FROM project_members m
           WHERE m.project_id = ${projectId} AND m.status = 'active' AND m.user_id IS NOT NULL`;
    }
  }
}
