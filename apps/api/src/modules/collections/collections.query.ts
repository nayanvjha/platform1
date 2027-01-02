import type { CollectionItemsQuery, CollectionSort } from '@tatva/contracts';

/**
 * G-05 task 8: the facet query builder for one collection's items (07 section 6). Pure: it turns
 * validated filters into SQL text with numbered parameters, so no query-string value ever becomes
 * SQL text (every value travels as a parameter; slugs were already checked by the contract). All
 * reads go through `collection_items_visible`, the one rights rule (0071).
 *
 * Matching an item to a node: an explicit `collection_item_nodes` row for the node or a child of
 * it, or the bridge the node carries: a style through the professional's project styles, a colour
 * family through `file_colour_families` (share at least 15 percent), a material through `file_tags`.
 */
export interface ItemFilters {
  node: string | null;
  style: string[];
  colour: string[];
  material: string[];
  roomSize: 'small' | 'medium' | 'large' | null;
  bhk: string | null;
  homeType: string | null;
  realOnly: boolean;
  hideAi: boolean;
  /** Only present for a word search, so a cursor or cached count from before it stays valid. */
  words?: string[];
}

/** Words that say nothing about a picture, so they never narrow a search. */
const SMALL_WORDS = new Set(
  'a an and at by design designs for from idea ideas in of on or the to with'.split(' '),
);

/**
 * The words to look for: lower case, letters and digits of any script, a plain plural read as its
 * singular ("sofas" finds "sofa"), at most six.
 */
export function searchWords(q: string): string[] {
  const all = q.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const kept = all.filter((w) => !SMALL_WORDS.has(w));
  const single = (kept.length ? kept : all).map((w) =>
    w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w,
  );
  return [...new Set(single)].slice(0, 6);
}

export const COLOUR_SHARE_MIN = 0.15;

/** Measured families a colour node also covers beside its own tag, by name: [node, family]. */
const ALSO_COVERS = [
  ['whites-and-creams', 'cream'],
  ['greens', 'olive'],
] as const;

/** The SQL condition "measured family `f` belongs to colour node `n`". */
const familyOfNode = (p: Params, f: string, n: string) =>
  `(${f}.tag_id = ${n}.tag_id OR EXISTS (
      SELECT 1 FROM unnest(${p.add(ALSO_COVERS.map((x) => x[0]))}::text[], ${p.add(ALSO_COVERS.map((x) => x[1]))}::text[]) AS also(node, family)
        JOIN tags t ON t.kind = 'colour_family' AND t.slug = also.family
       WHERE also.node = ${n}.slug AND t.id = ${f}.tag_id))`;

export function filtersFrom(q: CollectionItemsQuery): ItemFilters {
  const set = (v: string[] | undefined) => [...new Set(v ?? [])].sort();
  return {
    node: q.node ?? null,
    style: set(q.style),
    colour: set(q.colour),
    material: set(q.material),
    roomSize: q.room_size ?? null,
    bhk: q.bhk ?? null,
    homeType: q.home_type ?? null,
    realOnly: q.real_projects_only ?? false,
    hideAi: q.hide_ai ?? false,
    ...(q.q ? { words: searchWords(q.q) } : {}),
  };
}

export interface Built {
  text: string;
  params: (string | number | boolean | string[])[];
}

class Params {
  readonly values: Built['params'] = [];
  add(v: string | number | boolean | string[]): string {
    this.values.push(v);
    return `$${this.values.length}`;
  }
}

/** The SQL condition "item v matches one of these node slugs of this family". */
function nodeMatch(
  p: Params,
  kind: 'styles' | 'colours' | 'materials' | null,
  slugs: string[],
): string {
  const list = p.add(slugs);
  const kindSql = kind ? `n.kind = ${p.add(kind)}` : 'TRUE';
  const nodes = `SELECT n.id, n.slug, n.tag_id, n.style_id FROM taxonomy_nodes n
                  WHERE ${kindSql} AND n.status = 'live' AND n.slug = ANY(${list}::text[])`;
  const bridge =
    kind === 'styles'
      ? `OR EXISTS (SELECT 1 FROM portfolio_images pi JOIN portfolio_project_styles pps ON pps.project_id = pi.project_id
                     WHERE pi.id = v.portfolio_image_id AND pps.style_id = m.style_id)`
      : kind === 'colours'
        ? `OR EXISTS (SELECT 1 FROM file_colour_families f WHERE f.file_id = v.file_id AND ${familyOfNode(p, 'f', 'm')}
                       AND f.share >= ${COLOUR_SHARE_MIN})`
        : kind === 'materials'
          ? `OR EXISTS (SELECT 1 FROM file_tags ft WHERE ft.file_id = v.file_id AND ft.tag_id = m.tag_id)`
          : '';
  return `EXISTS (SELECT 1 FROM (${nodes}) m WHERE
            EXISTS (SELECT 1 FROM collection_item_nodes cin
                     WHERE cin.item_id = v.item_id
                       AND (cin.node_id = m.id OR cin.node_id IN (SELECT c.id FROM taxonomy_nodes c WHERE c.parent_id = m.id)))
            ${bridge})`;
}

/** The WHERE conditions for the filters, leaving one facet out when counting that facet. */
export function whereFor(
  p: Params,
  collectionId: string,
  f: ItemFilters,
  omit: 'node' | 'style' | 'colour' | 'material' | null = null,
): string[] {
  const w = [`v.collection_id = ${p.add(collectionId)}`];
  if (f.node && omit !== 'node') w.push(nodeMatch(p, null, [f.node]));
  if (f.style.length && omit !== 'style') w.push(nodeMatch(p, 'styles', f.style));
  if (f.colour.length && omit !== 'colour') w.push(nodeMatch(p, 'colours', f.colour));
  if (f.material.length && omit !== 'material') w.push(nodeMatch(p, 'materials', f.material));
  if (f.roomSize) w.push(`v.spec -> 'room_size' ->> 'band' = ${p.add(f.roomSize)}`);
  if (f.bhk) w.push(`v.spec -> 'bhk' ->> 'value' = ${p.add(f.bhk)}`);
  if (f.homeType) w.push(`v.spec -> 'home_type' ->> 'value' = ${p.add(f.homeType)}`);
  if (f.realOnly) w.push(`v.source_kind = 'idea'`);
  if (f.hideAi) w.push(`NOT v.made_with_ai`);
  // Only punctuation was typed: nothing matches, never everything.
  if (f.words && !f.words.length) w.push('FALSE');
  if (f.words?.length) {
    const has = f.words.map((x) => `sd.search_text ILIKE ${p.add(`%${x}%`)}`).join(' AND ');
    w.push(`EXISTS (SELECT 1 FROM studio_designs sd WHERE sd.id = v.design_id AND ${has})`);
  }
  return w;
}

/**
 * Sort keys, all ascending, so one row comparison continues a page (keyset): Recommended is
 * pinned first, then the editor's position, then newest; Newest; Most saved is real saves by
 * distinct members in 30 days (board items of the design or its photo), then newest. Never price.
 */
const SORT_KEYS: Record<CollectionSort, [string, string, string]> = {
  recommended: [
    `CASE WHEN v.pinned THEN 0 ELSE 1 END::float8`,
    `v.position::float8`,
    `-extract(epoch FROM v.published_at)::float8`,
  ],
  newest: [`-extract(epoch FROM v.published_at)::float8`, `0::float8`, `0::float8`],
  most_saved: [
    `-(SELECT count(DISTINCT b.added_by_user_id) FROM board_items b
        WHERE b.created_at > now() - interval '30 days'
          AND (b.studio_design_id = v.design_id
               OR (v.portfolio_image_id IS NOT NULL AND b.portfolio_image_id = v.portfolio_image_id)))::float8`,
    `-extract(epoch FROM v.published_at)::float8`,
    `0::float8`,
  ],
};

export interface Position {
  k: [number, number, number];
  id: string;
}

/** Extra columns every card read needs: the room size value and the first live style (07 section 5). */
export const CARD_COLUMNS = `
             v.portfolio_image_id,
             v.spec -> 'room_size' ->> 'value' AS room_size,
             (SELECT n.title FROM collection_item_nodes cin JOIN taxonomy_nodes n ON n.id = cin.node_id
               WHERE cin.item_id = v.item_id AND n.kind = 'styles' AND n.status = 'live'
               ORDER BY n.position LIMIT 1) AS style_title,
             (SELECT coalesce(pr.business_name, pr.display_name) FROM professionals pr
               WHERE pr.id = v.professional_id) AS professional_name,
             (SELECT jsonb_build_object('width', f.width, 'height', f.height,
                       'light', coalesce(f.variants, '{}'::jsonb) ?& ARRAY['w400', 'w800'])
                FROM files f WHERE f.id = v.file_id AND f.width > 0 AND f.height > 0) AS picture`;

export function itemsQuery(
  collectionId: string,
  f: ItemFilters,
  sort: CollectionSort,
  after: Position | null,
  limit: number,
  /** G-07: numbered pages (unfiltered listings only); ignored with a cursor. */
  offset = 0,
): Built {
  const p = new Params();
  const w = whereFor(p, collectionId, f);
  const [a, b, c] = SORT_KEYS[sort];
  let keyset = '';
  if (after) {
    keyset = `WHERE (s.k1, s.k2, s.k3, s.item_id) > (${p.add(after.k[0])}::float8, ${p.add(after.k[1])}::float8,
                     ${p.add(after.k[2])}::float8, ${p.add(after.id)}::uuid)`;
  }
  const text = `
    SELECT * FROM (
      SELECT v.item_id, v.design_id, v.title, v.file_id, v.made_with_ai, v.source_kind, v.pinned,
             v.attribution_text, v.professional_id,${CARD_COLUMNS},
             ${a} AS k1, ${b} AS k2, ${c} AS k3
        FROM collection_items_visible v
       WHERE ${w.join('\n         AND ')}
    ) s
    ${keyset}
    ORDER BY s.k1, s.k2, s.k3, s.item_id
    LIMIT ${p.add(limit + 1)}${!after && offset > 0 ? ` OFFSET ${p.add(offset)}` : ''}`;
  return { text, params: p.values };
}

/** Counts per option of one facet family over the filtered items, other facets applied. */
export function facetQuery(
  collectionId: string,
  f: ItemFilters,
  facet: 'node' | 'style' | 'colour' | 'material',
  parentNodeId: string | null,
): Built {
  const p = new Params();
  const w = whereFor(p, collectionId, f, facet);
  const kind = { node: null, style: 'styles', colour: 'colours', material: 'materials' }[facet];
  const scope =
    facet === 'node'
      ? parentNodeId
        ? `n.parent_id = ${p.add(parentNodeId)}`
        : 'FALSE'
      : `n.kind = ${p.add(kind!)} AND n.parent_id IS NULL`;
  const bridge =
    facet === 'style'
      ? `OR EXISTS (SELECT 1 FROM portfolio_images pi JOIN portfolio_project_styles pps ON pps.project_id = pi.project_id
                     WHERE pi.id = v.portfolio_image_id AND pps.style_id = n.style_id)`
      : facet === 'colour'
        ? `OR EXISTS (SELECT 1 FROM file_colour_families fc WHERE fc.file_id = v.file_id AND ${familyOfNode(p, 'fc', 'n')}
                       AND fc.share >= ${COLOUR_SHARE_MIN})`
        : facet === 'material'
          ? `OR EXISTS (SELECT 1 FROM file_tags ft WHERE ft.file_id = v.file_id AND ft.tag_id = n.tag_id)`
          : '';
  const text = `
    SELECT n.slug, n.title, count(DISTINCT v.item_id)::int AS count, min(n.position) AS position
      FROM taxonomy_nodes n
      JOIN collection_items_visible v ON (
            EXISTS (SELECT 1 FROM collection_item_nodes cin
                     WHERE cin.item_id = v.item_id
                       AND (cin.node_id = n.id OR cin.node_id IN (SELECT c.id FROM taxonomy_nodes c WHERE c.parent_id = n.id)))
            ${bridge})
     WHERE ${scope} AND n.status = 'live'
       AND ${w.join('\n       AND ')}
     GROUP BY n.slug, n.title
    HAVING count(DISTINCT v.item_id) > 0
     ORDER BY min(n.position), n.slug`;
  return { text, params: p.values };
}

/** 07 section 5: "Photo: {credit}", said once whether the licence's text starts "Photo:" or "Photo by". */
export function photoCredit(attribution: string): string {
  // A plan drawing or a concept board is not a photo: its credit already says what it is.
  if (/^(Redrawn by|Tatva concept board)\b/i.test(attribution.trim())) return attribution.trim();
  return `Photo: ${attribution.trim().replace(/^Photo(?::|\s+by\b)\s*/i, '')}`;
}
