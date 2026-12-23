import { SizeProvenance } from './catalogue';
import { z } from './zod';

const id = z.uuid();

/**
 * MB-06 (`mvx_moodboard_products`): the real products on a moodboard. `GET
 * /canvas/documents/{id}/products` lists every product element, resolved against the catalogue,
 * with honest size and status labels. No price anywhere: `price_note` is the fixed wording.
 */
export const MoodboardProductItem = z
  .object({
    element_id: id,
    product_id: id,
    /** The chosen size variant, or null while the first one shown at import is in use. */
    variant_id: id.nullable(),
    name: z.string(),
    maker: z.string().nullable(),
    /** `retired`: the maker withdrew it; the picture stays on the board. `removed`: no record any more. */
    status: z.enum(['active', 'retired', 'removed']),
    size_provenance: SizeProvenance.nullable(),
    /** The words for the size chip. Never colour alone. */
    size_label: z.string().nullable(),
    size_line: z.string().nullable(),
    variants: z.array(
      z
        .object({
          id,
          code: z.string(),
          label: z.string(),
          size_provenance: SizeProvenance,
        })
        .strict(),
    ),
    materials: z.array(z.string()),
    colours: z.array(z.string()),
    /** The element's room tag when the person set one; the list groups by it. */
    room: z.string().nullable(),
  })
  .strict();
export type MoodboardProductItem = z.infer<typeof MoodboardProductItem>;

export const MoodboardProductList = z
  .object({
    items: z.array(MoodboardProductItem),
    price_note: z.literal('Price not shown on Tatva yet'),
  })
  .strict();
export type MoodboardProductList = z.infer<typeof MoodboardProductList>;

/** `POST /canvas/documents/{id}/elements/{elementId}/variant`: pick a size variant of the product. */
export const MoodboardVariantBody = z
  .object({ variant_id: id, base_version: z.number().int().min(1) })
  .strict();
export type MoodboardVariantBody = z.infer<typeof MoodboardVariantBody>;

export const SIZE_LABEL_SAMPLE = 'Sample size, not confirmed by the maker';
export const SIZE_LABEL_CONFIRMED = 'Size confirmed by the maker';
/** The words for where a size came from, one for each value the catalogue has. */
export const SIZE_LABELS: Record<SizeProvenance, string> = {
  demo_template: SIZE_LABEL_SAMPLE,
  manufacturer_confirmed: SIZE_LABEL_CONFIRMED,
  supplier_stated: 'Supplier’s stated size, not confirmed by the maker',
};
