import { Inject, Injectable } from '@nestjs/common';
import {
  IDEAS_PAGE,
  type BoardIdeas,
  type BoardIdeasQuery,
  type BoardProfessionals,
  type LibraryDesign,
  type RoomType,
} from '@tatva/contracts';
import { blockedBetweenSql, imagePublicSql, professionalPublicSql, type DbHandle } from '@tatva/db';
import type { Storage } from '@tatva/storage';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { DB, STORAGE } from '../../infra/infra.module';
import { BoardSectionsService } from '../boards/sections.service';
import { loadCards } from '../discovery/cards';
import { designNotHidden } from '../ideas/ideas.query';
import { IdeasService } from '../ideas/ideas.service';
import { LibraryReader } from '../library/library-reader';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { StudioService } from '../studio/studio.service';

/** The most professionals, and the most library designs, one board shows. */
const SHOWN = 12;

/**
 * SMC-01: ideas, designs and professionals that share a board's styles or rooms. The board's own
 * items are the only input: nothing a person saved, opened or liked (OD-07). Ideas and designs come
 * through their own services, so licences, hidden work and blocks apply as they do everywhere. No
 * request here asks Ideas for a member's saved interests.
 */
@Injectable()
export class BoardDiscoveryService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    @Inject(STORAGE) private readonly storage: Storage,
    private readonly flags: FeatureFlagsService,
    private readonly boards: BoardSectionsService,
    private readonly ideasFeed: IdeasService,
    private readonly studio: StudioService,
    private readonly library: LibraryReader,
  ) {}

  /** The checks of every board route, then the board's facets. */
  private async facets(actor: UserActor, boardId: string) {
    await this.flags.assertOn('smc_board_discovery');
    const f = await this.boards.facets(actor, boardId);
    return { ...f, roomTypes: f.rooms.map((r) => r.slug as RoomType) };
  }

  async ideas(actor: UserActor, boardId: string, query: BoardIdeasQuery): Promise<BoardIdeas> {
    const f = await this.facets(actor, boardId);
    const styles = f.styles.slice(0, IDEAS_PAGE.max_styles).map((s) => s.slug);
    const rooms = f.roomTypes.slice(0, IDEAS_PAGE.max_rooms);
    const none: BoardIdeas = {
      board_id: boardId,
      applied: { styles, rooms },
      ideas: [],
      designs: [],
      next_cursor: null,
    };
    // Asking with no filter would answer the whole feed as if it matched this board.
    if (styles.length + rooms.length === 0) return none;
    const filter = {
      ...(styles.length ? { style: styles } : {}),
      ...(rooms.length ? { room: rooms } : {}),
    };
    const page = (await this.flags.isOn('inspiration_feed'))
      ? await this.ideasFeed.list(actor, {
          ...filter,
          ...(query.cursor ? { cursor: query.cursor } : {}),
        })
      : null;
    // What is already on the board is not an idea for it.
    const saved = new Set(
      (
        await this.db.sql<{ source: string }[]>`
          SELECT coalesce(portfolio_image_id, studio_design_id)::text AS source FROM board_items
           WHERE board_id = ${boardId} AND coalesce(portfolio_image_id, studio_design_id) IS NOT NULL`
      ).map((r) => r.source),
    );
    return {
      ...none,
      ideas: (page?.data ?? []).filter((i) => !saved.has(i.id)),
      designs: query.cursor ? [] : await this.designs(actor, rooms, saved),
      next_cursor: page?.next_cursor ?? null,
    };
  }

  /**
   * Library designs for the board's rooms, newest first, through the library's own reader (every
   * licence and status gate). A design made from a professional's photo is that photo, so Ideas
   * already shows it. A library design holds no style, so a board with only styles gets none, and
   * none are shown to a member who asked for "Real projects only" or marked one "Not for me".
   */
  private async designs(
    actor: UserActor,
    rooms: readonly RoomType[],
    saved: ReadonlySet<string>,
  ): Promise<LibraryDesign[]> {
    if (rooms.length === 0 || !(await this.flags.isOn('studio'))) return [];
    if ((await this.studio.preferences(actor)).real_projects_only) return [];
    const candidates = this.library.candidates({ category: null, rooms });
    const rows = (await this.db.db.execute(sql`
      SELECT l.design_id FROM (${candidates}) l
       WHERE ${designNotHidden(actor.userId, sql.raw('l.design_id'))}
       ORDER BY l.design_published_at DESC, l.design_id DESC
       LIMIT ${SHOWN + saved.size}`)) as unknown as { design_id: string }[];
    const ids = rows
      .map((r) => r.design_id)
      .filter((id) => !saved.has(id))
      .slice(0, SHOWN);
    const found = await this.library.designs(ids);
    return ids.flatMap((id) => found.get(id) ?? []);
  }

  /**
   * Public, verified professionals with a published photo in one of the board's styles or rooms.
   * Most shared styles and rooms first, then the published order of `GET /professionals` (fuller
   * profiles, then the newest published work). Nothing paid and no engagement.
   */
  async professionals(actor: UserActor, boardId: string): Promise<BoardProfessionals> {
    const f = await this.facets(actor, boardId);
    const styles = f.styles.map((s) => s.slug);
    const rooms = f.roomTypes;
    const answer = (data: BoardProfessionals['data']): BoardProfessionals => ({
      board_id: boardId,
      data,
      narrowed_to_city: null,
    });
    if (styles.length + rooms.length === 0) return answer([]);
    const rows = await this.db.sql<{ id: string; styles: string[]; rooms: RoomType[] }[]>`
      WITH work AS (
        SELECT pp.id, pp.professional_id, pp.room_type::text AS room
          FROM portfolio_projects pp
          JOIN professionals pr ON pr.id = pp.professional_id
          JOIN users u ON u.id = pr.user_id
         CROSS JOIN (SELECT ${actor.userId}::uuid AS viewer_id) v
         WHERE ${this.db.sql.unsafe(professionalPublicSql('pr', 'u'))}
           AND NOT ${this.db.sql.unsafe(blockedBetweenSql('u.id', 'v.viewer_id'))}
           AND EXISTS (SELECT 1 FROM portfolio_images pi JOIN files f ON f.id = pi.file_id
                        WHERE pi.project_id = pp.id
                          AND ${this.db.sql.unsafe(imagePublicSql('pi', 'f', 'pp', 'pr', 'u'))})),
      shared AS (
        SELECT w.professional_id, 'style' AS kind, s.slug
          FROM work w JOIN portfolio_project_styles ps ON ps.project_id = w.id
          JOIN styles s ON s.id = ps.style_id WHERE s.slug = ANY(${styles}::text[])
        UNION
        SELECT professional_id, 'room', room FROM work WHERE room = ANY(${rooms}::text[]))
      SELECT pr.id,
             coalesce(array_agg(sh.slug ORDER BY sh.slug) FILTER (WHERE sh.kind = 'style'), '{}') AS styles,
             coalesce(array_agg(sh.slug ORDER BY sh.slug) FILTER (WHERE sh.kind = 'room'), '{}') AS rooms
        FROM shared sh JOIN professionals pr ON pr.id = sh.professional_id
       GROUP BY pr.id
       ORDER BY count(*) DESC, cardinality(pr.profile_missing_items),
                pr.last_portfolio_published_at DESC NULLS LAST, pr.id
       LIMIT ${SHOWN}`;
    const cards = new Map(
      (
        await loadCards(
          this.db.sql,
          this.storage,
          rows.map((r) => r.id),
          actor.userId,
        )
      ).map((c) => [c.id, c]),
    );
    const name = new Map(f.styles.map((s) => [s.slug, s.label]));
    return answer(
      rows.flatMap((r) => {
        const professional = cards.get(r.id);
        return professional
          ? [
              {
                professional,
                reasons: { styles: r.styles.map((s) => name.get(s) ?? s), rooms: r.rooms },
              },
            ]
          : [];
      }),
    );
  }
}
