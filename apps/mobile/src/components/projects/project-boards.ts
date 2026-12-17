import { useLoad } from '@/lib/design';
import { spineApi } from '@/lib/project-spine';
import type { ProjectBoard } from './BriefTabs';

/**
 * The boards saved to a home project. Without the project spine a board is not tied to one, so the
 * answer is null and no mode bar offers Board (the same when the read fails).
 */
export function useProjectBoards(projectId: string | null, spine: boolean) {
  const boards = useLoad<ProjectBoard[] | null>(
    () =>
      spine && projectId
        ? spineApi
            .assets(projectId, 'kind=board&limit=24')
            .then((r) =>
              r.data
                .filter((a) => a.kind === 'board' && a.available && a.ref_id)
                .map((a) => ({ id: a.ref_id!, title: a.title })),
            )
        : Promise.resolve(null),
    `hp-boards:${projectId ?? 'none'}:${spine ? 1 : 0}`,
  );
  return { saved: spine && !boards.error ? boards.data : null, reload: boards.reload };
}
