import '@tatva/tokens/css/workspace';
import type { ReactNode } from 'react';

/**
 * AI Redesign workspace routes (D-ARD-01): the scoped workspace theme is loaded here only. Since
 * D-UX-01b (21 Dec 2026) it equals the semantic roles; the forest-green identity (D-ARD-03) is retired. Its rules apply under `[data-tatva-theme="workspace"]`, which
 * only the workspace root elements carry, so no other screen changes colour.
 */
export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return children;
}
