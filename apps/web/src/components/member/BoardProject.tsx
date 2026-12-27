'use client';

import { uuidV4 } from '@tatva/core';
import { useEffect, useRef, useState } from 'react';
import { loadSavedLinks, makeProjectFromBoards } from '@/lib/from-boards';
import { ChooseProject, ProjectContextChip } from './ProjectContextChip';
import styles from './project-context-chip.module.css';
import { SAVED_COPY as C } from './SavedToProject';

/** A board in many projects names the first few; the rest are on the Boards page. */
const SHOWN = 3;

/**
 * INT-01 FR-5 on a board: the projects it is in, each a way back, or for its owner "Choose a
 * project", which links the board there and leaves the member on it. Draws nothing until the links
 * are read, and nothing when they cannot be: a missing chip is better than a wrong one. Mounted only
 * while `mvx_project_context` and the project record are on.
 */
export function BoardProject({
  boardId,
  owner,
  onSaid,
}: {
  boardId: string;
  owner: boolean;
  onSaid: (text: string) => void;
}) {
  const [projects, setProjects] = useState<readonly string[] | null>(null);
  const [busy, setBusy] = useState(false);
  // One key for this board and project, so a press after a lost answer never adds it twice.
  const attempt = useRef({ project: '', key: '' });

  useEffect(() => {
    let live = true;
    void loadSavedLinks().then((l) => {
      if (live && l) setProjects((l.byBoard.get(boardId) ?? []).map((x) => x.projectId));
    });
    return () => {
      live = false;
    };
  }, [boardId]);

  const add = async (p: { id: string; name: string }) => {
    if (busy) return;
    if (attempt.current.project !== p.id) attempt.current = { project: p.id, key: uuidV4() };
    setBusy(true);
    const r = await makeProjectFromBoards(
      { board_ids: [boardId], project_id: p.id },
      attempt.current.key,
    );
    setBusy(false);
    if (!r.ok) return onSaid(r.status === 0 ? C.offline : C.failed);
    setProjects([p.id]);
    onSaid(r.data.linked === 0 ? C.already : C.added(r.data.linked, p.name));
  };

  if (projects === null) return null;
  if (projects.length === 0)
    return owner ? <ChooseProject disabled={busy} onPick={(p) => void add(p)} /> : null;
  return (
    <div className={styles.line}>
      {projects.slice(0, SHOWN).map((id) => (
        <ProjectContextChip key={id} projectId={id} />
      ))}
    </div>
  );
}
