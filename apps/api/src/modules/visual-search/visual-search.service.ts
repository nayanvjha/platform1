import { Inject, Injectable } from '@nestjs/common';
import { selectEmbedder } from '@tatva/ai/clip';
import {
  VISUAL_SEARCH_COPY,
  VISUAL_SEARCH_MAX_BYTES,
  VISUAL_SEARCH_MAX_RESULTS,
  VISUAL_SEARCH_MIN_INDEXED,
  VISUAL_SEARCH_PER_DAY,
  type VisualSearchRequest,
  type RoomType,
  type VisualChip,
  type VisualSearchResult,
  type VisualSearchStatus,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimitService } from '../../common/rate-limit/rate-limit.service';
import { ENV, type Env } from '../../config/env';
import { DB } from '../../infra/infra.module';
import { designNotHidden, roomsFound } from '../ideas/ideas.query';
import { LibraryReader } from '../library/library-reader';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { sniffImage, validVector } from './image-check';
import { inRooms, PgVisualIndex } from './pg-visual-index';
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
 * or a log (FR-4, D-VD-06). Results are library designs only, re-checked against the one rights
 * rule (`visual_search_eligible`, 0481) and the member's hides and reports, in the index's order,
 * so the index can only ever remove a row.
 */
@Injectable()
export class VisualSearchService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly flags: FeatureFlagsService,
    private readonly settings: SettingsService,
    private readonly limiter: RateLimitService,
    private readonly engine: VisualSearchEngine,
    private readonly library: LibraryReader,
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

  /**
   * 404 unless the switch and the Studio are on (library designs are Studio content) and this
   * person is in the stage: our own accounts (`analytics.internal_user_ids`) until the switch row
   * also says `members: true` (FR-9).
   */
  private async assertOpen(userId: string): Promise<void> {
    await this.flags.assertOn('mvx_visual_search');
    const [studio, stage] = await Promise.all([
      this.settings.get(SETTING.studioFeatures.key, SETTING.studioFeatures.schema),
      this.settings.get(
        SETTING.mvxVisualSearchFeatures.key,
        SETTING.mvxVisualSearchFeatures.schema,
      ),
    ]);
    if (!studio.enabled) throw new ApiError('NOT_FOUND');
    if ((stage as { members?: unknown }).members === true) return;
    const own = await this.settings.raw('analytics.internal_user_ids');
    if (!Array.isArray(own) || !own.includes(userId)) throw new ApiError('NOT_FOUND');
  }

  async status(actor: UserActor): Promise<VisualSearchStatus> {
    await this.assertOpen(actor.userId);
    return { available: true };
  }

  async search(actor: UserActor, body: VisualSearchRequest): Promise<VisualSearchResult> {
    await this.assertOpen(actor.userId);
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
    const rooms = body.room ? roomsFound([body.room]) : [];
    const indexed = await index.count(embedder.modelVersion, rooms);
    if (indexed === null || indexed < VISUAL_SEARCH_MIN_INDEXED) throw notReady();
    const vector = await embedder.embed(image, kind, body.crop);
    if (!validVector(vector, embedder.dimensions)) throw new ApiError('SERVICE_UNAVAILABLE');
    const near = await index.nearest(
      vector,
      embedder.modelVersion,
      VISUAL_SEARCH_MAX_RESULTS * 2,
      actor.userId,
      rooms,
    );
    if (near === null) throw notReady();
    const ids = await this.visible(
      near.map((n) => n.design_id),
      actor.userId,
      rooms,
    );
    const designs = await this.library.designs(ids);
    const shown = ids.flatMap((id) => designs.get(id) ?? []).slice(0, VISUAL_SEARCH_MAX_RESULTS);
    const chips = await this.chips(shown.map((d) => d.image.file_id));
    return {
      data: shown.map((design, i) => ({
        rank: i + 1,
        design,
        colours: chips.get(design.image.file_id)?.colour_family ?? [],
        materials: chips.get(design.image.file_id)?.material ?? [],
      })),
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

  /**
   * The design ids the viewer may be shown now, in the given order: licensed for Tatva AI and
   * published (`visual_search_eligible`), in the asked room, not hidden and not reported by them.
   */
  private async visible(
    ids: readonly string[],
    viewer: string,
    rooms: readonly RoomType[],
  ): Promise<string[]> {
    const uuids = ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    if (uuids.length === 0) return [];
    const rows = (await this.db.db.execute(sql`
      SELECT v.design_id::text AS id FROM visual_search_eligible v
       WHERE v.design_id IN (${sql.join(
         uuids.map((id) => sql`${id}::uuid`),
         sql`, `,
       )})
         ${inRooms(rooms)}
         AND ${designNotHidden(viewer, sql.raw('v.design_id'))}`)) as unknown as { id: string }[];
    const ok = new Set(rows.map((r) => r.id));
    return uuids.filter((id, i) => ok.has(id) && uuids.indexOf(id) === i);
  }

  /**
   * FR-5: each file's confirmed material and colour tags, plus the measured colour families while
   * Studio facets count them. A model's suggestion never becomes a chip.
   */
  private async chips(
    fileIds: readonly string[],
  ): Promise<Map<string, { material?: VisualChip[]; colour_family?: VisualChip[] }>> {
    const out = new Map<string, { material?: VisualChip[]; colour_family?: VisualChip[] }>();
    if (fileIds.length === 0) return out;
    const cfg = await this.settings.get(SETTING.studioFacets.key, SETTING.studioFacets.schema);
    const files = sql.join(
      fileIds.map((id) => sql`${id}::uuid`),
      sql`, `,
    );
    const measured = cfg.colour_derived
      ? sql`UNION SELECT fc.file_id, fc.tag_id FROM file_colour_families fc
             WHERE fc.file_id IN (${files}) AND fc.share >= ${cfg.colour_min_share}`
      : sql``;
    const rows = (await this.db.db.execute(sql`
      SELECT x.file_id::text AS file_id, t.kind::text AS kind, t.slug::text AS slug, t.name
        FROM (SELECT ft.file_id, ft.tag_id FROM file_tags ft
               WHERE ft.file_id IN (${files}) AND ft.source <> 'model_suggested'
              ${measured}) x
        JOIN tags t ON t.id = x.tag_id AND t.status = 'active'
                   AND t.kind IN ('material', 'colour_family')
       ORDER BY t.sort_order, t.name`)) as unknown as {
      file_id: string;
      kind: 'material' | 'colour_family';
      slug: string;
      name: string;
    }[];
    for (const r of rows) {
      const entry = out.get(r.file_id) ?? {};
      (entry[r.kind] ??= []).push({ slug: r.slug, name: r.name });
      out.set(r.file_id, entry);
    }
    return out;
  }
}
