import { HomeProjectActivity, type HomeProjectActivityGroup } from '@tatva/contracts';
import { api } from '@/lib/api';

export const HOME_ACTIVITY_PAGE = 20;

/** 023, 026: what happened on a home project (`GET /home-projects/:id/activity`), newest first. */
export const homeActivityApi = {
  read: (
    id: string,
    q: {
      group?: HomeProjectActivityGroup;
      kind?: 'drawing_issued';
      cursor?: string;
      limit?: number;
    } = {},
  ) => {
    const query = new URLSearchParams({ limit: String(q.limit ?? HOME_ACTIVITY_PAGE) });
    if (q.group) query.set('group', q.group);
    if (q.kind) query.set('kind', q.kind);
    if (q.cursor) query.set('cursor', q.cursor);
    return api.request(`/home-projects/${encodeURIComponent(id)}/activity?${query.toString()}`, {
      schema: HomeProjectActivity,
      screenId: 'EC-J-06',
    });
  },
};
