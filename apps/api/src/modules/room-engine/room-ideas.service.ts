import { Inject, Injectable, Logger } from '@nestjs/common';
import { CreditRefused, certificationIssues, stripPii } from '@tatva/ai';
import {
  AiProviderError,
  ROOM_IDEAS_VERSION,
  ROOM_IDEA_WRITTEN,
  type RoomIdeas,
  type RoomIdeasAsk,
  type StructuredRequest,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { randomUUID } from 'node:crypto';
import type { Sql } from 'postgres';
import { z } from 'zod';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { CapabilityRun, type CapabilityAnswer } from '../ai/call-capability';
import { AiGatewayService } from '../ai/gateway.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { RoomEngineService } from './room-engine.service';
import { RoomTalkService } from './room-talk.service';

const CAPABILITY = 'room_talk';
/** The person is waiting. Three ideas are a long answer, so one call gets longer than a reply does. */
const CALL_MS = 45_000;
const MAX_OUTPUT_TOKENS = 3_500;
/** The most of an answer that the room service reads. */
const ANSWER_MAX = 20_000;
const ANSWER = {
  type: 'object',
  properties: { ideas: { type: 'array', items: { type: 'object', required: ['name', 'leads'] } } },
  required: ['ideas'],
};
const Answer = z.looseObject({ ideas: z.array(z.looseObject({})).min(1) });
const ToWrite = z.object({ write: z.object({ system: z.string().min(1), text: z.string().min(1) }) }); // prettier-ignore
const Lines = z.array(z.string()).default([]);
const Written = z.object({
  ideas: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      hero: z.string(),
      why: Lines,
      colours: Lines,
      things: Lines,
      care: Lines,
    }),
  ),
});
const NONE = { id: null, ideas: [] };

/**
 * Three ideas for the look of a planned room, from the person's own words (`lab_room_ideas`). The
 * room service says what to ask, one model writes, and the service checks every line of it before a
 * person reads it. Who may ask, the credit and the record are those of Tatva AI on a room
 * (`RoomTalkService`). The person's words are not kept; the answer is, so that a picture can be made
 * of the same idea.
 */
@Injectable()
export class RoomIdeasService {
  private readonly log = new Logger(RoomIdeasService.name);

  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly engine: RoomEngineService,
    private readonly talk: RoomTalkService,
    private readonly flags: FeatureFlagsService,
    private readonly gateway: AiGatewayService,
    private readonly settings: SettingsService,
  ) {}

  async ask(actor: UserActor, body: RoomIdeasAsk): Promise<RoomIdeas> {
    for (const f of ['lab_room_ideas', 'lab_room_page'] as const) await this.flags.assertOn(f);
    let way: Awaited<ReturnType<RoomTalkService['way']>>;
    try {
      way = await this.talk.way(actor);
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      if (err.code === 'AI_CONSENT_REQUIRED') return { state: 'consent', ...NONE };
      if (err.code === 'AI_LIMIT_REACHED') return { state: 'limit', ...NONE };
      if (err.code !== 'AI_DISABLED') throw err;
      return { state: err.details.reason === 'paused' ? 'away' : 'closed', ...NONE };
    }
    if (!way) return { state: 'closed', ...NONE };
    return this.write(actor.userId, way, body);
  }

  private async write(
    userId: string,
    way: NonNullable<Awaited<ReturnType<RoomTalkService['way']>>>,
    body: RoomIdeasAsk,
  ): Promise<RoomIdeas> {
    const design = { ...body, seed: 'ideas', picture: 'idea' as const };
    const { write } = await this.engine.send('design', design, ToWrite);
    // The cheapest one that passed comes first in the list. Taste is worth the strongest.
    const [resolved, ...others] = [...way.ways].reverse();
    const started = Date.now();
    const run = await CapabilityRun.start(
      { sql: this.handle.sql, gateway: this.gateway, settings: this.settings },
      {
        userId,
        capability: CAPABILITY,
        promptVersion: ROOM_IDEAS_VERSION,
        // Nothing that could lead back to the words, so a repeat is a new run.
        inputHash: AiGatewayService.inputHash([], { nonce: randomUUID() }, ''),
        consentVersion: way.consentVersion,
        route: { primary: resolved!.primary.name, model_id: resolved!.modelId, region: resolved!.region }, // prettier-ignore
        // The call is held on its own, by the credit of its account.
        estimatePaise: 0,
      },
    );
    try {
      let got: CapabilityAnswer<object> | null = null;
      let state: 'limit' | 'away' = 'away';
      for (const by of [resolved!, ...others.slice(0, 1)]) {
        const req: StructuredRequest = {
          capability: CAPABILITY,
          model_id: by.modelId,
          prompt_version: ROOM_IDEAS_VERSION,
          system: write.system,
          user_text: stripPii(write.text).text,
          images: [],
          schema: ANSWER,
          max_output_tokens: MAX_OUTPUT_TOKENS,
          reuse_system: true,
        };
        try {
          got = await run.call<object>({
            resolved: by,
            op: 'generateText',
            req,
            timeoutMs: CALL_MS,
            timeoutMessage: 'room_ideas_timeout',
            validate: (x) => Answer.parse(x),
          });
          break;
        } catch (err) {
          if (!(err instanceof AiProviderError)) throw err;
          state = err instanceof CreditRefused ? 'limit' : 'away';
          // A person has waited long enough after one that hung, and what was declined stays so.
          if (err.kind === 'timeout' || err.kind === 'policy' || err.kind === 'refused') break;
        }
      }
      if (!got) return { state, ...NONE };
      const answer = JSON.stringify(got.output);
      const ideas =
        answer.length > ANSWER_MAX
          ? []
          : (await this.engine.send('design', { ...design, idea_answer: answer }, Written)).ideas
              // What the service put in the place of a missing one was not written for this person.
              .flatMap((x, pick) => (x.id.startsWith(ROOM_IDEA_WRITTEN) ? [{ ...x, pick }] : []))
              .map(({ pick, name, hero, why, colours, things, care }) => ({ pick, title: name, leads: hero, why, colours, things, care })) // prettier-ignore
              // No line may call a room safe, certified or approved.
              .filter((x) => !certificationIssues({ text: JSON.stringify(x) }, { user_text: body.words }).length); // prettier-ignore
      await this.keep(run, userId, got, started, ideas.length ? answer : null);
      return ideas.length ? { state: 'ready', id: run.id, ideas } : { state: 'away', ...NONE };
    } catch (err) {
      // The service or the database failed in the middle; the person may ask again.
      this.log.warn({ err: err instanceof Error ? err.name : 'unknown' }, 'room ideas stopped');
      return { state: 'away', ...NONE };
    } finally {
      await run.settle();
    }
  }

  /** What it cost, and the answer for a later picture. One use of Tatva AI on a room. */
  private async keep(
    run: CapabilityRun,
    userId: string,
    got: CapabilityAnswer<object>,
    started: number,
    answer: string | null,
  ): Promise<void> {
    const limits = await this.settings.getOptional(SETTING.aiLimits.key, SETTING.aiLimits.schema);
    const days = limits?.[CAPABILITY]?.period_days ?? 7;
    const { periodStart } = await this.gateway.usedInPeriod(userId, CAPABILITY, days);
    await this.handle.sql.begin(async (tx) => {
      await run.finish(tx as unknown as Sql, {
        status: answer ? 'done' : 'failed',
        provider: got.provider,
        model_id: got.model_id,
        region: got.region,
        answered_model: got.answered_model,
        params: { kind: 'room_ideas' },
        output: answer ? { idea_answer: answer } : null,
        tokens_in: got.usage.tokens_in,
        tokens_out: got.usage.tokens_out,
        cost_paise: run.spentPaise,
        error_code: answer ? null : 'VALIDATION_REMOVED_CONTENT',
        started,
      });
      await tx`
        INSERT INTO ai_usage (user_id, capability, period_start, count)
        VALUES (${userId}, ${CAPABILITY}::ai_capability, ${periodStart.toISOString().slice(0, 10)}::date, 1)
        ON CONFLICT (user_id, capability, period_start) DO UPDATE SET count = ai_usage.count + 1`;
    });
  }
}
