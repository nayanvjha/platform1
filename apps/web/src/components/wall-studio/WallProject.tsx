'use client';

import { ProjectAsset } from '@tatva/contracts';
import { uuidV4 } from '@tatva/core';
import { useRef, useState } from 'react';
import type { AiContext } from '@/components/ai-helpers/AiFrame';
import { featureState } from '@/components/ai-helpers/ai-model';
import { ChooseProject } from '@/components/member/ProjectContextChip';
import { Button } from '@/components/ui/Button';
import { memberFetch } from '@/lib/member-api';
import { forgetProjectContext, useProjectContext } from '@/lib/project-context';
import { WALL_PROJECT as C } from './copy';
import styles from './wall.module.css';

/** The project chip and Save to project need the project record as well as their own switch. */
export const wallProjectsOn = (ctx: AiContext): boolean =>
  featureState(ctx.features, 'mvx_project_context') === 'on' &&
  featureState(ctx.features, 'project_spine') === 'on';

/** The page's project travels with the member from step to step, in the address. */
export function useWallHref(): (path: string) => string {
  const { projectId } = useProjectContext();
  return (path) => (projectId ? `${path}?project=${encodeURIComponent(projectId)}` : path);
}

type Saved = { file: string; project: string; name: string };

/**
 * INT-01 FR-6, AC-6: the design on show goes into the page's project in one press; with no project,
 * "Choose a project" (or a new one) takes it there. The server marks it as made with Tatva AI from
 * the file itself.
 */
export function SaveWallToProject({ fileId }: { fileId: string }) {
  const at = useProjectContext();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved[]>([]);
  // One key for this design and project, so a press after a lost answer never adds it twice.
  const attempt = useRef({ of: '', key: '' });

  async function save(project: { id: string; name: string }) {
    if (busy) return;
    const of = `${fileId} ${project.id}`;
    if (attempt.current.of !== of) attempt.current = { of, key: uuidV4() };
    setBusy(true);
    setFailed(null);
    const r = await memberFetch(
      `/home-projects/${encodeURIComponent(project.id)}/assets`,
      ProjectAsset,
      {
        method: 'POST',
        headers: { 'idempotency-key': attempt.current.key },
        body: { kind: 'file', file_id: fileId, title: C.assetTitle },
      },
    );
    setBusy(false);
    if (!r.ok) return setFailed(r.status === 0 ? C.offline : C.failed);
    forgetProjectContext(project.id);
    setSaved((was) => [...was, { file: fileId, project: project.id, name: project.name }]);
  }

  const named = at.status === 'ready' ? at.context.project : null;
  const here = named?.id && named.name ? { id: named.id, name: named.name } : null;
  const done = saved.find((s) => s.file === fileId && (!here || s.project === here.id));
  if (done)
    return (
      <p className={styles.kept} role="status">
        {C.saved(done.name)}
      </p>
    );
  return (
    <div className={styles.actions} data-testid="wall-save-project">
      {here ? (
        <Button
          full
          variant="secondary"
          loading={busy}
          loadingLabel={C.saving}
          onClick={() => void save(here)}
        >
          {C.save(here.name)}
        </Button>
      ) : at.status === 'loading' ? null : (
        <ChooseProject
          disabled={busy}
          onPick={(p) => {
            at.choose(p.id);
            void save(p);
          }}
        />
      )}
      {failed ? <p role="alert">{failed}</p> : null}
    </div>
  );
}
