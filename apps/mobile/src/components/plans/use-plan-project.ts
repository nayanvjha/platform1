import { useLoad } from '@/lib/design';
import { featureOn, useFeatures } from '@/lib/features';
import { usePhonePlanEdit } from '@/lib/plans';
import { spineOn } from '@/lib/project-spine';
import { useReloadOnReturn } from '@/lib/reload-on-return';
import { useProjectBoards } from '../projects/project-boards';
import type { ProjectModeContext } from '../projects/project-modes';
import { homeProjectApi } from './HomeProjectScreen';

/**
 * 006: the home project a plan belongs to, so the plan can carry the project's mode bar and name.
 * Null while it loads, for a plan in no project, and for someone the plan alone was shared with:
 * the plan then stands by itself and says nothing about a project it cannot name.
 */
export function usePlanProject(
  projectId: string | null,
): { name: string; modes: ProjectModeContext } | null {
  const features = useFeatures();
  const spine = spineOn(features);
  const drawings = usePhonePlanEdit();
  const key = projectId ?? 'none';
  const detail = useLoad(
    () => (projectId ? homeProjectApi.detail(projectId) : Promise.resolve(null)),
    `plan-project:${key}`,
  );
  const jobs = useLoad(
    () => (projectId ? homeProjectApi.jobs(projectId) : Promise.resolve(null)),
    `plan-project-jobs:${key}`,
  );
  const boards = useProjectBoards(projectId, spine);
  useReloadOnReturn(() => {
    detail.reload();
    jobs.reload();
    boards.reload();
  });
  if (!projectId || !detail.data) return null;
  return {
    name: detail.data.name,
    modes: {
      projectId,
      planIds: detail.data.plans.map((p) => p.id),
      jobs: jobs.data?.data ?? null,
      boardIds: boards.saved?.map((b) => b.id) ?? null,
      spine,
      canvas: featureOn(features, 'canvas_phone'),
      drawings,
    },
  };
}
