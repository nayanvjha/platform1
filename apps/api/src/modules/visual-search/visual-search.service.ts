import { Inject, Injectable } from '@nestjs/common';
import {
  VISUAL_SEARCH_COPY,
  VISUAL_SEARCH_MAX_BYTES,
  VISUAL_SEARCH_MAX_RESULTS,
  VISUAL_SEARCH_PER_DAY,
  type VisualSearchRequest,
  type VisualSearchResult,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimitService } from '../../common/rate-limit/rate-limit.service';
import { ENV, type Env } from '../../config/env';
import { DB } from '../../infra/infra.module';
import { notBlocked, notHidden } from '../ideas/ideas.query';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { selectEmbedder } from './engine';
import { sniffImage, validVector } from './image-check';
import { PgVisualIndex } from './pg-visual-index';
import type { ImageEmbedder, VisualIndex } from './ports';

/**
 * Where the model and the index plug in. Both stay null in every deployed environment until
 * D-VD-02 (model licence) and D-SMC-11 (counsel) are recorded and pgvector is enabled; tests set
 * the fakes. A provider, so one instance is shared by the app.
 */
@Injectable()
export class VisualSearchEngine {
  embedder: ImageEmbedder | null = null;
  index: VisualIndex | null = null;
}

const notReady = () =>
  new ApiError('SERVICE_UNAVAILABLE', {
    reason: 'index_not_ready',
    message: VISUAL_SEARCH_COPY.not_ready,
  });

/**
 * PT-07 "Find this look". The photo is decoded into memory, checked by its own first bytes, given
 * to the encoder, and dropped when the request ends: it is never written to storage, the database
 * or a log (FR-4, D-VD-06). Results are re-checked against the eligible ideas, blocks and hides in
 * one query, in the index's order, so the index can only ever remove a row.
 */
@Injectable()
export class VisualSearchService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly flags: FeatureFlagsService,
    private readonly settings: SettingsService,
    private readonly limiter: RateLimitService,
    private readonly engine: VisualSearchEngine,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private configured: { embedder: ImageEmbedder; index: VisualIndex } | null | undefined;

  /**
   * The fakes set on the engine win (tests). Otherwise the real encoder, only when a model path is
   * configured (the switch is already known to be on), over the guarded pgvector index.
   */
  private wiring(): { embedder: ImageEmbedder; index: VisualIndex | null } | null {
    const { embedder, index } = this.engine;
    if (embedder) return { embedder, index };
    if (this.configured === undefined) {
      const real = selectEmbedder(this.env);
      this.configured = real ? { embedder: real, index: new PgVisualIndex(this.db) } : null;
    }
    return (
      this.configured && {
        embedder: this.configured.embedder,
        index: index ?? this.configured.index,
      }
    );
  }

  async search(actor: UserActor, body: VisualSearchRequest): Promise<VisualSearchResult> {
    await this.flags.assertOn('mvx_visual_search');
    await this.perDay(actor.userId);

    const image = Buffer.from(body.image_base64, 'base64');
    if (image.length > VISUAL_SEARCH_MAX_BYTES) {
      throw new ApiError('PAYLOAD_TOO_LARGE', { max_bytes: VISUAL_SEARCH_MAX_BYTES });
    }
    const kind = sniffImage(image);
    if (kind === null || kind !== body.mime) {
      throw new ApiError('VALIDATION_FAILED', {
        fields: [{ path: 'image_base64', rule: 'image' }],
      });
    }

    const wired = this.wiring();
    const embedder = wired?.embedder;
    const index = wired?.index;
    if (!embedder || !index) throw notReady();
    if (index.ready && !(await index.ready())) throw notReady();
    const vector = await embedder.embed(image, kind, body.crop);
    if (!validVector(vector, embedder.dimensions)) throw new ApiError('SERVICE_UNAVAILABLE');
    const near = await index.nearest(
      vector,
      embedder.modelVersion,
      VISUAL_SEARCH_MAX_RESULTS * 2,
      actor.userId,
    );
    if (near === null) throw notReady();
    const ids = near.map((n) => n.portfolio_image_id);
    return {
      data: (await this.visible(ids, actor.userId))
        .slice(0, VISUAL_SEARCH_MAX_RESULTS)
        .map((portfolio_image_id, i) => ({ portfolio_image_id, rank: i + 1 })),
      model_version: embedder.modelVersion,
    };
  }

  /** FR-7: the daily bucket beside the route's per-minute one (`limits.rate` may change both). */
  private async perDay(userId: string): Promise<void> {
    const limits = await this.settings.get(SETTING.rateLimits.key, SETTING.rateLimits.schema);
    const setting = (limits as Record<string, unknown>).visual_searches_per_day;
    const limit =
      typeof setting === 'number' && Number.isInteger(setting) && setting > 0
        ? setting
        : VISUAL_SEARCH_PER_DAY;
    const result = await this.limiter.consume(
      { id: 'L-VISUAL-DAY', limit, windowS: 86_400 },
      `u:${userId}`,
    );
    if (!result.allowed) {
      throw new ApiError('RATE_LIMITED', { retry_after_s: result.retryAfterS }, undefined, {
        'Retry-After': String(result.retryAfterS),
      });
    }
  }

  /** The ids the viewer may see now, in the given order (eligible, not blocked, not hidden). */
  private async visible(ids: readonly string[], viewer: string): Promise<string[]> {
    const uuids = ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    if (uuids.length === 0) return [];
    const rows = (await this.db.db.execute(sql`
      SELECT i.idea_id::text AS id FROM ideas_eligible i
       WHERE i.idea_id IN (${sql.join(
         uuids.map((id) => sql`${id}::uuid`),
         sql`, `,
       )})
         AND ${notBlocked(viewer)} AND ${notHidden(viewer)}`)) as unknown as { id: string }[];
    const ok = new Set(rows.map((r) => r.id));
    return uuids.filter((id, i) => ok.has(id) && uuids.indexOf(id) === i);
  }
}
