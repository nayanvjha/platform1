import { describe, expect, it } from 'vitest';
import {
  artboard,
  NO_FILTER,
  filterOptions,
  filterTemplates,
  pageFor,
  PAGE_SIZES,
  pageSizeOf,
} from './index';

/** MB-02 (AC-4): page shapes, and a filter whose every answer fits what was asked. */
const ROOMS = ['living', 'kitchen', 'pooja'] as const;
const STYLES = ['japandi', 'minimal'];
const list = ROOMS.flatMap((room) =>
  STYLES.flatMap((slug) =>
    PAGE_SIZES.map((size) => ({
      title: `${room} ${slug}`,
      category: 'living' as const,
      styles: [{ slug, name: slug }],
      room_types: [room],
      page: pageFor(size),
    })),
  ),
);

describe('page shapes', () => {
  it('reads back what it wrote, and calls nothing else one of the three', () => {
    for (const s of PAGE_SIZES) expect(pageSizeOf(pageFor(s))).toBe(s);
    expect(pageSizeOf(artboard('cm_25x20'))).toBeNull();
    expect(pageSizeOf(artboard('a4', true))).toBeNull();
    expect(pageSizeOf(null)).toBeNull();
  });

  it('every template in 24 filtered answers fits the room, the look and the shape', () => {
    expect(filterOptions(list).sizes.map(([s]) => s)).toEqual([...PAGE_SIZES]);
    let asked = 0;
    for (const room of ROOMS)
      for (const style of STYLES)
        for (const size of [null, ...PAGE_SIZES]) {
          const got = filterTemplates(list, { ...NO_FILTER, room, style, size });
          asked += 1;
          expect(got).toHaveLength(size ? 1 : 3);
          for (const t of got) {
            expect(t.room_types).toContain(room);
            expect(t.styles[0]!.slug).toBe(style);
            if (size) expect(pageSizeOf(t.page)).toBe(size);
          }
        }
    expect(asked).toBe(24);
  });
});
