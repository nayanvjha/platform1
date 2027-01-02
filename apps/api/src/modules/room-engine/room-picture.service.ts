import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  ROOM_PICTURE_KIND,
  ROOM_PICTURE_VERSION,
  RoomPictureState,
  type RoomPictureAsk,
  type RoomPictureLimits,
} from '@tatva/contracts';
import { canonicalJson } from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { AiGatewayService } from '../ai/gateway.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';

interface Row {
  key: string;
  title: string | null;
  status: string;
  file_id: string | null;
  checks: unknown;
}
interface Places {
  /** Left for this person. */
  left: number;
  /** None left for anybody, today or this month. */
  full: boolean;
}
const Named = RoomPictureState.pick({ note: true, added: true });
const NOTHING = { file_id: null, note: '', added: [] };
const sha = (x: object) => createHash('sha256').update(canonicalJson(x)).digest('hex');

/**
 * A realistic picture of a planned bedroom, or of one design shown for it, for the look only
 * (`lab_room_picture`). This side freezes the room into one `plan_render` run, keeps the limits of
 * `ai.room_pictures` and says how far it is; the worker has the room drawn and the picture made
 * (`home-room-picture.ts`). The same room in the same design never costs twice.
 */
@Injectable()
export class RoomPictureService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly flags: FeatureFlagsService,
    private readonly gateway: AiGatewayService,
    private readonly settings: SettingsService,
  ) {}

  async ask(actor: UserActor, { make, ...ask }: RoomPictureAsk): Promise<RoomPictureState> {
    await this.flags.assertOn('lab_room_picture');
    if (ask.design) await this.flags.assertOn('lab_room_designs');
    if (ask.design?.ideas) await this.flags.assertOn('lab_room_ideas');
    if (ask.design?.furnish) await this.flags.assertOn('lab_room_furnish');
    const limits = await this.settings.getOptional(
      SETTING.aiRoomPictures.key,
      SETTING.aiRoomPictures.schema,
    );
    if (!limits || !(await this.openTo(actor.userId, limits)))
      return { state: 'closed', ...NOTHING, left: null, full: false, designs: [] };

    const room = sha({ scene: ask.scene, finish: ask.finish });
    const key = sha({ version: ROOM_PICTURE_VERSION, ...ask });
    const rows = await this.handle.sql<Row[]>`
      SELECT r.params->>'key' AS key, r.params#>>'{source,design,title}' AS title,
             r.status::text AS status, f.id AS file_id, o.checks->'room_picture' AS checks
        FROM ai_runs r
        LEFT JOIN ai_run_outputs o ON o.run_id = r.id AND o.variant_index = 0
        LEFT JOIN files f ON f.id = o.file_id AND f.deleted_at IS NULL
       WHERE r.user_id = ${actor.userId} AND r.capability = 'plan_render' AND r.deleted_at IS NULL
         AND r.params->>'kind' = ${ROOM_PICTURE_KIND}
         AND (r.params->>'key' = ${key} OR r.params->>'room' = ${room})
       ORDER BY r.created_at DESC, r.id`;
    const tries = rows.filter((r) => r.key === key);
    const was = stateOf(tries[0]);
    const answer = async (now: typeof was, designs = designsOf(rows)): Promise<RoomPictureState> => ({
      ...now,
      ...(await this.places(this.handle.sql, actor.userId, limits)),
      designs,
    }); // prettier-ignore
    if (!make || was.state === 'making' || was.state === 'ready') return answer(was);
    await this.gateway.createRun(actor, {
      capability: 'plan_render',
      inputFileIds: [],
      promptVersion: ROOM_PICTURE_VERSION,
      params: { kind: ROOM_PICTURE_KIND, key, room, concepts: 1, aspect: '3:2', source: ask },
      // A double press is one run; asking again after a failure is a new one.
      nonce: `${key.slice(0, 48)}:${tries.length}`,
      lastCheck: async (sql) => {
        const { left, full } = await this.places(sql, actor.userId, limits, ask.design?.ideas ? 2 : 1); // prettier-ignore
        if (!left || full)
          throw new ApiError('AI_LIMIT_REACHED', { reason: left ? 'everyone' : 'person' });
      },
    });
    const made = { state: 'making' as const, ...NOTHING };
    const others = designsOf(rows.filter((r) => r.key !== key));
    return answer(
      made,
      ask.design ? [{ title: ask.design.title, ...made }, ...others].slice(0, 20) : others,
    );
  }

  private async openTo(userId: string, limits: RoomPictureLimits): Promise<boolean> {
    if (limits.open_to === 'everyone') return true;
    const credits = await this.settings.getOptional(
      SETTING.aiCredits.key,
      SETTING.aiCredits.schema,
    );
    return credits?.testers.includes(userId) ?? false;
  }

  /**
   * How many more may be made. One that failed takes no place of the person's, but one that was paid
   * for and failed still counts for everybody together. A deleted picture was made all the same.
   * `need`: the most pictures one ask may pay for. An idea's picture may be made a second time, so
   * until it has ended it counts as two for everybody.
   */
  private async places(
    sql: DbHandle['sql'],
    userId: string,
    limits: RoomPictureLimits,
    need = 1,
  ): Promise<Places> {
    const [n] = await sql<{ mine: number; today: number; month: number }[]>`
      SELECT count(*) FILTER (WHERE mine AND NOT lost
                                AND created_at > now() - make_interval(days => ${limits.days}))::int AS mine,
             coalesce(sum(paid) FILTER (WHERE NOT free AND at >= date_trunc('day', here)), 0)::int AS today,
             coalesce(sum(paid) FILTER (WHERE NOT free AND at >= date_trunc('month', here)), 0)::int AS month
        FROM (SELECT user_id = ${userId} AS mine, created_at,
                     CASE WHEN status::text IN ('queued', 'running', 'partial')
                            AND params#>>'{source,design,ideas}' IS NOT NULL THEN 2
                          ELSE greatest(images_out, 1) END AS paid,
                     status::text IN ('failed', 'cancelled', 'blocked_policy') AS lost,
                     status::text IN ('failed', 'cancelled', 'blocked_policy')
                       AND coalesce(cost_paise, 0) = 0 AS free,
                     created_at AT TIME ZONE 'Asia/Kolkata' AS at,
                     now() AT TIME ZONE 'Asia/Kolkata' AS here
                FROM ai_runs
               WHERE capability = 'plan_render' AND params->>'kind' = ${ROOM_PICTURE_KIND}
                 AND created_at > now() - make_interval(days => greatest(${limits.days}::int, 32))) r`;
    return {
      left: Math.max(0, limits.each - n!.mine),
      full: n!.today + need > limits.a_day || n!.month + need > limits.a_month,
    };
  }
}

function stateOf(
  row: Row | undefined,
): Pick<RoomPictureState, 'state' | 'file_id' | 'note' | 'added'> {
  // A picture made and since deleted can be made again.
  if (!row || (row.status === 'done' && !row.file_id)) return { state: 'none', ...NOTHING };
  if (['queued', 'running', 'partial'].includes(row.status)) return { state: 'making', ...NOTHING };
  const checks: unknown = typeof row.checks === 'string' ? JSON.parse(row.checks) : row.checks;
  const named = Named.safeParse(checks).data;
  // Never shown without what is only for the look.
  if (row.status !== 'done' || !named) return { state: 'failed', ...NOTHING };
  return { state: 'ready', file_id: row.file_id, ...named };
}

/** How the newest picture of each design is, newest first. */
function designsOf(rows: readonly Row[]): RoomPictureState['designs'] {
  const first = rows.filter((r, i) => r.title && rows.findIndex((x) => x.key === r.key) === i);
  return first
    .flatMap((r) => {
      const { state, ...rest } = stateOf(r);
      return state === 'none' || state === 'closed' ? [] : [{ title: r.title!, state, ...rest }];
    })
    .slice(0, 20);
}
