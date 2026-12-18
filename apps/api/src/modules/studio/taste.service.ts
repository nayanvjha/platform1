import { Inject, Injectable } from '@nestjs/common';
import {
  TASTE_MAX_PICKS,
  TASTE_MIN_PICKS,
  TASTE_ROOMS,
  type PutTaste,
  type TasteOptions,
  type TasteProfile,
  type TasteRoom,
  type TasteView,
} from '@tatva/contracts';
import { cityName } from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import { sql, type SQL } from 'drizzle-orm';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';

/** FR-7: a skipped member sees the Ideas card at most once a week. */
export const TASTE_CARD_INTERVAL_DAYS = 7;

/** The `user_interests` axis each picked list is stored on (source `chosen`, weight 1). */
const AXIS = { rooms: 'room', styles: 'style', trades: 'category' } as const;
type ListKey = keyof typeof AXIS;

interface PrefsRow {
  city_slug: string | null;
  budget_band: TasteProfile['budget_band'];
  role_hint: TasteProfile['role'];
  onboarding: TasteProfile['onboarding'];
  show_card: boolean;
}

/**
 * PT-01 (TATVA-MVP-EXPERIENCE): the member's taste. Rooms, styles and trades are `user_interests`
 * rows (source `chosen`, weight 1; axes room, style, category; keys are the room value or the style
 * or category slug). The city, budget feel, role and first-run state are one `member_discovery_prefs`
 * row (0216). Only the member's own rows are read or written; nothing here is ever shown to anyone
 * else. The ST-05 Interests rows (materials, colours) and MB-7's `homeowner_profiles` columns are
 * never touched, so the older Interests screen keeps working beside this one. A style or trade
 * retired after it was picked drops out on read with no error. 404 while
 * `features.mvx_taste_onboarding` is off.
 */
@Injectable()
export class TasteService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly settings: SettingsService,
  ) {}

  async enabled(): Promise<boolean> {
    const s = SETTING.mvxTasteOnboardingFeatures;
    return (await this.settings.get(s.key, s.schema)).enabled;
  }

  private async assertOn(): Promise<void> {
    if (!(await this.enabled())) throw new ApiError('NOT_FOUND');
  }

  async get(userId: string): Promise<TasteView> {
    await this.assertOn();
    const [taste, options] = await Promise.all([this.profile(userId), this.options()]);
    return { taste, options };
  }

  /** The stored taste; also read by the personalised feed (PT-02). */
  async profile(userId: string): Promise<TasteProfile> {
    const picks = await this.db.sql<{ axis: string; key: string }[]>`
      SELECT ui.axis::text AS axis, ui.key
        FROM user_interests ui
       WHERE ui.user_id = ${userId} AND ui.source = 'chosen' AND ui.weight > 0
         AND (ui.axis = 'room'
              OR (ui.axis = 'style' AND EXISTS (SELECT 1 FROM styles s
                                                 WHERE s.slug = ui.key AND s.status = 'active'))
              OR (ui.axis = 'category' AND EXISTS (SELECT 1 FROM categories c
                                                    WHERE c.slug = ui.key AND c.status = 'active')))
       ORDER BY ui.axis, ui.key`;
    const negatives = await this.db.sql<{ axis: string; key: string }[]>`
      SELECT axis::text AS axis, key FROM user_interests
       WHERE user_id = ${userId} AND weight < 0 AND axis IN ('room', 'style')
       ORDER BY axis, key`;
    const neg = (axis: string) => [
      ...new Set(negatives.filter((n) => n.axis === axis).map((n) => n.key)),
    ];
    const of = (axis: string) => picks.filter((p) => p.axis === axis).map((p) => p.key);
    const rooms = of('room').filter((r): r is TasteRoom =>
      (TASTE_ROOMS as readonly string[]).includes(r),
    );
    const [prefs] = await this.db.sql<PrefsRow[]>`
      SELECT city_slug, budget_band, role_hint, onboarding,
             (onboarding = 'skipped' AND card_dismissed_at IS NULL
              AND (card_shown_at IS NULL
                   OR card_shown_at < now() - make_interval(days => ${TASTE_CARD_INTERVAL_DAYS})))
               AS show_card
        FROM member_discovery_prefs WHERE user_id = ${userId}`;
    return {
      rooms,
      styles: of('style'),
      trades: of('category'),
      city_slug: prefs?.city_slug ?? null,
      city_name: prefs?.city_slug ? cityName(prefs.city_slug) : null,
      budget_band: prefs?.budget_band ?? null,
      role: prefs?.role_hint ?? null,
      onboarding: prefs?.onboarding ?? null,
      show_card: prefs?.show_card === true,
      see_fewer: { styles: neg('style'), rooms: neg('room') },
    };
  }

  /** What can be picked: 12 rooms, the active styles with their swatches, trades and cities. */
  async options(): Promise<TasteOptions> {
    const [styles, trades, cities] = await Promise.all([
      this.db.sql<{ slug: string; name: string; swatch: unknown }[]>`
        SELECT slug::text AS slug, name, spec -> 'swatch' AS swatch
          FROM styles WHERE status = 'active' ORDER BY sort_order, name`,
      this.db.sql<{ slug: string; name: string }[]>`
        SELECT slug, name FROM categories WHERE status = 'active' ORDER BY sort_order, name`,
      this.db.sql<{ slug: string }[]>`
        SELECT DISTINCT city_slug AS slug FROM localities WHERE active ORDER BY city_slug`,
    ]);
    return {
      rooms: [...TASTE_ROOMS],
      styles: styles.map((s) => ({
        slug: s.slug,
        name: s.name,
        swatch: Array.isArray(s.swatch)
          ? s.swatch.filter((c): c is string => typeof c === 'string').slice(0, 4)
          : [],
      })),
      trades,
      cities: cities.map((c) => ({ slug: c.slug, name: cityName(c.slug) })),
    };
  }

  async put(userId: string, body: PutTaste): Promise<TasteView> {
    await this.assertOn();
    const lists: Partial<Record<ListKey, string[]>> = {};
    for (const key of Object.keys(AXIS) as ListKey[]) {
      const sent = body[key];
      if (sent !== undefined) lists[key] = [...new Set<string>(sent)];
    }
    // FR-1: a skipped step stores no picks, whatever else came with it.
    if (body.onboarding === 'skipped') {
      delete lists.rooms;
      delete lists.styles;
      delete lists.trades;
    }

    await this.db.db.transaction(async (tx) => {
      const run = (q: SQL) => tx.execute(q) as unknown as Promise<Record<string, unknown>[]>;
      if (lists.rooms !== undefined || lists.styles !== undefined) {
        const stored = (await run(sql`
          SELECT axis::text AS axis, count(*)::int AS n FROM user_interests
           WHERE user_id = ${userId} AND source = 'chosen' AND axis IN ('room', 'style')
           GROUP BY axis`)) as { axis: string; n: number }[];
        const count = (key: 'rooms' | 'styles') =>
          lists[key]?.length ?? stored.find((r) => r.axis === AXIS[key])?.n ?? 0;
        const total = count('rooms') + count('styles');
        if (total !== 0 && (total < TASTE_MIN_PICKS || total > TASTE_MAX_PICKS)) {
          throw new ApiError('VALIDATION_FAILED', {
            field: 'picks',
            min: TASTE_MIN_PICKS,
            max: TASTE_MAX_PICKS,
            got: total,
          });
        }
      }
      if (lists.styles?.length) {
        await this.assertKnown(
          run,
          'styles',
          lists.styles,
          sql`
          SELECT slug::text AS slug FROM styles
           WHERE status = 'active' AND slug::text IN (${list(lists.styles)})`,
        );
      }
      if (lists.trades?.length) {
        await this.assertKnown(
          run,
          'trades',
          lists.trades,
          sql`
          SELECT slug FROM categories
           WHERE status = 'active' AND slug IN (${list(lists.trades)})`,
        );
      }
      if (body.city_slug) {
        await this.assertKnown(
          run,
          'city_slug',
          [body.city_slug],
          sql`
          SELECT DISTINCT city_slug AS slug FROM localities
           WHERE active AND city_slug = ${body.city_slug}`,
        );
      }

      for (const key of Object.keys(AXIS) as ListKey[]) {
        const keys = lists[key];
        if (keys === undefined) continue;
        const axis = AXIS[key];
        await run(sql`
          DELETE FROM user_interests
           WHERE user_id = ${userId} AND source = 'chosen' AND axis = ${axis}::interest_axis`);
        if (keys.length > 0) {
          await run(sql`
            INSERT INTO user_interests (user_id, axis, key, weight, source)
            SELECT ${userId}::uuid, ${axis}::interest_axis, k, 1, 'chosen'
              FROM unnest(${pgArray(keys)}::text[]) AS k
            ON CONFLICT (user_id, axis, key, source) DO UPDATE SET weight = 1`);
        }
      }

      const undo = body.undo_see_fewer;
      const undoKeys = [
        ...(undo?.styles ?? []).map((k) => sql`(axis = 'style' AND key = ${k})`),
        ...(undo?.rooms ?? []).map((k) => sql`(axis = 'room' AND key = ${k})`),
      ];
      if (undoKeys.length > 0) {
        await run(sql`
          DELETE FROM user_interests
           WHERE user_id = ${userId} AND weight < 0 AND (${sql.join(undoKeys, sql` OR `)})`);
      }

      const set: SQL[] = [];
      if (body.city_slug !== undefined) set.push(sql`city_slug = ${body.city_slug}`);
      if (body.budget_band !== undefined) set.push(sql`budget_band = ${body.budget_band}`);
      if (body.role !== undefined) set.push(sql`role_hint = ${body.role}`);
      if (body.onboarding !== undefined) set.push(sql`onboarding = ${body.onboarding}`);
      if (body.card_shown === true) set.push(sql`card_shown_at = now()`);
      if (body.dismiss_card === true) set.push(sql`card_dismissed_at = now()`);
      if (set.length > 0) {
        await run(sql`
          INSERT INTO member_discovery_prefs (user_id) VALUES (${userId})
          ON CONFLICT (user_id) DO NOTHING`);
        await run(sql`
          UPDATE member_discovery_prefs SET ${sql.join(set, sql`, `)} WHERE user_id = ${userId}`);
      }
    });
    return this.get(userId);
  }

  /**
   * FR-4 "Reset my taste": hard-deletes every chosen interest (rooms, styles, trades, and the ST-05
   * materials and colours too: AC-3 counts every `chosen` row), every "See fewer" answer (PT-02) and
   * the discovery preferences. The step is then counted as skipped (a row with nothing else in it),
   * so the weekly card in Ideas returns rather than the whole first-run step.
   */
  async reset(userId: string): Promise<TasteView> {
    await this.assertOn();
    await this.db.db.transaction(async (tx) => {
      await tx.execute(sql`
        DELETE FROM user_interests
         WHERE user_id = ${userId} AND (source = 'chosen' OR weight < 0)`);
      await tx.execute(sql`DELETE FROM member_discovery_prefs WHERE user_id = ${userId}`);
      await tx.execute(sql`
        INSERT INTO member_discovery_prefs (user_id, onboarding) VALUES (${userId}, 'skipped')`);
    });
    return this.get(userId);
  }

  private async assertKnown(
    run: (q: SQL) => Promise<Record<string, unknown>[]>,
    field: string,
    wanted: string[],
    query: SQL,
  ): Promise<void> {
    const rows = (await run(query)) as { slug: string }[];
    const ok = new Set(rows.map((r) => r.slug));
    const missing = wanted.filter((w) => !ok.has(w));
    if (missing.length > 0) throw new ApiError('VALIDATION_FAILED', { field, unknown: missing });
  }
}

const list = (values: readonly string[]): SQL =>
  sql.join(
    values.map((v) => sql`${v}`),
    sql`, `,
  );

/** A text[] literal for `unnest`, quoted so any slug is safe. */
function pgArray(values: readonly string[]): string {
  return `{${values.map((v) => `"${v.replace(/["\\]/g, '\\$&')}"`).join(',')}}`;
}
