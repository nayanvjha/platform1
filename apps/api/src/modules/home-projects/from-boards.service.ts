import { Inject, Injectable } from '@nestjs/common';
import {
  FROM_BOARDS_DEFAULT_NAME,
  type HomeProjectFromBoards,
  type HomeProjectFromBoardsResult,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import {
  IdempotencyService,
  type IdempotentResult,
} from '../../common/idempotency/idempotency.service';
import { DB } from '../../infra/infra.module';
import { projectAccess } from '../projects/project-access';
import { ProjectAssetsService, type Target } from '../projects/project-assets.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { HomeProjectsService } from './home-projects.service';

interface BoardRow {
  id: string;
  name: string;
  made_with_ai: boolean;
}

/**
 * UX-06: "Make this a project" from the Saved space. The member's own boards are linked, never
 * copied, to a new project or to one they can edit: one `project_assets` row per board (kind
 * `board`, source `board`). The boards stay the member's and stay in Saved. A board already in the
 * project is skipped ("Already in this project"). Unlinking is the existing asset delete, which
 * removes only the asset row.
 *
 * Every board is checked before anything is written, in the same transaction, so a refusal leaves
 * no project behind. The call needs an `Idempotency-Key`, so a retried "create" makes one project.
 */
@Injectable()
export class FromBoardsService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly features: FeatureFlagsService,
    private readonly idempotency: IdempotencyService,
    private readonly projects: HomeProjectsService,
    private readonly assets: ProjectAssetsService,
  ) {}

  private async assertOn(): Promise<void> {
    const [spine, journey] = await Promise.all([
      this.features.isOn('project_spine'),
      this.features.isOn('smc_journey'),
    ]);
    if (!spine || !journey) throw new ApiError('FEATURE_OFF');
  }

  /** The caller's own live boards among `ids`; FORBIDDEN unless every id is one. */
  private async ownBoards(tx: Tx, me: string, ids: string[]): Promise<BoardRow[]> {
    const rows = (await tx.execute(sql`
      SELECT id, name, made_with_ai FROM boards
       WHERE id IN (${sql.join(
         ids.map((id) => sql`${id}::uuid`),
         sql`, `,
       )})
         AND owner_user_id = ${me} AND deleted_at IS NULL`)) as unknown as BoardRow[];
    if (rows.length !== ids.length) throw new ApiError('FORBIDDEN');
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.map((id) => byId.get(id)!);
  }

  /** How many of these boards are live assets of the project (for a replay). */
  private async linkedCount(tx: Tx, projectId: string, ids: string[]): Promise<number> {
    const [row] = (await tx.execute(sql`
      SELECT count(DISTINCT board_id)::int AS n FROM project_assets
       WHERE project_id = ${projectId} AND kind = 'board' AND deleted_at IS NULL
         AND board_id IN (${sql.join(
           ids.map((id) => sql`${id}::uuid`),
           sql`, `,
         )})`)) as unknown as { n: number }[];
    return Number(row?.n ?? 0);
  }

  async run(
    actor: UserActor,
    body: HomeProjectFromBoards,
    key: string | undefined,
  ): Promise<IdempotentResult<HomeProjectFromBoardsResult>> {
    await this.assertOn();
    return this.handle.db.transaction(async (tx) => {
      const boards = await this.ownBoards(tx, actor.userId, body.board_ids);
      if (body.project_id) {
        const head = await projectAccess(tx, actor.userId, body.project_id, 'edit', {
          lock: true,
        });
        if (head.archived) throw new ApiError('PROJECT_ARCHIVED');
      }
      return this.idempotency.run(
        tx,
        {
          userId: actor.userId,
          scope: 'POST /home-projects/from-boards',
          key,
          body,
        },
        async () => {
          const projectId =
            body.project_id ??
            (await this.projects.insertProject(tx, actor.userId, {
              name: body.name ?? FROM_BOARDS_DEFAULT_NAME,
            }));
          let linked = 0;
          for (const b of boards) {
            const t: Target = {
              kind: 'board',
              column: sql`board_id`,
              value: b.id,
              title: b.name,
              source: 'board',
              madeWithAi: b.made_with_ai,
              provenance: { origin: 'board', linked_by: 'member' },
            };
            const r = await this.assets.insertAsset(tx, actor, projectId, t);
            if (!r.already_present) linked += 1;
          }
          return {
            status: linked === 0 ? 200 : 201,
            resourceType: 'home_project',
            resourceId: projectId,
            body: { project_id: projectId, linked, skipped: boards.length - linked },
          };
        },
        async (_t, projectId) => ({
          project_id: projectId,
          linked: await this.linkedCount(tx, projectId, body.board_ids),
          skipped: 0,
        }),
      );
    });
  }
}
