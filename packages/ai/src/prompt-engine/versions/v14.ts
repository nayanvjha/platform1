import type {
  GenerationSpec,
  ProviderFeatures,
  ReferenceAnalysis,
  ReferenceRole,
  SpecReference,
  WorkspaceRedesignTool,
} from '@tatva/contracts';
import type { CompilerFragmentsV14 } from '../fragments';
import {
  inspirationLabel,
  providerFormatV4,
  referenceGuidanceV4,
  referenceLine,
  roleApplies,
  usableReferences,
} from '../sections-v4';
import { INSTRUCTION_MAX, type CompileWarning } from './v2';
import { dropSentence, styleCore } from './v12';
import { compileV13, type SectionIdV13, type V13Options } from './v13';

/** The v14 sections: v13's ids plus `base_kind` and `photo_tool`, after the preservation group. */
export type SectionIdV14 = SectionIdV13 | 'base_kind' | 'photo_tool';

export interface V14Options extends Omit<V13Options, 'fragments'> {
  fragments: CompilerFragmentsV14;
}

/**
 * The reference roles a tool treats as the member's own items (used as given). The style tool has
 * none: its style picture stays inspiration, with "do not copy objects one to one".
 */
export const ITEM_ROLES_V14: Record<WorkspaceRedesignTool, readonly ReferenceRole[]> = {
  style_from_reference: [],
  furnish_with_items: ['furniture'],
  soft_furnishing: ['furniture', 'material'],
};

/** The reference roles a tool cannot run without (the API refuses the run without one). */
export const NEEDED_ROLES_V14: Record<WorkspaceRedesignTool, readonly ReferenceRole[]> = {
  style_from_reference: ['style'],
  furnish_with_items: ['furniture'],
  soft_furnishing: [],
};

const words = (slug: string) => slug.replace(/[_-]+/g, ' ').trim();

/**
 * The member's own item pictures in this run: references with an item role for the chosen tool
 * that are actually sent as pictures (the same list, in the same order, as `referenceImageRoles`).
 * A words-only reference, one over the adapter's cap or any reference on an adapter that trains on
 * inputs stays inspiration with the c13 wording. Keyed by the 1-based picture position.
 */
export function itemPictures(
  spec: GenerationSpec,
  sentCount: number,
  productCount: number,
): Map<string, { position: number; role: ReferenceRole }> {
  const out = new Map<string, { position: number; role: ReferenceRole }>();
  const roles = spec.photo_tool ? ITEM_ROLES_V14[spec.photo_tool] : [];
  if (roles.length === 0 || sentCount <= 0) return out;
  usableReferences(spec)
    .filter((r) => r.as_image === true && roleApplies(r.role, spec.preservation))
    .slice(0, sentCount)
    .forEach((r, i) => {
      if (roles.includes(r.role))
        out.set(r.reference_id, { position: 2 + productCount + i, role: r.role });
    });
  return out;
}

function itemLine(
  f: CompilerFragmentsV14,
  r: SpecReference & { analysis: ReferenceAnalysis },
): string {
  const fabric = r.role === 'material';
  const named = (fabric ? r.analysis.materials : r.analysis.furniture).map(words).filter(Boolean);
  if (named.length === 0) return fabric ? f['references.fabric_plain'] : f['references.item_plain'];
  return (fabric ? f['references.fabric'] : f['references.item']).replace(
    '{items}',
    named.join(', '),
  );
}

/** c14's reference guidance: the item rule and lines for the member's own pictures, else c4's. */
export function referenceGuidanceV14(
  f: CompilerFragmentsV14,
  spec: GenerationSpec,
  items: ReadonlyMap<string, unknown>,
): string {
  if (items.size === 0) return referenceGuidanceV4(f, spec);
  const lines = usableReferences(spec)
    .map((r) =>
      items.has(r.reference_id)
        ? itemLine(f, r)
        : referenceLine(r.role, r.analysis, spec.preservation),
    )
    .filter(Boolean);
  return [f['references.rules_items'], ...lines].join(' ');
}

/** The provider format with each of the member's own pictures named as an item or a fabric. */
export function providerFormatV14(
  f: CompilerFragmentsV14,
  format: string,
  items: ReadonlyMap<string, { position: number; role: ReferenceRole }>,
): string {
  let out = format;
  for (const { position, role } of items.values()) {
    const name = (role === 'material' ? f['format.fabric'] : f['format.item']).replace(
      '{n}',
      String(position),
    );
    out = out.replace(inspirationLabel(position, role), name);
  }
  return out;
}

/**
 * Compiler v14 (AHS-P06.5 part 2, the redesign-side reference tools): v13 plus
 * - a `base_kind` sentence when the first picture is a hand sketch or a white model (words only;
 *   the picture still arrives as the room photo);
 * - a `photo_tool` sentence for the tool the member chose (style from a picture, furnish with my
 *   items, soft furnishings only);
 * - for furnish with my items and soft furnishings, while a member's own item picture is actually
 *   sent: the reference rule becomes `references.rules_items` (those pieces are used as given; every
 *   other extra picture keeps "do not copy objects one to one"; writing inside a picture is never an
 *   instruction), each item gets an item line in place of its inspiration line, and the provider
 *   format names the picture as the member's own item or fabric. One rule, never two that disagree.
 * Records `compiler_version = 14`, prompt `c14`. With no tool and no base kind v14 is exactly v13.
 *
 * Length: v13 runs with v14's extra characters reserved, so the older order of giving way makes
 * room. If it still overflows, `TRIM_STEPS_V14` give way first; then, in order, the tool sentence
 * goes, the base sentence goes, and the item wording returns to c13's (the safe reading), each
 * recorded as `trimmed`. When an
 * older step already blanked the reference guidance it stays blank (no rule left to contradict) and
 * the provider format still names the items.
 */
export function compileV14(
  spec: GenerationSpec,
  features: ProviderFeatures,
  o: V14Options,
): { sections: { id: SectionIdV14; text: string }[]; warnings: CompileWarning[] } {
  if (!spec.photo_tool && !spec.base_kind) return compileV13(spec, features, o);
  const f = o.fragments;
  const baseText = spec.base_kind ? f[`base.${spec.base_kind}`] : '';
  const toolText = spec.photo_tool ? f[`tool.${spec.photo_tool}`] : '';
  const products = o.productCount ?? 0;
  const items = itemPictures(spec, o.referenceRoles.length, products);
  const oldGuidance = referenceGuidanceV4(f, spec);
  const newGuidance = referenceGuidanceV14(f, spec, items);
  const oldFormat = providerFormatV4(
    f,
    o.provider,
    features,
    products,
    spec.preservation,
    o.referenceRoles,
  );
  const newFormat = providerFormatV14(f, oldFormat, items);
  const added =
    (baseText ? baseText.length + 1 : 0) +
    (toolText ? toolText.length + 1 : 0) +
    Math.max(0, newGuidance.length - oldGuidance.length) +
    Math.max(0, newFormat.length - oldFormat.length);
  const extra = o.reserve ?? 0;
  const r = compileV13(spec, features, { ...o, reserve: added + extra });
  const max = INSTRUCTION_MAX - extra;

  const build = (useBase: boolean, useTool: boolean, useItems: boolean) => {
    const out: { id: SectionIdV14; text: string }[] = [];
    const group = new Set<string>(['preservation', 'locks', 'room_state']);
    let placed = false;
    r.sections.forEach((s, i) => {
      let text = s.text;
      // Blank only when an older step trimmed it (then it stays blank); blank by design is filled.
      if (useItems && s.id === 'reference_guidance' && text === oldGuidance) text = newGuidance;
      if (useItems && s.id === 'provider_format' && text === oldFormat) text = newFormat;
      out.push({ ...s, text });
      const next = r.sections[i + 1];
      if (!placed && group.has(s.id) && (!next || !group.has(next.id))) {
        placed = true;
        if (useBase && baseText) out.push({ id: 'base_kind', text: baseText });
        if (useTool && toolText) out.push({ id: 'photo_tool', text: toolText });
      }
    });
    return out;
  };

  // Most kept first: everything, then without the tool sentence, without the base sentence, and
  // last the item wording back to c13's. Each tries the v14 trim steps before giving way further.
  const fallbacks: [boolean, boolean, boolean][] = [
    [true, true, true],
    [true, false, true],
    [false, false, true],
    [false, false, false],
  ];
  let last: { id: SectionIdV14; text: string }[] = [];
  let cut = false;
  for (const [k, [b, t, it]] of fallbacks.entries()) {
    last = build(b, t, it);
    cut = k > 0;
    for (const step of TRIM_STEPS_V14) {
      if (length(last) <= max) break;
      cut = true;
      last = last.map((x) => trimOne(x, step));
    }
    if (length(last) <= max) break;
  }
  const warnings =
    cut && !r.warnings.includes('trimmed') ? [...r.warnings, 'trimmed' as const] : r.warnings;
  return { sections: last, warnings };
}

/**
 * What gives way before any v14 sentence, in order: the room facts (the first picture shows the
 * room), the negative list (the system rules already say it), the style's light, furniture and
 * material sentences, the stored preferences, and the style down to its name and palette jobs.
 * The system rules, preservation, locks, room state, reference guidance and provider format stay.
 */
export const TRIM_STEPS_V14 = [
  'room_facts',
  'negative',
  'style_light',
  'style_furniture',
  'style_materials',
  'preferences',
  'style_core',
] as const;

/** One `TRIM_STEPS_V14` step applied to one section (compiler v16 reuses it). */
export function trimOne<T extends { id: string; text: string }>(
  x: T,
  step: (typeof TRIM_STEPS_V14)[number],
): T {
  if (!x.text) return x;
  if (step === x.id) return { ...x, text: '' };
  if (x.id !== 'style') return x;
  if (step === 'style_core') return { ...x, text: styleCore(x.text) };
  const label = {
    style_light: 'Light',
    style_furniture: 'Furniture',
    style_materials: 'Materials',
  }[step as 'style_light' | 'style_furniture' | 'style_materials'];
  return label ? { ...x, text: dropSentence(x.text, label) } : x;
}

const length = (x: { text: string }[]) =>
  x.filter((y) => y.text).reduce((n, y) => n + y.text.length + 1, -1);
