import type {
  CanvasStartBrief,
  MoodboardBoardStub,
  MoodboardFromBoardResult,
} from '@tatva/contracts';
import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { canvasDocsApi } from '@/lib/canvas/api';
import { useLoad } from '@/lib/design';
import { featureOn, useFeatures } from '@/lib/features';
import { messageFor } from '@/lib/errors';
import { moodboardsApi } from '@/lib/moodboards';
import { spineApi } from '@/lib/project-spine';
import { space } from '@/theme';
import { Button } from '../Button';
import { Radio } from '../Choice';
import { BottomSheet } from '../Overlays';
import { CreateTile } from '../smc/SmcParts';
import { Banner, Skeleton } from '../States';
import { Text } from '../Text';
import { BriefSteps } from './BriefSteps';
import { FirstHome, KindsHelp, LeftBehind } from './StartParts';
import { MOODBOARD, MOODBOARD_BRIEF } from './copy';

type Step = 'start' | 'project' | 'board' | 'brief' | 'template';

/**
 * MB-01 SCR-20, "New moodboard": where it will be saved (one of the member's projects they may edit,
 * W0.03: every moodboard belongs to a home project), then Blank or From a board. "From a template"
 * (MB-02) and "With Tatva AI" (MB-08) are here while their own switches are on; otherwise they are
 * absent, never greyed. Offline, nothing can be started.
 */
export function MoodboardStartSheet({
  visible,
  armed = false,
  onClose,
  projectId,
  boards,
  offline,
}: {
  visible: boolean;
  /** Get the window ready, showing nothing, while the finger is still on the button. */
  armed?: boolean;
  onClose: () => void;
  /** The project the sheet was opened from; else the member's first project they may edit. */
  projectId: string | null;
  /** The member's boards that are not moodboards yet (from the list). */
  boards: readonly MoodboardBoardStub[];
  offline: boolean;
}) {
  const projects = useLoad(() => spineApi.projects(), 'moodboard-projects');
  const features = useFeatures();
  // MB-02: the brief before a blank page, and the template gallery, each behind its own switch.
  const briefOn = featureOn(features, 'mvx_moodboard_brief');
  const templatesOn =
    featureOn(features, 'smc_templates') && featureOn(features, 'smc_phone_boards');
  // MB-08: the suggestions are placed by the interior tools, so the row needs both, as the page does.
  const assistOn =
    featureOn(features, 'mvx_moodboard_assist') && featureOn(features, 'canvas_interior_tools');
  const mine = (projects.data?.data ?? []).filter(
    (p) => !p.invite_id && (p.role === 'owner' || p.role === 'editor'),
  );
  // A choice made in this sheet holds for the project the page is on: when that changes, it leads.
  const [choice, setChoice] = useState<{ on: string | null; id: string } | null>(null);
  const picked = choice?.on === projectId ? choice.id : projectId;
  const [step, setStep] = useState<Step>('start');
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<{
    id: string;
    items: MoodboardFromBoardResult['skipped'];
  } | null>(null);
  // A home named in this sheet, used at once while the list of projects is read again.
  const [made, setMade] = useState<{ id: string; name: string } | null>(null);
  // One key until a moodboard is made, so a second try after a lost answer never makes two.
  // One key per request body: a retry of the same start reuses it, a new project or brief does not.
  const key = useRef<{ body: string; value: string } | null>(null);

  // Closing forgets the step and any message, so the next open starts at the top.
  const close = () => {
    setStep('start');
    setProblem(null);
    setSkipped(null);
    onClose();
  };

  const project: { id: string; name: string } | null =
    mine.find((p) => p.id === picked) ?? made ?? mine[0] ?? null;
  const open = (id: string, first?: 'name' | 'assist') => {
    close();
    // A blank one opens on its name (MB-01 interaction 2), one with Tatva AI on its brief (MB-08).
    router.push({ pathname: '/canvases/[id]', params: { id, ...(first ? { [first]: '1' } : {}) } });
  };

  const blank = async (brief?: CanvasStartBrief, first: 'name' | 'assist' = 'name') => {
    if (!project || busy) return;
    setBusy(first === 'assist' ? 'assist' : 'blank');
    setProblem(null);
    try {
      const body = JSON.stringify([project.id, brief ?? null]);
      if (key.current?.body !== body) key.current = { body, value: Crypto.randomUUID() };
      const d = await canvasDocsApi.create(
        MOODBOARD.untitled,
        project.id,
        key.current.value,
        brief,
      );
      key.current = null;
      open(d.id, first);
    } catch (e) {
      setProblem(messageFor(e));
    } finally {
      setBusy(null);
    }
  };

  const templates = (brief?: CanvasStartBrief) => {
    if (!project) return;
    close();
    router.push({
      pathname: '/canvases/templates',
      params: {
        project: project.id,
        ...(brief?.room ? { room: brief.room } : {}),
        ...(brief?.style ? { style: brief.style } : {}),
        // The look's colours were turned down: a page made from here has none.
        ...(brief?.palette ? { colours: 'none' } : {}),
      },
    });
  };

  const fromBoard = async (boardId: string) => {
    if (busy) return;
    setBusy(boardId);
    setProblem(null);
    try {
      const r = await moodboardsApi.fromBoard(boardId);
      if (r.skipped.length) setSkipped({ id: r.document_id, items: r.skipped });
      else open(r.document_id);
    } catch (e) {
      setProblem(messageFor(e));
    } finally {
      setBusy(null);
    }
  };

  const loading = !projects.data && !projects.error;
  return (
    <BottomSheet
      visible={visible}
      armed={armed}
      onClose={close}
      title={step === 'board' ? MOODBOARD.chooseBoard : MOODBOARD.newTitle}
      tabletPanel
      quick
    >
      <View style={styles.body} testID="moodboard-start">
        {offline ? <Banner tone="neutral" title={MOODBOARD.offlineCreate} /> : null}
        {problem ? <Banner tone="danger" title={problem} /> : null}
        {skipped ? (
          <View style={styles.body}>
            <LeftBehind skipped={skipped.items} />
            <Button label={MOODBOARD.openIt} onPress={() => open(skipped.id)} />
          </View>
        ) : step === 'brief' ? (
          <BriefSteps busy={busy === 'blank'} onDone={(b) => void blank(b)} />
        ) : step === 'template' ? (
          <BriefSteps busy={false} forTemplate onDone={templates} />
        ) : step === 'board' ? (
          <View style={styles.body}>
            {boards.length === 0 ? (
              <Text variant="body" tone="secondary">
                {MOODBOARD.noBoards}
              </Text>
            ) : (
              boards.map((b) => (
                <CreateTile
                  key={b.board_id}
                  icon="dashboard"
                  label={busy === b.board_id ? MOODBOARD.preparing : b.title}
                  line={MOODBOARD.items(b.item_count)}
                  onPress={() => void fromBoard(b.board_id)}
                />
              ))
            )}
            <Button label={MOODBOARD.back} variant="secondary" onPress={() => setStep('start')} />
          </View>
        ) : step === 'project' ? (
          <View accessibilityRole="radiogroup" accessibilityLabel={MOODBOARD.chooseProject}>
            {mine.map((p) => (
              <Radio
                key={p.id}
                label={p.name}
                selected={p.id === project?.id}
                onSelect={() => {
                  setChoice({ on: projectId, id: p.id });
                  setStep('start');
                }}
              />
            ))}
          </View>
        ) : loading ? (
          <Skeleton preset="row" />
        ) : !project ? (
          <View style={styles.body}>
            {projects.error ? (
              <>
                <Banner tone="neutral" title={MOODBOARD.projectsFailed} />
                <Button label={MOODBOARD.tryAgain} variant="secondary" onPress={projects.reload} />
              </>
            ) : (
              <FirstHome
                offline={offline}
                onMade={(p) => {
                  setMade(p);
                  setChoice({ on: projectId, id: p.id });
                  projects.reload();
                }}
              />
            )}
            {/* A board's moodboard needs no project: it goes where its board is. */}
            <CreateTile
              icon="dashboard"
              label={MOODBOARD.fromBoard}
              line={MOODBOARD.fromBoardLine}
              onPress={() => setStep('board')}
            />
          </View>
        ) : (
          <>
            <View style={styles.saving}>
              <Text variant="small" tone="secondary" style={styles.flex} numberOfLines={2}>
                {MOODBOARD.savingTo(project.name)}
              </Text>
              {mine.length > 1 ? (
                <Button
                  label={MOODBOARD.change}
                  variant="tertiary"
                  onPress={() => setStep('project')}
                />
              ) : null}
            </View>
            <View
              style={offline ? styles.off : undefined}
              pointerEvents={offline ? 'none' : 'auto'}
            >
              <View style={styles.body}>
                {templatesOn ? (
                  <CreateTile
                    icon="view-grid"
                    label={MOODBOARD_BRIEF.fromTemplate}
                    line={MOODBOARD_BRIEF.fromTemplateLine}
                    onPress={() => (briefOn ? setStep('template') : templates())}
                  />
                ) : null}
                <CreateTile
                  icon="add"
                  label={busy === 'blank' ? MOODBOARD.making : MOODBOARD.blank}
                  line={MOODBOARD.blankLine}
                  onPress={() => (briefOn ? setStep('brief') : void blank())}
                />
                <CreateTile
                  icon="dashboard"
                  label={MOODBOARD.fromBoard}
                  line={MOODBOARD.fromBoardLine}
                  onPress={() => setStep('board')}
                />
                {assistOn ? (
                  <CreateTile
                    icon="ai"
                    label={busy === 'assist' ? MOODBOARD.making : MOODBOARD.withAi}
                    line={MOODBOARD.withAiLine}
                    onPress={() => void blank(undefined, 'assist')}
                  />
                ) : null}
              </View>
            </View>
            <Text variant="caption" tone="secondary">
              {MOODBOARD.helper}
            </Text>
            <KindsHelp />
          </>
        )}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[12] },
  saving: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
  flex: { flex: 1 },
  off: { opacity: 0.5 },
});
