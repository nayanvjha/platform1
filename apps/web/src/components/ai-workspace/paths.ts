/** AI Redesign workspace (D-ARD-01): addresses on the public host. Private pages, never indexed. */
export const WORKSPACE_PATH = '/studio/ai/workspace';
export const workspacePath = (projectId: string) =>
  `${WORKSPACE_PATH}/${encodeURIComponent(projectId)}`;
/** The workspace with a sample room on the canvas (guest preview, or a new design from a sample). */
export const workspaceSamplePath = (file: string) =>
  `${WORKSPACE_PATH}?sample=${encodeURIComponent(file)}`;
/** AI-01 "Redesign my room": the five guided steps (`mvx_ai_designer_entry`). */
export const DESIGNER_PATH = '/studio/ai/designer';
export const designerSamplePath = (file: string, homeProjectId: string | null = null) =>
  `${DESIGNER_PATH}?sample=${encodeURIComponent(file)}${homeProjectId ? `&project=${encodeURIComponent(homeProjectId)}` : ''}`;
export const designerLookPath = (slug: string) =>
  `${DESIGNER_PATH}?look=${encodeURIComponent(slug)}`;
/** AI-01 FR-1: a design filed in this home project from the start. */
export const designerProjectPath = (homeProjectId: string) =>
  `${DESIGNER_PATH}?project=${encodeURIComponent(homeProjectId)}`;
/** AI-07: a design that offers this moodboard's or idea's pictures as references. */
export const designerMoodboardPath = (documentId: string) =>
  `${DESIGNER_PATH}?moodboard=${encodeURIComponent(documentId)}`;
export const designerIdeaPath = (ideaId: string) =>
  `${DESIGNER_PATH}?idea=${encodeURIComponent(ideaId)}`;
/** A Design Library picture (its collection item) offered as a reference. */
export const designerLibraryPath = (itemId: string) =>
  `${DESIGNER_PATH}?library=${encodeURIComponent(itemId)}`;
/** AI-03: the looks gallery (`mvx_ai_looks`). */
export const LOOKS_PATH = '/studio/ai/looks';
/** AI-10: the allowance and recent runs (`mvx_ai_allowance`). */
export const USAGE_PATH = '/studio/ai/usage';
export const DESIGNER_RESUME_PATH = `${DESIGNER_PATH}?resume=1`;
/** With the sentence typed on Home, which waits in the tab (`brief-handover.ts`). */
export const DESIGNER_BRIEF_PATH = `${DESIGNER_PATH}?brief=1`;
/** Where the browser remembers the design and step to resume (24 hours, ids only, no words). */
export const DESIGNER_DRAFT_KEY = 'tatva:designer-draft';
/** Where a guest's settings and chosen sample wait while they sign in (session storage only). */
export const DRAFT_KEY = 'tatva:workspace-draft';
/** AI3-07: "Start from an idea" (a picture with no photo) and its results. */
export const IDEA_PATH = `${WORKSPACE_PATH}/idea`;
export const ideaPath = (category?: string) =>
  category ? `${IDEA_PATH}?category=${encodeURIComponent(category)}` : IDEA_PATH;
export const ideaRunPath = (runId: string) => `${IDEA_PATH}/${encodeURIComponent(runId)}`;
