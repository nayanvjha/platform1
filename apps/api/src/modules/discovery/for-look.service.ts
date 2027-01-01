import { Inject, Injectable } from '@nestjs/common';
import {
  CLIENT_FEATURE,
  DIRECTORY_BUDGET_LABEL,
  LOOK_DEFAULT_TRADE,
  LOOK_FEW,
  LOOK_PAGE_MAX,
  LOOK_SORT_LINE,
  LOOK_STYLE_MAX,
  type LookQuery,
  type LookResult,
  type LookResults,
  type LookUnmatched,
} from '@tatva/contracts';
import { nearbyCities } from '@tatva/core';
import { type DbHandle, imagePublicSql, notBlockedSql, projectPublicSql } from '@tatva/db';
import type { Storage } from '@tatva/storage';
import type { Sql } from 'postgres';
import type { Actor } from '../../common/access/access.guard';
import { ApiError } from '../../common/errors/api-error';
import { clientHasFeature } from '../../common/request-context';
import { DB, STORAGE } from '../../infra/infra.module';
import { BoardAccess } from '../boards/board-access';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { loadCards } from './cards';
import { categoryId } from './discovery.service';
import { notReportedSql } from '../safety/reported-sql';
import { publicImage, type PublicFile } from './images';
import { SAMPLE_TIER, scoped } from './query';

/** PostgreSQL `query_canceled` (statement timeout). */
const QUERY_CANCELED = '57014';

interface Row {
  id: string;
  is_primary: boolean;
  styled_projects: number;
  project_styles: string[] | null;
  declared_styles: string[] | null;
  budget_ok: boolean;
  budget_any: boolean;
  style_any: boolean;
  /** Works in the city asked for (always true without one). */
  in_city: boolean;
  /** The nearby cities they work in, when the search was widened. */
  near: string[] | null;
  near_any: string[] | null;
  total: number;
}

const joinWords = (names: readonly string[]) =>
  names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

const notFound = () => new ApiError('NOT_FOUND');

const titleCase = (slug: string) =>
  slug
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

/**
 * INT-03: professionals for a look. The look is styles read from the member's own board, a public
 * photo or a Tatva AI concept (or the chips they kept). Only listed professionals, never a blocked pair, never the
 * member themself. City and trade exclude; style and budget order; every reason is counted from
 * records. Nothing is sent, stored or logged.
 */
@Injectable()
export class ForLookService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    @Inject(STORAGE) private readonly storage: Storage,
    private readonly settings: SettingsService,
    private readonly flags: FeatureFlagsService,
    private readonly boards: BoardAccess,
  ) {}

  async forLook(actor: Actor | undefined, body: LookQuery): Promise<LookResults> {
    if (!(await this.flags.isOn('mvx_look_search'))) throw notFound();
    const viewerId = actor?.kind === 'user' ? actor.userId : null;
    // Another member's board reads 404, as every board route does.
    if (body.board_id) {
      if (!viewerId) throw notFound();
      await this.boards.assertOn();
      const collab = await this.flags.isOn('mvx_board_collab');
      await this.boards.accessible(this.db.db, viewerId, body.board_id, 'viewer', collab);
    }
    const [timeouts, gate] = await Promise.all([
      this.settings.get(SETTING.discoveryTimeouts.key, SETTING.discoveryTimeouts.schema),
      this.settings.get(SETTING.mvxProGateFeatures.key, SETTING.mvxProGateFeatures.schema),
    ]);
    try {
      return await this.db.sql.begin<LookResults>('read only', async (tx) => {
        await tx`SELECT set_config('statement_timeout', ${String(timeouts.statement_ms)}, true)`;
        return this.read(tx as unknown as Sql, viewerId, body, gate.enabled);
      });
    } catch (err) {
      if ((err as { code?: string }).code === QUERY_CANCELED)
        throw new ApiError('SERVICE_UNAVAILABLE', {}, undefined, { 'Retry-After': '5' });
      throw err;
    }
  }

  private async read(
    sql: Sql,
    viewerId: string | null,
    body: LookQuery,
    completeOnly: boolean,
  ): Promise<LookResults> {
    const trade = await categoryId(sql, body.trade ?? LOOK_DEFAULT_TRADE);
    const [tradeRow] = await sql<{ slug: string; name: string }[]>`
      SELECT slug, name FROM categories WHERE id = ${trade}`;
    const city = body.city ?? null;
    const styleIds = body.style_ids ?? (await this.stylesOf(sql, viewerId, body));
    const styles = styleIds.length
      ? await sql<{ id: string; name: string }[]>`
          SELECT id, name FROM styles WHERE id = ANY(${styleIds}::uuid[])
           ORDER BY array_position(${styleIds}::uuid[], id)`
      : [];
    const ids = styles.map((s) => s.id);
    const band = body.budget_band ?? null;
    const limit = body.limit ?? LOOK_PAGE_MAX;
    // A look with no style left has nothing to fit: suggest nobody rather than the whole trade.
    // A concept made with no recorded style reads as no look: trade, city and budget still apply.
    const nothingToFit =
      !ids.length && !!(body.board_id || body.portfolio_image_id || body.style_ids);
    const offset = body.offset ?? 0;
    const publicProject = sql.unsafe(projectPublicSql('mp', 'pr', 'u'));
    const match = (nearby: readonly string[], from: number) => sql<Row[]>`
      WITH t AS (
          SELECT pr.id, pr.last_portfolio_published_at AS recent,
                 (s.k0 % ${SAMPLE_TIER}::int = 0) AS is_primary, pr.is_sample,
                 (SELECT count(*)::int FROM portfolio_projects mp
                   WHERE mp.professional_id = pr.id AND ${publicProject}
                     AND EXISTS (SELECT 1 FROM portfolio_project_styles s
                                  WHERE s.project_id = mp.id
                                    AND s.style_id = ANY(${ids}::uuid[]))) AS styled_projects,
                 (SELECT array_agg(DISTINCT st.name) FROM portfolio_projects mp
                    JOIN portfolio_project_styles s ON s.project_id = mp.id
                    JOIN styles st ON st.id = s.style_id
                   WHERE mp.professional_id = pr.id AND ${publicProject}
                     AND s.style_id = ANY(${ids}::uuid[])) AS project_styles,
                 (SELECT array_agg(st.name ORDER BY st.name) FROM professional_styles d
                    JOIN styles st ON st.id = d.style_id
                   WHERE d.professional_id = pr.id
                     AND d.style_id = ANY(${ids}::uuid[])) AS declared_styles,
                 COALESCE(${band}::text = ANY(pr.budget_bands), false) AS budget_ok,
                 (${city}::text IS NULL OR EXISTS (
                    SELECT 1 FROM professional_localities pl
                      JOIN localities loc ON loc.id = pl.locality_id AND loc.active
                     WHERE pl.professional_id = pr.id AND loc.city_slug = ${city})) AS in_city,
                 (SELECT array_agg(DISTINCT loc.city_slug::text) FROM professional_localities pl
                    JOIN localities loc ON loc.id = pl.locality_id AND loc.active
                   WHERE pl.professional_id = pr.id
                     AND loc.city_slug = ANY(${nearby as string[]}::text[])) AS near
            FROM (${scoped(sql, {
              categoryId: trade,
              localityIds: [],
              yearsMin: null,
              text: null,
              viewerId,
              completeOnly,
              citySlugs: city ? [city, ...nearby] : null,
            })}) s
            JOIN professionals pr ON pr.id = s.id
            JOIN users u ON u.id = pr.user_id
            JOIN categories c ON c.id = ${trade}
           -- A trade that needs a registration counts only after it is checked, as on the card.
           WHERE (c.requires_registration IS NULL OR pr.coa_checked_at IS NOT NULL)
             ${viewerId ? sql`AND pr.user_id <> ${viewerId}::uuid` : sql``}
      )
      SELECT t.*, count(*) OVER ()::int AS total, bool_or(t.budget_ok) OVER () AS budget_any,
             bool_or(t.styled_projects > 0 OR t.declared_styles IS NOT NULL) OVER () AS style_any,
             (SELECT array_agg(DISTINCT n) FROM t w, unnest(w.near) n WHERE NOT w.in_city) AS near_any
        FROM t
       ORDER BY t.in_city DESC, t.is_sample, t.styled_projects DESC,
                COALESCE(array_length(t.declared_styles, 1), 0) DESC,
                t.budget_ok DESC, t.recent DESC NULLS LAST, t.id
       LIMIT ${limit} OFFSET ${from}`;
    let rows = nothingToFit ? [] : await match([], offset);
    // FR-8: too few in the city. The people there stay first, and the answer says it was widened only
    // when that added somebody. Each page decides again, so paging never changes the answer.
    const nearby =
      city && !nothingToFit && clientHasFeature(CLIENT_FEATURE.lookNearby)
        ? nearbyCities(city)
        : [];
    if (nearby.length) {
      const first = rows[0] ?? (offset > 0 ? (await match([], 0))[0] : undefined);
      if ((first?.total ?? 0) < LOOK_FEW) rows = await match(nearby, offset);
    }
    const nearAny = rows[0]?.near_any ?? [];

    const cards = await loadCards(
      sql,
      this.storage,
      rows.map((r) => r.id),
      viewerId,
    );
    const byId = new Map(rows.map((r) => [r.id, r]));
    const cityRow = city ? { slug: city, name: titleCase(city) } : null;
    const results: LookResult[] = [];
    for (const card of cards) {
      const r = byId.get(card.id)!;
      const reasons: string[] = [];
      if (r.styled_projects > 0)
        reasons.push(
          `Portfolio has ${r.styled_projects} ${r.styled_projects === 1 ? 'project' : 'projects'} tagged ${joinWords(r.project_styles ?? [])}`,
        );
      else if (r.declared_styles?.length)
        reasons.push(`Lists ${joinWords(r.declared_styles)} as a style they work in`);
      if (cityRow)
        reasons.push(
          `Works in ${r.in_city ? cityRow.name : joinWords((r.near ?? []).map(titleCase))}`,
        );
      if (band && r.budget_ok)
        reasons.push(`Takes ${DIRECTORY_BUDGET_LABEL[band].toLowerCase()} projects`);
      reasons.push(
        r.is_primary ? `${tradeRow!.name} is their main trade` : `Also works as ${tradeRow!.name}`,
      );
      results.push({
        card,
        reasons: reasons.slice(0, 3),
        photos: await this.photos(sql, viewerId, card.id, ids, card.display_name),
      });
    }

    const unmatched: LookUnmatched[] = [];
    const top = rows[0];
    if (top && ids.length && !top.style_any) unmatched.push('style');
    if (top && band && !top.budget_any) unmatched.push('budget_band');
    return {
      results,
      total: top?.total ?? 0,
      next_offset: top && offset + rows.length < top.total ? offset + rows.length : null,
      cities: await this.cities(sql, trade, viewerId, completeOnly),
      look_image: await this.lookImage(sql, viewerId, body),
      applied: { trade: tradeRow!, city: cityRow, styles, budget_band: band },
      unmatched,
      ...(nearAny.length
        ? { widened: { cities: nearAny.map((c) => ({ slug: c, name: titleCase(c) })) } }
        : {}),
      sorted_by:
        nearAny.length && cityRow
          ? LOOK_SORT_LINE.replace(
              'Sorted by: ',
              `Sorted by: people in ${cityRow.name} first, then `,
            )
          : LOOK_SORT_LINE,
      ranking_version: 1,
    };
  }

  /** Cities that have anyone of this trade to show, by the same scope as the results. */
  private async cities(sql: Sql, trade: string, viewerId: string | null, completeOnly: boolean) {
    const rows = await sql<{ slug: string }[]>`
      SELECT DISTINCT loc.city_slug AS slug
        FROM (${scoped(sql, {
          categoryId: trade,
          localityIds: [],
          yearsMin: null,
          text: null,
          viewerId,
          completeOnly,
        })}) s
        JOIN professional_localities pl ON pl.professional_id = s.id
        JOIN localities loc ON loc.id = pl.locality_id AND loc.active
       ORDER BY loc.city_slug`;
    return rows.map((r) => ({ slug: r.slug, name: titleCase(r.slug) }));
  }

  /** The photo asked about, or the newest saved idea of the board; public and unblocked only. */
  private async lookImage(sql: Sql, viewerId: string | null, body: LookQuery) {
    if (!body.portfolio_image_id && !body.board_id) return null;
    const [f] = await sql<(PublicFile & { image_id: string; by_name: string })[]>`
      SELECT si.id AS image_id, f.id, f.variants, f.variants_meta, spr.display_name AS by_name
        FROM (SELECT ${viewerId}::uuid AS id) viewer
        JOIN portfolio_images si ON ${
          body.portfolio_image_id
            ? sql`si.id = ${body.portfolio_image_id}`
            : sql`si.id IN (SELECT bi.portfolio_image_id FROM board_items bi
                             WHERE bi.board_id = ${body.board_id!} AND bi.kind = 'idea')`
        }
        JOIN files f ON f.id = si.file_id
        JOIN portfolio_projects sp ON sp.id = si.project_id
        JOIN professionals spr ON spr.id = sp.professional_id
        JOIN users su ON su.id = spr.user_id
       WHERE ${sql.unsafe(imagePublicSql('si', 'f', 'sp', 'spr', 'su'))}
         ${viewerId ? sql`AND ${sql.unsafe(notBlockedSql('viewer.id', 'spr.user_id'))}` : sql``}
       ORDER BY si.id
       LIMIT 1`;
    if (!f) return null;
    const image = await publicImage(this.storage, f, 'thumb', `Work by ${f.by_name}`);
    return image ? { image_id: f.image_id, image } : null;
  }

  /** The five commonest styles of the look's photos, from their public projects. */
  private async stylesOf(sql: Sql, viewerId: string | null, body: LookQuery): Promise<string[]> {
    const open = sql.unsafe(imagePublicSql('si', 'f', 'sp', 'spr', 'su'));
    const notBlocked = viewerId
      ? sql`AND ${sql.unsafe(notBlockedSql('viewer.id', 'spr.user_id'))}`
      : sql``;
    if (body.portfolio_image_id) {
      const rows = await sql<{ style_id: string | null }[]>`
        SELECT s.style_id
          FROM (SELECT ${viewerId}::uuid AS id) viewer
          JOIN portfolio_images si ON si.id = ${body.portfolio_image_id}
          JOIN files f ON f.id = si.file_id
          JOIN portfolio_projects sp ON sp.id = si.project_id
          JOIN professionals spr ON spr.id = sp.professional_id
          JOIN users su ON su.id = spr.user_id
          LEFT JOIN portfolio_project_styles s ON s.project_id = sp.id
         WHERE ${open} ${notBlocked}
         ORDER BY s.style_id`;
      if (rows.length === 0) throw notFound();
      return rows.flatMap((r) => (r.style_id ? [r.style_id] : [])).slice(0, LOOK_STYLE_MAX);
    }
    if (body.board_id) {
      const rows = await sql<{ style_id: string }[]>`
        SELECT s.style_id
          FROM (SELECT ${viewerId}::uuid AS id) viewer
          JOIN board_items bi ON bi.board_id = ${body.board_id} AND bi.kind = 'idea'
          JOIN portfolio_images si ON si.id = bi.portfolio_image_id
          JOIN files f ON f.id = si.file_id
          JOIN portfolio_projects sp ON sp.id = si.project_id
          JOIN professionals spr ON spr.id = sp.professional_id
          JOIN users su ON su.id = spr.user_id
          JOIN portfolio_project_styles s ON s.project_id = sp.id
         WHERE ${open} ${notBlocked}
         GROUP BY s.style_id
         ORDER BY count(*) DESC, s.style_id
         LIMIT ${LOOK_STYLE_MAX}`;
      return rows.map((r) => r.style_id);
    }
    if (body.concept_id) return this.conceptStyle(sql, viewerId, body.concept_id);
    return [];
  }

  /**
   * The style a Tatva AI concept was made with. A concept made from another ("another look", a
   * copy) has none of its own and takes the earlier one's. `id` is a version, or a room design whose
   * approved version is meant. 404 unless the viewer owns it, or it is saved or approved on a home
   * project they are on in a homeowner's role.
   */
  private async conceptStyle(sql: Sql, viewerId: string | null, id: string): Promise<string[]> {
    if (!viewerId) throw notFound();
    const [seen] = await sql<{ id: string }[]>`
      WITH homes AS (
        SELECT hp.id FROM home_projects hp
         WHERE hp.deleted_at IS NULL
           AND (hp.owner_user_id = ${viewerId}
                OR EXISTS (SELECT 1 FROM project_members m
                            WHERE m.project_id = hp.id AND m.user_id = ${viewerId}
                              AND m.status = 'active' AND m.role <> 'professional'))
      )
      SELECT v.id FROM redesign_versions v
        JOIN design_projects dp ON dp.id = v.project_id AND dp.deleted_at IS NULL
       WHERE v.made_with_ai AND v.deleted_at IS NULL
         AND (v.id = ${id} OR (dp.id = ${id} AND v.id = dp.approved_redesign_version_id))
         AND (dp.owner_user_id = ${viewerId}
              OR (v.id = dp.approved_redesign_version_id
                  AND dp.home_project_id IN (SELECT id FROM homes))
              OR EXISTS (SELECT 1 FROM project_assets pa
                          WHERE pa.redesign_version_id = v.id AND pa.deleted_at IS NULL
                            AND pa.project_id IN (SELECT id FROM homes)))`;
    if (!seen) throw notFound();
    const rows = await sql<{ style_id: string }[]>`
      WITH RECURSIVE chain AS (
        SELECT v.run_id, v.source_version_id, 1 AS step
          FROM redesign_versions v WHERE v.id = ${seen.id}
        UNION ALL
        SELECT v.run_id, v.source_version_id, chain.step + 1
          FROM chain
          LEFT JOIN room_redesigns made ON made.run_id = chain.run_id
          JOIN redesign_versions v
            ON v.id = COALESCE((made.request->>'variations_of')::uuid, chain.source_version_id)
         WHERE chain.step < 10
      )
      SELECT made.request->>'style_id' AS style_id
        FROM chain JOIN room_redesigns made ON made.run_id = chain.run_id
       WHERE made.request->>'style_id' IS NOT NULL
       ORDER BY chain.step LIMIT 1`;
    return rows.map((r) => r.style_id);
  }

  private async photos(
    sql: Sql,
    viewerId: string | null,
    professionalId: string,
    styleIds: string[],
    name: string,
  ) {
    const files = await sql<PublicFile[]>`
      SELECT f.id, f.variants, f.variants_meta
        FROM professionals pr
        JOIN users u ON u.id = pr.user_id
        JOIN portfolio_projects pp ON pp.professional_id = pr.id
        JOIN portfolio_images pi ON pi.project_id = pp.id
        JOIN files f ON f.id = pi.file_id
       WHERE pr.id = ${professionalId}
         AND ${sql.unsafe(imagePublicSql('pi', 'f', 'pp', 'pr', 'u'))}
         AND ${notReportedSql(sql, viewerId, 'portfolio_project', 'pp.id')}
         AND ${notReportedSql(sql, viewerId, 'portfolio_image', 'pi.id')}
       ORDER BY EXISTS (SELECT 1 FROM portfolio_project_styles s
                         WHERE s.project_id = pp.id AND s.style_id = ANY(${styleIds}::uuid[])) DESC,
                pp.published_at DESC NULLS LAST, pi.sort_order, pi.id
       LIMIT 3`;
    const out = [];
    for (const f of files) {
      const image = await publicImage(this.storage, f, 'thumb', `Work by ${name}`);
      if (image) out.push(image);
    }
    return out;
  }
}
