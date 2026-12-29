import { Inject, Injectable } from '@nestjs/common';
import {
  CLIENT_FEATURE,
  HOME_PROJECT_STEPS_MAX,
  type CreateHomeProjectStep,
  type HomeProjectPeople,
  type HomeProjectPerson,
  type HomeProjectStep,
  type HomeProjectSteps,
  type PlanMemberRole,
  type PlanMemberStatus,
  type UpdateHomeProjectStep,
} from '@tatva/contracts';
import { cityName, screenText } from '@tatva/core';
import { type DbHandle, professionalPublicSql } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { clientHasFeature } from '../../common/request-context';
import { DB } from '../../infra/infra.module';
import { projectAccess, type ProjectNeed } from '../projects/project-access';
import { HomeProjectsService } from './home-projects.service';

const iso = (v: string | Date) => new Date(v).toISOString().replace(/\.\d{3}Z$/, '.000Z');
const firstName = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || null;
type Runner = Pick<Tx, 'execute'>;
type PersonRole = PlanMemberRole | 'professional';
const RANK: Record<PersonRole, number> = { professional: 4, editor: 3, commenter: 2, viewer: 1 };

interface StepRow {
  id: string;
  title: string;
  who: string | null;
  due_on: string | Date | null;
  done_at: string | Date | null;
  done_by_name: string | null;
  created_at: string | Date;
}

const dateOnly = (v: string | Date | null) =>
  v === null ? null : typeof v === 'string' ? v.slice(0, 10) : v.toISOString().slice(0, 10);

/**
 * EC-018 (TATVA-DOCS/36 Prompt 018; spec EC-J-01, EC-J-06, 12.11 rule 1; D-EC-1807, D-EC-1808): the
 * people on a homeowner's project and its checklist; behind `features.plan_studio` like the projects
 * themselves. W0.03: any member reads People and the checklist; the owner and the project's
 * professional add and tick steps; only the owner removes one. A stranger gets 404.
 *
 * People: the owner, then everyone invited to one of the project's plans with their role in plain
 * words (BF-140 plan members), each once with the plans they are on. A pending invitation shows only
 * the last four digits of the number, as the plan share sheet already does; never a full number.
 *
 * Checklist: steps with who does them in the owner's own words and a date only when the owner typed
 * one (Tatva never invents a date). "Who" refuses anything that looks like a phone number. Ticking a
 * step records who and when. An archived project's checklist is read-only (PROJECT_ARCHIVED).
 */
@Injectable()
export class HomeProjectTeamService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly projects: HomeProjectsService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.handle.db;
  }

  /**
   * G-10: through `projectAccess` (owner, NOT_FOUND as before). The steps read takes `view`, so a
   * project member sees the checklist; every write stays the owner's.
   */
  private async own(
    runner: Runner,
    me: string,
    id: string,
    lock = false,
    need: ProjectNeed = 'owner',
  ): Promise<{ archived: boolean }> {
    const head = await projectAccess(runner, me, id, need, { lock, missing: 'NOT_FOUND' });
    return { archived: head.archived };
  }

  /**
   * W0.03: one People list for every member. The project's members (`project_members`, the list the
   * Members screen reads) come first; during the migration the people invited to one of the
   * project's plans (`plan_members`) are merged in, each person once with the widest role and the
   * plans they are on. Any member may read it; a pending number shows its last four digits to the
   * owner only.
   */
  async people(actor: UserActor, projectId: string): Promise<HomeProjectPeople> {
    await this.projects.assertOn();
    const me = actor.userId;
    const head = await projectAccess(this.db, me, projectId, 'view', { missing: 'NOT_FOUND' });
    const isOwner = head.owner_user_id === me;
    const [owner] = (await this.db.execute(sql`
      SELECT name FROM users WHERE id = ${head.owner_user_id}`)) as unknown as {
      name: string | null;
    }[];
    type Row = {
      id: string;
      user_id: string | null;
      role: PersonRole;
      status: PlanMemberStatus;
      /** One key for one invited number, with an account or not. */
      invited: string | null;
      phone_last4: string | null;
      name: string | null;
      plan_id: string | null;
      title: string | null;
    };
    const members = (await this.db.execute(sql`
      SELECT m.id, m.user_id, m.role, m.status, m.invited_phone_hash AS invited,
             coalesce(m.invited_phone_last4, right(u.phone, 4)) AS phone_last4, u.name,
             NULL::uuid AS plan_id, NULL::text AS title
        FROM project_members m
        LEFT JOIN users u ON u.id = m.user_id AND u.status <> 'deleted'
       WHERE m.project_id = ${projectId} AND m.status IN ('invited', 'active')
       ORDER BY m.created_at, m.id`)) as unknown as Row[];
    const planRows = (await this.db.execute(sql`
      SELECT m.id, m.user_id, m.role, m.status, m.invited_phone_hash AS invited,
             coalesce(m.invited_phone_last4, right(u.phone, 4)) AS phone_last4, u.name, p.id AS plan_id,
             p.title
        FROM plan_members m
        JOIN home_plans p ON p.id = m.plan_id AND p.deleted_at IS NULL
        LEFT JOIN users u ON u.id = m.user_id AND u.status <> 'deleted'
       WHERE p.project_id = ${projectId} AND p.owner_user_id = ${head.owner_user_id}
         AND m.status IN ('invited', 'active')
       ORDER BY m.created_at, p.title`)) as unknown as Row[];
    // One entry per person (an account, or a pending number per invitation), with their plans.
    const byKey = new Map<string, HomeProjectPerson>();
    for (const r of [...members, ...planRows]) {
      if (r.user_id === head.owner_user_id) continue;
      const key = r.user_id ?? `invite:${r.invited ?? r.id}`;
      const plan = r.plan_id ? { plan_id: r.plan_id, title: r.title ?? '' } : null;
      const seen = byKey.get(key);
      if (seen) {
        if (plan) seen.plans.push(plan);
        // The widest role and the furthest status, so the list never hides what they can do.
        if (seen.role !== 'owner' && RANK[r.role] > RANK[seen.role]) seen.role = r.role;
        if (r.status === 'active' && seen.status !== 'active') {
          seen.status = 'active';
          seen.first_name = firstName(r.name);
          seen.phone_last4 = null;
        }
        continue;
      }
      byKey.set(key, {
        role: r.role,
        status: r.status,
        // Until they answer, an invitation reads the same for every number: the digits as typed.
        first_name: r.status === 'active' ? firstName(r.name) : null,
        phone_last4: r.status === 'active' || !isOwner ? null : r.phone_last4,
        is_me: r.user_id === me,
        plans: plan ? [plan] : [],
      });
    }
    await this.addTrades(byKey);
    return {
      project_id: projectId,
      people: [
        {
          role: 'owner',
          status: 'owner',
          first_name: firstName(owner?.name),
          phone_last4: null,
          is_me: isOwner,
          plans: [],
          ...(clientHasFeature(CLIENT_FEATURE.personTrade) ? { trade: null, city: null } : {}),
        },
        ...byKey.values(),
      ],
    };
  }

  /**
   * 004, 014: what each person does and the city they work in, only from a profile anyone can
   * already open (`professionalPublicSql`), and only for people who have joined and work on the
   * project: somebody invited just to look may be listed too, and that is not this page's to say.
   * The city is named
   * when every area they list is in one city; with areas in several there is no one answer.
   */
  private async addTrades(byKey: Map<string, HomeProjectPerson>): Promise<void> {
    // Installed builds read a person strictly, so the keys go only to a client that asked.
    if (!clientHasFeature(CLIENT_FEATURE.personTrade)) return;
    const joined = [...byKey].filter(
      ([k, p]) => p.status === 'active' && p.role !== 'viewer' && !k.startsWith('invite:'),
    );
    const rows = joined.length
      ? ((await this.db.execute(sql`
          SELECT pr.user_id,
                 (SELECT c.name FROM categories c
                   WHERE c.status = 'active'
                     AND (c.requires_registration IS NULL OR pr.coa_checked_at IS NOT NULL)
                     AND (c.id = pr.primary_category_id
                       OR c.id IN (SELECT category_id FROM professional_categories
                                    WHERE professional_id = pr.id))
                   ORDER BY (c.id = pr.primary_category_id) DESC, c.sort_order LIMIT 1) AS trade,
                 (SELECT CASE WHEN count(DISTINCT l.city_slug) = 1 THEN min(l.city_slug) END
                    FROM professional_localities pl JOIN localities l ON l.id = pl.locality_id
                   WHERE pl.professional_id = pr.id AND l.active) AS city_slug
            FROM professionals pr
            JOIN users u ON u.id = pr.user_id
           WHERE pr.user_id IN (${sql.join(
             joined.map(([k]) => sql`${k}::uuid`),
             sql`, `,
           )})
             AND ${sql.raw(professionalPublicSql('pr', 'u'))}`)) as unknown as {
          user_id: string;
          trade: string | null;
          city_slug: string | null;
        }[])
      : [];
    const found = new Map(rows.map((r) => [r.user_id, r]));
    for (const [key, person] of byKey) {
      const r = found.get(key);
      person.trade = r?.trade ?? null;
      person.city = r?.city_slug ? cityName(r.city_slug) : null;
    }
  }

  // ---- checklist --------------------------------------------------------------------------------

  async steps(actor: UserActor, projectId: string): Promise<HomeProjectSteps> {
    await this.projects.assertOn();
    await this.own(this.db, actor.userId, projectId, false, 'view');
    return this.list(this.db, projectId);
  }

  private async list(runner: Runner, projectId: string): Promise<HomeProjectSteps> {
    const rows = (await runner.execute(sql`
      SELECT s.id, s.title, s.who, s.due_on::text AS due_on, s.done_at, s.created_at,
             u.name AS done_by_name
        FROM home_project_steps s
        LEFT JOIN users u ON u.id = s.done_by AND u.status <> 'deleted'
       WHERE s.project_id = ${projectId}
       ORDER BY s.position, s.created_at, s.id`)) as unknown as StepRow[];
    return {
      project_id: projectId,
      items: rows.map((r) => this.toStep(r)),
      max: HOME_PROJECT_STEPS_MAX,
    };
  }

  private toStep(r: StepRow): HomeProjectStep {
    return {
      id: r.id,
      title: r.title,
      who: r.who,
      due_on: dateOnly(r.due_on),
      done: r.done_at !== null,
      done_at: r.done_at ? iso(r.done_at) : null,
      done_by_first_name: r.done_at ? firstName(r.done_by_name) : null,
      created_at: iso(r.created_at),
    };
  }

  private screen(...texts: (string | null | undefined)[]) {
    for (const t of texts) if (t && screenText(t) !== null) throw new ApiError('BLOCKED_TEXT');
  }

  async addStep(
    actor: UserActor,
    projectId: string,
    body: CreateHomeProjectStep,
  ): Promise<HomeProjectSteps> {
    await this.projects.assertOn();
    const me = actor.userId;
    this.screen(body.title, body.who);
    return this.db.transaction(async (tx) => {
      // W0.03: the owner or the project's professional adds steps.
      const p = await this.own(tx, me, projectId, true, 'job');
      if (p.archived) throw new ApiError('PROJECT_ARCHIVED');
      const [count] = (await tx.execute(sql`
        SELECT count(*)::int AS n, COALESCE(max(position), -1)::int AS last
          FROM home_project_steps WHERE project_id = ${projectId}`)) as unknown as {
        n: number;
        last: number;
      }[];
      if (count!.n >= HOME_PROJECT_STEPS_MAX)
        throw new ApiError('DESIGN_LIMIT_REACHED', { limit: HOME_PROJECT_STEPS_MAX });
      const [row] = (await tx.execute(sql`
        INSERT INTO home_project_steps (project_id, position, title, who, due_on, created_by)
        VALUES (${projectId}, ${count!.last + 1}, ${body.title}, ${body.who ?? null},
                ${body.due_on ?? null}::date, ${me})
        RETURNING id`)) as unknown as { id: string }[];
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: me },
        action: 'home_project_step.create',
        entityType: 'home_project',
        entityId: projectId,
        after: { step_id: row!.id, has_date: Boolean(body.due_on) },
      });
      return this.list(tx, projectId);
    });
  }

  async updateStep(
    actor: UserActor,
    projectId: string,
    stepId: string,
    body: UpdateHomeProjectStep,
  ): Promise<HomeProjectSteps> {
    await this.projects.assertOn();
    const me = actor.userId;
    this.screen(body.title, body.who);
    return this.db.transaction(async (tx) => {
      // W0.03: the owner or the project's professional edits and ticks steps.
      const p = await this.own(tx, me, projectId, true, 'job');
      if (p.archived) throw new ApiError('PROJECT_ARCHIVED');
      const rows = (await tx.execute(sql`
        SELECT id, done_at FROM home_project_steps
         WHERE id = ${stepId} AND project_id = ${projectId}`)) as unknown as {
        id: string;
        done_at: string | Date | null;
      }[];
      const step = rows[0];
      if (!step) throw new ApiError('NOT_FOUND');
      const sets = [sql`updated_at = now()`];
      if (body.title !== undefined) sets.push(sql`title = ${body.title}`);
      if (body.who !== undefined) sets.push(sql`who = ${body.who}`);
      if (body.due_on !== undefined) sets.push(sql`due_on = ${body.due_on}::date`);
      if (body.done === true && step.done_at === null)
        sets.push(sql`done_at = now()`, sql`done_by = ${me}`);
      if (body.done === false) sets.push(sql`done_at = NULL`, sql`done_by = NULL`);
      await tx.execute(sql`
        UPDATE home_project_steps SET ${sql.join(sets, sql`, `)} WHERE id = ${stepId}`);
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: me },
        action: 'home_project_step.update',
        entityType: 'home_project',
        entityId: projectId,
        after: { step_id: stepId, fields: Object.keys(body).sort() },
      });
      return this.list(tx, projectId);
    });
  }

  async removeStep(actor: UserActor, projectId: string, stepId: string): Promise<void> {
    await this.projects.assertOn();
    const me = actor.userId;
    await this.db.transaction(async (tx) => {
      const p = await this.own(tx, me, projectId, true);
      if (p.archived) throw new ApiError('PROJECT_ARCHIVED');
      const rows = (await tx.execute(sql`
        DELETE FROM home_project_steps WHERE id = ${stepId} AND project_id = ${projectId}
        RETURNING id`)) as unknown as { id: string }[];
      if (!rows[0]) throw new ApiError('NOT_FOUND');
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: me },
        action: 'home_project_step.delete',
        entityType: 'home_project',
        entityId: projectId,
        after: { step_id: stepId },
      });
    });
  }
}
