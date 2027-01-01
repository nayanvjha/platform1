import { ProjectRole } from './project-spine';
import { SharedRedesign } from './sharing';
import { z } from './zod';

/**
 * AI-12 FR-5 (migration 0412): the owner of a Tatva AI picture sends one version to someone on the
 * home project the design belongs to: family or a professional. The picture stays the owner's. The
 * person gets a notice and reads that one version with its label, its "before" photo and the note;
 * never the settings, the references or the other versions. It stops when the owner stops it, or when
 * the person leaves the project. New routes only, so no installed app reads any of this.
 */

const isoInstant = z.iso.datetime({ offset: false });
const id = z.uuid();

/** The longest note that goes with a send. */
export const REDESIGN_PERSON_NOTE_MAX = 300;

/** `GET /rooms/versions/{versionId}/people`: who the caller can send this version to. */
export const RedesignPeople = z
  .object({
    /** The home project the design belongs to; null when it is on none, and then nobody is listed. */
    project: z
      .object({ id, name: z.string().max(200) })
      .strict()
      .nullable(),
    data: z
      .array(
        z
          .object({
            user_id: id,
            /** Null for a member who has not given a name. */
            first_name: z.string().max(120).nullable(),
            role: ProjectRole,
            /** The live send of this version to them, or null. */
            share: z.object({ id, sent_at: isoInstant }).strict().nullable(),
          })
          .strict(),
      )
      .max(100),
  })
  .strict();
export type RedesignPeople = z.infer<typeof RedesignPeople>;

/** `POST /rooms/versions/{versionId}/people`: send it to one of them. */
export const SendRedesignToPerson = z
  .object({
    user_id: id,
    note: z
      .string()
      .trim()
      .min(1)
      .max(REDESIGN_PERSON_NOTE_MAX)
      .refine((s) => !/[<>]/.test(s), { message: 'no_markup' })
      .optional(),
  })
  .strict();
export type SendRedesignToPerson = z.infer<typeof SendRedesignToPerson>;

/** `GET /rooms/sent-to-me/{shareId}`: the one version, for the person it was sent to. */
export const RedesignFromPerson = SharedRedesign.extend({
  from_first_name: z.string().max(120).nullable(),
  note: z.string().max(REDESIGN_PERSON_NOTE_MAX).nullable(),
  sent_at: isoInstant,
}).strict();
export type RedesignFromPerson = z.infer<typeof RedesignFromPerson>;

/** The page that opens it, the same path on the phone and the web. */
export const redesignFromPersonPath = (shareId: string) => `/rooms/sent-to-me/${shareId}`;

/** The words of the send to the project's people, one place for phone and web. */
export const SEND_TO_PEOPLE_COPY = {
  heading: 'Send to people on this project',
  help: (project: string) =>
    `Family and professionals on ${project}. They see this version only, and they get a notice.`,
  noProject:
    'This design is not in a home project yet. Save it to one to send it to the people on it.',
  nobody: 'Nobody else is on this project yet.',
  person: (name: string, role: string) => `${name}, ${role}`,
  someone: 'Tatva member',
  role: {
    owner: 'owner',
    editor: 'can edit',
    commenter: 'can comment',
    viewer: 'can view',
    professional: 'professional',
  },
  note: 'A note for them (optional)',
  send: 'Send',
  sending: 'Sending',
  sent: (name: string) => `Sent to ${name}.`,
  sentTo: (name: string) => `Sent to ${name}`,
  loading: 'Loading the people on this project',
  loadFailed: 'The people on this project could not be loaded.',
  retry: 'Try again',
  blocked: 'Remove phone numbers and links from the note.',
  notOn: 'They are no longer on this project.',
  noteFrom: (name: string) => `Note from ${name}`,
} as const;
