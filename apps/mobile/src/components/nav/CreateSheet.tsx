import type { UserRole } from '@tatva/contracts';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { CreateTile } from '@/components/smc/SmcParts';
import { BottomSheet } from '@/components/Overlays';
import type { Features } from '@/lib/features';
import { useLatestProject } from '@/lib/latest-project';
import { createChoices } from '@/lib/nav-v3';
import { spineOn } from '@/lib/project-spine';
import { space } from '@/theme';
import { SHELL } from './shell-copy';

/**
 * SMC-16 (3a.5) and UX-02: the Create sheet, opened by the centre tab. It closes before a choice
 * opens, so Back returns to the screen the member was on.
 */
export function CreateSheet({
  visible,
  onClose,
  features,
  boards,
  role,
}: {
  visible: boolean;
  onClose: () => void;
  features: Features;
  boards: boolean;
  role: UserRole;
}) {
  const projectsOn = spineOn(features);
  const latestProject = useLatestProject(visible && role === 'homeowner' && projectsOn);
  return (
    <BottomSheet visible={visible} onClose={onClose} title={SHELL.create} tabletPanel>
      <View style={styles.list} testID="create-sheet">
        {createChoices(features, boards, role, { latestProject, projectsOn }).map((c) => (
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
        ))}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({ list: { gap: space[12] } });
