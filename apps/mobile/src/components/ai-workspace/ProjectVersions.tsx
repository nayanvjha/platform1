import type { WorkspaceRun } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { RedesignVersions } from '@/components/ai/RedesignVersions';
import { featureOn, useFeatures } from '@/lib/features';
import { workspaceApi } from '@/lib/workspace';
import { t } from './workspace-copy';
import { reviewOf, versionKept } from './workspace-model';

/**
 * The version history with what the project's concepts add: "Kept" or "Not kept" (ARD 06), and why a
 * picture our safety check held is not shown (D-ARD-20). One project read; neither when it fails.
 */
export function ProjectVersions({
  projectId,
  onDuplicated,
}: {
  projectId: string;
  onDuplicated?: (projectId: string) => void;
}) {
  const on = featureOn(useFeatures(), 'ai_workspace');
  const [runs, setRuns] = useState<WorkspaceRun[]>([]);
  useEffect(() => {
    if (!on) return;
    const ctl = new AbortController();
    void workspaceApi.get(projectId, { signal: ctl.signal }).then((r) => {
      if (r.ok) setRuns(r.data.runs);
    });
    return () => ctl.abort();
  }, [projectId, on]);
  return (
    <RedesignVersions
      projectId={projectId}
      onDuplicated={onDuplicated}
      keptWord={(v) => {
        const kept = versionKept(v, runs);
        return kept === null ? null : kept ? t('ws.canvas.kept') : t('ws.canvas.not_kept');
      }}
      heldText={(v) =>
        reviewOf({ runs }, { versionId: v.id }) === 'held' ? t('ws.review.held') : null
      }
    />
  );
}
