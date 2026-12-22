import { Inject, Injectable } from '@nestjs/common';
import {
  SIZE_LABEL_CONFIRMED,
  SIZE_LABEL_SAMPLE,
  type CanvasOpResult,
  type MoodboardProductList,
  type MoodboardVariantBody,
} from '@tatva/contracts';
import { scene } from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { CanvasDocumentsService } from './canvas-documents.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = <T>(v: unknown): T => (typeof v === 'string' ? (JSON.parse(v) as T) : (v as T));

interface Row {
  element_id: string;
  props: unknown;
  product_id: string | null;
  name: string | null;
  maker: string | null;
  status: string | null;
  materials: string[] | null;
  colours: string[] | null;
  variants: unknown;
}
interface Variant {
  id: string;
  code: string;
  label: string;
  size_provenance: 'demo_template' | 'manufacturer_confirmed';
  width_mm: number;
  depth_mm: number;
  height_mm: number;
}

/**
 * MB-06 (`mvx_moodboard_products`): the real products on a moodboard, and a size variant change.
 * Facts come from the catalogue record only: a retired product keeps its picture and says so, a
 * demo size says it is a sample, and no price is ever sent. A reader of the document may list; only
 * an editor may change a variant.
 */
@Injectable()
export class CanvasProductsService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly docs: CanvasDocumentsService,
    private readonly features: FeatureFlagsService,
  ) {}

  private async on(): Promise<void> {
    await this.docs.assertOn();
    await this.features.assertOn('mvx_moodboard_products', () => new ApiError('FEATURE_OFF'));
  }

  async list(actor: UserActor, docId: string): Promise<MoodboardProductList> {
    await this.on();
    await this.docs.access(this.handle.db, actor.userId, docId, 'view');
    const rows = (await this.handle.db.execute(sql`
      SELECT e.id AS element_id, e.props, p.id AS product_id, p.name,
             (SELECT m.name FROM catalogue_makers m WHERE m.id = p.maker_id) AS maker,
             p.status, p.materials, p.colours,
             (SELECT coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'code', v.code, 'label', v.label,
                      'size_provenance', v.size_provenance, 'width_mm', v.width_mm,
                      'depth_mm', v.depth_mm, 'height_mm', v.height_mm) ORDER BY v.code), '[]'::jsonb)
                FROM catalogue_variants v WHERE v.product_id = p.id AND v.status = 'active') AS variants
        FROM canvas_elements e
        LEFT JOIN catalogue_products p
               ON (e.props->>'product_id') ~ '^[0-9a-f-]{36}$' AND p.id = (e.props->>'product_id')::uuid
       WHERE e.document_id = ${docId} AND e.type = 'product' AND e.deleted_at IS NULL
       ORDER BY e.z, e.id`)) as unknown as Row[];
    const items = rows.map((r) => {
      const props = json<Record<string, unknown>>(r.props) ?? {};
      const variants = json<Variant[]>(r.variants) ?? [];
      const wanted = typeof props.variant_id === 'string' ? props.variant_id : null;
      const shown = variants.find((v) => v.id === wanted) ?? variants[0] ?? null;
      const status: 'active' | 'retired' | 'removed' = !r.product_id
        ? 'removed'
        : r.status === 'retired'
          ? 'retired'
          : 'active';
      const prov = shown?.size_provenance ?? null;
      return {
        element_id: r.element_id,
        product_id:
          r.product_id ??
          (typeof props.product_id === 'string' && UUID.test(props.product_id)
            ? props.product_id
            : docId),
        variant_id: wanted && variants.some((v) => v.id === wanted) ? wanted : null,
        name: r.name ?? (typeof props.name === 'string' ? props.name : 'Product'),
        maker: r.maker ?? (typeof props.maker === 'string' ? props.maker : null),
        status,
        size_provenance: prov,
        size_label:
          prov === 'manufacturer_confirmed'
            ? SIZE_LABEL_CONFIRMED
            : prov === 'demo_template'
              ? SIZE_LABEL_SAMPLE
              : null,
        size_line: shown ? scene.sizeLine(shown) : null,
        variants: variants.map((v) => ({
          id: v.id,
          code: v.code,
          label: v.label,
          size_provenance: v.size_provenance,
        })),
        materials: r.materials ?? [],
        colours: r.colours ?? [],
        room: typeof props.room === 'string' ? props.room.slice(0, 60) : null,
      };
    });
    return { items, price_note: 'Price not shown on Tatva yet' };
  }

  async setVariant(
    actor: UserActor,
    docId: string,
    elementId: string,
    body: MoodboardVariantBody,
  ): Promise<CanvasOpResult> {
    await this.on();
    await this.docs.access(this.handle.db, actor.userId, docId, 'edit');
    const [el] = (await this.handle.db.execute(sql`
      SELECT props FROM canvas_elements
       WHERE id = ${elementId} AND document_id = ${docId} AND type = 'product' AND deleted_at IS NULL`)) as unknown as {
      props: unknown;
    }[];
    const props = el ? json<Record<string, unknown>>(el.props) : null;
    const productId = props && typeof props.product_id === 'string' ? props.product_id : null;
    if (!props || !productId || !UUID.test(productId)) throw new ApiError('NOT_FOUND');
    const [v] = (await this.handle.db.execute(sql`
      SELECT v.width_mm, v.depth_mm, v.height_mm, v.size_provenance
        FROM catalogue_variants v JOIN catalogue_products p ON p.id = v.product_id
       WHERE v.id = ${body.variant_id} AND v.product_id = ${productId} AND v.status = 'active'
         AND p.status = 'active'`)) as unknown as {
      width_mm: number;
      depth_mm: number;
      height_mm: number;
      size_provenance: string;
    }[];
    if (!v)
      throw new ApiError('VALIDATION_FAILED', {
        issues: [{ path: '$.variant_id', rule: 'not_a_variant_of_product' }],
      });
    const next: Record<string, unknown> = { ...props, variant_id: body.variant_id };
    const line = scene.sizeLine(v);
    if (line) next.size_line = line;
    return this.docs.applyBatch(actor, docId, {
      base_version: body.base_version,
      ops: [{ op: 'update', id: elementId, fields: { props: next } }],
    });
  }
}
