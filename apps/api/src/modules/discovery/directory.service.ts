import { Inject, Injectable } from '@nestjs/common';
import {
  DIRECTORY_BUDGET_LABEL,
  DIRECTORY_LANGUAGE_LABEL,
  DISCOVERY_PAGE,
  type DirectoryCard,
  type DirectoryList,
  type DirectoryQuery,
  type ProBudgetBand,
  type ProfessionalCard,
  type ProfessionalCount,
  type WorkLanguage,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import type { Storage } from '@tatva/storage';
import type { Sql } from 'postgres';
import type { Actor } from '../../common/access/access.guard';
import { ApiError } from '../../common/errors/api-error';
import { decodeCursor, encodeCursor, inputHash } from '../../common/pagination/cursor';
import { ENV, type Env } from '../../config/env';
import { DB, STORAGE } from '../../infra/infra.module';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { loadCards } from './cards';
import { categoryId, localityIds } from './discovery.service';
import { ORDERING_EXPLAINED } from './ordering';
import {
  countMatches,
  type DirectoryFilterV2,
  type DiscoveryFilter,
  pagePositions,
  REPLY_FILTER_MIN_SAMPLE,
  setTextThresholds,
} from './query';

/** PostgreSQL `query_canceled` (statement timeout). */
const QUERY_CANCELED = '57014';
const MAX_WHY = 3;

interface Facts {
  id: string;
  budget_bands: string[];
  languages: string[];
  first_reply_median_s: number | null;
  first_reply_sample_size: number;
  styles: string[] | null;
  areas: string[] | null;
  pincode_hit: boolean;
  price_from_paise: string | number | null;
  price_basis: string | null;
  checked: string[] | null;
}

const BADGE: Record<string, string> = {
  coa: 'COA registration checked by Tatva',
  gstin: 'GST registration checked by Tatva',
};

const joinWords = (names: readonly string[]) =>
  names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/**
 * `POST /professionals/directory` (HZ-06): the one discovery query with the v2 hard filters
 * (budget band, languages, styles, reply time, pincode), each card saying why it is shown in facts
 * from the filters used, its lowest typical price, its measured reply time and the claims Tatva
 * staff checked. The published ordering is unchanged; nothing pays to rank. A new route behind
 * `mvx_directory_v2` (404 while off), so the strict list and search shapes stay as installed apps
 * read them. The search text is never logged, echoed or stored.
 */
@Injectable()
export class DirectoryService {
  private readonly cursorKey: Buffer | null;

  constructor(
    @Inject(DB) private readonly db: DbHandle,
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(ENV) env: Env,
    private readonly settings: SettingsService,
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
    const [search, timeouts, claimsOn] = await Promise.all([
      this.settings.get(SETTING.discoverySearch.key, SETTING.discoverySearch.schema),
      this.settings.get(SETTING.discoveryTimeouts.key, SETTING.discoveryTimeouts.schema),
      this.settings.get(SETTING.mvxProClaimsFeatures.key, SETTING.mvxProClaimsFeatures.schema),
    ]);
    const limit = body.limit ?? DISCOVERY_PAGE.default;
    const q = body.q ?? null;
    const v2: DirectoryFilterV2 = {
      budgetBand: body.budget_band ?? null,
      languages: body.languages ?? [],
      styleIds: body.style_ids ?? [],
      respondsWithinS: body.responds_within ? body.responds_within * 3600 : null,
      pincode: body.pincode ?? null,
    };
    const hash = inputHash({
      route: 'directory_v2',
      q,
      category: body.category ?? null,
      locality: body.locality ?? [],
      years_min: body.years_min ?? null,
      ...v2,
    });
    const after = body.cursor && !body.count_only ? decodeCursor(key, body.cursor, hash) : null;

    return this.read(timeouts.statement_ms, async (sql) => {
      const filter: DiscoveryFilter = {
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
        viewerId: actor?.kind === 'user' ? actor.userId : null,
        v2,
      };
      if (filter.text) await setTextThresholds(sql, filter.text);
      if (body.count_only) return { count: await countMatches(sql, filter) };

      const { positions, total } = await pagePositions(sql, filter, after, limit);
      const page = positions.slice(0, limit);
      const last = page.at(-1);
      const next_cursor = positions.length > limit && last ? encodeCursor(key, last, hash) : null;
      const cards = await loadCards(
        sql,
        this.storage,
        page.map((p) => p.id),
      );
      const facts = await this.facts(
        sql,
        filter,
        cards.map((c) => c.id),
      );
      const data = cards.map((c) => this.explain(c, facts.get(c.id), filter, claimsOn.enabled));
      const meta = after
        ? null
        : {
            ordering_explained: ORDERING_EXPLAINED,
            filter_lines: await this.filterLines(sql, filter),
            result_count: total ?? (await countMatches(sql, filter)),
          };
      return { data, next_cursor, meta };
    });
  }

  /** The facts behind each card's reasons, price, reply time and badges, for one page of ids. */
  private async facts(sql: Sql, f: DiscoveryFilter, ids: string[]): Promise<Map<string, Facts>> {
    if (ids.length === 0) return new Map();
    const v = f.v2!;
    const rows = await sql<Facts[]>`
      SELECT pr.id, pr.budget_bands, pr.languages, pr.first_reply_median_s, pr.first_reply_sample_size,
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
             (SELECT array_agg(c.kind ORDER BY c.kind) FROM professional_claims c
               WHERE c.professional_id = pr.id AND c.state = 'verified'
                 AND c.kind IN ('coa', 'gstin')) AS checked
        FROM professionals pr
       WHERE pr.id = ANY(${ids}::uuid[])`;
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** Why this card is shown: facts from the filters used, at most three, most specific first. */
  private explain(
    card: ProfessionalCard,
    facts: Facts | undefined,
    f: DiscoveryFilter,
    claimsOn: boolean,
  ): DirectoryCard {
    const v = f.v2!;
    const why: string[] = [];
    if (facts) {
      if (v.pincode && facts.pincode_hit) why.push(`Serves ${v.pincode}`);
      if (f.categoryId && card.primary_category.id === f.categoryId)
        why.push(`${card.primary_category.name} is their main trade`);
      if (facts.areas?.length) why.push(`Works in ${joinWords(facts.areas)}`);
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
      if (v.respondsWithinS !== null && facts.first_reply_median_s !== null)
        why.push(`Usually replies within ${v.respondsWithinS / 3600} hours`);
    }
    const measured =
      facts &&
      facts.first_reply_median_s !== null &&
      facts.first_reply_sample_size >= REPLY_FILTER_MIN_SAMPLE;
    return {
      ...card,
      why: why.slice(0, MAX_WHY),
      price_from_paise: facts?.price_from_paise != null ? Number(facts.price_from_paise) : null,
      price_basis: facts?.price_basis ?? null,
      reply_hours: measured ? Math.max(1, Math.ceil(facts.first_reply_median_s! / 3600)) : null,
      badges: claimsOn ? (facts?.checked ?? []).map((k) => BADGE[k]!).filter(Boolean) : [],
    };
  }

  /** One plain line per active filter, under the unchanged published ordering text (FR-6). */
  private async filterLines(sql: Sql, f: DiscoveryFilter): Promise<string[]> {
    const v = f.v2!;
    const lines: string[] = [];
    if (f.categoryId) {
      const [c] = await sql<
        { name: string }[]
      >`SELECT name FROM categories WHERE id = ${f.categoryId}`;
      if (c) lines.push(`Trade: ${c.name}`);
    }
    if (f.localityIds.length) {
      const rows = await sql<{ name: string }[]>`
        SELECT name FROM localities WHERE id = ANY(${f.localityIds as string[]}::uuid[]) ORDER BY sort_order`;
      lines.push(`Area: ${joinWords(rows.map((r) => r.name))}`);
    }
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
        `Replies within ${v.respondsWithinS / 3600} hours, measured over ${REPLY_FILTER_MIN_SAMPLE} or more enquiries`,
      );
    if (lines.length) lines.push('Filters only narrow the list; they never change the order.');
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
