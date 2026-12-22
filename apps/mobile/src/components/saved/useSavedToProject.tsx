import type { BoardCard } from '@tatva/contracts';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { featureOn, useFeatures } from '@/lib/features';
import { loadSavedLinks, type SavedLinks } from '@/lib/from-boards';
import { SPINE_COPY, spineApi, spineOn } from '@/lib/project-spine';
import { ListRow } from '../Display';
import { useToast } from '../Overlays';
import type { MenuItem } from '../safety/OverflowMenu';
import { useOffline } from '../States';
import { ConvertSheet } from './ConvertSheet';
import { SAVED } from './copy';

/** FR-3: the step to a project is offered once this many things are saved. */
export const CONVERT_AT = 5;

/**
 * UX-06: what the member's boards list adds while `smc_journey` and the project record are on: the
 * header card, the chip on each board, the rows of a board's menu, and the sheet. With either off,
 * or for an account that may only read, it reads nothing and draws nothing. When the links cannot
 * be read it also draws nothing: a missing chip is better than a wrong one.
 */
export function useSavedToProject(
  boards: readonly BoardCard[],
  allowed: boolean,
): {
  reload: () => void;
  card: ReactNode;
  chip: (boardId: string) => string | undefined;
  menu: (board: BoardCard, close: () => void) => MenuItem[];
  sheet: ReactNode;
} {
  const features = useFeatures();
  const on = allowed && featureOn(features, 'smc_journey') && spineOn(features);
  const toast = useToast();
  const offline = useOffline();
  const [read, setRead] = useState<SavedLinks | null>(null);
  const [sheet, setSheet] = useState<{ ids: string[]; startIn: 'new' | 'existing' } | null>(null);
  const seq = useRef(0);
  const unlinking = useRef(false);
  const links = on ? read : null;

  const reload = useCallback(() => {
    if (!on) return;
    const mine = ++seq.current;
    loadSavedLinks().then(
      (l) => mine === seq.current && setRead(l),
      () => undefined,
    );
  }, [on]);

  const startIn = links && links.editable.length > 0 ? 'existing' : 'new';
  const loose = links ? boards.filter((b) => !links.byBoard.has(b.id)) : [];
  const saves = boards.reduce((n, b) => n + b.item_count, 0);
  const show = links !== null && saves >= CONVERT_AT && loose.length > 0;

  const unlink = async (projectId: string, projectName: string, assetId: string) => {
    if (unlinking.current) return;
    unlinking.current = true;
    try {
      await spineApi.removeAsset(projectId, assetId);
      toast(SPINE_COPY.boardRemoved(projectName));
      reload();
    } catch {
      toast(SAVED.unlinkFailed);
    } finally {
      unlinking.current = false;
    }
  };

  return {
    reload,
    card: show ? (
      <ListRow
        testID="saved-convert"
        icon="project"
        title={startIn === 'new' ? SAVED.turnInto : SAVED.addTo}
        supporting={startIn === 'new' ? SAVED.turnIntoLine : SAVED.addToLine(loose.length)}
        disabled={offline}
        disabledReason={SAVED.offline}
        onPress={() => setSheet({ ids: loose.map((b) => b.id), startIn })}
      />
    ) : null,
    chip: (id) => {
      const mine = links?.byBoard.get(id);
      return mine ? SAVED.inProject(mine) : undefined;
    },
    menu: (board, close) =>
      links
        ? [
            {
              label: SAVED.addTo,
              icon: 'project',
              disabled: offline,
              disabledReason: SAVED.offline,
              onPress: () => {
                close();
                setSheet({ ids: [board.id], startIn });
              },
            },
            ...(links.byBoard.get(board.id) ?? [])
              .filter((l) => l.canUnlink)
              .map((l): MenuItem => ({
                label: SAVED.unlink(l.projectName),
                icon: 'close',
                disabled: offline,
                disabledReason: SAVED.offline,
                onPress: () => {
                  close();
                  void unlink(l.projectId, l.projectName, l.assetId);
                },
              })),
          ]
        : [],
    sheet:
      sheet && links ? (
        <ConvertSheet
          boards={boards}
          links={links}
          preselected={sheet.ids}
          startIn={sheet.startIn}
          onClose={() => setSheet(null)}
          onDone={reload}
        />
      ) : null,
  };
}
