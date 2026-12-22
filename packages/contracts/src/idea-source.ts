import { DECLARED_AI_COPY, type DeclaredAi } from './provenance';
import { z } from './zod';

/**
 * PT-03 (FR-1, FR-2): where an idea's picture came from, read from stored facts only. One function
 * decides it, so the API, the phone and the website always say the same words. Tatva AI never
 * guesses how a picture was made: an undeclared generated picture cannot be told apart here, so no
 * label ever claims "not generated".
 *
 * The fields carrying it (`source`, `place` on an idea, `relaxed` on related ideas) are optional:
 * present only while `features.mvx_idea_source_labels` is on, and only to a client that lists
 * `idea_source` in `x-tatva-client-features` (installed builds parse ideas strictly).
 */
export const IdeaSourceCode = z.enum([
  'tatva_ai',
  'other_tool',
  'other_tool_edited',
  'ai_edited',
  'licensed_photo',
  'real_project',
  'not_stated',
]);
export type IdeaSourceCode = z.infer<typeof IdeaSourceCode>;

export const IdeaSource = z
  .object({ code: IdeaSourceCode, label: z.string().min(1).max(32) })
  .strict();
export type IdeaSource = z.infer<typeof IdeaSource>;

/** The words, one table. "Another tool" wording is SMC-07's (`DECLARED_AI_COPY`, OD-15). */
export const IDEA_SOURCE_LABEL: Record<IdeaSourceCode, string> = {
  tatva_ai: DECLARED_AI_COPY.tatva_ai.label,
  other_tool: DECLARED_AI_COPY.other_tool.label,
  other_tool_edited: DECLARED_AI_COPY.other_tool_edited.label,
  ai_edited: 'Edited with AI',
  licensed_photo: 'Licensed photograph',
  real_project: 'Real project',
  not_stated: 'Source not stated',
};

/** The stored facts about one picture (all from the database, never from a model). */
export interface IdeaSourceFacts {
  /** `file_provenance`: the file's own data, or null when it declared nothing or was never read. */
  declaredAi: DeclaredAi | null;
  /** `features.smc_provenance_labels`: whether another tool's declaration may be shown. */
  provenanceLabelsOn: boolean;
  /** `portfolio_projects.ai_edited`: the professional declared AI edits. */
  aiEdited: boolean;
  /** A licensed content channel row (library designs, migration 0094). */
  licensed: boolean;
  /** A professional's own published portfolio project with `rights_confirmed_at`. */
  portfolioRightsConfirmed: boolean;
}

/**
 * Priority (FR-2): a matched Tatva AI run, a declared generator (only while SMC-07's switch is on),
 * the professional's AI declaration, a licensed channel, then "Real project", which needs a
 * published portfolio project with its rights confirmed. Anything else is "Source not stated".
 */
export function ideaSourceLabel(facts: IdeaSourceFacts): IdeaSource {
  const code = ideaSourceCode(facts);
  return { code, label: IDEA_SOURCE_LABEL[code] };
}

function ideaSourceCode(f: IdeaSourceFacts): IdeaSourceCode {
  if (f.declaredAi === 'tatva_ai') return 'tatva_ai';
  // A file that declares another tool never reads "Real project", even while its label is off.
  if (f.declaredAi) return f.provenanceLabelsOn ? f.declaredAi : 'not_stated';
  if (f.aiEdited) return 'ai_edited';
  if (f.licensed) return 'licensed_photo';
  if (f.portfolioRightsConfirmed) return 'real_project';
  return 'not_stated';
}
