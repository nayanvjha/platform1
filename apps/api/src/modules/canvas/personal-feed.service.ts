import { Inject, Injectable } from '@nestjs/common';
import {
  type CanvasFeedQuery,
  type FeedWhy,
  type IdeaList,
  type SeeFewerReason,
  type SeeFewerResult,
} from '@tatva/contracts';
import { cityName } from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import { sql, type SQL } from 'drizzle-orm';
import type { Actor } from '../../common/access/access.guard';
import { ServerEventsService } from '../../common/analytics/server-events.service';
import { ApiError } from '../../common/errors/api-error';
import { decodeCursor, encodeCursor, inputHash } from '../../common/pagination/cursor';
import { ENV, type Env } from '../../config/env';
import { DB } from '../../infra/infra.module';
import {
  FEED_WORK_MEM,
  IDEA_COLUMNS,
  IDEA_JOINS,
  ideaConditions,
  reachQuery,
  stylesActiveQuery,
  type IdeaFilters,
  type IdeaRow,
} from '../ideas/ideas.query';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import {
  followsSql,
  hasPicks,
  interleave,
  notNegativeSql,
  PICK_ABOVE,
  scoreSql,
  whyReasons,
  type TasteSignals,
  type WhyReason,
} from './feed-score';

/** FR-9, in the Why panel. */
export const RULE_PERSONAL =
  'Ordered by your picks, then newest work. No one pays to appear in Ideas.';
export const RULE_PUBLISHED = 'Newest work first. No one pays to appear in Ideas.';

const ROOM_LABEL: Record<string, string> = {
  living: 'Living rooms',
  bedroom: 'Bedrooms',
  master_bedroom: 'Master bedrooms',
  kids_bedroom: 'Kids bedrooms',
  kitchen: 'Kitchens',
  dining: 'Dining rooms',
  bathroom: 'Bathrooms',
  balcony: 'Balconies',
  study: 'Study rooms',
  pooja: 'Pooja rooms',
  foyer: 'Foyers',
  utility: 'Utility rooms',
};

type ScoredRow = IdeaRow & { score: number };

/**
 * No filters: personalisation orders only the plain feed; a filtered feed keeps the published order.
 * MB-7's `prefs` scope is not a filter here: personalising replaces it (it would also remove the
 * "Something different" tiles).
 */
const NO_FILTERS: IdeaFilters = {
  rooms: [],
  styles: [],
  category: null,
  localities: [],
  pairsOnly: false,
};

/** The cursor carries both streams' last positions (null: not started). */
interface StreamPos {
  isMain: boolean;
  score: number;
  proNewest: string;
  publishedAt: string;
  id: string;
}

/**
 * PT-02 (TATVA-MVP-EXPERIENCE): the personalised Ideas page and its explanation. The default feed
 * query, its order and its cursor are untouched: this runs beside them, only for a signed-in member
 * with picks, on the plain (unfiltered) Canvas feed, while `features.mvx_feed_personalise` is on.
 *
 * Two disjoint streams over the same `ideas` view, conditions, blocks and hides as the default
 * feed: tiles that match a pick (`PICK_ABOVE`, in tier, score, then published order) and the rest,
 * what is trending first (the Trending rail's own rule), then published order. Every 5th tile comes
 * from the rest (FR-2). Tiles with a room or style the
 * member said "See fewer" to are left out of both. The cursor holds both streams' positions and is
 * bound to the request, not to the picks, so a "See fewer" in mid-scroll never breaks the next page
 * (the exclusion is read live on every page).
 */
@Injectable()
export class PersonalFeedService {
  private readonly cursorKey: Buffer | null;

  constructor(
    @Inject(DB) private readonly db: DbHandle,
    @Inject(ENV) env: Env,
    private readonly settings: SettingsService,
    private readonly events: ServerEventsService,
    private readonly flags: FeatureFlagsService,
  ) {
    this.cursorKey = env.DISCOVERY_CURSOR_KEY
      ? Buffer.from(env.DISCOVERY_CURSOR_KEY, 'base64')
      : null;
  }

  async enabled(): Promise<boolean> {
    const s = SETTING.mvxFeedPersonaliseFeatures;
    return (await this.settings.get(s.key, s.schema)).enabled;
  }

  /** The member's explicit signals: picked rooms and styles, the city, and "See fewer" answers. */
  async signals(userId: string): Promise<TasteSignals> {
    const rows = await this.db.sql<{ axis: string; key: string; negative: boolean }[]>`
      SELECT axis::text AS axis, key, (weight < 0) AS negative FROM user_interests
       WHERE user_id = ${userId} AND axis IN ('room', 'style')
         AND ((source = 'chosen' AND weight > 0) OR weight < 0)`;
    const [prefs] = await this.db.sql<{ city_slug: string | null }[]>`
      SELECT city_slug FROM member_discovery_prefs WHERE user_id = ${userId}`;
    const pick = (axis: string, negative: boolean) =>
      rows.filter((r) => r.axis === axis && r.negative === negative).map((r) => r.key);
    return {
      rooms: pick('room', false),
      styles: pick('style', false),
      city: prefs?.city_slug ?? null,
      negativeRooms: pick('room', true),
      negativeStyles: pick('style', true),
      ...((await this.flags.isOn('mvx_community_follows')) ? { follower: userId } : {}),
    };
  }

  /**
   * The personalised page, or null when the default feed should answer: switch off, a guest, asked
   * for `personalise=0`, any filter set, or no picks (FR-8).
   */
  async page(
    actor: Actor | undefined,
    query: CanvasFeedQuery,
  ): Promise<{ rows: IdeaRow[]; next: string | null; meta: IdeaList['meta'] } | null> {
    if (actor?.kind !== 'user' || query.personalise === '0') return null;
    if (filtered(query) || !(await this.enabled())) return null;
    const key = this.cursorKey;
    if (!key) throw new ApiError('SERVICE_UNAVAILABLE');
    const viewer = actor.userId;
    const signals = await this.signals(viewer);
    if (!hasPicks(signals)) return null;

    const hash = inputHash({ scope: 'canvas-personal', v: 1 });
    let m: StreamPos | null = null;
    let o: StreamPos | null = null;
    let mDone = false;
    if (query.cursor) {
      let pos;
      try {
        pos = decodeCursor(key, query.cursor, hash);
      } catch {
        // A default-feed cursor (the switch went on, or the first picks were made, mid-scroll):
        // the default feed continues its own page; a bad cursor is refused there.
        return null;
      }
      const [md, ...rest] = pos.k;
      mDone = md === 1;
      m = streamPos(rest.slice(0, 5));
      o = streamPos(rest.slice(5, 10));
    }
    const feed = await this.settings.get(SETTING.ideasFeed.key, SETTING.ideasFeed.schema);
    const limit = query.limit ?? feed.page_size;
    const base = sql`${ideaConditions(NO_FILTERS, viewer, null, { hidden: true })}
                     AND ${notNegativeSql(signals)}`;
    const score = scoreSql(signals);
    const t = await this.settings.get(SETTING.ideasTrending.key, SETTING.ideasTrending.schema);
    const reach = reachQuery(t.window_days, t.min_people);
    const rows = await this.db.db.transaction(async (tx) => {
      await tx.execute(FEED_WORK_MEM);
      return (await tx.execute(
        pageQuery(base, score, reach, { done: mDone, matched: m, other: o }, limit),
      )) as unknown as StreamRow[];
    });
    const matched = rows.filter((r) => r.matched);
    const other = rows.filter((r) => !r.matched);
    const laid = interleave(matched, other, limit);
    const lastM = laid.usedMatched > 0 ? matched[laid.usedMatched - 1]! : null;
    const lastO = laid.usedOther > 0 ? other[laid.usedOther - 1]! : null;
    const nextM = lastM ? toPos(lastM) : m;
    const nextO = lastO ? toPos(lastO) : o;
    const moreM = !mDone && matched.length > laid.usedMatched;
    const moreO = other.length > laid.usedOther;
    const next =
      moreM || moreO
        ? encodeCursor(
            key,
            {
              k: [moreM ? 0 : 1, ...posKey(nextM), ...posKey(nextO)],
              id: laid.page.at(-1)!.idea_id,
            },
            hash,
          )
        : null;
    const [active] = (await this.db.db.execute(stylesActiveQuery)) as unknown as {
      active: boolean;
    }[];
    const thin = !query.cursor && matched.length + other.length < feed.thin_supply_min_per_room;
    // MB-7 (21/12 M-03): one `idea_impression` row per page served, as the default feed writes.
    await this.db.db.transaction((tx) =>
      this.events.write(tx, { userId: viewer, role: actor.activeRole }, 'idea_impression', {
        page_size: laid.page.length,
        prefs_active: true,
        widened: false,
        cursor_depth: query.cursor ? 2 : 1,
      }),
    );
    return {
      rows: laid.page,
      next,
      meta: {
        thin_supply: thin,
        styles_active: active?.active === true && !thin,
        scope: null,
        widened: false,
      },
    };
  }

  /** `GET /canvas/feed/why/{ideaId}`: the reasons for one tile, from the member's own picks. */
  async why(userId: string, ideaId: string): Promise<FeedWhy> {
    if (!(await this.enabled())) throw new ApiError('NOT_FOUND');
    const facts = await this.facts(userId, ideaId);
    const signals = await this.signals(userId);
    if (!hasPicks(signals)) {
      return { idea_id: ideaId, personalised: false, reasons: [], rule: RULE_PUBLISHED };
    }
    const reasons = whyReasons(
      {
        room: facts.room,
        styles: facts.styles.map((s) => s.slug),
        inCity: facts.inCity(signals.city),
        followed: signals.follower !== undefined && facts.followed,
      },
      signals,
    );
    return {
      idea_id: ideaId,
      personalised: true,
      reasons: reasons.map((r) => ({ ...r, label: label(r, facts.styles) })),
      rule: RULE_PERSONAL,
    };
  }

  /**
   * FR-4 "See fewer like this". Not my style: weight -1 on each of the tile's styles; Wrong room:
   * -1 on its room (both source `like`, as 0034 declares). Too expensive and Already seen hide the
   * tile only (a budget note waits for a budget signal on ideas). Every answer hides the tile.
   */
  async seeFewer(userId: string, ideaId: string, reason: SeeFewerReason): Promise<SeeFewerResult> {
    if (!(await this.enabled())) throw new ApiError('NOT_FOUND');
    const facts = await this.facts(userId, ideaId);
    const styles = reason === 'not_my_style' ? facts.styles.map((s) => s.slug) : [];
    const room = reason === 'wrong_room' ? facts.room : null;
    if (reason === 'not_my_style' && styles.length === 0) {
      throw new ApiError('VALIDATION_FAILED', { field: 'reason', why: 'no_style' });
    }
    if (reason === 'wrong_room' && room === null) {
      throw new ApiError('VALIDATION_FAILED', { field: 'reason', why: 'no_room' });
    }
    await this.db.db.transaction(async (tx) => {
      const negative = (axis: 'style' | 'room', key: string) =>
        tx.execute(sql`
          INSERT INTO user_interests (user_id, axis, key, weight, source)
          VALUES (${userId}, ${axis}::interest_axis, ${key}, -1, 'like')
          ON CONFLICT (user_id, axis, key, source) DO UPDATE SET weight = -1`);
      for (const s of styles) await negative('style', s);
      if (room) await negative('room', room);
      await tx.execute(sql`
        INSERT INTO studio_hidden (user_id, item_kind, item_id) VALUES (${userId}, 'idea', ${ideaId})
        ON CONFLICT DO NOTHING`);
    });
    return { reason, styles, room, hidden: true };
  }

  /**
   * FR-5 undo of one answer: the tile comes back, and only what that answer wrote is removed (Not
   * my style: the tile's styles; Wrong room: its room), so undoing one never clears another.
   */
  async undoSeeFewer(userId: string, ideaId: string, reason: SeeFewerReason): Promise<void> {
    if (!(await this.enabled())) throw new ApiError('NOT_FOUND');
    const facts = await this.facts(userId, ideaId);
    const keys = [
      ...(reason === 'not_my_style'
        ? facts.styles.map((s) => sql`(axis = 'style' AND key = ${s.slug})`)
        : []),
      ...(reason === 'wrong_room' && facts.room
        ? [sql`(axis = 'room' AND key = ${facts.room})`]
        : []),
    ];
    await this.db.db.transaction(async (tx) => {
      if (keys.length > 0) {
        await tx.execute(sql`
          DELETE FROM user_interests
           WHERE user_id = ${userId} AND source = 'like' AND weight < 0
             AND (${sql.join(keys, sql` OR `)})`);
      }
      await tx.execute(sql`
        DELETE FROM studio_hidden WHERE user_id = ${userId} AND item_kind = 'idea' AND item_id = ${ideaId}`);
    });
  }

  /** One visible tile's facts (blocks apply; a hidden tile stays answerable for its undo). */
  private async facts(userId: string, ideaId: string) {
    const [row] = (await this.db.db.execute(sql`
      SELECT i.room_type::text AS room_type,
             (SELECT json_agg(json_build_object('slug', st.slug::text, 'name', st.name) ORDER BY st.sort_order, st.name)
                FROM portfolio_project_styles ps JOIN styles st ON st.id = ps.style_id
               WHERE ps.project_id = i.project_id AND st.status = 'active') AS styles,
             (SELECT l.city_slug FROM localities l WHERE l.id = i.locality_id) AS locality_city,
             (SELECT array_agg(DISTINCT l.city_slug) FROM professional_localities pl
                JOIN localities l ON l.id = pl.locality_id
               WHERE pl.professional_id = i.professional_id) AS pro_cities,
             ${followsSql(userId)} AS followed
        FROM ideas i
       WHERE i.idea_id = ${ideaId} AND ${ideaConditions(NO_FILTERS, userId, null)}`)) as unknown as {
      room_type: string | null;
      styles: { slug: string; name: string }[] | null;
      locality_city: string | null;
      pro_cities: string[] | null;
      followed: boolean;
    }[];
    if (!row) throw new ApiError('NOT_FOUND');
    return {
      room: row.room_type,
      styles: row.styles ?? [],
      followed: row.followed,
      inCity: (city: string | null) =>
        city !== null && (row.locality_city === city || (row.pro_cities ?? []).includes(city)),
    };
  }
}

function filtered(q: CanvasFeedQuery): boolean {
  return Boolean(
    q.room?.length ||
    q.style?.length ||
    q.category ||
    q.locality?.length ||
    q.city ||
    q.pairs_only ||
    q.home_type ||
    q.budget ||
    q.room_size ||
    q.studio_category,
  );
}

function label(r: WhyReason, styles: { slug: string; name: string }[]): string {
  switch (r.code) {
    case 'style':
      return `Because you like ${styles.find((s) => s.slug === r.value)?.name ?? r.value}`;
    case 'room':
      return `Because you like ${ROOM_LABEL[r.value ?? ''] ?? 'this room'}`;
    case 'followed':
      return 'From a professional you follow';
    case 'city':
      return r.value ? `In your city, ${cityName(r.value)}` : 'In your city';
    case 'different':
      return 'Something different';
  }
}

const ORDER_MATCHED = sql.raw(
  'ORDER BY i.is_main DESC, i.score DESC, i.pro_newest DESC, i.published_at DESC, i.idea_id DESC',
);
// FR-2: "Something different" comes from the trending list; with nothing trending, newest first.
const ORDER_OTHER = sql.raw(
  'ORDER BY i.reach DESC, i.is_main DESC, i.pro_newest DESC, i.published_at DESC, i.idea_id DESC',
);

const PICK = sql.raw(String(PICK_ABOVE));

type StreamRow = ScoredRow & { matched: boolean };

/**
 * Both streams' pages (limit + 1 rows each) after their last positions, from one read: every idea
 * is scored once, however many streams are read. A tile's `score` is its match score in the matched
 * stream, and how many people it reached in the other.
 */
function pageQuery(
  base: SQL,
  score: SQL,
  /** The rest's trending counts. */
  reach: SQL,
  after: { done: boolean; matched: StreamPos | null; other: StreamPos | null },
  limit: number,
): SQL {
  const m = after.matched;
  const o = after.other;
  const afterMatched = m
    ? sql`AND (i.is_main, i.score, i.pro_newest, i.published_at, i.idea_id)
               < (${m.isMain}, ${m.score}::int, ${m.proNewest}::timestamptz,
                  ${m.publishedAt}::timestamptz, ${m.id}::uuid)`
    : sql``;
  // A position written before the counts were used holds a score of 0 or less.
  const afterOther = o
    ? sql`AND (i.reach, i.is_main, i.pro_newest, i.published_at, i.idea_id)
               < (${Math.max(0, o.score)}::int, ${o.isMain}, ${o.proNewest}::timestamptz,
                  ${o.publishedAt}::timestamptz, ${o.id}::uuid)`
    : sql``;
  const other = sql`
      SELECT * FROM (
        SELECT s.*, coalesce(r.people, 0)::int AS reach
          FROM scored s LEFT JOIN reach r ON r.idea_id = s.idea_id
         WHERE s.score <= ${PICK}
      ) i WHERE TRUE ${afterOther}
       ${ORDER_OTHER}
       LIMIT ${limit + 1}`;
  const matched = sql`
      SELECT i.*, 0 AS reach FROM scored i WHERE i.score > ${PICK} ${afterMatched}
       ${ORDER_MATCHED}
       LIMIT ${limit + 1}`;
  return sql`
    WITH reach AS (${reach}),
    scored AS MATERIALIZED (
      SELECT i.*, ${score}::int AS score FROM ideas i WHERE ${base}
    ), page AS (
      ${after.done ? sql`${other}` : sql`(${matched}) UNION ALL (${other})`}
    )
    SELECT ${IDEA_COLUMNS}, (i.score > ${PICK}) AS matched,
           CASE WHEN i.score > ${PICK} THEN i.score ELSE i.reach END AS score, 0 AS total
      FROM page i ${IDEA_JOINS}
     ORDER BY (i.score > ${PICK}) DESC, i.reach DESC, i.is_main DESC,
              CASE WHEN i.score > ${PICK} THEN i.score ELSE 0 END DESC, i.pro_newest DESC, i.published_at DESC, i.idea_id DESC`;
}

function toPos(r: ScoredRow): StreamPos {
  return {
    isMain: r.is_main,
    score: Number(r.score),
    proNewest: r.pro_newest_k,
    publishedAt: r.published_k,
    id: r.idea_id,
  };
}

function posKey(p: StreamPos | null): (string | number | null)[] {
  return p
    ? [p.isMain ? 1 : 0, p.score, p.proNewest, p.publishedAt, p.id]
    : [null, null, null, null, null];
}

function streamPos(k: unknown[]): StreamPos | null {
  const [isMain, score, proNewest, publishedAt, id] = k;
  if (isMain === null || isMain === undefined) return null;
  if (
    typeof isMain !== 'number' ||
    typeof score !== 'number' ||
    typeof proNewest !== 'string' ||
    typeof publishedAt !== 'string' ||
    typeof id !== 'string'
  ) {
    throw new ApiError('INVALID_CURSOR');
  }
  return { isMain: isMain === 1, score, proNewest, publishedAt, id };
}
