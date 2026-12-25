import type { UserRole } from '@tatva/contracts';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';
import { CreateTile } from '@/components/smc/SmcParts';
import { BottomSheet } from '@/components/Overlays';
import type { Features } from '@/lib/features';
import { useLatestProject } from '@/lib/latest-project';
import { useMeHome } from '@/lib/me-home';
import { createChoices, latestJobFrom } from '@/lib/nav-v3';
import { spineOn } from '@/lib/project-spine';
import { SHELL } from './shell-copy';

/**
 * SMC-16 (3a.5) and UX-02: the Create sheet, opened by the centre tab. It closes before a choice
 * opens, so Back returns to the screen the member was on.
 */
export function CreateSheet({
  visible,
  armed = false,
  onClose,
  features,
  boards,
  role,
}: {
  visible: boolean;
  /** The finger is on Create: get everything ready, show nothing yet. */
  armed?: boolean;
  onClose: () => void;
  features: Features;
  boards: boolean;
  role: UserRole;
}) {
  const projectsOn = spineOn(features);
  const wanted = visible || armed;
  const latestProject = useLatestProject(wanted && role === 'homeowner' && projectsOn);
  // UX-02 FR-3: a professional's "Continue a job" reads the same Home read as Jobs in progress.
  const home = useMeHome(wanted && role === 'professional').data;
  const latestJob = useMemo(() => latestJobFrom(home), [home]);
  // The rows are kept as they are when only `visible` changes, so the lift draws nothing again.
  const rows = useMemo(
    () =>
      createChoices(features, boards, role, { latestProject, projectsOn, latestJob }).map((c) => (
        <CreateTile
          key={c.id}
          icon={c.icon}
          label={c.title}
          line={c.body}
          onPress={() => {
            onClose();
            router.push(c.route);
          }}
        />
      )),
    [features, boards, role, latestProject, projectsOn, latestJob, onClose],
  );
  return (
    <BottomSheet
      visible={visible}
      armed={armed}
      onClose={onClose}
      title={SHELL.create}
      tabletPanel
      quick
    >
      <View testID="create-sheet">{rows}</View>
    </BottomSheet>
  );
}
