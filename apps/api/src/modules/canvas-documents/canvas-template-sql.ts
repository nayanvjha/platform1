import { sql, type SQL } from 'drizzle-orm';

/**
 * SMC-02: a template is a canvas document that no member route may read as a document. Every reader
 * that finds documents for a person carries this, whatever its other rules (alias `d`).
 */
export const MEMBER_DOCUMENT: SQL = sql`d.kind <> 'template'`;

/** What a template may be made of; anything else (a product, a plan, a later kind) is refused. */
const TEMPLATE_TYPES = ['image', 'text', 'shape', 'line', 'frame', 'group', 'sticky', 'swatch'];

const live = sql`e.document_id = d.id AND e.deleted_at IS NULL`;

/**
 * An element (alias `e`) whose picture the content library may not show now. `library_designs_eligible`
 * (0031) is the one rule for that: published, licensed for display and commercial use, in date,
 * credited. The picture must be that library item's own, whatever the element claims.
 */
const unlicensed = sql`(e.file_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM collection_items ci
    JOIN collections c ON c.id = ci.collection_id AND c.status = 'live'
    LEFT JOIN library_assets la ON la.id = ci.library_asset_id
    JOIN library_designs_eligible lde ON lde.design_id = coalesce(ci.studio_design_id, la.studio_design_id)
   WHERE e.props->'source'->>'kind' = 'collection_item'
     AND ci.id::text = e.props->'source'->>'id'
     AND lde.file_id = e.file_id))`;

const notAllowed = sql`(e.type NOT IN (${sql.join(
  TEMPLATE_TYPES.map((t) => sql`${t}`),
  sql`, `,
)}) OR e.props->'generated' IS NOT NULL)`;

const some = (what: SQL) => sql`EXISTS (SELECT 1 FROM canvas_elements e WHERE ${live} AND ${what})`;

/** Why a template may not be published, as a text array; empty means it may (aliases `d`, `t`). */
export const TEMPLATE_PROBLEMS: SQL = sql`array_remove(ARRAY[
  CASE WHEN NOT ${some(sql`e.type = 'frame' AND e.parent_id IS NULL AND e.props->'artboard' IS NOT NULL`)} THEN 'no_page' END,
  CASE WHEN NOT ${some(sql`e.type = 'frame' AND e.props->'slot' IS NOT NULL`)} THEN 'no_slot' END,
  CASE WHEN ${some(notAllowed)} THEN 'element_not_allowed' END,
  CASE WHEN ${some(unlicensed)} THEN 'picture_without_licence' END], NULL)`;

/**
 * Templates a member may see and copy: published, and every picture still licensed, checked on every
 * read so a licence that ends takes the template away without anyone acting.
 */
export const VISIBLE_TEMPLATE: SQL = sql`d.kind = 'template' AND d.deleted_at IS NULL
  AND t.status = 'published' AND NOT ${some(sql`(${unlicensed} OR ${notAllowed})`)}`;

export const TEMPLATE_COLUMNS: SQL = sql`d.id, d.title, t.category, array_to_json(t.room_types::text[]) AS room_types,
  coalesce((SELECT json_agg(json_build_object('slug', s.slug, 'name', s.name) ORDER BY s.slug)
              FROM styles s WHERE s.slug::text = ANY (t.style_slugs)
               AND (s.status = 'active' OR (s.spec IS NOT NULL AND s.status <> 'inactive'))), '[]'::json) AS styles,
  (SELECT e.props->'artboard' FROM canvas_elements e
    WHERE ${live} AND e.type = 'frame' AND e.parent_id IS NULL AND e.props->'artboard' IS NOT NULL
    ORDER BY e.z, e.id LIMIT 1) AS page,
  (SELECT count(*)::int FROM canvas_elements e
    WHERE ${live} AND e.type = 'frame' AND e.props->'slot' IS NOT NULL) AS slot_count`;

export interface TemplateRow {
  id: string;
  title: string;
  category: string;
  room_types: unknown;
  styles: unknown;
  page: unknown;
  slot_count: number;
}
