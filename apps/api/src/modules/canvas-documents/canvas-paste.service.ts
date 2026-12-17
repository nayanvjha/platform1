import { Inject, Injectable } from '@nestjs/common';
import type {
  CanvasElementCreate,
  CanvasFocus,
  CanvasImport,
  CanvasPasteBody,
  CanvasPasteRefusal,
  CanvasPasteResult,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { planReachable } from '../plans/plan-access';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { CanvasDocumentsService, type DocRow } from './canvas-documents.service';

const json = <T>(v: unknown): T => (typeof v === 'string' ? (JSON.parse(v) as T) : (v as T));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOf = (v: unknown) => (typeof v === 'string' && UUID.test(v) ? v : null);

type Props = Record<string, unknown>;
type Item = CanvasElementCreate;
type Resolve = (s: CanvasImport) => ReturnType<CanvasDocumentsService['resolveImport']>;
/** What the server already knows of one picture on either canvas. */
interface Known {
  props: Props;
  madeWithAi: boolean;
}
/** The props the client decides on a picture; everything about its rights is the server's. */
const CLIENT_PROPS = ['alt', 'crop', 'flip_x', 'flip_y', 'opacity', 'caption', 'credit'] as const;
const pick = (p: Props, keys: readonly string[]): Props =>
  Object.fromEntries(keys.filter((k) => p[k] !== undefined).map((k) => [k, p[k]]));

class Refused extends Error {
  constructor(readonly reason: CanvasPasteRefusal) {
    super(reason);
  }
}

/**
 * SMC-04 (F-48): items copied from one canvas into another. Every picture's rights are worked out
 * again by the import rules (`CanvasDocumentsService.resolveImport`) or, for an upload, by
 * `checkFile`; what the client says about a file's source, credit or Tatva AI mark is never used to
 * allow or to relax anything. A refused item is left out and named; the rest is one op batch.
 */
@Injectable()
export class CanvasPasteService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly features: FeatureFlagsService,
    private readonly docs: CanvasDocumentsService,
  ) {}

  private get db() {
    return this.handle.db;
  }

  private async assertOn(): Promise<void> {
    await this.docs.assertOn();
    if (!(await this.features.isOn('smc_canvas_edit'))) throw new ApiError('FEATURE_OFF');
  }

  /** F-62: the part of a picture on this canvas worth keeping; null while not worked out. */
  async focus(actor: UserActor, id: string, fileId: string): Promise<CanvasFocus> {
    await this.assertOn();
    await this.docs.access(this.db, actor.userId, id, 'view');
    const [r] = (await this.db.execute(sql`
      SELECT (SELECT ff.focus_box FROM file_features ff WHERE ff.file_id = e.file_id) AS focus_box
        FROM canvas_elements e
       WHERE e.document_id = ${id} AND e.file_id = ${fileId} AND e.deleted_at IS NULL
       LIMIT 1`)) as unknown as { focus_box: unknown }[];
    if (!r) throw new ApiError('NOT_FOUND');
    const b = json<{ x: number; y: number; w: number; h: number } | null>(r.focus_box);
    return { focus_box: b ? { x: b.x, y: b.y, w: b.w, h: b.h } : null };
  }

  async paste(actor: UserActor, id: string, body: CanvasPasteBody): Promise<CanvasPasteResult> {
    await this.assertOn();
    const me = actor.userId;
    const { doc: from } = await this.docs.access(this.db, me, body.from_document_id, 'view');
    const { doc } = await this.docs.access(this.db, me, id, 'edit');
    const items = parentsFirst(body.elements);
    const known = await this.known([from.id, doc.id], items);

    const trusted = new Set<string>();
    const refused: CanvasPasteResult['refused'] = [];
    const placed = new Map<string, CanvasImport>();
    const seen = new Map<string, ReturnType<Resolve>>();
    const resolve: Resolve = (source) => {
      const key = JSON.stringify(source);
      const hit = seen.get(key) ?? this.docs.resolveImport(actor, doc, source);
      seen.set(key, hit);
      return hit;
    };
    const kept = new Map<string, Item>();
    // What was inside a refused frame stays where it was, in the nearest frame that is kept.
    const moved = new Map<string, { parent_id: string | null; x: number; y: number }>();
    for (const e of items) {
      const up = e.parent_id ? moved.get(e.parent_id) : undefined;
      const at = up ? { ...e, parent_id: up.parent_id, x: e.x + up.x, y: e.y + up.y } : e;
      try {
        const r = await this.propsFor(actor, doc, e, known, trusted, resolve);
        kept.set(e.id, { ...at, props: r.props });
        if (r.source) placed.set(JSON.stringify(r.source), r.source);
      } catch (err) {
        if (!(err instanceof Refused)) throw err;
        refused.push({ element_id: e.id, reason: err.reason });
        moved.set(e.id, { parent_id: at.parent_id, x: at.x, y: at.y });
      }
    }
    dropEmptied(items, kept);
    if (!kept.size) return { version: doc.version, elements: [], ops_applied: 0, refused };

    const result = await this.docs.applyBatch(
      actor,
      id,
      {
        base_version: doc.version,
        ops: [...kept.values()].map((element) => ({ op: 'create' as const, element })),
      },
      trusted,
    );
    // As an import does: what came from outside the project is listed in the project's assets.
    if (doc.project_id && doc.project_id !== from.project_id)
      for (const source of placed.values())
        await this.docs.recordProvenance(me, doc.project_id, id, source);
    return {
      version: result.version,
      elements: result.elements,
      ops_applied: kept.size,
      refused,
    };
  }

  /** The stored facts of the pictures, as they stand on either canvas; deleted ones too (a cut). */
  private async known(documentIds: string[], items: Item[]): Promise<Map<string, Known[]>> {
    const ids = [...new Set(items.map((e) => uuidOf(e.props.file_id)).filter((f) => f !== null))];
    if (!ids.length) return new Map();
    const rows = (await this.db.execute(sql`
      SELECT f.id AS file_id, e.props,
             (f.purpose::text IN ('ai_output', 'ai_master') OR f.source_kind = 'ai_output') AS ai
        FROM files f LEFT JOIN canvas_elements e ON e.file_id = f.id
             AND e.document_id IN (SELECT jsonb_array_elements_text(${JSON.stringify(documentIds)}::jsonb)::uuid)
       WHERE f.id IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)::uuid)
       ORDER BY e.deleted_at DESC NULLS FIRST, e.id`)) as unknown as {
      file_id: string;
      props: unknown;
      ai: boolean | null;
    }[];
    const out = new Map<string, Known[]>();
    for (const r of rows) {
      const props = json<Props | null>(r.props) ?? {};
      const list = out.get(r.file_id) ?? [];
      list.push({ props, madeWithAi: r.ai === true || props.made_with_ai === true });
      out.set(r.file_id, list);
    }
    return out;
  }

  /** The props one item is stored with, and the import rule that allowed it. Throws `Refused`. */
  private async propsFor(
    actor: UserActor,
    doc: DocRow,
    e: Item,
    known: Map<string, Known[]>,
    trusted: Set<string>,
    resolve: Resolve,
  ): Promise<{ props: Props; source?: CanvasImport }> {
    if (e.type === 'frame') {
      if (e.props.generated !== undefined) await this.generatedHere(doc, e.props.generated);
      return { props: e.props };
    }
    if (e.type === 'plan_snapshot')
      return { props: await this.planProps(actor, doc, e.props, trusted) };
    // Nothing places a video on a canvas today, and there is no rule here for whose it is.
    if (e.type === 'video') throw new Refused('file_not_available');
    if (e.type !== 'image' && e.type !== 'product') return { props: e.props };

    const fileId = uuidOf(e.props.file_id);
    const facts = (fileId ? known.get(fileId) : undefined) ?? [];
    // Of several copies of one picture, the one with the strictest terms decides.
    const stored =
      facts.find((k) => k.props.generated !== undefined) ??
      facts.find((k) => k.props.credit_locked === true) ??
      facts.find((k) => k.props.source !== undefined || k.props.board_item_id !== undefined) ??
      facts[0];
    const claim: Props = stored ? { ...e.props, ...authority(stored.props) } : e.props;
    const own = {
      ...pick(e.props, CLIENT_PROPS),
      ...(stored?.props.credit_locked === true
        ? pick(stored.props, ['credit', 'credit_locked'])
        : {}),
    };
    const ai = facts.some((k) => k.madeWithAi) || e.props.made_with_ai === true;

    if (claim.generated !== undefined) {
      const g = await this.generatedHere(doc, claim.generated);
      trusted.add(g.file_id);
      return {
        props: {
          ...own,
          status: 'ready',
          file_id: g.file_id,
          made_with_ai: true,
          generated: g.marker,
        },
      };
    }

    const source = sourceOf(e.type, claim);
    const found = source ? await this.tryResolve(resolve, source) : null;
    if (source && found) {
      const el = found.elements[0];
      // The item has become something else since it was copied.
      if (!el || el.type !== e.type) throw new Refused('file_not_available');
      // The product is still listed and its picture's permission has ended.
      if (fileId && !uuidOf(el.props.file_id)) throw new Refused('licence_withdrawn');
      for (const f of found.trusted) trusted.add(f);
      return {
        source,
        props: {
          ...own,
          ...el.props,
          // As the person placed it: the caption on or off, and a card's match label.
          ...pick(e.props, e.type === 'product' ? ['caption', 'match', 'from'] : ['caption']),
          ...(e.type === 'image' && ai ? { made_with_ai: true } : {}),
        },
      };
    }

    if (!fileId) {
      // A card without a picture is only words; a picture without a file is an upload in progress.
      if (e.type === 'product') return { props: omit(e.props, ['board_item_id']) };
      throw new Refused('file_not_available');
    }
    await this.mayUse(actor, doc, fileId, trusted);
    if (e.type === 'product') return { props: omit(e.props, ['board_item_id']) };
    return {
      props: {
        ...own,
        ...(stored ? pick(stored.props, ['source']) : {}),
        file_id: fileId,
        status: 'ready',
        ...(ai ? { made_with_ai: true } : {}),
      },
    };
  }

  /** Null: not reachable through its source, so the plain file rule decides. */
  private async tryResolve(resolve: Resolve, source: CanvasImport) {
    try {
      return await resolve(source);
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      if (err.code === 'FEATURE_OFF') throw new Refused('file_not_available');
      if (err.code === 'BOARD_ITEM_KIND_UNAVAILABLE') throw new Refused('licence_withdrawn');
      if (err.code !== 'NOT_FOUND') throw err;
      if (source.source === 'collection_item' || source.source === 'catalogue_product')
        throw new Refused('licence_withdrawn');
      return null;
    }
  }

  /** A Tatva AI room picture belongs to the canvas it was made for. */
  private async generatedHere(doc: DocRow, claimed: unknown) {
    const output = uuidOf((claimed as { ai_run_output_id?: unknown } | null)?.ai_run_output_id);
    const g = output ? await this.docs.generatedMarker(this.db, doc.id, output) : null;
    if (!g) throw new Refused('generated_not_allowed');
    return g;
  }

  private async mayUse(actor: UserActor, doc: DocRow, fileId: string, trusted: Set<string>) {
    try {
      await this.docs.checkFile(this.db as unknown as Tx, actor.userId, doc, fileId);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'NOT_FOUND')
        throw new Refused('file_not_available');
      throw err;
    }
    trusted.add(fileId);
  }

  private async planProps(actor: UserActor, doc: DocRow, props: Props, trusted: Set<string>) {
    const plan = uuidOf(props.plan_id);
    const [ok] = plan
      ? ((await this.db.execute(sql`
          SELECT 1 FROM home_plans p WHERE p.id = ${plan} AND p.deleted_at IS NULL
             AND ${planReachable('p', actor.userId)}`)) as unknown as unknown[])
      : [];
    if (!ok) throw new Refused('file_not_available');
    const file = uuidOf(props.file_id);
    if (file) await this.mayUse(actor, doc, file, trusted);
    return props;
  }
}

const omit = (p: Props, keys: readonly string[]): Props =>
  Object.fromEntries(Object.entries(p).filter(([k]) => !keys.includes(k)));

/** The keys that say where a picture came from; stored ones replace the client's, absent ones too. */
function authority(stored: Props): Props {
  const keys = ['source', 'board_item_id', 'product_id', 'generated'] as const;
  return Object.fromEntries(keys.map((k) => [k, stored[k]]));
}

/** The import that would place this item today, or null for a plain upload. */
function sourceOf(type: 'image' | 'product', p: Props): CanvasImport | null {
  const at = { x: 0, y: 0 };
  const product = uuidOf(p.product_id);
  if (type === 'product' && product)
    return { source: 'catalogue_product', product_id: product, ...at };
  const ref = p.source as { kind?: unknown; id?: unknown } | undefined;
  const id = uuidOf(ref?.id);
  if (id && ref?.kind === 'collection_item')
    return { source: 'collection_item', item_id: id, ...at };
  if (id && ref?.kind === 'redesign_version')
    return { source: 'redesign_version', version_id: id, ...at };
  if (id && ref?.kind === 'project_asset') return { source: 'project_asset', asset_id: id, ...at };
  const item = uuidOf(p.board_item_id) ?? (ref?.kind === 'board_item' ? id : null);
  return item ? { source: 'board_item', item_id: item, ...at } : null;
}

/** Parents before children, so each create finds its parent. A repeated id or a loop is refused. */
function parentsFirst(elements: readonly Item[]): Item[] {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const bad = (rule: string) =>
    new ApiError('VALIDATION_FAILED', { issues: [{ path: '$.elements', rule }] });
  if (byId.size !== elements.length) throw bad('duplicate_id');
  const out: Item[] = [];
  const state = new Map<string, 'open' | 'done'>();
  for (const start of elements) {
    const chain: Item[] = [];
    let e: Item | undefined = start;
    while (e && state.get(e.id) !== 'done') {
      if (state.get(e.id) === 'open') throw bad('cycle');
      state.set(e.id, 'open');
      chain.push(e);
      e = e.parent_id ? byId.get(e.parent_id) : undefined;
    }
    for (const c of chain.reverse()) {
      state.set(c.id, 'done');
      out.push(c);
    }
  }
  return out;
}

/** A group whose every item was refused draws nothing, so it is not pasted either. */
function dropEmptied(items: readonly Item[], kept: Map<string, Item>): void {
  for (const e of [...items].reverse()) {
    if (e.type !== 'group' || !kept.has(e.id)) continue;
    const had = items.some((c) => c.parent_id === e.id);
    if (had && ![...kept.values()].some((c) => c.parent_id === e.id)) kept.delete(e.id);
  }
}
