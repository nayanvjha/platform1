import { Inject, Injectable } from '@nestjs/common';
import type {
  Idea,
  IdeaList,
  IdeasSearchBody,
  IdeasSearchFilters,
  IdeasSearchResult,
  RelatedIdeas,
} from '@tatva/contracts';
import {
  buildSearchDictionary,
  chipKey,
  extractChips,
  SEARCH_CAPS,
  type ChipRef,
  type DictionaryEntry,
} from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { Actor } from '../../common/access/access.guard';
import {
  ServerEventsService,
  type ServerEventActor,
} from '../../common/analytics/server-events.service';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import {
  decodeCursor,
  decodeCursorUnbound,
  encodeCursor,
  inputHash,
} from '../../common/pagination/cursor';
import { ENV, type Env } from '../../config/env';
import { DB } from '../../infra/infra.module';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import {
  FEED_WORK_MEM,
  relatedQuery,
  searchDictionaryQuery,
  searchQuery,
  seedVisibleQuery,
  stylesActiveQuery,
  type IdeaFilters,
  type IdeaRow,
  type SearchPosition,
} from './ideas.query';
import { IdeasService } from './ideas.service';

/** PostgreSQL `query_canceled` (statement timeout), as discovery (D-P8-13). */
const QUERY_CANCELED = '57014';
/** The dictionaries are re-read at most once a minute (the taxonomy `Cache-Control` TTL). */
const DICTIONARY_TTL_MS = 60_000;
/** PT-03 (FR-5): below this many same-room ideas the related rail counts as widened. */
const RELATED_STRICT_MIN = 4;

/**
 * What a search cursor carries so `GET /ideas` can continue the search without the text ever
 * travelling in a URL as a parameter: the folded filters and the text, inside the signed payload
 * (prompt 06 section 7). The hash binds the cursor to exactly this state.
 */
interface SearchState {
  f: IdeaFilters;
  t: string;
}

const stateHash = (s: SearchState) => inputHash({ scope: 'ideas-search', f: s.f, t: s.t });

type SearchRow = IdeaRow & { score_k: string };
type RelatedRow = IdeaRow & { tier: number };

/**
 * MB-5 search and related ideas (Batch A18 rows 2 and 3). Both read the `ideas` view only, run in
 * a read transaction with the `ideas.search` statement timeout, and answer 404 while
 * `features.canvas` is off. The text is never logged; only chip kinds and lengths would be.
 */
@Injectable()
export class IdeasSearchService {
  private readonly cursorKey: Buffer | null;
  private dictionary: { at: number; map: ReturnType<typeof buildSearchDictionary> } | null = null;

  constructor(
    @Inject(DB) private readonly db: DbHandle,
    @Inject(ENV) env: Env,
    private readonly settings: SettingsService,
    private readonly ideas: IdeasService,
    private readonly events: ServerEventsService,
  ) {
    this.cursorKey = env.DISCOVERY_CURSOR_KEY
      ? Buffer.from(env.DISCOVERY_CURSOR_KEY, 'base64')
      : null;
  }

  /** True when a `GET /ideas` cursor came from a search (its first sort value is "s"). */
  isSearchCursor(token: string): boolean {
    const key = this.key();
    const pos = decodeCursorUnbound(key, token);
    return pos.k[0] === 's';
  }

  async search(actor: Actor | undefined, body: IdeasSearchBody): Promise<IdeasSearchResult> {
    await this.ideas.assertOn();
    const key = this.key();
    const { state, extraction } = await this.stateOf(body);
    let after: SearchPosition | null = null;
    if (body.cursor) after = this.position(decodeCursor(key, body.cursor, stateHash(state)));
    const page = await this.page(actor, state, after, body.limit, key);
    if (!body.cursor) {
      // MB-7 (21/12 M-02): the first page only; counts, never the text.
      const who: ServerEventActor =
        actor?.kind === 'user' ? { userId: actor.userId, role: actor.activeRole } : { guest: true };
      // TC-4b (D-TC-66): the chip keys too, in the same transaction; never the text.
      await this.db.db.transaction(async (tx) => {
        await this.events.write(tx, who, 'ideas_search_results', {
          result_count: page.meta.result_count,
          chip_count: extraction.chips.length,
        });
        await this.chipsUsed(tx, who, 'ideas', extraction.chips);
      });
    }
    return {
      ...page,
      meta: {
        ...page.meta,
        interpreted: extraction.chips,
        residual: extraction.residual,
        truncated: false,
      },
    };
  }

  /** What a search body asks for: its filters with the text's chips folded in, and the words left. */
  private async stateOf(body: IdeasSearchBody) {
    const f = body.filters ?? {};
    const tagFilters = await this.sentenceFilters(body.q, f);
    const extraction = extractChips(body.q ?? '', await this.loadDictionary());
    const filters: IdeaFilters = {
      rooms: uniqueSorted([...(f.room ?? []), ...extraction.rooms]).slice(0, SEARCH_CAPS.rooms),
      styles: uniqueSorted([...(f.style ?? []), ...extraction.styles]).slice(0, SEARCH_CAPS.styles),
      category: f.category ?? extraction.category,
      localities: uniqueSorted([...(f.locality ?? []), ...extraction.localities]).slice(
        0,
        SEARCH_CAPS.areas,
      ),
      pairsOnly: f.pairs_only ?? false,
      ...(f.city ? { city: await this.ideas.cityFilter(f.city) } : {}),
      ...tagFilters,
    };
    const state: SearchState = { f: filters, t: extraction.text };
    return { state, extraction };
  }

  /**
   * PT-06 FR-5 `POST /ideas/search/counts`: how many ideas each search would find, by the search's
   * own query, so the number offered is the number the member then sees. No event is written: nobody
   * ran these searches.
   */
  async counts(actor: Actor | undefined, searches: readonly IdeasSearchBody[]): Promise<number[]> {
    await this.ideas.assertOn();
    await this.assertV2();
    const out: number[] = [];
    // One after the other, so one request never holds more than one connection.
    for (const body of searches) {
      const { state } = await this.stateOf(body);
      const rows = await this.rows(actor, state, null, 1);
      out.push(Number(rows[0]?.total ?? 0));
    }
    return out;
  }

  /** 404 while `mvx_search_v2` is off. */
  async assertV2(): Promise<void> {
    const v2 = SETTING.mvxSearchV2Features;
    if (!(await this.settings.get(v2.key, v2.schema)).enabled) throw new ApiError('NOT_FOUND');
  }

  /**
   * SMC-10: the budget, colour and material filters, and a search without words. Refused while
   * `features.smc_nl_search` is off; nothing is added unless asked, so older cursors keep their hash.
   */
  private async sentenceFilters(
    q: string | undefined,
    f: IdeasSearchFilters,
  ): Promise<Partial<IdeaFilters>> {
    if (q !== undefined && !f.budget && !f.colour_family?.length && !f.material?.length) return {};
    const s = SETTING.smcNlSearchFeatures;
    if (!(await this.settings.get(s.key, s.schema)).enabled)
      throw new ApiError('VALIDATION_FAILED');
    const out: Partial<IdeaFilters> = {};
    if (f.budget) out.budget = f.budget;
    if (f.material?.length) out.materials = uniqueSorted(f.material);
    if (f.colour_family?.length) {
      const cfg = await this.settings.get(SETTING.studioFacets.key, SETTING.studioFacets.schema);
      out.colours = {
        slugs: uniqueSorted(f.colour_family),
        minShare: cfg.colour_derived ? cfg.colour_min_share : null,
      };
    }
    return out;
  }

  /** `GET /ideas?cursor=` with a search cursor: continue that search (prompt 06 section 8.4). */
  async continueSearch(
    actor: Actor | undefined,
    cursor: string,
    limit: number | undefined,
  ): Promise<IdeaList> {
    await this.ideas.assertOn();
    const key = this.key();
    const pos = decodeCursorUnbound(key, cursor);
    const raw = pos.k[5];
    if (typeof raw !== 'string') throw new ApiError('INVALID_CURSOR');
    let state: SearchState;
    try {
      state = JSON.parse(raw) as SearchState;
    } catch {
      throw new ApiError('INVALID_CURSOR');
    }
    if (pos.h !== stateHash(state)) throw new ApiError('INVALID_CURSOR');
    const page = await this.page(actor, state, this.position(pos), limit, key);
    return {
      data: page.data,
      next_cursor: page.next_cursor,
      meta: {
        thin_supply: false,
        styles_active: page.meta.styles_active,
        scope: null,
        widened: false,
      },
    };
  }

  async related(actor: Actor | undefined, id: string): Promise<RelatedIdeas> {
    await this.ideas.assertOn('IDEA_NOT_FOUND');
    const [cfg, search] = await Promise.all([
      this.settings.get(SETTING.ideasRelated.key, SETTING.ideasRelated.schema),
      this.settings.get(SETTING.ideasSearch.key, SETTING.ideasSearch.schema),
    ]);
    const viewer = actor?.kind === 'user' ? actor.userId : null;
    const rows = await this.read(search.statement_timeout_ms, async (tx) => {
      const seed = (await tx.execute(seedVisibleQuery(id, viewer))) as unknown as unknown[];
      if (seed.length === 0) throw new ApiError('IDEA_NOT_FOUND');
      if (!cfg.enabled) return [] as RelatedRow[];
      return (await tx.execute(
        relatedQuery(id, viewer, {
          perProject: cfg.per_project,
          perProfessional: cfg.per_professional,
          page: Math.min(cfg.page, 8),
        }),
      )) as unknown as RelatedRow[];
    });
    const tiers = [...new Set(rows.map((r) => Number(r.tier)))].sort((a, b) => a - b);
    const data = await this.ideas.withSource(rows.map((r) => this.ideas.toIdea(r)));
    // PT-03 (FR-5): fewer than 4 shared the seed's room, so the rail says it looks wider,
    // also when nothing else was found and it shows only those few.
    const sameRoom = rows.filter((r) => Number(r.tier) === 0).length;
    const relaxed = sameRoom < RELATED_STRICT_MIN && rows.length > 0;
    return {
      data,
      seed_id: id,
      tiers_used: tiers,
      ...((await this.ideas.sourceLabelsOn()) ? { relaxed } : {}),
    };
  }

  /** The search itself: up to `limit + 1` rows, each with the total. */
  private async rows(
    actor: Actor | undefined,
    state: SearchState,
    after: SearchPosition | null,
    limit: number,
  ): Promise<SearchRow[]> {
    const cfg = await this.settings.get(SETTING.ideasSearch.key, SETTING.ideasSearch.schema);
    const viewer = actor?.kind === 'user' ? actor.userId : null;
    return this.read(cfg.statement_timeout_ms, async (tx) => {
      if (state.t) {
        await tx.execute(sql`SELECT set_config('pg_trgm.word_similarity_threshold', ${String(cfg.word_similarity_threshold)}, true),
                                    set_config('pg_trgm.similarity_threshold', ${String(cfg.similarity_threshold)}, true)`);
      }
      return (await tx.execute(
        searchQuery(state.f, viewer, state.t, after, limit),
      )) as unknown as SearchRow[];
    });
  }

  private async page(
    actor: Actor | undefined,
    state: SearchState,
    after: SearchPosition | null,
    limitIn: number | undefined,
    key: Buffer,
  ): Promise<{
    data: Idea[];
    next_cursor: string | null;
    meta: { thin_supply: false; styles_active: boolean; result_count: number };
  }> {
    const feed = await this.settings.get(SETTING.ideasFeed.key, SETTING.ideasFeed.schema);
    const limit = limitIn ?? feed.page_size;
    const rows = await this.rows(actor, state, after, limit);
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    const next =
      rows.length > limit && last
        ? encodeCursor(
            key,
            {
              k: [
                's',
                last.score_k,
                last.is_main ? 1 : 0,
                last.pro_newest_k,
                last.published_k,
                JSON.stringify(state),
              ],
              id: last.idea_id,
            },
            stateHash(state),
          )
        : null;
    const [active] = (await this.db.db.execute(stylesActiveQuery)) as unknown as {
      active: boolean;
    }[];
    return {
      data: await this.ideas.withSource(page.map((r) => this.ideas.toIdea(r))),
      next_cursor: next,
      meta: {
        thin_supply: false,
        styles_active: active?.active === true,
        result_count: Number(rows[0]?.total ?? 0),
      },
    };
  }

  /**
   * `search_chips_used` (TC-4b, D-TC-66): the chip keys a first page used, for J-37's popular and
   * related chips. Nothing is written for a search without chips.
   */
  async chipsUsed(
    tx: Tx,
    who: ServerEventActor,
    surface: 'ideas' | 'studio',
    chips: readonly ChipRef[],
  ): Promise<void> {
    const keys = [...new Set(chips.map(chipKey))].slice(0, SEARCH_CAPS.chips);
    if (keys.length === 0) return;
    await this.events.write(tx, who, 'search_chips_used', { surface, chip_keys: keys });
  }

  private position(pos: { k: (string | number | null)[]; id: string }): SearchPosition {
    const [tag, score, isMain, proNewest, publishedAt] = pos.k;
    if (
      tag !== 's' ||
      typeof score !== 'string' ||
      typeof isMain !== 'number' ||
      typeof proNewest !== 'string' ||
      typeof publishedAt !== 'string'
    ) {
      throw new ApiError('INVALID_CURSOR');
    }
    return { score, isMain: isMain === 1, proNewest, publishedAt, id: pos.id };
  }

  private key(): Buffer {
    // Locally the key may be unset (D-P8-54); deployed environments refuse to boot without it.
    if (!this.cursorKey) throw new ApiError('SERVICE_UNAVAILABLE');
    return this.cursorKey;
  }

  /** The search dictionaries (shared with Studio search, TC2.3). */
  async loadDictionary(now = Date.now()) {
    if (this.dictionary && now - this.dictionary.at < DICTIONARY_TTL_MS) return this.dictionary.map;
    const rows = (await this.db.db.execute(searchDictionaryQuery)) as unknown as {
      kind: DictionaryEntry['kind'];
      slug: string;
      name: string;
      synonyms: string[] | null;
    }[];
    const map = buildSearchDictionary(
      rows.map((r) => ({ kind: r.kind, slug: r.slug, name: r.name, synonyms: r.synonyms ?? [] })),
    );
    this.dictionary = { at: now, map };
    return map;
  }

  /**
   * A transaction with the search statement timeout and feed sort memory; a timeout is 503 with
   * Retry-After 5 (shared with Studio search, TC2.3).
   */
  async read<T>(
    timeoutMs: number,
    work: (tx: Parameters<Parameters<DbHandle['db']['transaction']>[0]>[0]) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.db.db.transaction(async (tx) => {
        await tx.execute(sql`SELECT set_config('statement_timeout', ${String(timeoutMs)}, true)`);
        await tx.execute(FEED_WORK_MEM);
        return work(tx);
      });
    } catch (err) {
      const code =
        (err as { code?: string; cause?: { code?: string } }).code ??
        (err as { cause?: { code?: string } }).cause?.code;
      if (code === QUERY_CANCELED) {
        throw new ApiError('SERVICE_UNAVAILABLE', {}, undefined, { 'Retry-After': '5' });
      }
      throw err;
    }
  }
}

function uniqueSorted<T extends string>(values: readonly T[]): T[] {
  return [...new Set(values)].sort();
}
