import type { HomeNextStep } from '@tatva/contracts';

/** The tools this site has on: a step that needs a missing one gets no link. */
export interface ProjectTools {
  ideas: boolean;
  canvas: boolean;
  /** The Tatva AI room designer (`/studio/ai`). */
  design: boolean;
}

const enc = encodeURIComponent;

/**
 * Where a next step opens on the web. The server writes phone addresses, so each step is mapped to
 * the page this site has, or null when only the app can do it (the step then says so).
 */
export function nextStepWebHref(
  step: HomeNextStep,
  projectId: string,
  tools: ProjectTools,
): string | null {
  switch (step.id) {
    case 'see_progress':
    case 'compare_quotes': {
      const job = /^\/projects\/([^/?]+)$/.exec(step.action.route)?.[1];
      return job ? `/projects/${enc(projectId)}/jobs/${enc(decodeURIComponent(job))}` : null;
    }
    case 'find_professionals':
      // INT-01 FR-6: the list then starts in the project's city.
      return `/professionals?project=${enc(projectId)}`;
    case 'create_concept':
      return tools.design ? '/studio/ai' : null;
    case 'find_ideas':
      return tools.ideas ? '/ideas' : tools.canvas ? `/canvas?project=${enc(projectId)}` : null;
    case 'check_messages':
      return '/inbox';
    case 'add_brief':
      return null;
  }
}
