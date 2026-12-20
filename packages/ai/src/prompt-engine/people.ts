import type { PeopleChoice } from '@tatva/contracts';
import { INSTRUCTION_MAX, type CompileWarning } from './versions/v2';
import { styleCore } from './versions/v12';

/**
 * AI-PEOPLE (D-15): the two fixed sentences that say what the picture does with the people in a
 * member's room photo, added after any compiler's sections (2 and later) only when the spec carries
 * `people`. A spec without it compiles byte for byte as before. The sentences are code, versioned
 * here (`people/v1`), and recorded in the run's sections as id `people`.
 *
 * Remove: leave the people out and estimate what they hid, keeping the architecture. Keep: the
 * people stay exactly as they are and are never restyled. Both: no added, duplicated or distorted
 * person, and shadows consistent with the room's light. "Do not add people" in the negative list
 * stays true for both (it is about new people).
 */
export const PEOPLE_PROMPT_VERSION = 'people/v1';

export const PEOPLE_SENTENCES: Readonly<Record<PeopleChoice, string>> = {
  remove:
    'People in the room photo: leave every person out of the design, with what they hold. ' +
    'Rebuild what they hid (floor, walls, skirting, furniture) as a plausible continuation of what ' +
    'is visible, and keep every wall, window, door, the ceiling and the proportions where they are. ' +
    'Leave no part, outline, duplicate or shadow of a person; keep shadows consistent with the ' +
    "room's light.",
  keep:
    'People in the room photo: keep every person exactly as they are, in the same place, pose, ' +
    'clothes, face and size. Do not restyle, move, duplicate, distort or remove them, and add no ' +
    "one. Design the room around them, with their shadows consistent with the room's light.",
};

type Section = { id: string; text: string };

/**
 * The only sections that may give way to the people sentence, longest first: what the reading saw,
 * the room logic and the learned preferences. Everything the member asked for (their words, the
 * locks, the keep list and sacred rules inside preservation, the flow, the tool, the base, the room
 * state, the reference guidance that pairs with the pictures sent) and the rules are never dropped.
 */
const DROPPABLE = new Set(['room_facts', 'room_logic', 'preferences']);

const length = (x: readonly Section[]) =>
  x.filter((y) => y.text).reduce((n, y) => n + y.text.length + 1, -1);

/**
 * Places the people sentence before the negative list (else before the provider format, else last)
 * and keeps the instruction within `max`: first the style is cut to its core, then the longest
 * droppable section (room facts, room logic, preferences) is dropped, until it fits. The people
 * sentence itself is never cut.
 */
export function withPeople<S extends Section>(
  sections: readonly S[],
  warnings: readonly CompileWarning[],
  choice: PeopleChoice,
  max: number = INSTRUCTION_MAX,
): { sections: (S | { id: 'people'; text: string })[]; warnings: CompileWarning[] } {
  const people = { id: 'people' as const, text: PEOPLE_SENTENCES[choice] };
  let out: (S | typeof people)[] = [...sections];
  const at = ['negative', 'provider_format']
    .map((id) => out.findIndex((s) => s.id === id))
    .find((i) => i >= 0);
  out.splice(at ?? out.length, 0, people);
  let trimmed = false;
  if (length(out) > max) {
    out = out.map((s) => (s.id === 'style' ? { ...s, text: styleCore(s.text) } : s));
    trimmed = true;
  }
  while (length(out) > max) {
    const drop = out
      .map((s, i) => ({ i, s }))
      .filter(({ s }) => s.text && DROPPABLE.has(s.id))
      .sort((a, b) => b.s.text.length - a.s.text.length)[0];
    if (!drop) break;
    out = out.filter((_, i) => i !== drop.i);
  }
  const w = [...warnings];
  if (trimmed && !w.includes('trimmed')) w.push('trimmed');
  return { sections: out, warnings: w };
}
