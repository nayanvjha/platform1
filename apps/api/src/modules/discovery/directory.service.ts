import { Inject, Injectable } from '@nestjs/common';
import {
  DIRECTORY_BUDGET_LABEL,
  DIRECTORY_LANGUAGE_LABEL,
  DIRECTORY_RATING_MIN_REVIEWS,
  DISCOVERY_PAGE,
  type DirectoryCard,
  type DirectoryFilterKey,
  type DirectoryList,
  type DirectoryQuery,
  type ProBudgetBand,
  type ProfessionalCard,
  type ProfessionalCount,
  type WorkLanguage,
} from '@tatva/contracts';
import { cityInSearch, nobodyInCity, cityName } from '@tatva/core';
import {
  cardMedianReplySql,
  type DbHandle,
  professionalCompleteSql,
  professionalPublicSql,
  REPLY_MIN_SAMPLE,
} from '@tatva/db';
import type { Storage } from '@tatva/storage';
import type { Sql } from 'postgres';
import type { Actor } from '../../common/access/access.guard';
import { ApiError } from '../../common/errors/api-error';
import { decodeCursor, encodeCursor, inputHash } from '../../common/pagination/cursor';
import { ENV, type Env } from '../../config/env';
import { DB, STORAGE } from '../../infra/infra.module';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { loadCards } from './cards';
import { categoryId, localityIds } from './discovery.service';
import { ORDERING_EXPLAINED } from './ordering';
import {
  countMatches,
  type DirectoryFilterV2,
  type DiscoveryFilter,
  pagePositions,
  savedMatchSql,
  setTextThresholds,
} from './query';
import { cardAverage } from '../reviews/aggregate';

/** PostgreSQL `query_canceled` (statement timeout). */
const QUERY_CANCELED = '57014';
const MAX_WHY = 3;

interface Facts {
  id: string;
  budget_bands: string[];
  languages: string[];
  first_reply_median_s: number | null;
  styles: string[] | null;
  areas: string[] | null;
  pincode_hit: boolean;
  price_from_paise: string | number | null;
  price_basis: string | null;
  review_count: number | null;
  rating_avg: number | null;
  saves_matched: number | null;
}

const joinWords = (names: readonly string[]) =>
  names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

const categoryName = async (sql: Sql, id: string): Promise<string | null> => {
  const [c] = await sql<{ name: string }[]>`SELECT name FROM categories WHERE id = ${id}`;
  return c?.name ?? null;
};

/**
 * `POST /professionals/directory` (HZ-06): the one discovery query with the v2 hard filters
 * (budget band, languages, styles, reply time, pincode), each card saying why it is shown in facts
 * from the filters used, its lowest typical price, and its measured reply time. Badges are HZ-11's own route. The published ordering is unchanged unless the member asks to match their own
 * saved ideas, which orders inside the same trade tier and says so; nothing pays to rank. A new route behind
 * `mvx_directory_v2` (404 while off), so the strict list and search shapes stay as installed apps
 * read them. The search text is never logged, echoed or stored.
 */
/** Whether a public business name holds these words as they were typed. */
async function namedSo(sql: Sql, typed: string): Promise<boolean> {
  const [row] = await sql<{ named: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM professionals pr JOIN users u ON u.id = pr.user_id
       WHERE strpos(lower(pr.business_name), lower(${typed.trim()})) > 0
         AND ${sql.unsafe(professionalPublicSql('pr', 'u'))}) AS named`;
  return row?.named ?? false;
}

@Injectable()
export class DirectoryService {
  private readonly cursorKey: Buffer | null;

  constructor(
    @Inject(DB) private readonly db: DbHandle,
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(ENV) env: Env,
    private readonly settings: SettingsService,
    private readonly flags: FeatureFlagsService,
  ) {
    this.cursorKey = env.DISCOVERY_CURSOR_KEY
      ? Buffer.from(env.DISCOVERY_CURSOR_KEY, 'base64')
      : null;
  }

  async directory(
    actor: Actor | undefined,
    body: DirectoryQuery,
  ): Promise<DirectoryList | ProfessionalCount> {
    const on = SETTING.mvxDirectoryV2Features;
    if (!(await this.settings.get(on.key, on.schema)).enabled) throw new ApiError('NOT_FOUND');
    const key = this.cursorKey;
    if (!key) throw new ApiError('SERVICE_UNAVAILABLE');
    const [search, timeouts, gate, reviewsOn] = await Promise.all([
      this.settings.get(SETTING.discoverySearch.key, SETTING.discoverySearch.schema),
      this.settings.get(SETTING.discoveryTimeouts.key, SETTING.discoveryTimeouts.schema),
      this.settings.get(SETTING.mvxProGateFeatures.key, SETTING.mvxProGateFeatures.schema),
      this.flags.isOn('mvx_reviews'),
    ]);
    const viewerId = actor?.kind === 'user' ? actor.userId : null;
    const limit = body.limit ?? DISCOVERY_PAGE.default;
    const q = body.q ?? null;
    const v2: DirectoryFilterV2 = {
      budgetBand: body.budget_band ?? null,
      languages: body.languages ?? [],
      styleIds: body.style_ids ?? [],
      respondsWithinS: body.responds_within ? body.responds_within * 3600 : null,
      pincode: body.pincode ?? null,
      // Ratings are public only while reviews are on, so the filter does nothing until then.
      minRating: reviewsOn ? (body.min_rating ?? null) : null,
      includeNew: body.include_new ?? false,
      matchUserId: body.match_saved ? viewerId : null,
    };
    const city = body.city ?? null;
    const hash = inputHash({
      route: 'directory_v2',
      q,
      category: body.category ?? null,
      locality: body.locality ?? [],
      years_min: body.years_min ?? null,
      // Only when asked, so a page already open keeps its cursor.
      ...(city ? { city } : {}),
      ...v2,
    });
    const after = body.cursor && !body.count_only ? decodeCursor(key, body.cursor, hash) : null;

    return this.read(timeouts.statement_ms, async (sql) => {
      let filter: DiscoveryFilter = {
        categoryId: body.category ? await categoryId(sql, body.category) : null,
        localityIds: body.locality ? await localityIds(sql, body.locality) : [],
        yearsMin: body.years_min ?? null,
        text: q
          ? {
              q,
              similarity: search.similarity_threshold,
              wordSimilarity: search.word_similarity_threshold,
            }
          : null,
        viewerId,
        completeOnly: gate.enabled,
        citySlugs: city ? [city] : null,
        v2,
      };
      if (filter.text) await setTextThresholds(sql, filter.text);
      // "plumber Noida": the words alone match plumbers anywhere, so a city in them is read as the
      // place to work when somebody answers there. A business with those words in its name is not lost.
      const place = q && !city ? cityInSearch(q) : null;
      let nobodyIn: string | null = null;
      if (place && filter.text && !(await namedSo(sql, q!))) {
        const there: DiscoveryFilter = {
          ...filter,
          text: place.rest ? { ...filter.text, q: place.rest } : null,
          citySlugs: place.slugs,
        };
        if ((await countMatches(sql, there)) > 0) filter = there;
        else {
          nobodyIn = cityName(place.slugs[0]!);
          // The city's own name matches nobody then, so what is left is answered from other places:
          // the other words, or the trade when the phone sent "plumber Noida" as Plumber and "noida".
          if (place.rest || filter.categoryId) filter = { ...there, citySlugs: null };
        }
      }
      if (body.count_only) return { count: await countMatches(sql, filter) };

      const { positions, total } = await pagePositions(sql, filter, after, limit);
      const page = positions.slice(0, limit);
      const last = page.at(-1);
      const next_cursor = positions.length > limit && last ? encodeCursor(key, last, hash) : null;
      const cards = await loadCards(
        sql,
        this.storage,
        page.map((p) => p.id),
        filter.viewerId ?? null,
      );
      const facts = await this.facts(
        sql,
        filter,
        cards.map((c) => c.id),
      );
      const category = filter.categoryId ? await categoryName(sql, filter.categoryId) : null;
      const data = cards.map((c) => this.explain(c, facts.get(c.id), filter, category, reviewsOn));
      let meta: DirectoryList['meta'] = null;
      if (!after) {
        const result_count = total ?? (await countMatches(sql, filter));
        meta = {
          ordering_explained: ORDERING_EXPLAINED,
          filter_lines: [
            // The words were answered without their city, so that is said and not left to be found out.
            ...(nobodyIn && data.length > 0 ? [nobodyInCity(nobodyIn)] : []),
            ...(await this.filterLines(sql, filter)),
          ],
          result_count,
          // A city read from the words is not a filter anyone can take off.
          relax: (await this.relax(sql, filter, result_count)).filter(
            (x) => city || x.filter !== 'city',
          ),
          rating_filter: reviewsOn && (await this.anyRated(sql, filter)),
          match_saved: v2.matchUserId !== null,
          capabilities: ['directory_v2'],
        };
      }
      return { data, next_cursor, meta };
    });
  }

  /** The facts behind each card's reasons, price and reply time, for one page of ids. */
  private async facts(sql: Sql, f: DiscoveryFilter, ids: string[]): Promise<Map<string, Facts>> {
    if (ids.length === 0) return new Map();
    const v = f.v2!;
    const rows = await sql<Facts[]>`
      SELECT pr.id, pr.budget_bands, pr.languages,
             ${sql.unsafe(cardMedianReplySql('pr'))} AS first_reply_median_s,
             (SELECT array_agg(st.name ORDER BY st.name)
                FROM professional_styles ps JOIN styles st ON st.id = ps.style_id
               WHERE ps.professional_id = pr.id
                 AND ps.style_id = ANY(${v.styleIds as string[]}::uuid[])) AS styles,
             (SELECT array_agg(l.name ORDER BY l.sort_order, l.name)
                FROM professional_localities pl JOIN localities l ON l.id = pl.locality_id
               WHERE pl.professional_id = pr.id
                 AND pl.locality_id = ANY(${f.localityIds as string[]}::uuid[])) AS areas,
             EXISTS (SELECT 1 FROM professional_pincodes pp
                      WHERE pp.professional_id = pr.id AND pp.pincode = ${v.pincode}) AS pincode_hit,
             (SELECT r.amount_min_paise FROM professional_rates r WHERE r.professional_id = pr.id
               ORDER BY r.amount_min_paise, r.sort_order LIMIT 1) AS price_from_paise,
             (SELECT r.basis FROM professional_rates r WHERE r.professional_id = pr.id
               ORDER BY r.amount_min_paise, r.sort_order LIMIT 1) AS price_basis,
             (SELECT rs.review_count FROM professional_review_stats rs
               WHERE rs.professional_id = pr.id) AS review_count,
             (SELECT rs.rating_avg::float8 FROM professional_review_stats rs
               WHERE rs.professional_id = pr.id) AS rating_avg,
             ${v.matchUserId ? savedMatchSql(sql, v.matchUserId) : sql`NULL`} AS saves_matched
        FROM professionals pr
        JOIN users u ON u.id = pr.user_id
       WHERE pr.id = ANY(${ids}::uuid[])`;
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** Why this card is shown: facts from the filters used, at most three, most specific first. */
  private explain(
    card: ProfessionalCard,
    facts: Facts | undefined,
    f: DiscoveryFilter,
    category: string | null,
    reviewsOn: boolean,
  ): DirectoryCard {
    const v = f.v2!;
    const why: string[] = [];
    const rated = (facts?.review_count ?? 0) >= DIRECTORY_RATING_MIN_REVIEWS;
    if (facts) {
      if (facts.saves_matched) why.push(`Matches ${facts.saves_matched} of your saves`);
      if (v.pincode && facts.pincode_hit) why.push(`Serves ${v.pincode}`);
      if (category)
        why.push(
          card.primary_category.id === f.categoryId
            ? `${card.primary_category.name} is their main trade`
            : `Also works as ${category}`,
        );
      if (facts.areas?.length) why.push(`Works in ${joinWords(facts.areas)}`);
      else if (f.citySlugs?.length) why.push(`Works in ${joinWords(f.citySlugs.map(cityName))}`);
      if (v.budgetBand && facts.budget_bands.includes(v.budgetBand))
        why.push(
          `Takes ${DIRECTORY_BUDGET_LABEL[v.budgetBand as ProBudgetBand].toLowerCase()} projects`,
        );
      const spoken = v.languages.filter((l) => facts.languages.includes(l));
      if (spoken.length)
        why.push(
          `Speaks ${joinWords(spoken.map((l) => DIRECTORY_LANGUAGE_LABEL[l as WorkLanguage]))}`,
        );
      if (facts.styles?.length) why.push(`Style: ${joinWords(facts.styles)}`);
      if (v.minRating !== null)
        why.push(
          rated
            ? `Rated ${facts.rating_avg!.toFixed(1)} from ${facts.review_count} reviews`
            : `Fewer than ${DIRECTORY_RATING_MIN_REVIEWS} reviews so far`,
        );
      if (v.respondsWithinS !== null && facts.first_reply_median_s !== null)
        why.push(`Usually replies within ${v.respondsWithinS / 3600} hours`);
      if (f.yearsMin && card.years_experience !== null)
        why.push(`${card.years_experience} years of experience`);
    }
    const median = facts?.first_reply_median_s ?? null;
    return {
      ...card,
      why: why.slice(0, MAX_WHY),
      price_from_paise: facts?.price_from_paise != null ? Number(facts.price_from_paise) : null,
      price_basis: facts?.price_basis ?? null,
      reply_hours: median === null ? null : Math.max(1, Math.ceil(median / 3600)),
      // Stated only while reviews are on, and the average only from 3 reviews (HZ-05); no published
      // review is a count of 0, never a zero score.
      rating_avg: reviewsOn ? cardAverage(facts?.review_count, facts?.rating_avg) : null,
      review_count: reviewsOn ? (facts?.review_count ?? 0) : null,
    };
  }

  /** How many would show with one filter removed, for each active filter that hides anyone (FR-7). */
  private async relax(sql: Sql, f: DiscoveryFilter, shown: number) {
    const v = f.v2!;
    const without: [DirectoryFilterKey, boolean, DiscoveryFilter][] = [
      ['category', f.categoryId !== null, { ...f, categoryId: null }],
      ['locality', f.localityIds.length > 0, { ...f, localityIds: [] }],
      ['years_min', f.yearsMin !== null, { ...f, yearsMin: null }],
      ['budget_band', v.budgetBand !== null, { ...f, v2: { ...v, budgetBand: null } }],
      ['languages', v.languages.length > 0, { ...f, v2: { ...v, languages: [] } }],
      ['style_ids', v.styleIds.length > 0, { ...f, v2: { ...v, styleIds: [] } }],
      ['min_rating', v.minRating !== null, { ...f, v2: { ...v, minRating: null } }],
      [
        'responds_within',
        v.respondsWithinS !== null,
        { ...f, v2: { ...v, respondsWithinS: null } },
      ],
      ['pincode', v.pincode !== null, { ...f, v2: { ...v, pincode: null } }],
      ['city', !!f.citySlugs?.length, { ...f, citySlugs: null }],
    ];
    const out: { filter: DirectoryFilterKey; count: number }[] = [];
    for (const [filter, active, loose] of without) {
      if (!active) continue;
      const count = await countMatches(sql, loose);
      if (count > shown) out.push({ filter, count });
    }
    return out;
  }

  /** Whether anyone this viewer could be shown has enough reviews for a rating filter. */
  private async anyRated(sql: Sql, f: DiscoveryFilter): Promise<boolean> {
    const [row] = await sql<{ any: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM professional_review_stats rs
          JOIN professionals pr ON pr.id = rs.professional_id
          JOIN users u ON u.id = pr.user_id
         WHERE rs.review_count >= ${DIRECTORY_RATING_MIN_REVIEWS}
           AND ${sql.unsafe(professionalPublicSql('pr', 'u'))}
           ${f.completeOnly ? sql`AND ${sql.unsafe(professionalCompleteSql('pr'))}` : sql``}
      ) AS any`;
    return row?.any ?? false;
  }

  /** One plain line per active filter, under the unchanged published ordering text (FR-6). */
  private async filterLines(sql: Sql, f: DiscoveryFilter): Promise<string[]> {
    const v = f.v2!;
    const lines: string[] = [];
    if (v.matchUserId)
      lines.push('Within the same trade match, profiles closer to your saved ideas come first.');
    const trade = f.categoryId ? await categoryName(sql, f.categoryId) : null;
    if (trade) lines.push(`Trade: ${trade}`);
    if (f.localityIds.length) {
      const rows = await sql<{ name: string }[]>`
        SELECT name FROM localities WHERE id = ANY(${f.localityIds as string[]}::uuid[]) ORDER BY sort_order`;
      lines.push(`Area: ${joinWords(rows.map((r) => r.name))}`);
    }
    if (f.citySlugs?.length) lines.push(`City: ${joinWords(f.citySlugs.map(cityName))}`);
    if (f.yearsMin) lines.push(`At least ${f.yearsMin} years of experience`);
    if (v.pincode) lines.push(`Serves pincode ${v.pincode}`);
    if (v.budgetBand)
      lines.push(`Budget: ${DIRECTORY_BUDGET_LABEL[v.budgetBand as ProBudgetBand]}`);
    if (v.languages.length)
      lines.push(
        `Speaks: ${joinWords(v.languages.map((l) => DIRECTORY_LANGUAGE_LABEL[l as WorkLanguage]))}`,
      );
    if (v.styleIds.length) {
      const rows = await sql<{ name: string }[]>`
        SELECT name FROM styles WHERE id = ANY(${v.styleIds as string[]}::uuid[]) ORDER BY name`;
      lines.push(`Style: ${joinWords(rows.map((r) => r.name))}`);
    }
    if (v.respondsWithinS !== null)
      lines.push(
        `Replies within ${v.respondsWithinS / 3600} hours, measured over ${REPLY_MIN_SAMPLE} or more enquiries`,
      );
    if (v.minRating !== null)
      lines.push(
        `Rated ${v.minRating} or more from ${DIRECTORY_RATING_MIN_REVIEWS} or more reviews${v.includeNew ? ', or new with fewer reviews' : ''}`,
      );
    if (lines.length > (v.matchUserId ? 1 : 0))
      lines.push('Filters only narrow the list; they never change the order.');
    return lines;
  }

  /** A read-only transaction with the discovery statement timeout (D-P8-13); a timeout is 503. */
  private async read<T>(timeoutMs: number, work: (sql: Sql) => Promise<T>): Promise<T> {
    try {
      return (await this.db.sql.begin('read only', async (tx) => {
        await tx`SELECT set_config('statement_timeout', ${String(timeoutMs)}, true)`;
        return work(tx as unknown as Sql);
      })) as T;
    } catch (err) {
      if ((err as { code?: string }).code === QUERY_CANCELED) {
        throw new ApiError('SERVICE_UNAVAILABLE', {}, undefined, { 'Retry-After': '5' });
      }
      throw err;
    }
  }
}
