import { Inject, Injectable } from '@nestjs/common';
import {
  SITE_VISIT_STEP_PREFIX,
  START_CHECKLIST_KEYS,
  START_CHECKLIST_LABEL,
  START_CHECKLIST_RETURNS_DAYS,
  type ConfirmDatesBody,
  type StartChecklist,
  type StartChecklistKey,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import { AuditService } from '../../common/audit/audit.service';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { money } from '../quotation-studio/library.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { stagesAgainst } from './project-milestones.store';
import { ProjectRecordService } from './project-record.service';

interface StartRow {
  home_project_id: string | null;
  quote_number: string | null;
  version: number;
  total_paise: string;
  option_title: string | null;
  option_total: string | null;
  professional_name: string;
  started: boolean;
  visit_note: boolean;
  family: boolean;
  reminders: boolean;
  dismissed_at: string | Date | null;
  dates_confirmed: boolean;
}

/** Whether the checklist is drawn: until it is put away, and again after 7 days if not finished. */
export function checklistShows(dismissedAt: Date | null, allDone: boolean, now: Date): boolean {
  if (dismissedAt === null) return true;
  return (
    !allDone && now.getTime() - dismissedAt.getTime() >= START_CHECKLIST_RETURNS_DAYS * 86_400_000
  );
}

/**
 * INT-06 FR-3: `GET /projects/:id/start-checklist` and `POST .../dismiss`, behind
 * `features.mvx_job_start`. The homeowner's own: the professional gets 404, so who else is on the
 * project is never told to them. Every tick is a record:
 * - the milestone dates are confirmed when the homeowner says so (a date moved or a stage
 *   added after that asks again), or once a stage has started;
 * - the visit note is a project step that starts with "Site visit: ", or a site visit agreed in
 *   this job's conversation;
 * - family is any person on the project, or invited to it, who is not a professional;
 * - reminders are on when a phone of theirs allows notifications.
 */
@Injectable()
export class JobStartService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly projects: ProjectRecordService,
    private readonly flags: FeatureFlagsService,
    private readonly audit: AuditService,
  ) {}

  private async assertOn(): Promise<void> {
    await this.projects.assertOn();
    await this.flags.assertOn('mvx_job_start');
  }

  async read(actor: UserActor, id: string): Promise<StartChecklist> {
    await this.assertOn();
    const { row } = await this.projects.project(this.db.db, actor, id, { seat: 'homeowner' });
    if (row.accepted_estimate_version === null)
      throw new ApiError('PROJECT_STATE', { reason: 'not_accepted' });
    const [r] = (await this.db.db.execute(sql`
      SELECT p.home_project_id, e.quote_number, e.version, e.total_paise,
             o.title AS option_title, o.total_paise AS option_total,
             coalesce(p.professional_name, pr.display_name, '') AS professional_name,
             p.start_checklist_dismissed_at AS dismissed_at,
             (p.start_dates_confirmed_at IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM project_milestone_date_changes d
                                JOIN project_milestones m ON m.id = d.milestone_id
                               WHERE m.project_id = p.id
                                 AND d.created_at > p.start_dates_confirmed_at)
              AND NOT EXISTS (SELECT 1 FROM project_milestones m
                               WHERE m.project_id = p.id
                                 AND m.created_at > p.start_dates_confirmed_at)) AS dates_confirmed,
             EXISTS (SELECT 1 FROM project_milestones m
                      WHERE m.project_id = p.id AND m.started_at IS NOT NULL
                        AND m.status <> 'withdrawn') AS started,
             (EXISTS (SELECT 1 FROM home_project_steps s
                       WHERE s.project_id = p.home_project_id
                         AND starts_with(s.title, ${SITE_VISIT_STEP_PREFIX}))
              OR EXISTS (SELECT 1 FROM consultation_requests c
                          WHERE c.conversation_id = p.conversation_id AND c.mode = 'site_visit'
                            AND c.status = 'accepted')) AS visit_note,
             EXISTS (SELECT 1 FROM project_members m
                      WHERE m.project_id = p.home_project_id AND m.role <> 'professional'
                        AND m.status IN ('active', 'invited')) AS family,
             EXISTS (SELECT 1 FROM devices d
                      WHERE d.user_id = ${actor.userId} AND d.push_token IS NOT NULL
                        AND d.os_permission IN ('granted', 'provisional')) AS reminders
        FROM projects p
        JOIN professionals pr ON pr.id = p.professional_id
        JOIN project_estimates e
          ON e.project_id = p.id AND e.version = p.accepted_estimate_version
        LEFT JOIN LATERAL (SELECT option_key FROM project_estimate_fee_choices c
                            WHERE c.project_id = p.id AND c.version = e.version
                              AND c.kind = 'accepted' ORDER BY c.at DESC LIMIT 1) ch ON true
        LEFT JOIN project_estimate_fee_options o
          ON o.project_id = p.id AND o.version = e.version AND o.option_key = ch.option_key
       WHERE p.id = ${row.id}`)) as unknown as StartRow[];
    if (!r) throw new ApiError('NOT_FOUND');
    const agreed = Number(r.total_paise) + Number(r.option_total ?? 0);
    const { unstaged_paise } = await stagesAgainst(this.db.db, row.id, r.version, agreed);
    const done: Record<StartChecklistKey, boolean> = {
      confirm_start_date: r.dates_confirmed || r.started,
      site_visit_note: r.visit_note,
      invite_family: r.family,
      set_reminders: r.reminders,
    };
    return {
      job_id: row.id,
      home_project_id: r.home_project_id,
      quote_number: r.quote_number,
      version: r.version,
      total: money(agreed),
      option: r.option_title ? { title: r.option_title, total: money(r.option_total ?? 0) } : null,
      ...(unstaged_paise > 0 ? { unstaged: money(unstaged_paise) } : {}),
      people: [
        { name: 'You', role: 'you' },
        { name: r.professional_name || 'Your professional', role: 'professional' },
      ],
      items: START_CHECKLIST_KEYS.map((key) => ({
        key,
        label: START_CHECKLIST_LABEL[key],
        done: done[key],
      })),
      show: checklistShows(
        r.dismissed_at === null ? null : new Date(r.dismissed_at),
        START_CHECKLIST_KEYS.every((k) => done[k]),
        new Date(),
      ),
    };
  }

  async dismiss(actor: UserActor, id: string): Promise<StartChecklist> {
    await this.assertOn();
    const { row } = await this.projects.project(this.db.db, actor, id, { seat: 'homeowner' });
    await this.db.db.execute(sql`
      UPDATE projects SET start_checklist_dismissed_at = now()
       WHERE id = ${row.id} AND accepted_estimate_version IS NOT NULL`);
    return this.read(actor, id);
  }

  /**
   * A job no project holds goes on one of the homeowner's own, by their choice (the same rules as
   * the console's link). Saying it again changes nothing; a job on another project stays there.
   */
  async linkProject(actor: UserActor, id: string, homeProjectId: string): Promise<StartChecklist> {
    await this.assertOn();
    await this.db.db.transaction(async (tx) => {
      const { row } = await this.projects.project(tx, actor, id, {
        seat: 'homeowner',
        lock: true,
      });
      this.assertStarted(row);
      const [job] = (await tx.execute(
        sql`SELECT home_project_id FROM projects WHERE id = ${row.id}`,
      )) as unknown as { home_project_id: string | null }[];
      if (job!.home_project_id === homeProjectId) return;
      if (job!.home_project_id !== null)
        throw new ApiError('PROJECT_STATE', { reason: 'already_linked' });
      const [home] = (await tx.execute(sql`
        SELECT 1 FROM home_projects
         WHERE id = ${homeProjectId} AND owner_user_id = ${actor.userId} AND deleted_at IS NULL
           FOR SHARE`)) as unknown as unknown[];
      if (!home) throw new ApiError('PROJECT_NOT_FOUND');
      await tx.execute(
        sql`UPDATE projects SET home_project_id = ${homeProjectId} WHERE id = ${row.id}`,
      );
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: actor.userId },
        action: 'project.home_project_link',
        entityType: 'project',
        entityId: row.id,
        after: { home_project_id: homeProjectId, linked_by: 'homeowner' },
      });
    });
    return this.read(actor, id);
  }

  async confirmDates(
    actor: UserActor,
    id: string,
    body: ConfirmDatesBody,
  ): Promise<StartChecklist> {
    await this.assertOn();
    await this.db.db.transaction(async (tx) => {
      const { row } = await this.projects.project(tx, actor, id, {
        seat: 'homeowner',
        lock: true,
      });
      this.assertStarted(row);
      const now = (await tx.execute(sql`
        SELECT id, due_date::text AS due_date FROM project_milestones
         WHERE project_id = ${row.id} AND status <> 'withdrawn'`)) as unknown as {
        id: string;
        due_date: string;
      }[];
      if (now.length === 0) throw new ApiError('PROJECT_STATE', { reason: 'no_milestones' });
      const seen = new Map(body.milestones.map((m) => [m.id, m.due_date]));
      if (seen.size !== now.length || now.some((m) => seen.get(m.id) !== m.due_date))
        throw new ApiError('PROJECT_STATE', { reason: 'dates_changed' });
      await tx.execute(sql`
        UPDATE projects SET start_dates_confirmed_at = now()
         WHERE id = ${row.id}`);
    });
    return this.read(actor, id);
  }

  /** Only a job that was accepted and is still running takes these writes. */
  private assertStarted(row: { status: string; accepted_estimate_version: number | null }): void {
    if (row.accepted_estimate_version === null)
      throw new ApiError('PROJECT_STATE', { reason: 'not_accepted' });
    if (row.status !== 'active' && row.status !== 'handover')
      throw new ApiError('PROJECT_STATE', { reason: row.status });
  }
}
