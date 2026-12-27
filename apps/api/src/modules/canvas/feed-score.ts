import { sql, type SQL } from 'drizzle-orm';

/**
 * PT-02 (TATVA-MVP-EXPERIENCE): the personalised Ideas order, deterministic code over explicit
 * choices only (the member's picked rooms, styles and city, and their "See fewer" answers). No model
 * reads a member's behaviour, and saves or dwell time are never read (OD-07, counsel, is open).
 *
 * FR-1 weights. `follow` counts only for a member with `follower` set (PT-09, while
 * `mvx_community_follows` is on). A tile with a room or style the member said "See fewer" to is left out of the feed
 * entirely (stronger than the -5 penalty, so 0 tiles of it appear in the next 50 even on thin supply
 * and with a cursor issued before the tap: AC-2). The TS scorer and the SQL expression share these
 * numbers; `feed-score.test.ts` asserts they agree.
 */
export const FEED_WEIGHTS = { room: 3, style: 2, follow: 2, city: 1, negative: -5 } as const;

/**
 * A tile counts as one of the member's picks above this score: a room, a style or a followed
 * professional. The city alone does not. Where most of the work is in one city, it would make every
 * tile a match and leave nothing for "Something different" (FR-2).
 */
export const PICK_ABOVE = FEED_WEIGHTS.city;

/** FR-2: every 5th tile of a page comes from outside the picks ("Something different"). */
export const VARIETY_EVERY = 5;

/** The member's explicit signals. Negative wins over a pick for the same key. */
export interface TasteSignals {
  rooms: readonly string[];
  styles: readonly string[];
  city: string | null;
  negativeRooms: readonly string[];
  negativeStyles: readonly string[];
  /** PT-09: whose follows count; absent while `mvx_community_follows` is off. */
  follower?: string;
}

/** What a tile offers the scorer. */
export interface TileFacts {
  room: string | null;
  styles: readonly string[];
  inCity: boolean;
  followed: boolean;
}

export type WhyCode = 'style' | 'room' | 'followed' | 'city' | 'different';

/** The picks that still count once negatives are taken out (a "See fewer" beats a pick). */
export function effective(s: TasteSignals): TasteSignals {
  const negR = new Set(s.negativeRooms);
  const negS = new Set(s.negativeStyles);
  return {
    ...s,
    rooms: [...new Set(s.rooms)].filter((r) => !negR.has(r)).sort(),
    styles: [...new Set(s.styles)].filter((x) => !negS.has(x)).sort(),
    negativeRooms: [...negR].sort(),
    negativeStyles: [...negS].sort(),
  };
}

/** Personalisation applies only when at least one pick counts (FR-8). */
export function hasPicks(s: TasteSignals): boolean {
  const e = effective(s);
  return e.rooms.length > 0 || e.styles.length > 0;
}

/** True when the tile carries a room or style the member asked to see fewer of. */
export function isNegative(t: TileFacts, s: TasteSignals): boolean {
  return (
    (t.room !== null && s.negativeRooms.includes(t.room)) ||
    t.styles.some((x) => s.negativeStyles.includes(x))
  );
}

/** FR-1 score of one tile. */
export function scoreTile(t: TileFacts, signals: TasteSignals): number {
  const s = effective(signals);
  let score = 0;
  if (t.room !== null && s.rooms.includes(t.room)) score += FEED_WEIGHTS.room;
  if (t.styles.some((x) => s.styles.includes(x))) score += FEED_WEIGHTS.style;
  if (t.followed) score += FEED_WEIGHTS.follow;
  if (t.inCity && s.city !== null) score += FEED_WEIGHTS.city;
  if (isNegative(t, s)) score += FEED_WEIGHTS.negative;
  return score;
}

/** One reason line for the Why panel. */
export interface WhyReason {
  code: WhyCode;
  /** The style slug or room value the reason names; null for the others. */
  value: string | null;
}

/**
 * FR-3: at most two reasons, strongest first (style, room, followed, city); a tile with no style,
 * room or followed professional is "Something different", as it is in the feed (`PICK_ABOVE`).
 */
export function whyReasons(t: TileFacts, signals: TasteSignals): WhyReason[] {
  const s = effective(signals);
  const out: WhyReason[] = [];
  const style = t.styles.find((x) => s.styles.includes(x));
  if (style) out.push({ code: 'style', value: style });
  if (t.room !== null && s.rooms.includes(t.room)) out.push({ code: 'room', value: t.room });
  if (t.followed) out.push({ code: 'followed', value: null });
  if (out.length === 0) out.push({ code: 'different', value: null });
  if (t.inCity && s.city !== null) out.push({ code: 'city', value: s.city });
  return out.slice(0, 2);
}

/**
 * FR-2: lays a page out from the two streams. Slots 5, 10, 15 and 20 take the next "different"
 * tile, the rest the next matching tile; when one stream runs dry the other fills in. Returns the
 * page and how many of each stream it used, so the cursor can continue both.
 */
export function interleave<T>(
  matched: readonly T[],
  other: readonly T[],
  size: number,
  every = VARIETY_EVERY,
): { page: T[]; usedMatched: number; usedOther: number } {
  const page: T[] = [];
  let m = 0;
  let o = 0;
  while (page.length < size && (m < matched.length || o < other.length)) {
    const wantOther = (page.length + 1) % every === 0;
    if ((wantOther && o < other.length) || m >= matched.length) page.push(other[o++]!);
    else page.push(matched[m++]!);
  }
  return { page, usedMatched: m, usedOther: o };
}

const list = (values: readonly string[]): SQL =>
  sql.join(
    values.map((v) => sql`${v}`),
    sql`, `,
  );

/** The tile's project has one of these active styles (by slug). Over the view alias `i`. */
function hasStyle(slugs: readonly string[]): SQL {
  return sql`EXISTS (SELECT 1 FROM portfolio_project_styles ps JOIN styles st ON st.id = ps.style_id
                      WHERE ps.project_id = i.project_id AND st.status = 'active'
                        AND st.slug::text IN (${list(slugs)}))`;
}

/** The project is in the city, or its professional serves an area of it. */
function inCity(city: string): SQL {
  return sql`(EXISTS (SELECT 1 FROM localities l WHERE l.id = i.locality_id AND l.city_slug = ${city})
           OR EXISTS (SELECT 1 FROM professional_localities pl JOIN localities l ON l.id = pl.locality_id
                       WHERE pl.professional_id = i.professional_id AND l.city_slug = ${city}))`;
}

/** The member follows the tile's professional (PT-09). Over the view alias `i`. */
export const followsSql = (userId: string): SQL =>
  sql`EXISTS (SELECT 1 FROM follows fw WHERE fw.follower_user_id = ${userId}
                 AND fw.target_kind = 'professional' AND fw.target_id = i.professional_id)`;

/** FR-1 as one SQL integer over the view alias `i`. */
export function scoreSql(signals: TasteSignals): SQL {
  const s = effective(signals);
  const terms: SQL[] = [sql`0`];
  if (s.rooms.length > 0) {
    terms.push(
      sql`(CASE WHEN i.room_type::text IN (${list(s.rooms)}) THEN ${sql.raw(String(FEED_WEIGHTS.room))} ELSE 0 END)`,
    );
  }
  if (s.styles.length > 0) {
    terms.push(
      sql`(CASE WHEN ${hasStyle(s.styles)} THEN ${sql.raw(String(FEED_WEIGHTS.style))} ELSE 0 END)`,
    );
  }
  if (s.follower) {
    terms.push(
      sql`(CASE WHEN ${followsSql(s.follower)} THEN ${sql.raw(String(FEED_WEIGHTS.follow))} ELSE 0 END)`,
    );
  }
  if (s.city !== null) {
    terms.push(
      sql`(CASE WHEN ${inCity(s.city)} THEN ${sql.raw(String(FEED_WEIGHTS.city))} ELSE 0 END)`,
    );
  }
  return sql`(${sql.join(terms, sql` + `)})`;
}

/** The tile carries none of the rooms or styles the member asked to see fewer of (AC-2). */
export function notNegativeSql(signals: TasteSignals): SQL {
  const s = effective(signals);
  const parts: SQL[] = [sql`TRUE`];
  if (s.negativeRooms.length > 0) {
    parts.push(sql`(i.room_type IS NULL OR i.room_type::text NOT IN (${list(s.negativeRooms)}))`);
  }
  if (s.negativeStyles.length > 0) parts.push(sql`NOT ${hasStyle(s.negativeStyles)}`);
  return sql.join(parts, sql` AND `);
}
