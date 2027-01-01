import {
  CollectionDetailResponse,
  CollectionItemDetail,
  CollectionItemsResponse,
  CollectionListResponse,
  CollectionsHome,
  TaxonomyNodeTree,
} from '@tatva/contracts';
import { publicRead, type PublicRead } from './public-api';

export {
  designPath,
  FAMILY_TITLES,
  filterQuery,
  filtersFromSearch,
  isFiltered,
  pageFrom,
  type Search,
} from './collections-query';

/**
 * G-07: the public collections pages read G-05's routes as a guest (the API applies the one rights
 * rule). Filters live in the query string; anything unknown is dropped, never passed on.
 */
export const readHome = () => publicRead('/collections/home', CollectionsHome);
/** The named collections with their cover pictures, for the tiles on the collections home. */
export const readEditorial = () =>
  publicRead('/collections?kind=editorial&limit=48', CollectionListResponse);
/** The cover of every room, style, colour and material listing, by its path (`rooms/kitchen`). */
export async function readNodeCovers(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  let cursor: string | null = null;
  for (let page = 0; page < 3; page += 1) {
    const res: PublicRead<CollectionListResponse> = await publicRead(
      `/collections?kind=taxonomy&limit=48${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
      CollectionListResponse,
    );
    if (res.kind !== 'ok') break;
    for (const c of res.data.data)
      if (c.node_path && c.cover_file_id) out.set(c.node_path, c.cover_file_id);
    cursor = res.data.next_cursor;
    if (!cursor) break;
  }
  return out;
}
/** The whole library as one listing; the home page ends with its first page. */
export const ALL_DESIGNS = 'all-designs';
export const readTree = () => publicRead('/taxonomy/nodes', TaxonomyNodeTree);
export const readCollection = (slug: string, q: string) =>
  publicRead(
    `/collections/${encodeURIComponent(slug)}${q ? `?${q}` : ''}`,
    CollectionDetailResponse,
  );
export const readItems = (slug: string, q: string) =>
  publicRead(
    `/collections/${encodeURIComponent(slug)}/items${q ? `?${q}` : ''}`,
    CollectionItemsResponse,
  );
export const readItem = (id: string) =>
  publicRead(`/collections/items/${encodeURIComponent(id)}`, CollectionItemDetail);

/** The taxonomy collection whose primary node is this path (a node page lists its items). */
export async function collectionForNode(path: string) {
  const res = await publicRead(
    `/collections?node=${encodeURIComponent(path)}&kind=taxonomy&limit=1`,
    CollectionListResponse,
  );
  return res.kind === 'ok' ? (res.data.data[0] ?? null) : null;
}
