/**
 * MB-07 FR-6: the notes of a moodboard as the first words of an enquiry (HZ-09). Whole lines, in
 * reading order, as many as fit in the message; a first note longer than the whole message is cut
 * at a word. Written by code from what people typed, and theirs to change before it is sent.
 */
export function notesAsMessage(
  lines: readonly string[],
  max: number,
): { text: string; used: number; total: number } {
  const all = lines.map((l) => l.trim()).filter(Boolean);
  let text = '';
  let used = 0;
  for (const line of all) {
    const next = text ? `${text}\n${line}` : line;
    if (next.length > max) break;
    text = next;
    used += 1;
  }
  const first = all[0];
  if (!used && first) {
    // One further than fits, so a word that ends exactly at the limit is kept.
    const at = first.slice(0, max + 1).lastIndexOf(' ');
    text = first.slice(0, at > max / 2 ? at : max);
    used = 1;
  }
  return { text, used, total: all.length };
}
