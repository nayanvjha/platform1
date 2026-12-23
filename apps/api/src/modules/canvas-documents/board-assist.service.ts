import { Inject, Injectable } from '@nestjs/common';
import {
  BRIEF_ROOM_LABEL,
  Moodboard,
  type CanvasElement,
  type CanvasImport,
  type CanvasOpResult,
  type MoodboardAssistApplyBody,
  type MoodboardAssistBody,
  type MoodboardAssistDirection,
  type MoodboardAssistLatest,
  type MoodboardAssistPreview,
  type MoodboardAssistStarted,
  type MoodboardAssistState,
} from '@tatva/contracts';
import { deltaE, hexToLab, scene, type Lab } from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { allowedLines } from '../ai/capabilities/moodboard';
import { AiContextService } from '../ai/context.service';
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

/** Nearer than this a suggested colour counts as one the person asked to avoid (a target). */
const AVOID_DE = 20;
type Placed = Omit<CanvasElement, 'id' | 'z' | 'file_id' | 'version'>;

const MARKED: ReadonlySet<string> = new Set(['swatch', 'image', 'product']);

/** A photo comes in at up to 800 wide; here it fits its place in the three columns. */
function intoCell(e: Placed): Placed {
  const k = Math.min(1, 240 / Math.max(e.w, 1), 320 / Math.max(e.h, 1));
  return { ...e, w: Math.round(e.w * k), h: Math.round(e.h * k) };
}

/** The same answer led by its next colour, material and kind of furniture. */
function turned(m: Moodboard, by: number): Moodboard {
  const turn = <T>(list: T[]): T[] =>
    list.length ? list.map((_, i) => list[(i + by) % list.length]!) : list;
  return {
    ...m,
    colours: turn(m.colours),
    materials: turn(m.materials),
    furniture_direction: turn(m.furniture_direction),
  };
}

/**
 * MB-08 (`mvx_moodboard_assist`): "Suggest with Tatva AI" on a moodboard. One run of the existing
 * `moodboard` capability (words and colour values only; the slugs it may use are listed in the
 * request, the output hook refuses any other), then code picks: up to 6 of the person's saves nearest
 * the palette, up to 4 catalogue products by furniture direction and material, in up to three
 * directions. Each direction's name and "why" are written by code. Applying lays the picks out in one change (one undo step). Only the
 * owner of the moodboard asks; the usage limits and the refund rule are the gateway's. Never a price.
 */
@Injectable()
export class BoardAssistService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly docs: CanvasDocumentsService,
    private readonly gateway: AiGatewayService,
    private readonly features: FeatureFlagsService,
    private readonly context: AiContextService,
  ) {}

  private async on(): Promise<void> {
    await this.docs.assertOn();
    await this.features.assertOn('mvx_moodboard_assist', () => new ApiError('FEATURE_OFF'));
    // Saves and products are placed by the interior tools; without them only colours would be left.
    await this.features.assertOn('canvas_interior_tools', () => new ApiError('FEATURE_OFF'));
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
      ...(await this.savedWords(actor.userId, saves)),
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

  /** The tags and colours of the chosen saves, through the one reader that checks what may be sent. */
  private async savedWords(
    me: string,
    saves: readonly { id: string; board_id: string }[],
  ): Promise<string[]> {
    if (!saves.length) return [];
    const boards = [...new Set(saves.map((s) => s.board_id))];
    const read = await Promise.all(
      boards.map((b) =>
        this.context.serialiseBoardContext(
          b,
          saves.filter((s) => s.board_id === b).map((s) => s.id),
          me,
        ),
      ),
    );
    const swatches = await this.saveColours(
      me,
      saves.map((s) => s.id),
    );
    return [
      `Saves picked: ${saves.length}`,
      `Tags of the saves: ${JSON.stringify([...new Set(read.flatMap((c) => c.tags.map((t) => t.slug)))])}`,
      `Colours of the saves: ${JSON.stringify(
        [
          ...new Set([
            ...read.flatMap((c) => c.colours.map((x) => x.hex)),
            ...swatches.flatMap((x) => x.swatch ?? []),
          ]),
        ].slice(0, 12),
      )}`,
    ];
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
    const base = {
      run_id: r.id,
      brief: r.brief,
      notice: NOTICE,
      applied_direction: r.applied_direction,
    };
    if (r.status === 'done' && r.output) {
      const parsed = Moodboard.safeParse(r.output);
      if (!parsed.success) return { ...base, status: 'failed', message: FAILED, directions: [] };
      return {
        ...base,
        status: 'done',
        message: 'Ready',
        directions: await this.directions(actor.userId, r, parsed.data),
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

  /**
   * Up to three ways to use the one answer, made by code and so at no further use of the allowance:
   * each leads with another of its colours, materials and kinds of furniture. Names, reasons and picks
   * are code too, and the same answer always gives the same directions.
   */
  private async directions(
    me: string,
    r: RunRow,
    m: Moodboard,
  ): Promise<MoodboardAssistDirection[]> {
    const saves = await this.saveColours(me, r.save_item_ids);
    // A colour the person asked to leave out is dropped by code too, unless nothing would be left.
    const avoid = (r.brief.avoid_colours ?? []).map(hexToLab);
    const kept = m.colours.filter((c) =>
      avoid.every((a) => deltaE(a, hexToLab(c.hex.toLowerCase())) > AVOID_DE),
    );
    if (kept.length) m = { ...m, colours: kept };
    const out: MoodboardAssistDirection[] = [];
    for (let i = 0; i < Math.min(3, m.colours.length); i++) {
      // A second direction needs a colour and a material of its own, or it is the first one again.
      if (i > 0 && i >= m.materials.length) break;
      const d = await this.direction(r, turned(m, i), saves);
      if (!out.some((x) => x.name === d.name)) out.push(d);
    }
    return out;
  }

  /** The colours of the saves; a person's own notes and labels are neither sent nor placed. */
  private async saveColours(
    me: string,
    ids: string[],
  ): Promise<{ id: string; labs: Lab[]; swatch: string | null }[]> {
    if (!ids.length) return [];
    const rows = (await this.handle.db.execute(sql`
      SELECT i.id, ff.dominant_colours AS colours, i.swatch
        FROM board_items i JOIN boards b ON b.id = i.board_id
        LEFT JOIN file_features ff ON ff.file_id = i.file_id
       WHERE b.owner_user_id = ${me} AND i.kind NOT IN ('note', 'label') AND i.id IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)::uuid)`)) as unknown as {
      id: string;
      colours: unknown;
      swatch: unknown;
    }[];
    return rows.map((x) => ({
      id: x.id,
      swatch: json<{ hex?: string } | null>(x.swatch)?.hex ?? null,
      labs: [
        ...(json<{ hex?: string }[] | null>(x.colours) ?? []),
        ...[json<{ hex?: string } | null>(x.swatch) ?? {}],
      ].flatMap((c) =>
        typeof c.hex === 'string' && scene.HEX_COLOUR.test(c.hex)
          ? [hexToLab(c.hex.toLowerCase())]
          : [],
      ),
    }));
  }

  /** Name and "why" from code templates; picks by distance and tags. Deterministic for a fixture. */
  private async direction(
    r: RunRow,
    m: Moodboard,
    saved: readonly { id: string; labs: Lab[] }[],
  ): Promise<MoodboardAssistDirection> {
    const lead = m.colours[0]!.name.toLowerCase();
    const material = words(m.materials[0] ?? 'wood');
    const room = BRIEF_ROOM_LABEL[r.brief.room].toLowerCase();
    const why = r.brief.style
      ? `Built from your ${r.brief.style.toLowerCase()} style for the ${room}, led by ${lead}.`
      : `Built from your brief for the ${room}, led by ${lead}.`;
    const palette = m.colours.map((c) => ({ hex: c.hex.toLowerCase(), name: c.name }));
    const lab = palette.map((c) => hexToLab(c.hex));
    // The leading colour counts most, then the rest of the palette.
    const dist = (labs: readonly Lab[]) =>
      labs.length
        ? Math.min(...labs.flatMap((c) => lab.map((l, i) => deltaE(c, l) + (i ? 5 : 0))))
        : 1000;
    const saves = saved
      .map((x) => ({ id: x.id, d: dist(x.labs) }))
      .sort((a, b) => a.d - b.d || (a.id < b.id ? -1 : 1))
      .slice(0, 6)
      .map((x) => x.id);
    const products = (await this.handle.db.execute(sql`
      WITH kinds AS (SELECT * FROM jsonb_array_elements_text(${JSON.stringify(m.furniture_direction)}::jsonb) WITH ORDINALITY k(slug, n)),
           stuff AS (SELECT * FROM jsonb_array_elements_text(${JSON.stringify(m.materials)}::jsonb) WITH ORDINALITY k(slug, n))
      SELECT p.id FROM catalogue_products p JOIN kinds ON kinds.slug = p.category
       WHERE p.status = 'active'
       ORDER BY (SELECT min(s.n) FROM stuff s WHERE s.slug = ANY (p.materials)) NULLS LAST, kinds.n, p.name, p.id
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

  /** The person's own last run on this moodboard, for a day. */
  async latest(actor: UserActor, docId: string): Promise<MoodboardAssistLatest> {
    await this.on();
    await this.docs.access(this.handle.db, actor.userId, docId, 'edit');
    const [r] = (await this.handle.db.execute(sql`
      SELECT id FROM canvas_assist_runs
       WHERE document_id = ${docId} AND member_id = ${actor.userId}
         AND created_at > now() - interval '24 hours'
       ORDER BY created_at DESC, id LIMIT 1`)) as unknown as { id: string }[];
    return { run: r ? await this.get(actor, docId, r.id) : null };
  }

  /** What a direction puts down, from its own top left corner, every item marked as a suggestion. */
  private async layout(actor: UserActor, docId: string, runId: string, direction: number) {
    const state = await this.get(actor, docId, runId);
    const dir = state.status === 'done' ? state.directions[direction] : undefined;
    if (!dir)
      throw new ApiError('VALIDATION_FAILED', {
        issues: [{ path: '$.direction', rule: 'no_such_direction' }],
      });
    const { doc } = await this.docs.access(this.handle.db, actor.userId, docId, 'edit');
    const elements: Placed[] = dir.palette.map((c, i) => ({
      type: 'swatch',
      parent_id: null,
      rotation: 0,
      locked: false,
      x: i * 170,
      y: 0,
      w: 160,
      h: 200,
      props: { name: c.name.slice(0, 120), hex: c.hex },
    }));
    const trusted: string[] = [];
    const at = (n: number) => ({ x: (n % 3) * 260, y: 240 + Math.floor(n / 3) * 340 });
    let n = 0;
    const wanted: CanvasImport[] = [
      ...dir.picks.saves.map((item_id) => ({ source: 'board_item' as const, item_id, x: 0, y: 0 })),
      ...dir.picks.products.map((product_id) => ({
        source: 'catalogue_product' as const,
        product_id,
        x: 0,
        y: 0,
      })),
    ];
    for (const body of wanted) {
      let r: Awaited<ReturnType<CanvasDocumentsService['resolveImport']>>;
      try {
        r = await this.docs.resolveImport(actor, doc, { ...body, ...at(n) });
      } catch (e) {
        // A save or product that can no longer be shown is left out; any other fault is a fault.
        if (e instanceof ApiError) continue;
        throw e;
      }
      // Only a kind that can carry the suggestion mark is placed; none goes on without it.
      if (r.elements.some((e) => !MARKED.has(e.type))) continue;
      elements.push(...r.elements.map(intoCell));
      trusted.push(...r.trusted);
      n += 1;
    }
    // Every item a person takes from a suggestion says so, for as long as it is on the moodboard.
    return {
      trusted,
      elements: elements.map((e): Placed => ({
        ...e,
        props: { ...e.props, suggested: 'tatva_ai' },
      })),
    };
  }

  /** The same items Apply would add, with small pictures; nothing is written. */
  async preview(
    actor: UserActor,
    docId: string,
    runId: string,
    direction: number,
  ): Promise<MoodboardAssistPreview> {
    const { elements } = await this.layout(actor, docId, runId, direction);
    const text = (v: unknown) => (typeof v === 'string' ? v : '');
    return {
      items: await Promise.all(
        elements.map(async (e) => ({
          x: e.x,
          y: e.y,
          w: e.w,
          h: e.h,
          name: text(e.props.name) || text(e.props.alt) || text(e.props.text) || 'Picture',
          hex: text(e.props.hex) || null,
          picture_url:
            typeof e.props.file_id === 'string'
              ? await this.docs.readableUrl(e.props.file_id, 'thumb').catch(() => null)
              : null,
        })),
      ),
    };
  }

  /** One change, to the right of what is there. */
  async apply(
    actor: UserActor,
    docId: string,
    runId: string,
    body: MoodboardAssistApplyBody,
  ): Promise<CanvasOpResult> {
    const { elements, trusted } = await this.layout(actor, docId, runId, body.direction);
    const [far] = (await this.handle.db.execute(sql`
      SELECT coalesce(max(x + w), -80)::float AS right_edge, coalesce(max(z), 0)::float AS z
        FROM canvas_elements
       WHERE document_id = ${docId} AND deleted_at IS NULL AND parent_id IS NULL`)) as unknown as {
      right_edge: number;
      z: number;
    }[];
    const left = Math.round(far!.right_edge) + 80;
    const result = await this.docs.applyBatch(
      actor,
      docId,
      {
        base_version: body.base_version,
        ops: elements.map((e, i) => ({
          op: 'create' as const,
          element: { ...e, x: e.x + left, id: randomUUID(), z: far!.z + 1 + i },
        })),
      },
      new Set(trusted),
    );
    await this.handle.db.execute(sql`
      UPDATE canvas_assist_runs SET applied_direction = ${body.direction} WHERE id = ${runId}`);
    return result;
  }
}
