import {
  AiSelectionList,
  AiSelectionTarget,
  AiSelectionWrite,
  type AiSelectionCreateInput,
  type AiSelectionPatchInput,
} from '@tatva/contracts';
import { api } from './api';
import { NoContent } from './auth';
import { featureState, type Features } from './features';
import { forgetProjectContext } from './project-context';

/** INT-02 on the phone: Tatva AI pictures chosen for a home project (`mvx_ai_project_records`). */
export const aiRecordsOn = (f: Features): boolean =>
  featureState(f, 'mvx_ai_project_records') === 'on';

const enc = encodeURIComponent;
const base = (projectId: string) => `/home-projects/${enc(projectId)}/ai-selections`;
/** The next tool opened for the project reads it again: a choice changed what it knows. */
const changed =
  (projectId: string) =>
  <T>(r: T): T => {
    forgetProjectContext(projectId);
    return r;
  };

export const aiSelectionsApi = {
  target: (versionId: string) =>
    api.request(`/me/ai-selections/target?redesign_version_id=${enc(versionId)}`, {
      schema: AiSelectionTarget,
    }),
  list: (projectId: string) => api.request(base(projectId), { schema: AiSelectionList }),
  choose: (projectId: string, body: AiSelectionCreateInput) =>
    api
      .request(base(projectId), { method: 'POST', body, schema: AiSelectionWrite })
      .then(changed(projectId)),
  change: (projectId: string, id: string, body: AiSelectionPatchInput) =>
    api
      .request(`${base(projectId)}/${enc(id)}`, { method: 'PATCH', body, schema: AiSelectionWrite })
      .then(changed(projectId)),
  remove: (projectId: string, id: string) =>
    api
      .request(`${base(projectId)}/${enc(id)}`, { method: 'DELETE', schema: NoContent })
      .then(changed(projectId)),
  undo: (projectId: string, id: string) =>
    api
      .request(`${base(projectId)}/${enc(id)}/undo`, {
        method: 'POST',
        body: {},
        schema: AiSelectionWrite,
      })
      .then(changed(projectId)),
};
