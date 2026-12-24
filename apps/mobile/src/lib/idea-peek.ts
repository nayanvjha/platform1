/**
 * The picture of the idea tile just tapped, so its page opens with that picture in place instead
 * of an empty box while the idea is read (PT-03 AC-4). Only the last one is kept.
 */
export interface IdeaPeek {
  id: string;
  uri: string;
  width: number;
  height: number;
}
let last: IdeaPeek | null = null;

export function peekIdea(
  id: string,
  uri: string,
  image: { width?: number | null; height?: number | null },
): void {
  last = { id, uri, width: image.width ?? 4, height: image.height ?? 3 };
}

export const ideaPeek = (id: string): IdeaPeek | null => (last?.id === id ? last : null);
