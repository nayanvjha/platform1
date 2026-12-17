import type { AdminCanvasTemplate, AdminCanvasTemplatePatch } from '@tatva/contracts';
import { AdminApiError, writeError } from './admin-client';

/** SMC-02: the words and small rules of the staff pages for board templates (ADM-35). */
export const TEMPLATES_PATH = '/studio/templates';
export const templatePath = (id: string) => `${TEMPLATES_PATH}/${id}`;
export const templateAdminFileSrc = (
  id: string,
  fileId: string,
  variant: 'thumb' | 'display' = 'display',
) => `/api/v1/admin/canvas/templates/${id}/files/${fileId}?variant=${variant}`;

export const STATUS_LABEL: Readonly<Record<AdminCanvasTemplate['status'], string>> = {
  draft: 'Draft',
  published: 'Published',
};

export const TEMPLATE_COPY = {
  title: 'Board templates',
  intro:
    'Ready-made canvases members can start from. Make one on the canvas with the author account, then copy it here.',
  copy: 'Copy a canvas',
  copyBody:
    'Copies the canvas as a draft. Later changes to the original do not reach the copy. Nothing is public until you publish.',
  publishBody: 'Members see it in the template gallery straight away.',
  unpublish: 'Take down',
  unpublishBody:
    'It leaves the gallery. Canvases members already made from it are theirs and do not change.',
  support: 'Operations and Super admins copy, change and publish templates.',
} as const;

/** What has to be put right, in the words a person would use to fix it. */
export const PROBLEM_LINE: Readonly<Record<AdminCanvasTemplate['problems'][number], string>> = {
  no_page: 'It has no page. Give one frame a page size.',
  no_slot: 'It has no places for a member to fill. A template needs at least one.',
  element_not_allowed: 'It holds something a template cannot carry, such as a comment or a link.',
  picture_without_licence:
    'A picture in it may not be shown to members. Use a picture from the Tatva library.',
};

const REFUSED: Readonly<Record<string, string>> = {
  template_author_not_set:
    'No author account is set, so no canvas can be copied yet. A Super admin sets it first.',
  unknown_style: 'One of the styles is no longer in use. Choose another.',
  ...PROBLEM_LINE,
};

/** Plain words for a refused write; everything else through the console's default. */
export function templateError(err: unknown): string {
  if (err instanceof AdminApiError) {
    if (err.code === 'NOT_FOUND')
      return 'No canvas with that address belongs to the author account. Check it and try again.';
    const issues = Array.isArray(err.details.issues) ? err.details.issues : [];
    const lines = issues.flatMap((i: unknown) => {
      const line = REFUSED[String((i as { rule?: unknown } | null)?.rule)];
      return line ? [line] : [];
    });
    if (lines.length) return lines.join(' ');
  }
  return writeError(err);
}

/** The canvas id from its address, or the id alone; null when there is none. */
export function canvasIdFrom(raw: string): string | null {
  const m = /(?:^|\/canvas\/)([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:[/?#].*)?$/i.exec(
    raw.trim(),
  );
  return m ? m[1]!.toLowerCase() : null;
}

export type About = Required<AdminCanvasTemplatePatch>;
export const aboutOf = (t: AdminCanvasTemplate): About => ({
  title: t.title,
  category: t.category,
  style_slugs: t.styles.map((s) => s.slug),
  room_types: t.room_types,
});

/** Only what changed, so a style retired since is left alone unless the styles were edited. */
export function changed(before: About, now: About): AdminCanvasTemplatePatch | null {
  const same = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && a.every((x) => b.includes(x));
  const out: AdminCanvasTemplatePatch = {
    ...(now.title.trim() === before.title ? {} : { title: now.title.trim() }),
    ...(now.category === before.category ? {} : { category: now.category }),
    ...(same(now.style_slugs, before.style_slugs) ? {} : { style_slugs: now.style_slugs }),
    ...(same(now.room_types, before.room_types) ? {} : { room_types: now.room_types }),
  };
  return Object.keys(out).length ? out : null;
}
