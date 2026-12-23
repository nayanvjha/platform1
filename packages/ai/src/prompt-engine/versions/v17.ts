import type { GenerationSpec, ProviderFeatures } from '@tatva/contracts';
import type { CompilerFragmentsV17 } from '../fragments';
import { cleanKeepList, keepListWords } from '../keep-list';
import type { CompileWarning } from './v2';
import { compileV16, type SectionIdV16, type V16Options } from './v16';

/** The v17 sections: v16's ids plus `job`, after the preservation group. */
export type SectionIdV17 = SectionIdV16 | 'job';

export interface V17Options extends Omit<V16Options, 'fragments'> {
  fragments: CompilerFragmentsV17;
  /** The furniture the reading saw, in words; listed by the keep block and kept with the keep list. */
  furniture?: readonly string[] | null;
}

type Section = { id: SectionIdV17; text: string };

/** Everything a `job` sentence follows: the sections that say what stays and what the room is. */
const GROUP = new Set<string>([
  'preservation',
  'locks',
  'room_state',
  'base_kind',
  'photo_tool',
  'photo_flow',
]);

/**
 * Compiler v17 (AI-04): v16 plus one `job` section when the spec names a job (`furnish` or
 * `redesign`). Furnish states where new furniture may stand. Redesign either keeps the existing
 * furniture (the pieces listed) or says where replacements may stand. It only adds to the
 * preservation text, never replaces it. Room for the section is reserved, so the member's words
 * give way first and the preservation and placement rules are never cut. With no job, on a first
 * pass or for a house front, it sends exactly what v16 sends. Records `compiler_version = 17`,
 * prompt `c17`.
 */
export function compileV17(
  spec: GenerationSpec,
  features: ProviderFeatures,
  o: V17Options,
): { sections: Section[]; warnings: CompileWarning[] } {
  const job = spec.job;
  if (!job || spec.photo_pass === 'clear' || spec.photo_flow === 'exterior_redesign')
    return compileV16(spec, features, o);

  const f = o.fragments;
  const keeping = job === 'redesign' && spec.keep_furniture !== false;
  const pieces = keeping ? cleanKeepList(o.furniture) : [];
  let text = job === 'furnish' ? f['job.furnish'] : f[keeping ? 'job.keep' : 'job.replace'];
  if (pieces.length) text += ` ${f['job.keep_items']} ${keepListWords(pieces)}.`;

  // The listed pieces are named here, so the preservation section does not name them again.
  const keepList = cleanKeepList(o.keepList).filter((k) => !pieces.includes(k));
  const r = compileV16(spec, features, {
    ...o,
    ...(o.keepList ? { keepList } : {}),
    reserve: text.length + 1 + (o.reserve ?? 0),
  });
  const out: Section[] = [];
  let placed = false;
  r.sections.forEach((s, i) => {
    out.push(s);
    const next = r.sections[i + 1];
    if (!placed && GROUP.has(s.id) && (!next || !GROUP.has(next.id))) {
      placed = true;
      out.push({ id: 'job', text });
    }
  });
  if (!placed) out.push({ id: 'job', text });
  return { sections: out, warnings: r.warnings };
}
