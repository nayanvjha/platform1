import type { GenerationSpec, ProviderFeatures } from '@tatva/contracts';
import type { CompilerFragmentsV16 } from '../fragments';
import { sanitizeUserWords } from '../sanitize';
import { userInstruction } from '../sections';
import { INSTRUCTION_MAX, type CompileWarning } from './v2';
import { TRIM_STEPS_V14, trimOne } from './v14';
import { compileV15, type SectionIdV15, type V15Options } from './v15';

/** The v16 sections: exactly v15's. */
export type SectionIdV16 = SectionIdV15;

export interface V16Options extends Omit<V15Options, 'fragments'> {
  fragments: CompilerFragmentsV16;
}

type Section = { id: SectionIdV16; text: string };

/**
 * What gives way, in order, before the member's own words are cut: the v14 steps (the room facts,
 * the negative list, the style's light, furniture and material sentences, the stored preferences,
 * the style down to its name and palette jobs), then the room logic, then the reference guidance
 * when the run has no reference pictures (it is blank then; with pictures it always stays).
 */
export const TRIM_STEPS_V16 = [...TRIM_STEPS_V14, 'room_logic', 'reference_guidance'] as const;

/**
 * Compiler v16 (the member's own words first), built on v15. The older steps (v3) cut the member's
 * words to make the instruction fit while the room facts, the style's detail and the room logic all
 * stayed. With a long style, strict preservation and a keep list, a whole sentence could shrink to
 * a lone `"`. v16:
 * - with no words, for a first pass (`photo_pass: 'clear'`), or when v15 already sends the words
 *   whole, sends exactly what v15 sends (tested byte for byte);
 * - otherwise puts the member's whole sentence back and makes room elsewhere, in the
 *   `TRIM_STEPS_V16` order, until the instruction fits;
 * - never drops or shortens the system rules, preservation, locks, room state, base kind, tool
 *   sentence, flow sentence or provider format;
 * - only if all that is still not enough, cuts the words at a word boundary and closes the quote,
 *   never leaving a lone or empty quote. The limit itself is never broken, so however few words
 *   fit, only whole words are kept (a single overlong first word is cut inside), and with no room
 *   at all the section is left blank. That last case needs the kept sections alone to
 *   fill the limit (as with strict, every lock, a keep list, a tool, a base kind and three pictures).
 * Anything that gave way is recorded `trimmed`. Records `compiler_version = 16`, prompt `c16`, with
 * the c15 words (no new fragment keys). v1 to v15 stay byte-identical.
 */
export function compileV16(
  spec: GenerationSpec,
  features: ProviderFeatures,
  o: V16Options,
): { sections: Section[]; warnings: CompileWarning[] } {
  const r = compileV15(spec, features, o);
  if (spec.photo_pass === 'clear') return r;
  const words = sanitizeUserWords(spec.prompt_text, o.promptMax ?? 1000).text;
  if (!words) return r;
  const said = userInstruction(words);
  const at = r.sections.findIndex((s) => s.id === 'user_instruction');
  if (at < 0 || r.sections[at]!.text === said) return r;

  const max = INSTRUCTION_MAX - (o.reserve ?? 0);
  const noPictures = spec.references.length === 0;
  let out: Section[] = r.sections.map((s) =>
    s.id === 'user_instruction' ? { ...s, text: said } : s,
  );
  for (const step of TRIM_STEPS_V16) {
    if (length(out) <= max) break;
    if (step === 'room_logic' || step === 'reference_guidance') {
      if (step === 'reference_guidance' && !noPictures) continue;
      out = out.map((s) => (s.id === step ? { ...s, text: '' } : s));
    } else {
      out = out.map((s) => trimOne(s, step));
    }
  }
  if (length(out) > max) {
    const over = length(out) - max;
    out = out.map((s) =>
      s.id === 'user_instruction' ? { ...s, text: cutWords(words, words.length - over) } : s,
    );
  }
  const warnings = r.warnings.includes('trimmed')
    ? r.warnings
    : [...r.warnings, 'trimmed' as const];
  return { sections: out, warnings };
}

/**
 * The member's words cut to at most `room` characters, at a word boundary, inside a closed quote.
 * With no room at all the section is left blank (never a lone `"`).
 */
function cutWords(words: string, room: number): string {
  if (room <= 0) return '';
  let kept = words.slice(0, room);
  if (room < words.length) {
    const space = kept.lastIndexOf(' ');
    // A word boundary that keeps at least the first word; a single long first word is cut inside.
    if (space > 0) kept = kept.slice(0, space);
  }
  kept = kept.replace(/[\s,;:]+$/, '');
  if (!kept) return '';
  return userInstruction(kept);
}

const length = (x: { text: string }[]) =>
  x.filter((y) => y.text).reduce((n, y) => n + y.text.length + 1, -1);
