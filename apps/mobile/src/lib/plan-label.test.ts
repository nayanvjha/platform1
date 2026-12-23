import { clearMiddle, labelBox, labelBoxes, roomLabel, sizeLines } from './plan-label';

describe('roomLabel', () => {
  it('gives the name and size to a room that holds them', () => {
    expect(roomLabel('Kitchen', [['90 sq ft']], 100, 100, 10)).toEqual({
      name: ['Kitchen'],
      size: ['90 sq ft'],
    });
  });

  it('breaks a long name over two lines before it drops the size', () => {
    expect(roomLabel('Main bedroom', [['168 sq ft']], 70, 100, 10)).toEqual({
      name: ['Main', 'bedroom'],
      size: ['168 sq ft'],
    });
  });

  it('drops the size when the room is too shallow for it', () => {
    expect(roomLabel('Balcony', [['40 sq ft']], 100, 20, 10)).toEqual({
      name: ['Balcony'],
      size: [],
    });
  });

  it('says nothing in a room its name would overrun', () => {
    expect(roomLabel('Bathroom', [['35 sq ft']], 40, 60, 10)).toBeNull();
    expect(roomLabel('Bath', [], 60, 10, 10)).toBeNull();
  });

  it('takes the first way to write the size that fits, so a narrow room has it on two lines', () => {
    const sizes = sizeLines('13 ft x 11 ft', false);
    expect(sizes).toEqual([['13 ft by 11 ft'], ['13 ft by', '11 ft']]);
    expect(roomLabel('Kitchen', sizes, 100, 100, 10)!.size).toEqual(['13 ft by 11 ft']);
    expect(roomLabel('Kitchen', sizes, 50, 100, 10)!.size).toEqual(['13 ft by', '11 ft']);
    expect(roomLabel('Kitchen', sizes, 50, 40, 10)!.size).toEqual([]);
  });

  it('says when a size is a guess, and nothing for a room that is not closed', () => {
    expect(sizeLines('13 ft x 11 ft', true)[1]).toEqual(['13 ft by', '11 ft est.']);
    expect(sizeLines(null, true)).toEqual([]);
    // PS-02: words in place of a size are never split into "by undefined".
    expect(sizeLines('Not scaled yet', true)).toEqual([['Not scaled yet']]);
  });

  it('shows more as the plan is zoomed in, when the type is smaller against the room', () => {
    expect(roomLabel('Bathroom', [['35 sq ft']], 40, 60, 5)).toEqual({
      name: ['Bathroom'],
      size: ['35 sq ft'],
    });
  });
});

describe('labelBox', () => {
  it('is the room itself for a plain room', () => {
    const room = [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 40, y: 30 },
      { x: 0, y: 30 },
    ];
    expect(labelBox(room)).toEqual({ cx: 20, cy: 15, w: 40, h: 30 });
  });

  it('is the main part of an L-shaped room, clear of the room in its corner', () => {
    // A bedroom 100 by 100 with a 40 by 40 bathroom cut from its bottom left corner.
    const bedroom = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 40, y: 100 },
      { x: 40, y: 60 },
      { x: 0, y: 60 },
    ];
    expect(labelBox(bedroom)).toEqual({ cx: 50, cy: 30, w: 100, h: 60 });
  });

  it('keeps off the furniture, and takes the whole room when there is none', () => {
    const room = [
      { x: 0, y: 0 },
      { x: 4000, y: 0 },
      { x: 4000, y: 3000 },
      { x: 0, y: 3000 },
    ];
    // A bed across the top left, reaching past the wall line.
    const bed = [
      { x: -50, y: 0 },
      { x: 1900, y: 0 },
      { x: 1900, y: 2000 },
      { x: -50, y: 2000 },
    ];
    expect(labelBoxes(room, [bed])[0]).toEqual({ cx: 2950, cy: 1500, w: 2100, h: 3000 });
    expect(labelBoxes(room)[0]).toEqual({ cx: 2000, cy: 1500, w: 4000, h: 3000 });
  });

  it('offers the smaller open floor too, which may hold a wide name the largest does not', () => {
    const room = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ];
    // Furniture down both sides leaves a tall middle; above the right piece there is a wide strip.
    const piece = (x0: number, y0: number, x1: number, y1: number) => [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ];
    const places = labelBoxes(room, [piece(0, 0, 40, 100), piece(80, 30, 100, 100)]);
    expect(places[0]).toEqual({ cx: 60, cy: 50, w: 40, h: 100 });
    expect(places).toContainEqual({ cx: 70, cy: 15, w: 60, h: 30 });
    const fit = places.find((p) => roomLabel('Study', [], p.w, p.h, 12));
    expect(fit).toMatchObject({ w: 60, h: 30 });
  });

  it('uses the outer box when a wall slants', () => {
    const room = [
      { x: 0, y: 0 },
      { x: 50, y: 10 },
      { x: 50, y: 40 },
      { x: 0, y: 40 },
    ];
    expect(labelBox(room)).toEqual({ cx: 25, cy: 20, w: 50, h: 40 });
  });
});

describe('clearMiddle', () => {
  it('stays in the middle when nothing covers it', () => {
    expect(clearMiddle(50, 20, [0, 100], [])).toBe(50);
    expect(clearMiddle(50, 20, [0, 100], [[0, 30]])).toBe(50);
  });

  it('moves to the nearest clear place beside a mark', () => {
    expect(clearMiddle(50, 20, [0, 100], [[45, 60]])).toBe(35);
    expect(clearMiddle(50, 20, [0, 100], [[40, 55]])).toBe(65);
  });

  it('passes over a place another mark takes, or that runs off the drawing', () => {
    expect(
      clearMiddle(
        50,
        20,
        [0, 100],
        [
          [45, 60],
          [20, 30],
        ],
      ),
    ).toBe(70);
    expect(clearMiddle(50, 20, [30, 100], [[45, 60]])).toBe(70);
  });

  it('stays in the middle when no place is clear', () => {
    expect(clearMiddle(50, 20, [40, 60], [[45, 55]])).toBe(50);
  });
});
