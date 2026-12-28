import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  CreditRefused,
  INJECTION_RE,
  certificationIssues,
  rankModels,
  stripPii,
  type AiRegistry,
  type ResolvedRoute,
} from '@tatva/ai';
import {
  AiProviderError,
  type AiRunErrorCode,
  type RoomLiveDone,
  type RoomLiveState,
  type RoomStep,
  type RoomStepDone,
  type StructuredRequest,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { randomUUID } from 'node:crypto';
import type { Sql } from 'postgres';
import type { Actor } from '../../common/access/access.guard';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { CapabilityRun } from '../ai/call-capability';
import { AiGatewayService } from '../ai/gateway.service';
import { AI_REGISTRY } from '../ai/intake';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { RoomEngineService } from './room-engine.service';

const CAPABILITY = 'room_talk';
const PROMPT_VERSION = 'room-live-1';
/** The person is waiting: no call is begun after this, and none is given longer than one call. */
const MESSAGE_MS = 35_000;
const CALL_MS = 15_000;
const TOO_SHORT_MS = 3_000;
/** ESTIMATE. A message took two to four calls in the tests; ten means that it goes nowhere. */
const CALLS_MAX = 10;
const MAX_OUTPUT_TOKENS = 1_500;
const ANSWER = {
  type: 'object',
  properties: {
    do: { type: 'array', items: { type: 'object', required: ['tool'] } },
    reply: { type: 'string' },
    offer: { type: 'array', items: { type: 'string' } },
  },
};

type Say = RoomStep & { job: { do: 'say' } };
type Project = NonNullable<RoomStep['project']>;
type Ended = { state: 'used'; result: RoomStepDone } | { state: Exclude<RoomLiveState, 'used'> };

const isSay = (b: RoomStep): b is Say & { project: Project } =>
  b.job.do === 'say' &&
  b.project !== null &&
  b.project.current !== null &&
  // A client's room in a firm's job: no AI provider is approved for a firm's work.
  !b.project.pasted &&
  !b.project.rates;

/**
 * What a person says about their own room, read by a model while `lab_room_talk` is on. The
 * engine service says what to ask and works out every step; this side chooses the model and asks it.
 * The cheapest model that passed our test begins, and a stronger one takes over where it gets stuck.
 * The registry holds every call to the credit of its account, and one `ai_runs` row a message keeps
 * the cost, never the words. Whenever the model has no part in it, or cannot finish,
 * the built-in reader takes the message as it always did, and the reply says why.
 */
@Injectable()
export class RoomTalkService {
  private readonly log = new Logger(RoomTalkService.name);

  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    @Inject(AI_REGISTRY) private readonly registry: AiRegistry,
    private readonly engine: RoomEngineService,
    private readonly flags: FeatureFlagsService,
    private readonly gateway: AiGatewayService,
    private readonly settings: SettingsService,
  ) {}

  async step(actor: Actor | undefined, body: RoomStep): Promise<RoomStepDone> {
    if (actor?.kind !== 'user' || !isSay(body) || !(await this.flags.isOn('lab_room_talk')))
      return this.engine.step(body);
    const ended = await this.ask(actor, body.project, body.job.words);
    if (ended?.state === 'used') return marked(ended.result, 'used');
    const done = await this.engine.step(body);
    return ended ? marked(done, ended.state) : done;
  }

  /** Null when Tatva AI is not set up here: there is nothing to tell the person then. */
  private async ask(actor: UserActor, project: Project, words: string): Promise<Ended | null> {
    let way: Awaited<ReturnType<RoomTalkService['way']>>;
    try {
      way = await this.way(actor);
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      if (err.code === 'AI_CONSENT_REQUIRED') return { state: 'consent' };
      if (err.code === 'AI_LIMIT_REACHED') return { state: 'limit' };
      if (err.code !== 'AI_DISABLED') throw err;
      return err.details.reason === 'paused' ? { state: 'away' } : null;
    }
    if (!way) return null;
    return this.talk(actor, way, project, words);
  }

  /** The route, the consent and the models, in the order every Tatva AI call checks them. */
  private async way(actor: UserActor) {
    const { route, consentVersion } = await this.gateway.preflight(actor, CAPABILITY);
    await this.gateway.assertWithinLimits(actor.userId, CAPABILITY);
    const [providers, models, credits] = await Promise.all([
      this.settings.get(SETTING.aiProviders.key, SETTING.aiProviders.schema),
      this.settings.getOptional(SETTING.aiModels.key, SETTING.aiModels.schema),
      this.settings.getOptional(SETTING.aiCredits.key, SETTING.aiCredits.schema),
    ]);
    // Without a credit on any account there is nothing to tell, and a guest of the test is no tester.
    if (!credits?.testers.includes(actor.userId)) return null;
    const open = (by: { provider: string; model_id: string; region: string }) => {
      if (!credits.accounts[by.provider]) return [];
      const one = { primary: by.provider, model_id: by.model_id, region: by.region };
      try {
        return [this.registry.resolve(CAPABILITY, { [CAPABILITY]: one }, providers)];
      } catch {
        return [];
      }
    };
    const tested = rankModels(CAPABILITY, models).flatMap(open);
    const second = route.fallback
      ? open({ provider: route.fallback, model_id: route.fallback_model_id ?? route.model_id, region: route.region }) // prettier-ignore
      : [];
    const ways = tested.length
      ? tested
      : [...open({ ...route, provider: route.primary }), ...second];
    return ways.length ? { consentVersion, ways } : null;
  }

  private async talk(
    actor: UserActor,
    way: { consentVersion: string; ways: ResolvedRoute[] },
    project: Project,
    words: string,
  ): Promise<Ended> {
    let at = 0;
    const model = () => way.ways[at]!;
    const userId = actor.userId;
    const started = Date.now();
    const deps = { sql: this.handle.sql, gateway: this.gateway, settings: this.settings };
    let step: RoomLiveDone = await this.engine.live({ project, words });
    if (step.kind !== 'ask') return { state: 'away' };

    const run = await CapabilityRun.start(deps, {
      userId,
      capability: CAPABILITY,
      promptVersion: PROMPT_VERSION,
      // Nothing that could lead back to the words, so a repeat is a new run.
      inputHash: AiGatewayService.inputHash([], { nonce: randomUUID() }, ''),
      consentVersion: way.consentVersion,
      route: { ...answeredBy(model()), primary: model().primary.name },
      project: project.id,
      // Each call is held on its own, by the credit of its account.
      estimatePaise: 0,
    });
    let calls = 0;
    let cut: 'limit' | 'away' | null = null;
    let error: AiRunErrorCode | null = null;
    let tokensIn = 0;
    let tokensOut = 0;
    let used = false;
    let by = answeredBy(model());
    let answeredModel: string | null = null;
    try {
      while (step.kind === 'ask') {
        const left = MESSAGE_MS - (Date.now() - started);
        let answer: unknown = null;
        if (calls >= CALLS_MAX || left < TOO_SHORT_MS) {
          cut = 'away';
          error = 'TIMED_OUT';
        } else {
          const resolved = model();
          const req: StructuredRequest = {
            capability: CAPABILITY,
            model_id: resolved.modelId,
            prompt_version: PROMPT_VERSION,
            system: step.system,
            user_text: stripPii(step.text).text,
            images: [],
            schema: ANSWER,
            max_output_tokens: MAX_OUTPUT_TOKENS,
            reuse_system: true,
          };
          try {
            calls += 1;
            const a = await run.call({
              resolved,
              op: 'generateText',
              req,
              timeoutMs: Math.min(CALL_MS, left),
              timeoutMessage: 'room_talk_timeout',
            });
            answer = a.output ?? {};
            tokensIn += a.usage.tokens_in;
            tokensOut += a.usage.tokens_out;
            by = { provider: a.provider, model_id: a.model_id, region: a.region };
            if (at > 0) answeredModel = a.model_id;
          } catch (err) {
            if (!(err instanceof AiProviderError)) throw err;
            const unpaid = err instanceof CreditRefused;
            if (unpaid) calls -= 1;
            // Another model may still answer. Not when the person's own part of the credit is gone, and
            // what one provider declined is not taken to another.
            const over = unpaid ? err.reason === 'credit_person' : err.kind === 'policy';
            if (at < way.ways.length - 1 && !over) {
              at += 1;
              continue;
            }
            cut = unpaid ? 'limit' : 'away';
            error = unpaid ? null : err.kind === 'timeout' ? 'TIMED_OUT' : 'PROVIDER_UNAVAILABLE';
          }
        }
        step = await this.engine.live({ turn: step.turn, answer });
        if (step.kind !== 'ask') break;
        if (cut) break;
        if (step.stronger && at < way.ways.length - 1) at += 1;
      }
      // No reply may call a room safe, certified or approved: the built-in reader answers instead.
      const claims =
        step.kind === 'done' &&
        certificationIssues({ text: step.result.reply.text }, { user_text: words }).length > 0;
      used = step.kind === 'done' && !claims;
      const limits = await this.settings.getOptional(SETTING.aiLimits.key, SETTING.aiLimits.schema);
      const days = limits?.[CAPABILITY]?.period_days ?? 7;
      const { periodStart } = await this.gateway.usedInPeriod(userId, CAPABILITY, days);
      await this.handle.sql.begin(async (tx) => {
        await run.finish(tx as unknown as Sql, {
          ...by,
          status: claims ? 'blocked_policy' : used || !error ? 'done' : 'failed',
          answered_model: answeredModel,
          params: { calls, ended: used ? 'used' : (cut ?? 'nothing'), injection: INJECTION_RE.test(words) }, // prettier-ignore
          output: null,
          tokens_in: tokensIn,
          tokens_out: tokensOut,
          cost_paise: run.spentPaise,
          error_code: claims ? 'POLICY_BLOCKED' : used ? null : error,
          started,
        });
        // One message is one use, once a call was made.
        if (calls)
          await tx`
            INSERT INTO ai_usage (user_id, capability, period_start, count)
            VALUES (${userId}, ${CAPABILITY}::ai_capability, ${periodStart.toISOString().slice(0, 10)}::date, 1)
            ON CONFLICT (user_id, capability, period_start) DO UPDATE SET count = ai_usage.count + 1`;
      });
    } catch (err) {
      // The engine or the database failed in the middle: the person still gets an answer.
      this.log.warn({ err: err instanceof Error ? err.name : 'unknown' }, 'room talk stopped');
      return { state: 'away' };
    } finally {
      await run.settle();
    }
    return step.kind === 'done' && used
      ? { state: 'used', result: step.result }
      : { state: cut ?? 'away' };
  }
}

const answeredBy = (r: ResolvedRoute) => ({
  provider: r.primary.name,
  model_id: r.modelId,
  region: r.region,
});

const marked = (done: RoomStepDone, live: RoomLiveState): RoomStepDone => ({
  ...done,
  reply: { ...done.reply, live },
});
