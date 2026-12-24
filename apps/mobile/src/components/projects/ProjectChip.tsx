import type { SpineProject } from '@tatva/contracts';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { formatTime } from '@/lib/dates';
import { useFeatures } from '@/lib/features';
import { projectContextOn, useProjectContext } from '@/lib/project-context';
import { projectHref } from '@/lib/project-routes';
import { SPINE_COPY, spineApi } from '@/lib/project-spine';
import { color, radius, size, space } from '@/theme';
import { ListRow } from '../Display';
import { BottomSheet } from '../Overlays';
import { Skeleton } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { useNewProject } from './NewProjectSheet';
import { SHEET_CLOSE_MS } from './ProjectModeBar';

/**
 * INT-01 FR-5: the project a tool is working for, one line under the header. Pressing it opens the
 * project. With no project it offers "Choose a project", which sets the screen's own `project`
 * parameter and leaves the member where they are. Used only on tools that really save into the
 * project named. Draws nothing while `mvx_project_context` is off.
 */
export const PROJECT_CHIP = {
  choose: 'Choose a project',
  newProject: 'New project',
  search: 'Find a project',
  noMatch: 'No project has that name.',
  unavailable: 'Project unavailable',
  failed: 'Your projects could not be loaded. Close this and try again.',
  savedAt: (time: string) => `Saved copy, ${time}`,
  open: (name: string) => `Project ${name}, open`,
} as const;
const NAME_MAX = 22;
const LIST_MAX = 20;
const SEARCH_FROM = 8;

/** At most 22 characters, the last one an ellipsis when the name is longer. */
export const chipName = (name: string): string => {
  const letters = Array.from(name);
  return letters.length > NAME_MAX
    ? `${letters
        .slice(0, NAME_MAX - 1)
        .join('')
        .trimEnd()}…`
    : name;
};

/** `param` is the route parameter the screen reads its project from. */
export function ProjectChip({
  projectId,
  param = 'project',
}: {
  projectId: string | null;
  param?: 'project' | 'home_project';
}) {
  // Off means nothing runs: the screens are exactly as they were.
  return projectContextOn(useFeatures()) ? (
    <ProjectChipOn projectId={projectId} param={param} />
  ) : null;
}

function ProjectChipOn({ projectId, param }: { projectId: string | null; param: string }) {
  const load = useProjectContext(projectId);
  const [picking, setPicking] = useState(false);
  const pick = (id: string) => router.setParams({ [param]: id });
  const created = useNewProject((p) => {
    pick(p.id);
    // Stay on this tool; the sheet's own default would open the new project.
    return Promise.resolve(false);
  });

  if (load.status === 'loading')
    return (
      <View style={styles.target} testID="project-chip-loading">
        <Skeleton lines={1} />
      </View>
    );
  if (load.status === 'unavailable')
    return (
      <View style={styles.target} testID="project-chip-unavailable">
        <Text variant="small" tone="secondary">
          {PROJECT_CHIP.unavailable}
        </Text>
      </View>
    );
  if (load.status === 'ready') {
    const name = load.context.project.name ?? '';
    const city = load.context.place?.city;
    const saved = load.savedAt ? PROJECT_CHIP.savedAt(formatTime(load.savedAt)) : null;
    return (
      <Chip
        label={[chipName(name), city].filter(Boolean).join(', ')}
        spoken={[PROJECT_CHIP.open(name), saved].filter(Boolean).join('. ')}
        note={saved}
        onPress={() => router.push(projectHref(projectId!))}
        testID="project-chip"
      />
    );
  }
  return (
    <>
      <Chip
        label={PROJECT_CHIP.choose}
        spoken={PROJECT_CHIP.choose}
        note={null}
        onPress={() => setPicking(true)}
        testID="project-chip-choose"
      />
      {picking ? (
        <ChooseSheet
          onClose={() => setPicking(false)}
          onPick={(p) => {
            setPicking(false);
            pick(p.id);
          }}
          onNew={() => {
            setPicking(false);
            // iOS shows no second sheet while the first is still sliding away.
            setTimeout(created.open, SHEET_CLOSE_MS);
          }}
        />
      ) : null}
      {created.sheet}
    </>
  );
}

function Chip({
  label,
  spoken,
  note,
  onPress,
  testID,
}: {
  label: string;
  spoken: string;
  note: string | null;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={spoken}
      // Drawn at 44, touched at 48.
      hitSlop={space[2]}
      style={styles.target}
      testID={testID}
    >
      {({ pressed }) => (
        <View style={[styles.chip, pressed && styles.pressed]}>
          <Text variant="small">{label}</Text>
          {note ? (
            <Text variant="small" tone="secondary">
              {note}
            </Text>
          ) : null}
        </View>
      )}
    </Pressable>
  );
}

/** Mounted only while open, so each opening reads the list again. */
function ChooseSheet({
  onClose,
  onPick,
  onNew,
}: {
  onClose: () => void;
  onPick: (p: SpineProject) => void;
  onNew: () => void;
}) {
  const [projects, setProjects] = useState<SpineProject[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [find, setFind] = useState('');
  useEffect(() => {
    let live = true;
    spineApi.projects().then(
      (r) => {
        if (live)
          setProjects(
            r.data.filter((p) => !p.invite_id && (p.role === 'owner' || p.role === 'editor')),
          );
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, []);
  const wanted = find.trim().toLocaleLowerCase();
  const shown = (projects ?? [])
    .filter((p) => !wanted || p.name.toLocaleLowerCase().includes(wanted))
    .slice(0, LIST_MAX);
  return (
    <BottomSheet visible onClose={onClose} title={SPINE_COPY.pickProject}>
      {failed ? <Text tone="secondary">{PROJECT_CHIP.failed}</Text> : null}
      {!failed && projects === null ? <Skeleton lines={3} /> : null}
      {projects && projects.length >= SEARCH_FROM ? (
        <TextField label={PROJECT_CHIP.search} value={find} onChangeText={setFind} />
      ) : null}
      {wanted && shown.length === 0 ? <Text tone="secondary">{PROJECT_CHIP.noMatch}</Text> : null}
      {shown.map((p) => (
        <ListRow
          key={p.id}
          icon="project"
          title={p.name}
          onPress={() => onPick(p)}
          testID={`choose-${p.id}`}
        />
      ))}
      <ListRow icon="add" title={PROJECT_CHIP.newProject} onPress={onNew} testID="choose-new" />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  target: { minHeight: size.target, justifyContent: 'center', alignSelf: 'flex-start' },
  chip: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: space[12],
    paddingVertical: space[4],
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    borderRadius: radius.ctl,
    backgroundColor: color.surfaceCard,
  },
  pressed: { backgroundColor: color.bgSubtle },
});
