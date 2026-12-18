/**
 * PS-04 (FR-5, FR-9): an independent reader of the plan SVG, the 2D drawing the web and phone show
 * and the PDF sheet carries. It uses only SVG's documented conventions (user units from the
 * `viewBox`, which Tatva's drawing states are millimetres with y down, like the plan) and reads
 * each `<polygon>` element's attributes, never the writer's code. Returns each wall polygon with
 * the plan wall id it names (`data-wall-id`), in millimetres.
 */
export interface SvgPolygon {
  wall_id: string | null;
  className: string;
  points: [number, number][];
}

const attr = (tag: string, name: string): string | null => {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return m
    ? m[1]!
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
    : null;
};

export function readSvg(text: string): { viewBox: number[]; polygons: SvgPolygon[] } {
  const svg = /<svg\b[^>]*>/.exec(text)?.[0] ?? '';
  const viewBox = (attr(svg, 'viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const polygons: SvgPolygon[] = [];
  for (const m of text.matchAll(/<polygon\b[^>]*\/?>/g)) {
    const tag = m[0];
    const nums = (attr(tag, 'points') ?? '')
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    const points: [number, number][] = [];
    for (let i = 0; i + 1 < nums.length; i += 2) points.push([nums[i]!, nums[i + 1]!]);
    polygons.push({
      wall_id: attr(tag, 'data-wall-id'),
      className: attr(tag, 'class') ?? '',
      points,
    });
  }
  return { viewBox, polygons };
}
