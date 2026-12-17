import type { GenerationSpec, ProviderFeatures } from '@tatva/contracts';
import type { CompilerFragmentsV13 } from '../fragments';
import { INSTRUCTION_MAX, type CompileWarning } from './v2';
import { compileV12, type SectionIdV12, type V12Options } from './v12';

/** The v13 sections: v12's ids plus `room_state`, placed right after `preservation`. */
export type SectionIdV13 = SectionIdV12 | 'room_state';

export interface V13Options extends Omit<V12Options, 'fragments' | 'reserve'> {
  fragments: CompilerFragmentsV13;
  /**
   * AHS-P06.5 part 2 (compiler v14): characters kept free for v14's sections. Absent for v13
   * itself, so v13 is unchanged.
   */
  reserve?: number;
}

/**
 * Compiler v13 (AHS-P06.1, the photo tool map): v12 plus a `room_state` section when the member
 * said what the room is now (`spec.room_state`: bare shell, finished empty, furnished or old). The
 * sentence goes right after the preservation section, so the room's condition is read together
 * with what must stay. Records `compiler_version = 13`, prompt `c13`. The API puts `room_state` in
 * the spec only while `features.ahs_photo_tools` is on; with no room state v13 is exactly v12
 * (same sections, same instruction, same hash).
 *
 * Length: v12 runs with the sentence's length reserved, so v12's own order of giving way makes
 * room. If the room alone still fills the 3800 characters the sentence is left out and the run
 * records `trimmed` (the preservation contract and the locks always win).
 */
export function compileV13(
  spec: GenerationSpec,
  features: ProviderFeatures,
  o: V13Options,
): { sections: { id: SectionIdV13; text: string }[]; warnings: CompileWarning[] } {
  const text = spec.room_state ? o.fragments[`room_state.${spec.room_state}`] : '';
  if (!text) return compileV12(spec, features, o);
  const extra = o.reserve ?? 0;
  const r = compileV12(spec, features, { ...o, reserve: text.length + 1 + extra });
  const sections: { id: SectionIdV13; text: string }[] = [];
  for (const s of r.sections) {
    sections.push(s);
    if (s.id === 'preservation') sections.push({ id: 'room_state', text });
  }
  if (length(sections) <= INSTRUCTION_MAX - extra) return { sections, warnings: r.warnings };
  const warnings = r.warnings.includes('trimmed')
    ? r.warnings
    : [...r.warnings, 'trimmed' as const];
  return { sections: sections.filter((s) => s.id !== 'room_state'), warnings };
}

const length = (x: { text: string }[]) =>
  x.filter((y) => y.text).reduce((n, y) => n + y.text.length + 1, -1);
