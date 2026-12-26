import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type {
  FollowedBoard,
  FollowingPage,
  FollowingQuery,
  FollowKind,
  FollowState,
  HomesPage,
  HomesQuery,
  HomeStory,
  HomeStoryProfessional,
  HomeStoryState,
  LocalityRef,
} from '@tatva/contracts';
import { professionalPublicSql, projectPublicSql, readyImageSql, type DbHandle } from '@tatva/db';
import type { Storage } from '@tatva/storage';
import { sql, type SQL } from 'drizzle-orm';
import type { Actor } from '../../common/access/access.guard';
import type { UserActor } from '../../common/access/current-user.decorator';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { decodeCursor, encodeCursor, inputHash } from '../../common/pagination/cursor';
import { ENV, type Env } from '../../config/env';
import { DB, STORAGE } from '../../infra/infra.module';
import { isoSql } from '../discovery/cards';
import { publicImage, type PublicFile } from '../discovery/images';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { andNotReported, notReported } from '../safety/reported-sql';
import { CommunityLimitsService } from './community-limits.service';
import { roomsFound } from '../ideas/ideas.query';

type Runner = Pick<Tx, 'execute'>;

const PAGE = 12;

/** The exact publication instant, for the cursor (milliseconds would skip rows). */
const MICROS = `to_char(pp.published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/** The home story's professional, over the alias `pr`. */
export const PROFESSIONAL_JSON = `json_build_object('id', pr.id, 'slug', pr.slug,
  'display_name', pr.display_name, 'is_sample', pr.is_sample)`;

interface StoryRow {
  project_id: string;
  title: string;
  room_type: HomeStory['room_type'];
  city_slug: string | null;
  area: LocalityRef | null;
  published_at: string;
  sort_at: string;
  file: PublicFile;
  photo_count: number;
  professional: HomeStoryProfessional;
}

/** Neither the viewer nor `column` has blocked the other; a guest passes. */
export const notBlocked = (viewer: string | null, column: string): SQL =>
  viewer === null
    ? sql`TRUE`
    : sql`NOT EXISTS (SELECT 1 FROM blocks bk
          WHERE (bk.blocker_user_id = ${viewer} AND bk.blocked_user_id = ${sql.raw(column)})
             OR (bk.blocker_user_id = ${sql.raw(column)} AND bk.blocked_user_id = ${viewer}))`;

/**
 * PT-09 homes, follow and Following (FR-2, FR-4, FR-5). 404 while `mvx_community_follows` is off. A
 * home is a published project of a public professional, read through the same visibility rule as the
 * profile, so a hidden, suspended or blocked professional's homes are gone at once. Follows are
 * private: they are read only by the member who made them, and nothing here returns who follows a
 * professional or how many do. Unknown, hidden, unverified and blocked targets are one 404.
 */
@Injectable()
export class FollowsService {
  private readonly cursorKey: Buffer;

  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(ENV) env: Env,
    private readonly flags: FeatureFlagsService,
    private readonly limits: CommunityLimitsService,
  ) {
    // As the blocks cursor: deployed environments always set the key.
    this.cursorKey = env.DISCOVERY_CURSOR_KEY
      ? Buffer.from(env.DISCOVERY_CURSOR_KEY, 'base64')
      : randomBytes(32);
  }

  private assertOn(): Promise<void> {
    return this.flags.assertOn('mvx_community_follows');
  }

  // ---------------------------------------------------------------------------------------------
  // Homes

  async homes(actor: Actor | undefined, query: HomesQuery): Promise<HomesPage> {
    await this.assertOn();
    const where: SQL[] = [];
    if (query.city) where.push(sql`l.city_slug = ${query.city}`);
    if (query.room)
      where.push(
        sql`pp.room_type::text IN (${sql.join(
          roomsFound([query.room]).map((r) => sql`${r}`),
          sql`, `,
        )})`,
      );
    if (query.style) {
      where.push(sql`EXISTS (SELECT 1 FROM portfolio_project_styles ps
                       JOIN styles st ON st.id = ps.style_id AND st.status = 'active'
                      WHERE ps.project_id = pp.id AND st.slug::text = ${query.style})`);
    }
    const hash = inputHash({
      route: 'community-homes',
      city: query.city,
      room: query.room,
      style: query.style,
    });
    return this.stories(viewerOf(actor), where, query, hash);
  }

  /** One page of public home stories, newest first, that also match `where`. */
  private async stories(
    viewer: string | null,
    where: SQL[],
    query: { cursor?: string | undefined; limit?: number | undefined },
    hash: string,
  ): Promise<HomesPage> {
    const limit = query.limit ?? PAGE;
    const conditions = [
      sql.raw(projectPublicSql('pp', 'pr', 'u')),
      sql.raw(professionalPublicSql('pr', 'u')),
      notBlocked(viewer, 'pr.user_id'),
      // PT-10 FR-3: a home the viewer reported leaves their lists.
      ...(viewer ? [notReported(viewer, 'portfolio_project', sql`pp.id`)] : []),
      ...where,
    ];
    if (query.cursor) {
      const after = decodeCursor(this.cursorKey, query.cursor, hash);
      conditions.push(
        sql`(pp.published_at, pp.id) < (${String(after.k[0])}::timestamptz, ${after.id}::uuid)`,
      );
    }
    const rows = (await this.handle.db.execute(sql`
      SELECT pp.id AS project_id, pp.title, pp.room_type::text AS room_type, l.city_slug,
             CASE WHEN l.active THEN json_build_object('id', l.id, 'slug', l.slug, 'name', l.name) END AS area,
             ${sql.raw(isoSql('pp.published_at'))} AS published_at, ${sql.raw(MICROS)} AS sort_at,
             cover.file, cover.n AS photo_count, ${sql.raw(PROFESSIONAL_JSON)} AS professional
        FROM portfolio_projects pp
        JOIN professionals pr ON pr.id = pp.professional_id
        JOIN users u ON u.id = pr.user_id
        LEFT JOIN localities l ON l.id = pp.locality_id
        JOIN LATERAL (
          SELECT json_build_object('id', f.id, 'variants', f.variants,
                                   'variants_meta', f.variants_meta) AS file,
                 (count(*) OVER ())::int AS n
            FROM portfolio_images pi JOIN files f ON f.id = pi.file_id
           WHERE pi.project_id = pp.id AND ${sql.raw(readyImageSql('pi', 'f'))}
             ${andNotReported(viewer, 'portfolio_image', sql`pi.id`)}
           ORDER BY (pi.id IS NOT DISTINCT FROM pp.cover_image_id) DESC, pi.sort_order, pi.id
           LIMIT 1) cover ON true
       WHERE ${sql.join(conditions, sql` AND `)}
       ORDER BY pp.published_at DESC, pp.id DESC
       LIMIT ${limit + 1}`)) as unknown as StoryRow[];
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    const data: HomeStory[] = [];
    for (const r of page) {
      const cover = await publicImage(this.storage, r.file, 'display', `Cover of ${r.title}`);
      // A photo whose display size is not made yet cannot be drawn.
      if (!cover) continue;
      data.push({
        project_id: r.project_id,
        title: r.title,
        room_type: r.room_type,
        city_slug: r.city_slug,
        area: r.area,
        published_at: r.published_at,
        cover,
        photo_count: r.photo_count,
        professional: r.professional,
      });
    }
    return {
      data,
      next_cursor:
        rows.length > limit && last
          ? encodeCursor(this.cursorKey, { k: [last.sort_at], id: last.project_id }, hash)
          : null,
    };
  }

  /** The caller's own state on one home story: follow and ask. */
  async homeState(actor: Actor | undefined, projectId: string): Promise<HomeStoryState> {
    await this.assertOn();
    const viewer = viewerOf(actor);
    const [row] = (await this.handle.db.execute(sql`
      SELECT ${sql.raw(PROFESSIONAL_JSON)} AS professional, pr.user_id AS owner,
             EXISTS (SELECT 1 FROM follows f
                      WHERE f.follower_user_id = ${viewer}::uuid AND f.target_kind = 'professional'
                        AND f.target_id = pr.id) AS following
        FROM portfolio_projects pp
        JOIN professionals pr ON pr.id = pp.professional_id
        JOIN users u ON u.id = pr.user_id
       WHERE pp.id = ${projectId}
         AND ${sql.raw(projectPublicSql('pp', 'pr', 'u'))}
         AND ${sql.raw(professionalPublicSql('pr', 'u'))}
         AND ${notBlocked(viewer, 'pr.user_id')}
         AND EXISTS (SELECT 1 FROM portfolio_images pi JOIN files f ON f.id = pi.file_id
                      WHERE pi.project_id = pp.id AND ${sql.raw(readyImageSql('pi', 'f'))})`)) as unknown as {
      professional: HomeStoryProfessional;
      owner: string;
      following: boolean;
    }[];
    if (!row) throw new ApiError('NOT_FOUND');
    const own = row.owner === viewer;
    const asks = !own && (await this.flags.isOn('mvx_photo_questions'));
    return {
      project_id: projectId,
      professional: row.professional,
      following: row.following,
      can_follow: !own,
      ask: !asks
        ? 'none'
        : (await this.limits.askOpen(this.handle.db, row.professional.id))
          ? 'ask'
          : 'consultation',
    };
  }

  // ---------------------------------------------------------------------------------------------
  // Following

  async following(actor: UserActor, query: FollowingQuery): Promise<FollowingPage> {
    await this.assertOn();
    const me = actor.userId;
    const page = await this.stories(
      me,
      [
        sql`EXISTS (SELECT 1 FROM follows fw WHERE fw.follower_user_id = ${me}
                       AND fw.target_kind = 'professional' AND fw.target_id = pp.professional_id)`,
      ],
      query,
      inputHash({ route: 'community-following', user: me }),
    );
    if (query.cursor) return { ...page, professionals: [], boards: [] };
    const professionals = (await this.handle.db.execute(sql`
      SELECT pr.id, pr.slug, pr.display_name, pr.is_sample
        FROM follows f
        JOIN professionals pr ON pr.id = f.target_id
        JOIN users u ON u.id = pr.user_id
       WHERE f.follower_user_id = ${me} AND f.target_kind = 'professional'
         AND ${sql.raw(professionalPublicSql('pr', 'u'))} AND ${notBlocked(me, 'pr.user_id')}
       ORDER BY f.created_at DESC, pr.id`)) as unknown as HomeStoryProfessional[];
    const boards = (await this.boardsOn())
      ? ((await this.handle.db.execute(sql`
          SELECT p.id, p.title, p.display_name, ${sql.raw(isoSql('p.published_at'))} AS published_at
            FROM follows f JOIN publications p ON p.id = f.target_id
            ${PUBLIC_BOARD_JOINS}
           WHERE f.follower_user_id = ${me} AND f.target_kind = 'board'
             AND p.status = 'published' AND ${notBlocked(me, 'p.owner_user_id')}
           ORDER BY f.created_at DESC, p.id`)) as unknown as FollowedBoard[])
      : [];
    return {
      ...page,
      professionals: professionals.map((p) => ({ ...p })),
      boards: boards.map((b) => ({ ...b })),
    };
  }

  /** Public boards exist only while members may publish them (PT-08, legal gate). */
  private async boardsOn(): Promise<boolean> {
    return (
      (await this.flags.isOn('mvx_publish_v2')) && (await this.flags.isOn('mvx_member_publish'))
    );
  }

  // ---------------------------------------------------------------------------------------------
  // Follow and unfollow

  /** The user behind a target the caller may follow, or 404. */
  private async targetOwner(tx: Runner, me: string, kind: FollowKind, id: string): Promise<string> {
    if (kind === 'board' && !(await this.boardsOn())) throw new ApiError('NOT_FOUND');
    const [row] = (await tx.execute(
      kind === 'professional'
        ? sql`SELECT pr.user_id AS owner FROM professionals pr JOIN users u ON u.id = pr.user_id
               WHERE pr.id = ${id} AND ${sql.raw(professionalPublicSql('pr', 'u'))}
                 AND ${notBlocked(me, 'pr.user_id')}`
        : sql`SELECT p.owner_user_id AS owner FROM publications p ${PUBLIC_BOARD_JOINS}
               WHERE p.id = ${id} AND p.status = 'published' AND ${notBlocked(me, 'p.owner_user_id')}`,
    )) as unknown as { owner: string }[];
    if (!row) throw new ApiError('NOT_FOUND');
    return row.owner;
  }

  async follow(actor: UserActor, kind: FollowKind, id: string): Promise<FollowState> {
    await this.assertOn();
    const me = actor.userId;
    const { follows_max: max } = await this.limits.get();
    await this.handle.db.transaction(async (tx) => {
      if ((await this.targetOwner(tx, me, kind, id)) === me) throw new ApiError('SELF_TARGET');
      // One writer per member at a time, so concurrent follows cannot pass the limit together.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`follow:${me}`}))`);
      const [state] = (await tx.execute(sql`
        SELECT count(*)::int AS n,
               coalesce(bool_or(target_kind = ${kind} AND target_id = ${id}::uuid), false) AS already
          FROM follows WHERE follower_user_id = ${me}`)) as unknown as {
        n: number;
        already: boolean;
      }[];
      if (state!.already) return;
      if (state!.n >= max) throw new ApiError('FOLLOW_LIMIT_REACHED', { limit: max });
      await tx.execute(sql`
        INSERT INTO follows (follower_user_id, target_kind, target_id) VALUES (${me}, ${kind}, ${id})`);
    });
    return { kind, id, following: true };
  }

  /** Always succeeds, so a member can leave a professional who is hidden, blocked or gone. */
  async unfollow(actor: UserActor, kind: FollowKind, id: string): Promise<void> {
    await this.assertOn();
    await this.handle.db.execute(sql`
      DELETE FROM follows
       WHERE follower_user_id = ${actor.userId} AND target_kind = ${kind} AND target_id = ${id}`);
  }
}

/** The live board and its active owner behind a publication `p`, as the public page checks. */
const PUBLIC_BOARD_JOINS = sql`
  JOIN users pu ON pu.id = p.owner_user_id AND pu.status = 'active'
  JOIN boards pb ON pb.id = p.item_id AND pb.deleted_at IS NULL`;

export const viewerOf = (actor: Actor | undefined): string | null =>
  actor?.kind === 'user' ? actor.userId : null;
