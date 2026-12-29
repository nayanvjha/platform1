import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  ROOM_PICTURE_KIND,
  ROOM_PICTURE_VERSION,
  RoomPictureState,
  type RoomPictureAsk,
} from '@tatva/contracts';
import { canonicalJson } from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import type { UserActor } from '../../common/access/current-user.decorator';
import { DB } from '../../infra/infra.module';
import { AiGatewayService } from '../ai/gateway.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';

interface Row {
  status: string;
  file_id: string | null;
  checks: unknown;
}
const Named = RoomPictureState.pick({ note: true, added: true });
const NOTHING = { file_id: null, note: '', added: [] };

/**
 * A realistic picture of a planned bedroom, for the look only (`lab_room_picture`, testers only).
 * This side freezes the room into one `plan_render` run and says how far it is; the worker has the
 * room drawn and the picture made (`home-room-picture.ts`). The same room never costs twice.
 */
@Injectable()
export class RoomPictureService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly flags: FeatureFlagsService,
    private readonly gateway: AiGatewayService,
    private readonly settings: SettingsService,
  ) {}

  async ask(actor: UserActor, { make, ...room }: RoomPictureAsk): Promise<RoomPictureState> {
    await this.flags.assertOn('lab_room_picture');
    const credits = await this.settings.getOptional(
      SETTING.aiCredits.key,
      SETTING.aiCredits.schema,
    );
    if (!credits?.testers.includes(actor.userId))
      return { state: 'closed', ...NOTHING, left: null };

    const key = createHash('sha256')
      .update(canonicalJson({ version: ROOM_PICTURE_VERSION, ...room }))
      .digest('hex');
    const rows = await this.handle.sql<Row[]>`
      SELECT r.status::text AS status, f.id AS file_id, o.checks->'room_picture' AS checks
        FROM ai_runs r
        LEFT JOIN ai_run_outputs o ON o.run_id = r.id AND o.variant_index = 0
        LEFT JOIN files f ON f.id = o.file_id AND f.deleted_at IS NULL
       WHERE r.user_id = ${actor.userId} AND r.capability = 'plan_render' AND r.deleted_at IS NULL
         AND r.params->>'kind' = ${ROOM_PICTURE_KIND} AND r.params->>'key' = ${key}
       ORDER BY r.created_at DESC, r.id`;
    const was = stateOf(rows[0]);
    if (!make || was.state === 'making' || was.state === 'ready')
      return { ...was, left: await this.left(actor.userId) };
    await this.gateway.createRun(actor, {
      capability: 'plan_render',
      inputFileIds: [],
      promptVersion: ROOM_PICTURE_VERSION,
      params: { kind: ROOM_PICTURE_KIND, key, concepts: 1, aspect: '3:2', source: room },
      // A double press is one run; asking again after a failure is a new one.
      nonce: `${key.slice(0, 48)}:${rows.length}`,
    });
    return { state: 'making', ...NOTHING, left: await this.left(actor.userId) };
  }

  private async left(userId: string): Promise<number | null> {
    const limits = await this.settings.getOptional(SETTING.aiLimits.key, SETTING.aiLimits.schema);
    const limit = limits?.plan_render;
    if (!limit) return null;
    const used = await this.gateway.usedInPeriod(userId, 'plan_render', limit.period_days);
    return Math.max(0, limit.count - used.count);
  }
}

function stateOf(row: Row | undefined): Omit<RoomPictureState, 'left'> {
  // A picture made and since deleted can be made again.
  if (!row || (row.status === 'done' && !row.file_id)) return { state: 'none', ...NOTHING };
  if (['queued', 'running', 'partial'].includes(row.status)) return { state: 'making', ...NOTHING };
  const checks: unknown = typeof row.checks === 'string' ? JSON.parse(row.checks) : row.checks;
  const named = Named.safeParse(checks).data;
  // Never shown without what is only for the look.
  if (row.status !== 'done' || !named) return { state: 'failed', ...NOTHING };
  return { state: 'ready', file_id: row.file_id, ...named };
}
