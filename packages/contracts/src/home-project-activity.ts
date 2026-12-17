import { z } from 'zod';
import { ApprovalDecision, ApprovalSubjectKind } from './approvals';
import { ProjectMemberRole } from './project-spine';

const isoInstant = z.iso.datetime({ offset: false });

/**
 * Screens 023 and 026: what happened on a home project, newest first, read from the dated records
 * the project already keeps. Nothing is written for it. No free text from a comment or a brief is in
 * it: a comment says that it was made, never what it said.
 */
export const HomeProjectActivityGroup = z.enum(['changes', 'comments', 'approvals', 'people']);
export type HomeProjectActivityGroup = z.infer<typeof HomeProjectActivityGroup>;

export const HomeProjectActivityKind = z.enum([
  'project_created',
  'plan_saved',
  'drawing_issued',
  'item_added',
  'step_done',
  'comment_added',
  'approval',
  'person_joined',
]);
export type HomeProjectActivityKind = z.infer<typeof HomeProjectActivityKind>;

export const HomeProjectActivityItem = z
  .object({
    /** Stable within the project: the kind and the record it was read from. */
    id: z.string().min(1).max(120),
    kind: HomeProjectActivityKind,
    group: HomeProjectActivityGroup,
    at: isoInstant,
    /** Who did it, by first name; null when the account is gone. */
    actor: z.object({ first_name: z.string().max(120).nullable(), is_me: z.boolean() }).strict(),
    /** The plan, item or step it was about, by the name it has now. */
    title: z.string().max(120).nullable(),
    /** The plan version (a save, an issue, an approval). */
    version: z.number().int().min(0).nullable(),
    /** The plan to open, when the line is about one. */
    plan_id: z.uuid().nullable(),
    /** The role a person joined with. */
    role: ProjectMemberRole.nullable(),
    /** A drawing issue's letter. */
    revision: z.string().max(3).nullable(),
    /** An approval row only. */
    approval: z
      .object({ subject_kind: ApprovalSubjectKind, decision: ApprovalDecision })
      .strict()
      .nullable(),
  })
  .strict();
export type HomeProjectActivityItem = z.infer<typeof HomeProjectActivityItem>;

export const HomeProjectActivityQuery = z
  .object({
    group: HomeProjectActivityGroup.optional(),
    kind: HomeProjectActivityKind.optional(),
    cursor: z.string().max(1000).optional(),
    limit: z.coerce.number().int().min(1).max(50).optional(),
  })
  .strict();
export type HomeProjectActivityQuery = z.infer<typeof HomeProjectActivityQuery>;

export const HomeProjectActivity = z
  .object({ data: z.array(HomeProjectActivityItem).max(50), next_cursor: z.string().nullable() })
  .strict();
export type HomeProjectActivity = z.infer<typeof HomeProjectActivity>;
