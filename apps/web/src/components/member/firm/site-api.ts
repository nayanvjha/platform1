import {
  FirmSite,
  type SitePhotoCreate,
  type SiteStage,
  type SiteStagePut,
} from '@tatva/contracts';
import { memberFetch, type MemberResult } from '@/lib/member-api';
import { uploadRoomPhoto } from '../../ai-helpers/ai-client';
import { firmProblem } from './firm-client';

const enc = encodeURIComponent;

/** The site work of a job, or of one room of it. Every write answers with the whole of it. */
export const siteApi = (firmId: string, jobId: string, room?: string) => {
  const at = `/firms/${enc(firmId)}/jobs/${enc(jobId)}/site`;
  const of = room ? `?room=${enc(room)}` : '';
  const send = (path: string, method: 'PUT' | 'POST', body: object) =>
    memberFetch(`${at}${path}${of}`, FirmSite, { method, body });
  return {
    read: () => memberFetch(`${at}${of}`, FirmSite),
    stage: (stage: SiteStage, body: SiteStagePut) => send(`/stages/${stage}`, 'PUT', body),
    ask: (question: string, due: string | null) => send('/questions', 'POST', { question, due }),
    answer: (id: string, answer: string) => send(`/questions/${enc(id)}`, 'PUT', { answer }),
    /** Uploads the picture, then puts it where it belongs. */
    photo: async (
      file: File,
      on: { stage: SiteStage } | { question_id: string },
    ): Promise<MemberResult<FirmSite>> => {
      const up = await uploadRoomPhoto(file, undefined, { purpose: 'project_evidence' });
      if (!up.ok) return { ok: false, status: 0, code: up.code, details: up.details };
      return send('/photos', 'POST', { file_id: up.fileId, ...on } satisfies SitePhotoCreate);
    },
  };
};
export type SiteApi = ReturnType<typeof siteApi>;

export function siteProblem(r: Extract<MemberResult<unknown>, { ok: false }>): string {
  switch (r.details.reason) {
    case 'stage_before':
      return 'An earlier step is not done yet. Open this page again to see where the work stands.';
    case 'stage_after':
    case 'stage_done':
      return 'This step was changed in the meantime. Open this page again to see where the work stands.';
    case 'answered':
      return 'A colleague answered this first. Open this page again to read it.';
    case 'too_many_questions':
      return 'This job holds as many questions as it can.';
    case 'too_many_photos':
      return 'There are 20 photos here, which is as many as fit.';
    case 'closed':
    case 'cancelled':
      return 'This job was closed, so that was not saved.';
    default:
      return firmProblem(r);
  }
}
