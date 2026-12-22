import { Inject, Injectable } from '@nestjs/common';
import {
  BRIEF_ROOM_LABEL,
  Moodboard,
  type CanvasElementCreate,
  type CanvasOpResult,
  type MoodboardAssistApplyBody,
  type MoodboardAssistBody,
  type MoodboardAssistDirection,
  type MoodboardAssistStarted,
  type MoodboardAssistState,
} from '@tatva/contracts';
import { deltaE, hexToLab } from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { allowedLines } from '../ai/capabilities/moodboard';
import { AiGatewayService } from '../ai/gateway.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { CanvasDocumentsService } from './canvas-documents.service';

const NOTICE =
  'Suggestions only. Colours and picks come from your saves and the Tatva catalogue.' as const;
const FAILED = 'Tatva AI could not finish this. Your saves were not changed and nothing was used.';
const json = <T>(v: unknown): T => (typeof v === 'string' ? (JSON.parse(v) as T) : (v as T));
const words = (slug: string) => slug.replace(/[_-]+/g, ' ');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

interface RunRow {
  id: string;
  ai_run_id: string | null;
  brief: {
    room: keyof typeof BRIEF_ROOM_LABEL;
    style?: string;
    avoid_colours?: string[];
    note?: string;
  };
  save_item_ids: string[];
  applied_direction: number | null;
  status: string | null;
  output: unknown;
}

/** What a created element carries when its builder did not say (spread before the element). */
const ELEMENT_DEFAULTS = { parent_id: null, rotation: 0, locked: false } as const;

/**
 * MB-08 (`mvx_moodboard_assist`): "Suggest with Tatva AI" on a moodboard. One run of the existing
 * `moodboard` capability (words and colour values only; the slugs it may use are listed in the
 * request, the output hook refuses any other), then code picks: up to 6 of the person's saves nearest
 * the palette, up to 4 catalogue products by furniture direction and material. The direction's name and
 * its "why" are written by code. Applying lays the picks out in one change (one undo step). Only the
 * owner of the moodboard asks; the usage limits and the refund rule are the gateway's. Never a price.
 */
@Injectable()
export class BoardAssistService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly docs: CanvasDocumentsService,
    private readonly gateway: AiGatewayService,
    private readonly features: FeatureFlagsService,
  ) {}

  private async on(): Promise<void> {
    await this.docs.assertOn();
    await this.features.assertOn('mvx_moodboard_assist', () => new ApiError('FEATURE_OFF'));
  }

  async start(
    actor: UserActor,
    docId: string,
    body: MoodboardAssistBody,
  ): Promise<MoodboardAssistStarted> {
    await this.on();
    await this.docs.access(this.handle.db, actor.userId, docId, 'edit');
    // Consent, the switch for the capability and the limits are checked here, before any save is read.
    await this.gateway.preflight(actor, 'moodboard');
    const saves = body.save_item_ids.length
      ? ((await this.handle.db.execute(sql`
          SELECT i.id, i.board_id FROM board_items i JOIN boards b ON b.id = i.board_id
           WHERE b.owner_user_id = ${actor.userId} AND b.deleted_at IS NULL
             AND i.id IN (SELECT jsonb_array_elements_text(${JSON.stringify(body.save_item_ids)}::jsonb)::uuid)`)) as unknown as {
          id: string;
          board_id: string;
        }[])
      : [];
    if (saves.length !== new Set(body.save_item_ids).size) throw new ApiError('NOT_FOUND');
    const allowed = await this.allowed();
    const { brief } = body;
    const text = [
      `From a moodboard brief for: ${BRIEF_ROOM_LABEL[brief.room]}`,
      ...(brief.style ? [`Style: ${brief.style}`] : []),
      ...(brief.avoid_colours?.length
        ? [`Colours to avoid: ${JSON.stringify(brief.avoid_colours)}`]
        : []),
      ...(brief.note ? [`Note: ${brief.note}`] : []),
      ...(saves.length ? [`Saves picked: ${saves.length}`] : []),
      allowedLines(allowed),
    ].join('\n');
    const { runId } = await this.gateway.createRun(actor, {
      capability: 'moodboard',
      inputFileIds: [],
      userText: text,
      params: { room_type: brief.room, allowed_slugs: allowed, assist_document_id: docId },
    });
    const id = randomUUID();
    await this.handle.db.execute(sql`
      INSERT INTO canvas_assist_runs (id, document_id, member_id, ai_run_id, brief, save_item_ids)
      VALUES (${id}, ${docId}, ${actor.userId}, ${runId}, ${JSON.stringify(brief)}::jsonb,
              ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(saves.map((s) => s.id))}::jsonb)::uuid))`);
    return { run_id: id };
  }

  private async allowed(): Promise<{ material: string[]; furniture: string[] }> {
    const rows = (await this.handle.db.execute(sql`
      SELECT kind::text AS kind, slug::text AS slug FROM tags
       WHERE kind IN ('material', 'furniture') AND status = 'active' ORDER BY slug`)) as unknown as {
      kind: string;
      slug: string;
    }[];
    return {
      material: rows.filter((r) => r.kind === 'material').map((r) => r.slug),
      furniture: rows.filter((r) => r.kind === 'furniture').map((r) => r.slug),
    };
  }

  private async load(actor: UserActor, docId: string, runId: string): Promise<RunRow> {
    const [r] = (await this.handle.db.execute(sql`
      SELECT a.id, a.ai_run_id, a.brief, a.save_item_ids, a.applied_direction,
             r.status::text AS status, r.output
        FROM canvas_assist_runs a LEFT JOIN ai_runs r ON r.id = a.ai_run_id
       WHERE a.id = ${runId} AND a.document_id = ${docId} AND a.member_id = ${actor.userId}`)) as unknown as RunRow[];
    if (!r) throw new ApiError('NOT_FOUND');
    return { ...r, brief: json(r.brief), output: json(r.output) };
  }

  async get(actor: UserActor, docId: string, runId: string): Promise<MoodboardAssistState> {
    await this.on();
    await this.docs.access(this.handle.db, actor.userId, docId, 'edit');
    const r = await this.load(actor, docId, runId);
    const base = { run_id: r.id, notice: NOTICE, applied_direction: r.applied_direction };
    if (r.status === 'done' && r.output) {
      const parsed = Moodboard.safeParse(r.output);
      if (!parsed.success) return { ...base, status: 'failed', message: FAILED, directions: [] };
      return {
        ...base,
        status: 'done',
        message: 'Ready',
        directions: [await this.direction(actor.userId, r, parsed.data)],
      };
    }
    if (r.status === 'blocked_policy')
      return { ...base, status: 'blocked', message: FAILED, directions: [] };
    if (
      !r.status ||
      r.status === 'failed' ||
      r.status === 'cancelled' ||
      r.status === 'unclear_photo'
    )
      return { ...base, status: 'failed', message: FAILED, directions: [] };
    return {
      ...base,
      status: 'working',
      message: r.status === 'queued' ? 'Reading your saves' : 'Choosing directions',
      directions: [],
    };
  }

  /** Name and "why" from code templates; picks by distance and tags. Deterministic for a fixture. */
  private async direction(me: string, r: RunRow, m: Moodboard): Promise<MoodboardAssistDirection> {
    const lead = m.colours[0]!.name.toLowerCase();
    const material = words(m.materials[0] ?? 'wood');
    const room = BRIEF_ROOM_LABEL[r.brief.room].toLowerCase();
    const why = r.brief.style
      ? `Built from your ${r.brief.style.toLowerCase()} style for the ${room}.`
      : `Built from your brief for the ${room}.`;
    const palette = m.colours.map((c) => ({ hex: c.hex.toLowerCase(), name: c.name }));
    const lab = palette.map((c) => hexToLab(c.hex));
    let saves: string[] = [];
    if (r.save_item_ids.length) {
      const rows = (await this.handle.db.execute(sql`
        SELECT i.id, ff.dominant_colours AS colours
          FROM board_items i JOIN boards b ON b.id = i.board_id
          LEFT JOIN file_features ff ON ff.file_id = i.file_id
         WHERE b.owner_user_id = ${me} AND i.id IN (SELECT jsonb_array_elements_text(${JSON.stringify(r.save_item_ids)}::jsonb)::uuid)`)) as unknown as {
        id: string;
        colours: unknown;
      }[];
      const dist = (colours: unknown): number => {
        const cs = (json<{ hex?: string }[] | null>(colours) ?? []).filter(
          (c) => typeof c.hex === 'string',
        );
        if (!cs.length) return 1000;
        return Math.min(...cs.flatMap((c) => lab.map((l) => deltaE(hexToLab(c.hex!), l))));
      };
      saves = rows
        .map((x) => ({ id: x.id, d: dist(x.colours) }))
        .sort((a, b) => a.d - b.d || (a.id < b.id ? -1 : 1))
        .slice(0, 6)
        .map((x) => x.id);
    }
    const products = (await this.handle.db.execute(sql`
      SELECT p.id FROM catalogue_products p
       WHERE p.status = 'active' AND p.category = ANY (ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(m.furniture_direction)}::jsonb)))
       ORDER BY (SELECT count(*) FROM unnest(p.materials) mt WHERE mt = ANY (ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(m.materials)}::jsonb)))) DESC, p.name, p.id
       LIMIT 4`)) as unknown as { id: string }[];
    return {
      name: cap(`${lead} and ${material}`.split(/\s+/).slice(0, 4).join(' ')),
      palette,
      materials: m.materials.map(words),
      furniture: m.furniture_direction.map(words),
      why,
      picks: { saves, products: products.map((p) => p.id) },
    };
  }

  /** One change: the palette as swatches, then the picked saves and products, in a column to the right. */
  async apply(
    actor: UserActor,
    docId: string,
    runId: string,
    body: MoodboardAssistApplyBody,
  ): Promise<CanvasOpResult> {
    const state = await this.get(actor, docId, runId);
    const dir = state.status === 'done' ? state.directions[body.direction] : undefined;
    if (!dir)
      throw new ApiError('VALIDATION_FAILED', {
        issues: [{ path: '$.direction', rule: 'no_such_direction' }],
      });
    const { doc } = await this.docs.access(this.handle.db, actor.userId, docId, 'edit');
    const [far] = (await this.handle.db.execute(sql`
      SELECT coalesce(max(x + w), 0)::float AS right_edge, coalesce(max(z), 0)::float AS z
        FROM canvas_elements WHERE document_id = ${docId} AND deleted_at IS NULL`)) as unknown as {
      right_edge: number;
      z: number;
    }[];
    const left = Math.round(far!.right_edge) + 80;
    const elements: Omit<CanvasElementCreate, 'id' | 'z'>[] = [];
    const trusted: string[] = [];
    dir.palette.forEach((c, i) =>
      elements.push({
        type: 'swatch',
        x: left + i * 170,
        y: 0,
        w: 160,
        h: 200,
        props: { name: c.name.slice(0, 120), hex: c.hex },
      } as never),
    );
    const at = (n: number) => ({ x: left + (n % 3) * 260, y: 240 + Math.floor(n / 3) * 340 });
    let n = 0;
    for (const itemId of dir.picks.saves) {
      try {
        const r = await this.docs.resolveImport(actor, doc, {
          source: 'board_item',
          item_id: itemId,
          ...at(n),
        } as never);
        for (const e of r.elements) elements.push(e);
        trusted.push(...r.trusted);
        n += 1;
      } catch {
        // A save that can no longer be shown is left out, never an error for the whole change.
      }
    }
    for (const productId of dir.picks.products) {
      try {
        const r = await this.docs.resolveImport(actor, doc, {
          source: 'catalogue_product',
          product_id: productId,
          ...at(n),
        } as never);
        for (const e of r.elements) elements.push(e);
        trusted.push(...r.trusted);
        n += 1;
      } catch {
        // Likewise for a product that left the catalogue.
      }
    }
    const result = await this.docs.applyBatch(
      actor,
      docId,
      {
        base_version: body.base_version,
        ops: elements.map((e, i) => ({
          op: 'create' as const,
          element: {
            // Defaults for an element a builder left without them; the element's own values win.
            ...ELEMENT_DEFAULTS,
            ...e,
            id: randomUUID(),
            z: far!.z + 1 + i,
          },
        })),
      },
      new Set(trusted),
    );
    await this.handle.db.execute(sql`
      UPDATE canvas_assist_runs SET applied_direction = ${body.direction} WHERE id = ${runId}`);
    return result;
  }
}
