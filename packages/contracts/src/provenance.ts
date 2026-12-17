import { z } from './zod';

/**
 * SMC-07 part C (OD-15): what a picture's own file says about AI, read once when it was uploaded.
 * Self-declared and never checked, so no copy may call it "verified"; a missing label never means
 * "not made with AI". Null when the file said nothing. `tatva_ai`: the file came back with the id of
 * a Tatva AI run of ours. The run id itself is never sent.
 *
 * The fields carrying it are optional: they are present only while `features.smc_provenance_labels`
 * is on, and only to a client that lists `declared_ai` in `x-tatva-client-features`.
 */
export const DeclaredAi = z.enum(['tatva_ai', 'other_tool', 'other_tool_edited']);
export type DeclaredAi = z.infer<typeof DeclaredAi>;

/** The one table of label words (counsel's wording pending, OD-15). */
export const DECLARED_AI_COPY: Record<DeclaredAi, { label: string; hint: string }> = {
  tatva_ai: {
    label: 'Made with Tatva AI',
    hint: 'This picture was made with Tatva AI and uploaded again.',
  },
  other_tool: {
    label: 'Made with AI by another tool',
    hint: "This picture's file says AI was used. Tatva AI did not make it.",
  },
  other_tool_edited: {
    label: 'Edited with AI by another tool',
    hint: "This picture's file says AI was used. Tatva AI did not make it.",
  },
};
