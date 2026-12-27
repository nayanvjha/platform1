import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  CLIENT_FEATURE,
  ME_HOME_LIMITS,
  NEVER_SERVED_PURPOSES,
  PLAN_PICTURE_KIND,
  type HomeProjectRef,
  type MeHome,
  type MeHomeContinueItem,
  type MeHomeJob,
  type MeHomeProject,
  type MeHomeSaved,
  type MeHomeWaitingItem,
  type ProjectAssetKind,
} from '@tatva/contracts';
import { clientHasFeature } from '../../common/request-context';
import { type DbHandle, blockedBetweenSql } from '@tatva/db';
import type { Storage } from '@tatva/storage';
import { type SQL, sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { DB, STORAGE } from '../../infra/infra.module';
import { BoardsService } from '../boards/boards.service';
import { type PublicFile, publicImage } from '../discovery/images';
import { WAITING_COUNT_COLUMNS, jobSideOf } from '../project-record/project-record.views';
import { ProjectAssetsService } from '../projects/project-assets.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import {
  type Face,
  type WaitingJobRow,
  firstName,
  jobWaitingItems,
  orderFor,
  waitingBlock,
  waitingByProject,
} from './me-home.logic';

const iso = (v: string | Date) => new Date(v).toISOString().replace(/\.\d{3}Z$/, '.000Z');
const isoDay = (v: string | Date) =>
  typeof v === 'string' ? v.slice(0, 10) : v.toISOString().slice(0, 10);

/** What `FilesService.servable` asks of a file before its owner sees it, for `f`. */
const SERVABLE = sql`f.deleted_at IS NULL AND f.scan_status = 'clean' AND f.exif_stripped
  AND f.moderation_status NOT IN ('flagged', 'removed') AND f.variants ? 'thumb'
  AND f.purpose::text NOT IN (${sql.join(
    [...NEVER_SERVED_PURPOSES, 'data_export'].map((x) => sql`${x}`),
    sql`, `,
  )})`;

/**
 * The picture on a room design's Continue card, for its owner only: the version they kept or last
 * worked on, else the newest picture made for it, else the photo it started from. Their own file
 * each time (an AI picture still being checked is shown to its owner, D-ARD-20), never one that
 * moderation removed.
 */
const DESIGN_PICTURE = sql`
  SELECT jsonb_build_object('id', f.id, 'variants', f.variants, 'variants_meta', f.variants_meta) AS picture
    FROM files f
    JOIN (SELECT v.file_id, 0 AS pick, v.created_at FROM redesign_versions v
           WHERE v.id = d.current_redesign_version_id AND v.deleted_at IS NULL
          UNION ALL
          SELECT v.file_id, 1, v.created_at FROM redesign_versions v
           WHERE v.project_id = d.id AND v.deleted_at IS NULL
          UNION ALL
          SELECT d.source_file_id, 2, d.created_at) c ON c.file_id = f.id
   WHERE f.owner_user_id = d.owner_user_id AND ${SERVABLE}
   ORDER BY c.pick, c.created_at DESC
   LIMIT 1`;

/** The same for a plan: the newest Tatva AI picture its owner made from a view of it. */
const PLAN_PICTURE = sql`
  SELECT jsonb_build_object('id', f.id, 'variants', f.variants, 'variants_meta', f.variants_meta) AS picture
    FROM ai_runs r
    JOIN ai_run_outputs o ON o.run_id = r.id AND o.variant_index = 0
    JOIN files f ON f.id = o.file_id AND f.owner_user_id = r.user_id AND ${SERVABLE}
   WHERE r.user_id = p.owner_user_id AND r.capability = 'plan_render' AND r.deleted_at IS NULL
     AND r.params->>'kind' = ${PLAN_PICTURE_KIND} AND r.params->>'plan_id' = p.id::text
   ORDER BY r.created_at DESC
   LIMIT 1`;

/**
 * 088: the newest progress photo on a job, from either side, as both already see it on the job's
 * own pages. Photos of a fault (`issue_id`) are left out: a fault is not the face of a job.
 */
const JOB_PICTURE = sql`
  SELECT jsonb_build_object('id', f.id, 'variants', f.variants, 'variants_meta', f.variants_meta) AS picture
    FROM project_evidence x
    JOIN files f ON f.id = x.file_id AND ${SERVABLE}
   WHERE x.project_id = p.id AND x.issue_id IS NULL
   ORDER BY x.created_at DESC, x.id DESC
   LIMIT 1`;

type Read<T> = { status: 'ok'; value: T } | { status: 'failed' };
type Off = { status: 'off' };

/**
 * `GET /me/home` (R-05-home: screens 015, 016, 017; UXP-06 as design input). One read for the
 * signed-in Home. Each block is read on its own, so a source that throws answers `failed` and the
 * rest still answer; a block whose switch is off answers `off` and is never read.
 *
 * Privacy, the same rules as the records it reads:
 * - a home project's name is sent only to its owner or an active member (`viewableRefs`);
 * - a job's home project name is never sent to the professional side (DEV-04, FC-17 open);
 * - an invitation names the inviter by first name and not the project, until it is accepted;
 * - an estimate amount goes to the homeowner side only.
 */
@Injectable()
export class MeHomeService {
  private readonly logger = new Logger(MeHomeService.name);

  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly features: FeatureFlagsService,
    private readonly settings: SettingsService,
    private readonly assets: ProjectAssetsService,
    private readonly boards: BoardsService,
    @Inject(STORAGE) private readonly storage: Storage,
  ) {}

  private get db() {
    return this.handle.db;
  }

  async home(actor: UserActor): Promise<MeHome> {
    const me = actor.userId;
    const face: Face = actor.activeRole === 'professional' ? 'professional' : 'homeowner';
    const [spineOn, recordOn, planOn, boardsOn, designOn, canvasOn, rawOrder] = await Promise.all([
      this.features.isOn('project_spine'),
      this.switchOn(SETTING.projectRecordFeatures),
      this.switchOn(SETTING.planFeatures),
      this.switchOn(SETTING.boardsFeatures),
      this.switchOn(SETTING.designFeatures),
      this.switchOn(SETTING.canvasPhoneFeatures),
      this.settings
        .getOptional(SETTING.homeBlocks.key, SETTING.homeBlocks.schema)
        .catch(() => null),
    ]);

    // Waiting is read first: the projects block's pills are counted from the same items.
    const waiting = await this.read('waiting', () =>
      this.waitingItems(me, { spineOn, recordOn, planOn }),
    );
    const off: Off = { status: 'off' };
    const [cont, projects, jobs, saved] = await Promise.all([
      this.read('continue', () => this.continueItems(me, { planOn, boardsOn, designOn, canvasOn })),
      spineOn
        ? this.read('projects', () =>
            this.projectRows(actor, waiting.status === 'ok' ? waiting.value : []),
          )
        : off,
      face === 'professional' && recordOn ? this.read('jobs', () => this.jobRows(me)) : off,
      spineOn ? this.read('saved', () => this.savedRows(me)) : off,
    ]);

    return {
      face,
      order: orderFor(face, rawOrder ?? null),
      continue:
        cont.status === 'ok'
          ? { status: 'ok', items: cont.value.slice(0, ME_HOME_LIMITS.continue) }
          : cont,
      projects:
        projects.status === 'ok'
          ? {
              status: 'ok',
              items: projects.value.slice(0, ME_HOME_LIMITS.projects),
              total: projects.value.length,
            }
          : projects,
      waiting:
        waiting.status === 'ok' ? waitingBlock(waiting.value, ME_HOME_LIMITS.waiting) : waiting,
      jobs: jobs.status === 'ok' ? { status: 'ok', ...jobs.value } : jobs,
      saved: saved.status === 'ok' ? { status: 'ok', items: saved.value } : saved,
    };
  }

  private async switchOn(s: { key: string; schema: typeof SETTING.planFeatures.schema }) {
    return (await this.settings.get(s.key, s.schema)).enabled;
  }

  /** One source; a failure is logged by source name only (no ids, no personal data). */
  private async read<T>(source: string, load: () => Promise<T>): Promise<Read<T>> {
    try {
      return { status: 'ok', value: await load() };
    } catch (err) {
      this.logger.warn(
        { source, error: err instanceof Error ? err.name : 'unknown' },
        'me home source failed',
      );
      return { status: 'failed' };
    }
  }

  private async rows<T>(q: SQL): Promise<T[]> {
    return (await this.db.execute(q)) as unknown as T[];
  }

  /**
   * The names of the given home projects that the caller may see: owner or active member, not
   * deleted. Anything else is left out, so it reads as no project rather than leaking a name.
   */
  private async viewableRefs(
    me: string,
    ids: (string | null)[],
  ): Promise<Map<string, HomeProjectRef>> {
    const wanted = [...new Set(ids.filter((i): i is string => !!i))];
    if (wanted.length === 0) return new Map();
    const rows = await this.rows<{ id: string; name: string }>(sql`
      SELECT hp.id, hp.name FROM home_projects hp
       WHERE hp.id IN (${sql.join(
         wanted.map((i) => sql`${i}`),
         sql`, `,
       )})
         AND hp.deleted_at IS NULL
         AND (hp.owner_user_id = ${me}
              OR EXISTS (SELECT 1 FROM project_members m
                          WHERE m.project_id = hp.id AND m.user_id = ${me} AND m.status = 'active'))`);
    return new Map(rows.map((r) => [r.id, { id: r.id, name: r.name }]));
  }

  // -------------------------------------------------------------------------------------------
  // Continue (015 V4, 016 V3): the caller's own work, newest edit first, across kinds.

  private async continueItems(
    me: string,
    on: { planOn: boolean; boardsOn: boolean; designOn: boolean; canvasOn: boolean },
  ): Promise<MeHomeContinueItem[]> {
    const n = ME_HOME_LIMITS.continue;
    type Row = {
      id: string;
      title: string;
      updated_at: string | Date;
      home_project_id: string | null;
    };
    const [plans, canvases, designs, boards] = await Promise.all([
      on.planOn
        ? this.rows<Row & { picture: PublicFile | null }>(sql`
            SELECT p.id, p.title, p.updated_at, p.project_id AS home_project_id, pic.picture
              FROM home_plans p
              LEFT JOIN LATERAL (${PLAN_PICTURE}) pic ON true
             WHERE p.owner_user_id = ${me} AND p.deleted_at IS NULL
             ORDER BY p.updated_at DESC, p.id DESC LIMIT ${n}`)
        : [],
      on.canvasOn
        ? this.rows<Row>(sql`
            SELECT id, title, updated_at, project_id AS home_project_id FROM canvas_documents
             WHERE owner_user_id = ${me} AND deleted_at IS NULL
             ORDER BY updated_at DESC, id DESC LIMIT ${n}`)
        : [],
      on.designOn
        ? this.rows<Row & { picture: PublicFile | null }>(sql`
            SELECT d.id, d.title, d.updated_at, d.home_project_id, pic.picture
              FROM design_projects d
              LEFT JOIN LATERAL (${DESIGN_PICTURE}) pic ON true
             WHERE d.owner_user_id = ${me} AND d.deleted_at IS NULL
             ORDER BY d.updated_at DESC, d.id DESC LIMIT ${n}`)
        : [],
      on.boardsOn ? this.boards.recentWithItems(me, n) : [],
    ]);
    // A board belongs to a home project through the spine's asset row (boards have no column).
    const boardProjects = boards.length
      ? await this.rows<{ board_id: string; project_id: string }>(sql`
          SELECT DISTINCT ON (board_id) board_id, project_id FROM project_assets
           WHERE board_id IN (${sql.join(
             boards.map((b) => sql`${b.id}`),
             sql`, `,
           )}) AND deleted_at IS NULL
           ORDER BY board_id, created_at`)
      : [];
    const boardProject = new Map(boardProjects.map((r) => [r.board_id, r.project_id]));
    const refs = await this.viewableRefs(me, [
      ...plans.map((r) => r.home_project_id),
      ...canvases.map((r) => r.home_project_id),
      ...designs.map((r) => r.home_project_id),
      ...boardProjects.map((r) => r.project_id),
    ]);
    const ref = (id: string | null | undefined) => (id ? (refs.get(id) ?? null) : null);
    const pictures = new Map(
      await Promise.all(
        [...plans, ...designs].map(
          async (d) =>
            [
              d.id,
              d.picture ? await publicImage(this.storage, d.picture, 'thumb', d.title) : null,
            ] as const,
        ),
      ),
    );
    const items: MeHomeContinueItem[] = [
      ...plans.map((r) => ({ kind: 'plan' as const, r })),
      ...canvases.map((r) => ({ kind: 'canvas' as const, r })),
      ...designs.map((r) => ({ kind: 'room_design' as const, r })),
    ].map(({ kind, r }) => ({
      kind,
      id: r.id,
      title: r.title.slice(0, 200) || 'Untitled',
      updated_at: iso(r.updated_at),
      home_project: ref(r.home_project_id),
      image: pictures.get(r.id) ?? null,
    }));
    for (const b of boards)
      items.push({
        kind: 'board',
        id: b.id,
        title: b.name,
        updated_at: b.last_edited_at,
        home_project: ref(boardProject.get(b.id)),
        image: b.cover,
      });
    return items.sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, n);
  }

  // -------------------------------------------------------------------------------------------
  // Waiting on you (015 V7, 016 V6): one list, one total, the per-project pills.

  private async waitingItems(
    me: string,
    on: { spineOn: boolean; recordOn: boolean; planOn: boolean },
  ): Promise<MeHomeWaitingItem[]> {
    const [jobs, invites, reviews, visits, approvals] = await Promise.all([
      on.recordOn ? this.waitingJobs(me) : [],
      on.spineOn
        ? this.rows<{
            id: string;
            project_id: string;
            created_at: string | Date;
            actor: string | null;
          }>(sql`
            SELECT m.id, m.project_id, m.created_at, u.name AS actor
              FROM project_members m
              JOIN users u ON u.id = m.invited_by
              JOIN home_projects hp ON hp.id = m.project_id
             WHERE m.user_id = ${me} AND m.status = 'invited'
               AND hp.deleted_at IS NULL AND hp.archived_at IS NULL`)
        : [],
      on.planOn
        ? this.rows<PlanAsk>(sql`
            SELECT r.id, r.plan_id, r.requested_at AS created_at, u.name AS actor, p.project_id AS home_project_id
              FROM plan_reviews r
              JOIN home_plans p ON p.id = r.plan_id AND p.deleted_at IS NULL
              JOIN users u ON u.id = r.owner_user_id
             WHERE r.reviewer_user_id = ${me} AND r.status = 'requested'
               AND r.removed_by_owner_at IS NULL`)
        : [],
      on.planOn
        ? this.rows<PlanAsk>(sql`
            SELECT v.id, v.plan_id, v.requested_at AS created_at, u.name AS actor, p.project_id AS home_project_id
              FROM site_visits v
              JOIN home_plans p ON p.id = v.plan_id AND p.deleted_at IS NULL
              JOIN users u ON u.id = v.owner_user_id
             WHERE v.visitor_user_id = ${me} AND v.status = 'requested'`)
        : [],
      on.planOn
        ? this.rows<PlanAsk>(sql`
            SELECT a.id, a.plan_id, a.created_at, NULL AS actor, p.project_id AS home_project_id
              FROM execution_approvals a
              JOIN home_plans p ON p.id = a.plan_id AND p.deleted_at IS NULL
                                AND p.current_version = a.version
             WHERE a.completed_at IS NULL AND a.withdrawn_at IS NULL
               AND ((a.owner_user_id = ${me} AND a.owner_approved_at IS NULL)
                 OR (a.reviewer_user_id = ${me} AND a.reviewer_approved_at IS NULL))`)
        : [],
    ]);
    const refs = await this.viewableRefs(me, [
      ...jobs.map((j) => j.home_project_id),
      ...reviews.map((r) => r.home_project_id),
      ...visits.map((r) => r.home_project_id),
      ...approvals.map((r) => r.home_project_id),
    ]);
    const ref = (id: string | null) => (id ? (refs.get(id) ?? null) : null);
    const plan = (kind: 'plan_review' | 'site_visit' | 'plan_approval', r: PlanAsk) => ({
      kind,
      id: r.id,
      subject_id: r.plan_id,
      count: 1,
      actor_first_name: firstName(r.actor),
      job_title: null,
      home_project: ref(r.home_project_id),
      amount_paise: null,
      created_at: iso(r.created_at),
    });
    return [
      ...jobs.flatMap((j) => {
        const side = jobSideOf(j, me);
        return side
          ? jobWaitingItems(
              j,
              side,
              ref(j.home_project_id),
              clientHasFeature(CLIENT_FEATURE.handoverWaits),
            )
          : [];
      }),
      ...invites.map((r) => ({
        kind: 'invite' as const,
        id: r.id,
        subject_id: r.project_id,
        count: 1,
        actor_first_name: firstName(r.actor),
        job_title: null,
        // The project is not named until the invitation is accepted (as `GET /me/projects`).
        home_project: null,
        amount_paise: null,
        created_at: iso(r.created_at),
      })),
      ...reviews.map((r) => plan('plan_review', r)),
      ...visits.map((r) => plan('site_visit', r)),
      ...approvals.map((r) => plan('plan_approval', r)),
    ];
  }

  private async waitingJobs(me: string) {
    const rows = await this.rows<
      Omit<WaitingJobRow, 'created_at' | 'updated_at'> & {
        created_at: string | Date;
        updated_at: string | Date;
        home_project_id: string | null;
        homeowner_user_id: string;
        pro_user_id: string;
      }
    >(sql`
      SELECT p.id, p.title, p.status::text AS status, p.accepted_estimate_version,
             p.created_at, p.updated_at, p.home_project_id,
             p.homeowner_user_id, pr.user_id AS pro_user_id,
             ${sql.raw(blockedBetweenSql('p.homeowner_user_id', 'pr.user_id'))} AS blocked,
             EXISTS (SELECT 1 FROM project_estimates se
                      WHERE se.project_id = p.id AND se.status = 'sent') AS has_sent,
             (SELECT se.total_paise FROM project_estimates se
               WHERE se.project_id = p.id AND se.status = 'sent'
               ORDER BY se.updated_at DESC LIMIT 1) AS sent_total_paise,
             ${WAITING_COUNT_COLUMNS}
        FROM projects p
        JOIN professionals pr ON pr.id = p.professional_id
       WHERE (p.homeowner_user_id = ${me} OR pr.user_id = ${me})
         AND p.status IN ('proposed', 'active', 'handover')
       ORDER BY p.updated_at DESC, p.id DESC
       LIMIT 100`);
    return rows.map((r) => ({
      ...r,
      created_at: iso(r.created_at),
      updated_at: iso(r.updated_at),
    }));
  }

  // -------------------------------------------------------------------------------------------
  // Your projects (015 V5, V6; 016 V6): the spine's own list, without open invitations.

  private async projectRows(
    actor: UserActor,
    waiting: MeHomeWaitingItem[],
  ): Promise<MeHomeProject[]> {
    const { data } = await this.assets.projects(actor);
    const pills = waitingByProject(waiting);
    return data
      .filter((p) => p.invite_id === null)
      .map((p) => ({
        id: p.id,
        name: p.name,
        role: p.role,
        has_cover: p.cover_file_id !== null,
        asset_count: p.asset_count,
        last_activity_at: p.last_activity_at,
        waiting_count: pills.get(p.id) ?? 0,
      }));
  }

  // -------------------------------------------------------------------------------------------
  // Jobs in progress (016 V4, V5): the professional's open jobs, with the next step.

  private async jobRows(me: string): Promise<{ items: MeHomeJob[]; total: number }> {
    // Installed builds read a job strictly: only a client that says it can read a photo gets one.
    const withPhoto = clientHasFeature(CLIENT_FEATURE.jobPhoto);
    const rows = await this.rows<{
      id: string;
      title: string;
      status: 'proposed' | 'active' | 'handover';
      updated_at: string | Date;
      client_name: string | null;
      next_title: string | null;
      next_due: string | Date | null;
      picture?: PublicFile | null;
      total: number;
    }>(sql`
      SELECT p.id, p.title, p.status::text AS status, p.updated_at, hu.name AS client_name,
             nm.title AS next_title, nm.due_date AS next_due,
             ${withPhoto ? sql`jp.picture,` : sql``}
             count(*) OVER ()::int AS total
        FROM projects p
        JOIN professionals pr ON pr.id = p.professional_id
        JOIN users hu ON hu.id = p.homeowner_user_id
        LEFT JOIN LATERAL (
          SELECT m.title, m.due_date FROM project_milestones m
           WHERE m.project_id = p.id AND m.status NOT IN ('confirmed', 'withdrawn')
           ORDER BY m.seq LIMIT 1) nm ON p.status = 'active'
        ${withPhoto ? sql`LEFT JOIN LATERAL (${JOB_PICTURE}) jp ON true` : sql``}
       WHERE pr.user_id = ${me} AND p.status IN ('proposed', 'active', 'handover')
       ORDER BY p.updated_at DESC, p.id DESC
       LIMIT ${ME_HOME_LIMITS.jobs}`);
    const images = withPhoto
      ? await Promise.all(
          rows.map(async (r) =>
            r.picture ? publicImage(this.storage, r.picture, 'thumb', '') : null,
          ),
        )
      : [];
    return {
      total: rows[0]?.total ?? 0,
      items: rows.map((r, i) => ({
        id: r.id,
        title: r.title,
        status: r.status,
        client_first_name: firstName(r.client_name),
        next:
          r.next_title !== null
            ? { title: r.next_title, due_date: r.next_due === null ? null : isoDay(r.next_due) }
            : null,
        updated_at: iso(r.updated_at),
        ...(withPhoto ? { image: images[i] ?? null } : {}),
      })),
    };
  }

  // -------------------------------------------------------------------------------------------
  // Recently saved (016 V6): what the caller added to projects they can still see.

  private async savedRows(me: string): Promise<MeHomeSaved[]> {
    const rows = await this.rows<{
      id: string;
      kind: ProjectAssetKind;
      title: string | null;
      created_at: string | Date;
      hp_id: string;
      hp_name: string;
    }>(sql`
      SELECT a.id, a.kind, a.title, a.created_at, hp.id AS hp_id, hp.name AS hp_name
        FROM project_assets a
        JOIN home_projects hp ON hp.id = a.project_id
       WHERE a.added_by = ${me} AND a.deleted_at IS NULL
         AND hp.deleted_at IS NULL AND hp.archived_at IS NULL
         AND (hp.owner_user_id = ${me}
              OR EXISTS (SELECT 1 FROM project_members m
                          WHERE m.project_id = hp.id AND m.user_id = ${me} AND m.status = 'active'))
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT ${ME_HOME_LIMITS.saved}`);
    return rows.map((r) => ({
      asset_id: r.id,
      kind: r.kind,
      title: r.title ? r.title.slice(0, 200) : null,
      home_project: { id: r.hp_id, name: r.hp_name },
      created_at: iso(r.created_at),
    }));
  }
}

type PlanAsk = {
  id: string;
  plan_id: string;
  created_at: string | Date;
  actor: string | null;
  home_project_id: string | null;
};
