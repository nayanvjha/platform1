import { MoodboardProductList } from '@tatva/contracts';
import { api } from '../api';

/**
 * MB-06 (`mvx_moodboard_products`): "What is on this moodboard". The real products on the board, read
 * from the server against the catalogue; the size is said in words and there is no price.
 */
const enc = encodeURIComponent;

export const productsApi = {
  list: (docId: string) =>
    api.request(`/canvas/documents/${enc(docId)}/products`, {
      schema: MoodboardProductList,
      screenId: 'B-04',
    }),
};

const tidy = (s: string) => s.replace(/_/g, ' ');

/** The row a person reads and TalkBack speaks: product by maker, material, colour, size words. */
export function productRowText(p: MoodboardProductList['items'][number]): string {
  return [
    p.maker ? `${p.name} by ${p.maker}` : p.name,
    p.materials.slice(0, 2).map(tidy).join(' and '),
    p.colours.slice(0, 2).map(tidy).join(' and '),
    p.status === 'active' ? (p.size_label ?? '') : 'No longer available',
  ]
    .filter(Boolean)
    .join(', ');
}

/** Rows grouped by the room tag the person set; items with none come last under "Other". */
export function groupByRoom(
  items: MoodboardProductList['items'],
): { room: string; items: MoodboardProductList['items'] }[] {
  const by = new Map<string, MoodboardProductList['items']>();
  for (const p of items) {
    const k = p.room ?? '';
    by.set(k, [...(by.get(k) ?? []), p]);
  }
  return [...by.entries()]
    .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)))
    .map(([room, list]) => ({ room: room || 'Other', items: list }));
}
