import { Inject, Injectable } from '@nestjs/common';
import type {
  HomeRoomList,
  HomeRoomPut,
  HomeRoomRead,
  HomeRoomSaved,
  IntelligenceProject,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { redactPersonal } from '@tatva/design';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import type { Runner } from '../conversations/conversation-views';
import { invalid, rowsOf } from './room-db';
import { PlansService } from '../plans/plans.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { RoomEngineService } from './room-engine.service';

interface RoomRow {
  plan_id: string;
  project_id: string;
  archived: boolean;
  plan_version: number;
  plan_now: number;
  body: object;
  same: boolean;
  current_version: number;
  revision: number;
  updated_at: string | Date;
}

const iso = (v: string | Date) => new Date(v).toISOString();
const json = (v: unknown) => sql`${JSON.stringify(v)}::jsonb`;

/**
 * The room without phone numbers and email addresses, wherever the person's words were copied to.
 * Ids have no spaces, so they are left alone unless they are an address.
 */
function redacted<T>(x: T): T {
  if (typeof x === 'string') return (/[\s@]/.test(x) ? redactPersonal(x) : x) as T;
  if (Array.isArray(x)) return x.map(redacted) as T;
  if (!x || typeof x !== 'object') return x;
  return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, redacted(v)])) as T;
}

/**
 * A member's own room. Its project and its plan are the ordinary ones: the plan is written
 * through `PlansService`, with its limits, locks and history, and nothing here is a second copy to
 * edit. Three rules hold whatever a browser sends:
 * - a room is found by its owner and its id together, so another person's room is 404;
 * - a design that is kept once never changes and never goes missing;
 * - a new design is priced and checked again by the engine service before it is kept.
 */
@Injectable()
export class HomeRoomsService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly flags: FeatureFlagsService,
    private readonly engine: RoomEngineService,
    private readonly plans: PlansService,
  ) {}

  private async row(
    run: Runner,
    me: string,
    id: string,
    body: object = {},
    lock = false,
  ): Promise<RoomRow | null> {
    const [row] = await rowsOf<RoomRow>(
      run,
      sql`SELECT r.plan_id, p.project_id, hp.archived_at IS NOT NULL AS archived, r.plan_version,
                 p.current_version AS plan_now, r.body, r.body = ${json(body)} AS same,
                 r.current_version, r.revision, r.updated_at
            FROM home_rooms r
            JOIN home_plans p ON p.id = r.plan_id AND p.owner_user_id = r.owner_user_id
             AND p.deleted_at IS NULL
            JOIN home_projects hp ON hp.id = p.project_id AND hp.deleted_at IS NULL
           WHERE r.owner_user_id = ${me} AND r.id = ${id} ${lock ? sql`FOR UPDATE OF r` : sql``}`,
    );
    return row ?? null;
  }

  async list(actor: UserActor, projectId: string): Promise<HomeRoomList> {
    await this.flags.assertOn('lab_room_save');
    const rows = await rowsOf<{
      id: string;
      plan_id: string;
      total_paise: string;
      version: number;
      updated_at: string | Date;
    }>(
      this.handle.db,
      sql`SELECT r.id, r.plan_id, r.total_paise, r.current_version AS version, r.updated_at
            FROM home_rooms r
            JOIN home_plans p ON p.id = r.plan_id AND p.owner_user_id = r.owner_user_id
             AND p.deleted_at IS NULL
           WHERE r.owner_user_id = ${actor.userId} AND p.project_id = ${projectId}
           ORDER BY r.updated_at DESC, r.id LIMIT 200`,
    );
    return {
      data: rows.map(({ updated_at, total_paise, ...r }) => ({
        ...r,
        total_paise: Number(total_paise),
        saved_at: iso(updated_at),
      })),
    };
  }

  async open(actor: UserActor, id: string): Promise<HomeRoomRead> {
    await this.flags.assertOn('lab_room_save');
    const row = await this.row(this.handle.db, actor.userId, id);
    if (!row) throw new ApiError('NOT_FOUND');
    const versions = await rowsOf<{ body: object }>(
      this.handle.db,
      sql`SELECT body FROM home_room_versions
           WHERE owner_user_id = ${actor.userId} AND room_id = ${id} ORDER BY n`,
    );
    return {
      project: {
        ...(row.body as { schema: HomeRoomRead['project']['schema'] }),
        id,
        versions: versions.map((v) => v.body),
      },
      plan_edited: row.plan_now !== row.plan_version,
      ...saved(row),
    };
  }

  async save(actor: UserActor, id: string, put: HomeRoomPut): Promise<HomeRoomSaved> {
    await this.flags.assertOn('lab_room_save');
    const me = actor.userId;
    const project = redacted(put.project);
    const { versions, ...body } = project;
    if (project.id !== id) throw invalid('project.id', 'not_this_project');
    if (new Set(versions.map((v) => v.n)).size !== versions.length)
      throw invalid('project.versions', 'repeated');
    const now = versions.find((v) => v.n === project.current);
    if (!now) throw invalid('project.current', 'unknown_version');

    const before = await this.row(this.handle.db, me, id, body);
    if (!before && put.revision !== null) throw new ApiError('NOT_FOUND');
    if (before && before.revision !== put.revision) return again(before, put.revision);
    // Asked before anything is locked: the engine can take seconds.
    const fresh = await this.fresh(this.handle.db, me, id, versions);
    const [wrong] = await this.engine.wrong(fresh);
    if (wrong) throw invalid(`project.versions.${wrong.n}`, wrong.why);

    if (!before) {
      try {
        await this.plans.create(
          actor,
          { scene: now.scene, ...(put.project_id ? { project_id: put.project_id } : {}) },
          async (tx, made) => {
            await tx.execute(sql`
              INSERT INTO home_rooms (owner_user_id, id, plan_id, plan_version, body,
                                      current_version, total_paise)
              VALUES (${me}, ${id}, ${made.id}, ${made.current_version}, ${json(body)}, ${now.n},
                      ${now.estimate.total_paise})`);
            await this.keep(tx, me, id, fresh);
          },
        );
      } catch (e) {
        // Kept a moment ago by another tab, or kept once with a plan that has been deleted since.
        if (!isTaken(e)) throw e;
        const row = await this.row(this.handle.db, me, id, body);
        if (!row) throw new ApiError('NOT_FOUND');
        return again(row, null);
      }
      return saved((await this.row(this.handle.db, me, id))!);
    }

    return this.handle.db.transaction(async (tx) => {
      const row = await this.row(tx, me, id, body, true);
      if (!row) throw new ApiError('NOT_FOUND');
      if (row.revision !== put.revision) return again(row, put.revision);
      if (row.archived) throw new ApiError('PROJECT_ARCHIVED');
      let planVersion = row.plan_version;
      if (now.n !== row.current_version) {
        const plan = await this.plans.saveIn(tx, actor, row.plan_id, {
          base_version: row.plan_now,
          scene: now.scene,
        });
        planVersion = plan.current_version;
      }
      await this.keep(tx, me, id, fresh);
      await tx.execute(sql`
        UPDATE home_rooms
           SET body = ${json(body)}, plan_version = ${planVersion}, current_version = ${now.n},
               total_paise = ${now.estimate.total_paise}, revision = revision + 1, updated_at = now()
         WHERE owner_user_id = ${me} AND id = ${id}`);
      return saved((await this.row(tx, me, id))!);
    });
  }

  /** The designs not kept yet. Refuses when a kept one was changed or left out. */
  private async fresh(
    run: Runner,
    me: string,
    id: string,
    versions: IntelligenceProject['versions'],
  ): Promise<IntelligenceProject['versions']> {
    const old = await rowsOf<{ n: number; same: boolean | null }>(
      run,
      sql`SELECT v.n, v.body = s.body AS same
            FROM home_room_versions v
            LEFT JOIN jsonb_array_elements(${json(versions)}) AS s(body)
              ON (s.body->>'n')::int = v.n
           WHERE v.owner_user_id = ${me} AND v.room_id = ${id}`,
    );
    const lost = old.find((v) => !v.same);
    if (lost)
      throw invalid(`project.versions.${lost.n}`, lost.same === null ? 'missing' : 'changed');
    const kept = new Set(old.map((v) => v.n));
    return versions.filter((v) => !kept.has(v.n));
  }

  private async keep(
    tx: Runner,
    me: string,
    id: string,
    versions: IntelligenceProject['versions'],
  ): Promise<void> {
    for (const v of versions)
      await tx.execute(sql`
        INSERT INTO home_room_versions (owner_user_id, room_id, n, body, total_paise)
        VALUES (${me}, ${id}, ${v.n}, ${json(v)}, ${v.estimate.total_paise})`);
  }
}

const saved = (r: RoomRow): HomeRoomSaved => ({
  project_id: r.project_id,
  plan_id: r.plan_id,
  revision: r.revision,
  saved_at: iso(r.updated_at),
});

/** The answer to this very save was lost on its way and it came once more; else a conflict. */
function again(row: RoomRow, revision: number | null): HomeRoomSaved {
  if (row.same && row.revision === (revision ?? 0) + 1) return saved(row);
  throw new ApiError('DESIGN_VERSION_CONFLICT', { current_version: row.revision });
}

function isTaken(e: unknown): boolean {
  for (let x = e; x instanceof Error; x = x.cause)
    if ((x as { constraint_name?: string }).constraint_name === 'home_rooms_pkey') return true;
  return false;
}
