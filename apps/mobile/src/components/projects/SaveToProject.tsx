import type { ProjectAssetCreate, SpineProject } from '@tatva/contracts';
import { uuidV4 } from '@tatva/core';
import { useRef, useState } from 'react';
import { SPINE_COPY, spineApi } from '@/lib/project-spine';
import { projectChoices } from '@/lib/project-choices';
import { JOURNEY_BOARD } from '../boards/journey-copy';
import { Button } from '../Button';
import { ListRow } from '../Display';
import { BottomSheet } from '../Overlays';
import { Text } from '../Text';
import { useNewProject } from './NewProjectSheet';

/**
 * G-10 task 10 on the phone: save a design into a project the member can edit (owner or editor).
 * One key per sheet opening, so a retry never saves twice; the same design saved again says it is
 * already there. Boards keep their own Save.
 */
export function useSaveToProject(itemId: string) {
  return useProjectPicker(async (p, key) =>
    (await spineApi.saveToProject(itemId, p.id, key)).already_present
      ? SPINE_COPY.alreadyIn(p.name)
      : SPINE_COPY.savedTo(p.name),
  );
}

/** 024: the same sheet for a picture the member made (a room design version, a Tatva AI picture). */
export function useAttachToProject() {
  const body = useRef<ProjectAssetCreate | null>(null);
  const pick = useProjectPicker(async (p, key) => {
    if (body.current) await spineApi.attach(p.id, body.current, key);
    return SPINE_COPY.savedTo(p.name);
  });
  return {
    ...pick,
    open: (what: ProjectAssetCreate) => {
      body.current = what;
      pick.open();
    },
  };
}

function useProjectPicker(
  saveInto: (p: { id: string; name: string }, key: string) => Promise<string>,
) {
  const [visible, setVisible] = useState(false);
  const [projects, setProjects] = useState<SpineProject[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [key, setKey] = useState(uuidV4());

  const open = () => {
    setKey(uuidV4());
    setNote(null);
    setVisible(true);
    setProjects(null);
    spineApi.projects().then(
      (r) =>
        setProjects(
          r.data.filter((p) => !p.invite_id && (p.role === 'owner' || p.role === 'editor')),
        ),
      () => setProjects([]),
    );
  };
  const save = (p: { id: string; name: string }) =>
    saveInto(p, key).then(
      (said) => {
        setVisible(false);
        setNote(said);
      },
      () => setNote('That did not work. Try again.'),
    );

  const sheet = (
    <BottomSheet visible={visible} onClose={() => setVisible(false)} title={SPINE_COPY.pickProject}>
      {projects === null ? <Text tone="secondary">Loading your projects</Text> : null}
      {projects?.length === 0 ? <Text tone="secondary">{SPINE_COPY.noProjectToSave}</Text> : null}
      {projectChoices(projects ?? []).map((p) => (
        <ListRow
          key={p.id}
          icon="project"
          title={p.label}
          onPress={() => void save(p)}
          testID={`pick-${p.id}`}
        />
      ))}
    </BottomSheet>
  );
  return { open, sheet, note };
}

/** One project the member can edit, and the board's asset in it when it is already there. */
export interface BoardProjectRow {
  project: SpineProject;
  assetId: string | null;
}

/** Finds the board's asset in each project (the same rows the project pages and the library read). */
export async function boardProjectRows(
  boardId: string,
  read: Pick<typeof spineApi, 'projects' | 'assets'> = spineApi,
): Promise<BoardProjectRow[]> {
  const r = await read.projects();
  const editable = r.data.filter(
    (p) => !p.invite_id && (p.role === 'owner' || p.role === 'editor'),
  );
  return Promise.all(
    editable.map(async (project) => {
      const list = await read.assets(project.id, 'kind=board&limit=60');
      const hit = list.data.find((a) => a.ref_id === boardId);
      return { project, assetId: hit?.id ?? null };
    }),
  );
}

/**
 * MVP-T15: a board in a home project, from the board's own screen. The sheet lists the projects
 * the member can edit, each saying whether the board is in it; a tap adds it (one key per tap, so
 * a retry never adds twice) or takes it out (the board itself is kept). The project pages on the
 * phone and the web, and the library, read the same project asset rows.
 */
export function useBoardToProject(boardId: string, canStart = false) {
  const [visible, setVisible] = useState(false);
  const [rows, setRows] = useState<BoardProjectRow[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const failed = 'That did not work. Try again.';
  const load = () =>
    boardProjectRows(boardId).then(setRows, () => {
      setRows([]);
      setNote(failed);
    });
  // SMC-26: with no project to choose, start one and put this board in it. If the board could not
  // be added, the new project is in the list to tap, so it is never made a second time.
  const start = useNewProject(
    async (project) => {
      try {
        await spineApi.attachBoard(project.id, boardId, uuidV4());
        return true;
      } catch {
        setVisible(true);
        setRows(null);
        setNote(JOURNEY_BOARD.boardNotAdded(project.name));
        await load();
        return false;
      }
    },
    { title: JOURNEY_BOARD.startProject },
  );

  const open = () => {
    setVisible(true);
    setRows(null);
    setNote(null);
    void load();
  };
  const toggle = async (row: BoardProjectRow) => {
    if (busy) return;
    setBusy(true);
    try {
      if (row.assetId) {
        await spineApi.removeAsset(row.project.id, row.assetId);
        setNote(SPINE_COPY.boardRemoved(row.project.name));
      } else {
        await spineApi.attachBoard(row.project.id, boardId, uuidV4());
        setNote(SPINE_COPY.boardAdded(row.project.name));
      }
      await load();
    } catch {
      setNote(failed);
    } finally {
      setBusy(false);
    }
  };

  const sheet = (
    <BottomSheet visible={visible} onClose={() => setVisible(false)} title={SPINE_COPY.boardPick}>
      {rows === null ? <Text tone="secondary">Loading your projects</Text> : null}
      {rows?.length === 0 && !note ? (
        canStart ? (
          <>
            <Text tone="secondary">{JOURNEY_BOARD.startProjectLine}</Text>
            <Button
              label={JOURNEY_BOARD.startProject}
              onPress={() => {
                setVisible(false);
                start.open();
              }}
              testID="board-start-project"
            />
          </>
        ) : (
          <Text tone="secondary">{SPINE_COPY.boardNoProject}</Text>
        )
      ) : null}
      {note ? (
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {note}
        </Text>
      ) : null}
      {(rows ?? []).map((r) => (
        <ListRow
          key={r.project.id}
          icon="project"
          title={r.project.name}
          supporting={r.assetId ? SPINE_COPY.boardIn : SPINE_COPY.boardAdd}
          onPress={() => void toggle(r)}
          testID={`board-project-${r.project.id}`}
        />
      ))}
    </BottomSheet>
  );
  return {
    open,
    sheet: (
      <>
        {sheet}
        {start.sheet}
      </>
    ),
    note,
  };
}
