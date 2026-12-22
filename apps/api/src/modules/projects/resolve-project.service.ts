import { Inject, Injectable } from '@nestjs/common';
import type { ResolvedProject } from '@tatva/contracts';
import { type DbHandle, imagePublicSql, professionalPublicSql, projectPublicSql } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { viewableProjects } from './project-access';

export type ResolvedRow =
  | { kind: 'project' }
  | { kind: 'job'; project_id: string | null }
  | { kind: 'portfolio_work'; slug: string };

/** The answer for a found record. Pure, so the paths are tested without a database. */
export function toResolved(id: string, row: ResolvedRow): ResolvedProject {
  if (row.kind === 'project')
    return { kind: 'project', id, project_id: id, href_hint: `/projects/${id}` };
  if (row.kind === 'job')
    return {
      kind: 'job',
      id,
      project_id: row.project_id,
      href_hint: row.project_id ? `/projects/${row.project_id}/jobs/${id}` : null,
    };
  return {
    kind: 'portfolio_work',
    id,
    project_id: null,
    href_hint: `/professionals/${encodeURIComponent(row.slug)}/work/${id}`,
  };
}

/**
 * UX-07: `GET /resolve/project/:id`, behind `features.mvx_project_words` (404 while off). Says what
 * a bare id in an old link is, using the access rule of the screen it leads to: a Project for its
 * owner and active members, a Job for its two people, Portfolio work when it is public. All three
 * are asked in one statement, so an id the member may not open takes the same path, and gives the
 * same 404, as an id that never existed.
 */
@Injectable()
export class ResolveProjectService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly features: FeatureFlagsService,
  ) {}

  async resolve(actor: UserActor, id: string): Promise<ResolvedProject> {
    if (!(await this.features.isOn('mvx_project_words'))) throw new ApiError('FEATURE_OFF');
    const jobs = await this.features.isOn('project_management');
    const me = actor.userId;
    const [row] = (await this.handle.db.execute(sql`
      SELECT kind, project_id, slug FROM (
        SELECT 1 AS rank, 'project' AS kind, hp.id AS project_id, NULL::text AS slug
          FROM home_projects hp
         WHERE hp.id = ${id} AND hp.id IN (${viewableProjects(me)})
        UNION ALL
        SELECT 2, 'job',
               CASE WHEN j.home_project_id IN (${viewableProjects(me)}) THEN j.home_project_id END,
               NULL::text
          FROM projects j
          JOIN professionals jp ON jp.id = j.professional_id
         WHERE ${jobs} AND j.id = ${id} AND (j.homeowner_user_id = ${me} OR jp.user_id = ${me})
        UNION ALL
        SELECT 3, 'portfolio_work', NULL::uuid, pr.slug::text
          FROM portfolio_projects pp
          JOIN professionals pr ON pr.id = pp.professional_id
          JOIN users u ON u.id = pr.user_id
         WHERE pp.id = ${id}
           AND ${sql.raw(projectPublicSql('pp', 'pr', 'u'))}
           AND ${sql.raw(professionalPublicSql('pr', 'u'))}
           AND EXISTS (SELECT 1 FROM portfolio_images pi JOIN files f ON f.id = pi.file_id
                        WHERE pi.project_id = pp.id
                          AND ${sql.raw(imagePublicSql('pi', 'f', 'pp', 'pr', 'u'))})
      ) found
      ORDER BY rank
      LIMIT 1`)) as unknown as ResolvedRow[];
    if (!row) throw new ApiError('PROJECT_NOT_FOUND');
    return toResolved(id, row);
  }
}
