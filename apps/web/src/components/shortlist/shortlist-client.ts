import { ShortlistCompare, ShortlistList } from '@tatva/contracts';
import { memberFetch } from '@/lib/member-api';

const enc = encodeURIComponent;

/** HZ-08 on the web: the member API calls of a project's shortlist (404 while `mvx_shortlist` is off). */
export const shortlistApi = {
  list: (projectId: string) =>
    memberFetch(`/home-projects/${enc(projectId)}/shortlist`, ShortlistList),
  put: (projectId: string, professionalId: string, note: string | null) =>
    memberFetch(
      `/home-projects/${enc(projectId)}/shortlist/${enc(professionalId)}`,
      ShortlistList,
      {
        method: 'PUT',
        body: { note },
      },
    ),
  remove: (projectId: string, professionalId: string) =>
    memberFetch(`/home-projects/${enc(projectId)}/shortlist/${enc(professionalId)}`, null, {
      method: 'DELETE',
    }),
  compare: (projectId: string, ids: string[]) =>
    memberFetch(
      `/home-projects/${enc(projectId)}/shortlist/compare?ids=${ids.map(enc).join(',')}`,
      ShortlistCompare,
    ),
};
