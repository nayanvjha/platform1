import '@tatva/tokens/css/workspace';
import type { ReactNode } from 'react';

/**
 * AI-01: the scoped workspace theme, as on the workspace routes (D-ARD-01); its rules apply only under
 * `[data-tatva-theme="workspace"]`.
 */
export default function DesignerLayout({ children }: { children: ReactNode }) {
  return children;
}
