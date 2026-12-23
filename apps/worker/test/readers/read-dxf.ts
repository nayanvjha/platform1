/**
 * PS-04 (FR-5): an independent DXF reader. Uses only the DXF reference's documented conventions: a
 * file is pairs of a group code and a value, an entity starts at code 0, its layer is code 8, its
 * points are 10/20 and 11/21, an INSERT stands at 10/20, and extended data follows its application
 * name (1001) as strings (1000). Never the writer's code. The y axis runs up the sheet: `maxY` (the
 * plan's largest y, about which Tatva flips) turns it back into the plan's. Millimetres.
 */
export interface DxfEntity {
  type: string;
  layer: string;
  /** The element id in the TATVA extended data. */
  id: string | null;
  points: [number, number][];
}

export function readDxf(text: string, maxY: number): { comments: string[]; entities: DxfEntity[] } {
  const lines = text.split(/\r?\n/);
  const comments: string[] = [];
  const entities: DxfEntity[] = [];
  let section = '';
  let naming = false;
  let app = '';
  let now: DxfEntity | null = null;
  let x: Record<string, number> = {};
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i]);
    const value = lines[i + 1]!;
    if (code === 999) comments.push(value);
    if (code === 0) {
      now = null;
      app = '';
      x = {};
      naming = value === 'SECTION';
      if (section === 'ENTITIES' && value !== 'ENDSEC')
        entities.push((now = { type: value, layer: '', id: null, points: [] }));
    } else if (naming && code === 2) {
      section = value;
      naming = false;
    } else if (now) {
      if (code === 8) now.layer = value;
      else if (code === 10 || code === 11) x[code] = Number(value);
      else if (code === 20 || code === 21) now.points.push([x[code - 10]!, maxY - Number(value)]);
      else if (code === 1001) app = value;
      else if (code === 1000 && app === 'TATVA') now.id = value;
    }
  }
  return { comments, entities };
}
