/**
 * A piece's name in the lines that fit inside it on a plan: one line, else one word a line, else
 * nothing, so a name never runs over the edge of a small piece. `letter` is about how wide one
 * letter is drawn and `line` the line height, both in the unit of `width` and `height`.
 */
export function pieceLabel(
  category: string,
  width: number,
  height: number,
  size: { letter: number; line: number },
): string[] {
  const name = category
    .replace(/_/g, ' ')
    .replace(/^tv\b/, 'TV')
    .replace(/^./, (l) => l.toUpperCase());
  const fits = (lines: string[]) =>
    lines.length * size.line <= height && lines.every((l) => l.length * size.letter <= width);
  return [[name], name.split(' ')].find(fits) ?? [];
}

/** What a piece is called on a plan: its kind, or its own name cut short when it has no kind. */
export function pieceName(o: { category: string; label: string }): string {
  if (o.category !== 'other') return o.category;
  const run = /\bwith (sink|hob)\b/i.exec(o.label);
  if (run) return `${run[1]!.toLowerCase()} counter`;
  return o.label
    .split(/,| with | for |\(/i)[0]!
    .trim()
    .toLowerCase();
}

/** How far a turned piece reaches along the plan's two directions. */
export function pieceReach(o: { width_mm: number; depth_mm: number; rotation_deg: number }): {
  across: number;
  down: number;
} {
  const a = (o.rotation_deg * Math.PI) / 180;
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  return { across: o.width_mm * c + o.depth_mm * s, down: o.width_mm * s + o.depth_mm * c };
}
