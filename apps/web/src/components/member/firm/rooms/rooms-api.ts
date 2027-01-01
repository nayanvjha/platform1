import {
  IntelligenceProjectList,
  IntelligenceProjectRead,
  IntelligenceProjectSaved,
  IntelligenceRates,
} from '@tatva/contracts';
import type { FirmRates, Project } from '../../../room-view/types';
import { memberFetch } from '@/lib/member-api';

const enc = encodeURIComponent;

/** The rooms of a firm's job. The server prices every new version again before it keeps it. */
export const roomsApi = (firmId: string, jobId: string) => {
  const at = `/firms/${enc(firmId)}/intelligence`;
  return {
    list: () => memberFetch(`${at}/projects?job=${enc(jobId)}`, IntelligenceProjectList),
    open: (id: string) => memberFetch(`${at}/projects/${enc(id)}`, IntelligenceProjectRead),
    /** `revision` is the one last read or saved, or null for a room that is new. */
    save: (project: Project, revision: number | null) =>
      memberFetch(`${at}/projects/${enc(project.id)}`, IntelligenceProjectSaved, {
        method: 'PUT',
        body: { project, revision, job_id: jobId },
      }),
    /** The firm's own rates, or null while it has none and example rates are used. */
    rates: async (): Promise<FirmRates | null> => {
      const r = await memberFetch(`${at}/rates`, IntelligenceRates);
      if (!r.ok) throw new Error('The rates could not be read');
      return r.data.book;
    },
  };
};
export type RoomsApi = ReturnType<typeof roomsApi>;
