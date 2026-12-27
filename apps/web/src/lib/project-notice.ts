/**
 * One line said on a project's page about what was just done on the page before it ("Project
 * created with 3 boards"). It crosses the navigation in this tab only and is read once.
 */
const KEY = 'tatva.project.notice';

export function leaveProjectNotice(projectId: string, text: string): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ projectId, text }));
  } catch {
    // Storage is blocked: the project opens without the line.
  }
}

export function takeProjectNotice(projectId: string): string | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(KEY);
    const v = JSON.parse(raw) as { projectId?: unknown; text?: unknown } | null;
    return v?.projectId === projectId && typeof v.text === 'string' ? v.text : null;
  } catch {
    return null;
  }
}
