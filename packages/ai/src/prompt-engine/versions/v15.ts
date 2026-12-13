import type { GenerationSpec, ProviderFeatures, WorkspacePhotoFlow } from '@tatva/contracts';
import type { CompilerFragmentsV15 } from '../fragments';
import { sanitizeUserWords } from '../sanitize';
import { userInstruction } from '../sections';
import { INSTRUCTION_MAX, type CompileWarning } from './v2';
import { dropSentence, styleCore } from './v12';
import { compileV14, type SectionIdV14, type V14Options } from './v14';

/** The v15 sections: v14's ids plus `photo_flow`, after the preservation group. */
export type SectionIdV15 = SectionIdV14 | 'photo_flow';

export interface V15Options extends Omit<V14Options, 'fragments'> {
  fragments: CompilerFragmentsV15;
}

type Section = { id: SectionIdV15; text: string };

/** The sections v14 places its own sentences after; the flow sentence follows all of them. */
const GROUP = new Set<string>(['preservation', 'locks', 'room_state', 'base_kind', 'photo_tool']);

/**
 * Compiler v15 (AHS-P06.6, the guided photo flows), built on v14:
 * - no flow: exactly v14 (tested byte for byte);
 * - `room_renovation` and `old_home_renewal`, design pass: v14 plus the flow sentence after the
 *   preservation group (the same place v14 puts its tool sentence);
 * - their first pass (`photo_pass: 'clear'`): only the rules, the pass sentence (empty the room, or
 *   clean it up, keeping the walls, floor, ceiling, openings and camera), the negative list and the
 *   provider format. No style, no member words, no preferences, no preservation text (it keeps the
 *   furniture), no room state (it asks to finish or renew) and no extra pictures;
 * - `exterior_redesign` (one pass): the room words are replaced by the house-front words (rules,
 *   what stays, what the building is now, the extra-picture rule, the negative list and the
 *   provider format); the room facts, room logic and preferences (all read from rooms) and the
 *   style's furniture sentence are left out; the member's words stay.
 * Records `compiler_version = 15`, prompt `c15`. Length: the design pass reserves the flow sentence
 * in v14, then drops it (recorded `trimmed`) if it still does not fit; the other two shapes are
 * shorter than v14 and cut the style to its core before anything else.
 */
export function compileV15(
  spec: GenerationSpec,
  features: ProviderFeatures,
  o: V15Options,
): { sections: Section[]; warnings: CompileWarning[] } {
  const flow = spec.photo_flow;
  if (!flow) return compileV14(spec, features, o);
  const f = o.fragments;
  if (flow === 'exterior_redesign') return exterior(spec, features, o);
  if (spec.photo_pass === 'clear') return clearPass(spec, features, o, flow);

  const text = f[`flow.${flow}` as 'flow.room_renovation'];
  const extra = o.reserve ?? 0;
  const r = compileV14(spec, features, { ...o, reserve: text.length + 1 + extra });
  const out: Section[] = [];
  let placed = false;
  r.sections.forEach((s, i) => {
    out.push(s);
    const next = r.sections[i + 1];
    if (!placed && GROUP.has(s.id) && (!next || !GROUP.has(next.id))) {
      placed = true;
      out.push({ id: 'photo_flow', text });
    }
  });
  if (length(out) <= INSTRUCTION_MAX - extra) return { sections: out, warnings: r.warnings };
  return { sections: r.sections, warnings: withTrimmed(r.warnings) };
}

/** The first pass: the room as it stands, emptied or cleaned up; nothing else changes. */
function clearPass(
  spec: GenerationSpec,
  features: ProviderFeatures,
  o: V15Options,
  flow: Exclude<WorkspacePhotoFlow, 'exterior_redesign'>,
): { sections: Section[]; warnings: CompileWarning[] } {
  const { photo_tool: _tool, base_kind: _base, room_state: _state, ...rest } = spec;
  const bare: GenerationSpec = { ...rest, references: [], prompt_text: '' };
  const r = compileV14(bare, features, { ...o, referenceRoles: [] });
  // What stays is said by the rules and the pass sentence. The preservation text keeps every main
  // piece of furniture, and the room state's sentences ask to finish, furnish or renew: neither
  // belongs in a pass that only empties or cleans up the room.
  const out: Section[] = [];
  for (const s of r.sections) {
    if (s.id === 'system_rules') {
      out.push(s);
      out.push({ id: 'photo_flow', text: o.fragments[`pass.clear.${flow}`] });
    }
    if (s.id === 'negative' || s.id === 'provider_format') out.push(s);
  }
  return fit(out, r.warnings);
}

/** The front of a house: the room words give way to the house-front words. */
function exterior(
  spec: GenerationSpec,
  features: ProviderFeatures,
  o: V15Options,
): { sections: Section[]; warnings: CompileWarning[] } {
  const f = o.fragments;
  const { photo_tool: _tool, base_kind: _base, ...rest } = spec;
  // The room reading describes a room, so it is not read here (and so never crowds out the words).
  const r = compileV14(rest, features, { ...o, roomFacts: null });
  const state =
    spec.room_state && spec.room_state !== 'furnished'
      ? f[`exterior.state.${spec.room_state}`]
      : '';
  const roomFormat = f[`format.${o.provider}` as 'format.gemini'] ?? '';
  const said = userInstruction(sanitizeUserWords(spec.prompt_text, o.promptMax ?? 1000).text);
  const out: Section[] = [];
  for (const s of r.sections) {
    switch (s.id) {
      case 'system_rules':
        out.push({ id: s.id, text: f['exterior.rules'] });
        break;
      case 'preservation':
        out.push({ id: s.id, text: f['exterior.preservation'] });
        if (state) out.push({ id: 'room_state', text: state });
        break;
      case 'style':
        out.push({ id: s.id, text: dropSentence(s.text, 'Furniture') });
        break;
      case 'user_instruction':
        // The room words around them are long enough that the older steps may have cut the member's
        // words to fit; the house-front words are short, so the words go back whole.
        out.push({ id: s.id, text: said });
        break;
      case 'reference_guidance':
        out.push({ id: s.id, text: s.text ? f['exterior.references'] : '' });
        break;
      case 'negative':
        out.push({ id: s.id, text: f['exterior.negative'] });
        break;
      case 'provider_format':
        out.push({
          id: s.id,
          text: (roomFormat && s.text.startsWith(roomFormat)
            ? f['exterior.format'] + s.text.slice(roomFormat.length)
            : f['exterior.format']
          ).replaceAll('the room photo', 'the photo'),
        });
        break;
      default:
        // Room facts, room logic, preferences, locks, the room state's room words: rooms only.
        break;
    }
  }
  // Whether anything gives way is decided on this shorter text, not on the room text it replaced.
  return fit(
    out,
    r.warnings.filter((w) => w !== 'trimmed'),
  );
}

/** Cuts the style to its core if the shape still runs long (it rarely can: it is shorter). */
function fit(
  out: Section[],
  warnings: CompileWarning[],
): { sections: Section[]; warnings: CompileWarning[] } {
  const max = INSTRUCTION_MAX;
  if (length(out) <= max) return { sections: out, warnings };
  const cut = out.map((s) => (s.id === 'style' ? { ...s, text: styleCore(s.text) } : s));
  return { sections: cut, warnings: withTrimmed(warnings) };
}

const withTrimmed = (w: CompileWarning[]): CompileWarning[] =>
  w.includes('trimmed') ? w : [...w, 'trimmed'];

const length = (x: { text: string }[]) =>
  x.filter((y) => y.text).reduce((n, y) => n + y.text.length + 1, -1);
