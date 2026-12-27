import { Injectable } from '@nestjs/common';
import { dataLeavesIndia } from '@tatva/ai';
import type {
  SearchParseBody,
  SearchParseFallback,
  SearchParseModelOutput,
  SearchParseResult,
} from '@tatva/contracts';
import {
  acceptParse,
  allowedFilters,
  PROPOSABLE_KINDS,
  readSentence,
  scopeChips,
  withAmountBand,
  wordsOnly,
  type ParseResult,
  type SentenceReading,
} from '@tatva/core';
import type { Actor } from '../../common/access/access.guard';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { PlanAiService } from '../plans/plan-ai.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { TaxonomyService } from '../taxonomy/taxonomy.service';
import { IdeasSearchService } from './ideas-search.service';
import { IdeasService } from './ideas.service';

type Dictionary = Awaited<ReturnType<IdeasSearchService['loadDictionary']>>;

/**
 * SMC-10 `POST /search/parse`: one sentence into chips. The word lists read it first; Tatva AI is
 * asked only about the words they left over, only for a member who agreed to Tatva AI, and only from
 * the lists sent with the question. Any reason it cannot answer gives the word lists' answer and that
 * reason, never an error. The sentence is never stored or logged (MVP-D-077).
 */
@Injectable()
export class SearchParseService {
  constructor(
    private readonly settings: SettingsService,
    private readonly ideas: IdeasService,
    private readonly search: IdeasSearchService,
    private readonly taxonomy: TaxonomyService,
    private readonly planAi: PlanAiService,
  ) {}

  async parse(actor: Actor | undefined, body: SearchParseBody): Promise<SearchParseResult> {
    await this.assertOn(body.surface);
    const [dictionary, budgetWords, amountBands, cities] = await Promise.all([
      this.search.loadDictionary(),
      this.settings.getOptional(SETTING.searchBudgetWords.key, SETTING.searchBudgetWords.schema),
      this.settings.getOptional(
        SETTING.searchBudgetAmountBands.key,
        SETTING.searchBudgetAmountBands.schema,
      ),
      body.scope === 'professionals'
        ? this.taxonomy.workCities()
        : this.taxonomy.ideaCities().then((c) => c.data),
    ]);
    const reading = readSentence(body.q, {
      dictionary,
      surface: body.surface,
      budgetWords: budgetWords ?? {},
      // Ideas: empty while the city filter is off, so no chip is offered that the search would refuse.
      cities,
    });
    // Studio has no budget filter. Code turns an amount into a band, after Tatva AI has answered.
    const bands = body.surface === 'ideas' ? amountBands : undefined;
    const answer = (
      read: ParseResult,
      mode: SearchParseResult['mode'],
      reason?: SearchParseFallback,
    ): SearchParseResult => {
      const { chips, leftOut } = withAmountBand(read, bands);
      return { chips, not_understood: leftOut, mode, ...(reason ? { reason } : {}) };
    };
    const result =
      // PT-06 FR-4: a search of professionals uses only the word lists' own filters, so there is
      // nothing for Tatva AI to add and it is not asked.
      reading.unread.length === 0 || body.scope === 'professionals'
        ? answer(wordsOnly(reading), 'words_only')
        : await this.ask(actor, body.q, reading, dictionary).then((read) =>
            typeof read === 'string'
              ? answer(wordsOnly(reading), 'words_only', read)
              : answer(read, 'tatva_ai'),
          );
    return this.withScope(body, result);
  }

  /**
   * PT-06 (`mvx_search_v2`): the chips in the asked scope's own vocabulary, by code over word lists
   * (Tatva AI never adds a trade, band or language). Only when the body named a scope, so
   * an older client's answer is unchanged; the sentence is read here and never kept.
   */
  private async withScope(
    body: SearchParseBody,
    result: SearchParseResult,
  ): Promise<SearchParseResult> {
    if (!body.scope) return result;
    const v2 = SETTING.mvxSearchV2Features;
    if (!(await this.settings.get(v2.key, v2.schema)).enabled) return result;
    const trades =
      body.scope === 'professionals'
        ? (await this.taxonomy.activeCategories()).map((c) => ({ slug: c.slug, name: c.name }))
        : [];
    const budgetWords = await this.settings.getOptional(
      SETTING.searchBudgetWords.key,
      SETTING.searchBudgetWords.schema,
    );
    const scoped = scopeChips(body.scope, result.chips, body.q, {
      trades,
      budgetWords: budgetWords ?? {},
    });
    return { ...result, scope_chips: scoped.chips, scope_not_used: scoped.not_used_here };
  }

  private async assertOn(surface: SearchParseBody['surface']): Promise<void> {
    const nl = SETTING.smcNlSearchFeatures;
    if (!(await this.settings.get(nl.key, nl.schema)).enabled) throw new ApiError('NOT_FOUND');
    if (surface === 'ideas') return this.ideas.assertOn();
    const studio = SETTING.studioFeatures;
    if (!(await this.settings.get(studio.key, studio.schema)).enabled)
      throw new ApiError('NOT_FOUND');
  }

  /** Pass 2, or the reason there is none. */
  private async ask(
    actor: Actor | undefined,
    sentence: string,
    reading: SentenceReading,
    dictionary: Dictionary,
  ): Promise<ParseResult | SearchParseFallback> {
    if (actor?.kind !== 'user') return 'guest';
    const reason = await this.planAi.reasonFor(actor, 'search_parse');
    if (reason === 'consent_required') return 'consent_required';
    if (reason === 'no_adapter') return 'not_set_up';
    if (reason !== 'on') return 'ai_off';
    // As `spatial_explain` (SI-008): a route outside India is "not set up", before any call.
    const routes = await this.settings.get(SETTING.aiRoutes.key, SETTING.aiRoutes.schema);
    if (routes.search_parse && dataLeavesIndia(routes.search_parse.region)) return 'not_set_up';
    try {
      return await this.callOnce(actor, sentence, reading, dictionary);
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      if (err.code === 'AI_LIMIT_REACHED') return 'limit_reached';
      if (err.code === 'AI_CONSENT_REQUIRED') return 'consent_required';
      if (err.code === 'AI_DISABLED')
        return err.details.reason === 'not_set_up' ? 'not_set_up' : 'ai_off';
      return 'model_failed';
    }
  }

  private async callOnce(
    actor: UserActor,
    sentence: string,
    reading: SentenceReading,
    dictionary: Dictionary,
  ): Promise<ParseResult | SearchParseFallback> {
    const lists = allowedFilters(dictionary);
    const res = await this.planAi.call(actor, 'search_parse', {
      userText: `Sentence: <<<${sentence.replace(/[<>]/g, ' ')}>>>\nWords: ${reading.unread.join(', ')}`,
      said: sentence,
      suffix: PROPOSABLE_KINDS.map(
        (kind) => `${kind}: ${lists[kind].map((c) => `${c.slug} (${c.label})`).join(', ')}`,
      ).join('\n'),
      params: { q_len: sentence.length },
      countsOnly: (output) => {
        const { added, refused } = acceptParse(
          reading,
          output as SearchParseModelOutput,
          dictionary,
        );
        return { chips_kept: added, chips_dropped: refused };
      },
    });
    return res.ok ? acceptParse(reading, res.output, dictionary) : 'model_failed';
  }
}
