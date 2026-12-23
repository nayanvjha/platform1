import { designerOn } from '@/components/ai-workspace/designer-model';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { ListRow } from '@/components/Display';
import { Text } from '@/components/Text';
import { workspaceHref } from '@/components/ai-workspace/WorkspaceScreens';
import { useContinue } from '@/lib/ai-home';
import { featureOn, useFeatures } from '@/lib/features';
import { whenText } from '@/lib/part-proposals';
import { useWorkspaceProjects } from '@/lib/workspace';
import { space } from '@/theme';
import { HOME } from './copy';

/**
 * AHS-P08.4 (section 15.3, wireframe tatva-ai-home-390): the Tatva AI home's "Continue" and
 * "Start" groups under "Waiting for you". Continue: the newest plan (in 3D where the phone's 3D
 * switch is on, with "Out of date, from vN" when its newest picture is stale) and the latest
 * picture projects, each opening the screen that already exists. Start: three plain actions. The
 * same switches as the screens they open; offline, cached rows say "Saved on this phone".
 * Plan screens keep the default theme, picture screens their own workspace theme.
 */
export function ContinueStart() {
  const features = useFeatures();
  const cont = useContinue();
  const wsOn = featureOn(features, 'ai_workspace');
  const projects = useWorkspaceProjects();
  const pics = wsOn && projects.status === 'ready' ? projects.items.slice(0, 2) : [];
  const saved = cont.savedAt ?? (wsOn ? projects.cachedAt : null);
  const phone3d = featureOn(features, 'phone_3d');
  const plan = cont.plan;
  const hasContinue = plan !== null || pics.length > 0;

  return (
    <View style={styles.wrap} testID="ai-home-groups">
      {hasContinue ? (
        <View style={styles.group} testID="ai-home-continue">
          <Text variant="eyebrow" tone="tertiary" accessibilityRole="header">
            {HOME.continue}
          </Text>
          {saved ? (
            <Text variant="caption" tone="secondary" testID="continue-saved">
              {HOME.savedOnPhone(whenText(saved))}
            </Text>
          ) : null}
          {plan ? (
            <ListRow
              title={HOME.plan(plan.current_version, phone3d)}
              supporting={cont.stale ? HOME.stale(cont.stale.version) : plan.title}
              icon="home"
              onPress={() => router.push(`/plans/${plan.id}`)}
              testID="continue-plan"
            />
          ) : null}
          {pics.map((p) => (
            <ListRow
              key={p.id}
              title={p.title}
              supporting={p.active_run ? HOME.making : HOME.picture}
              icon="ai"
              onPress={() => router.push(workspaceHref(p.id))}
              testID={`continue-picture-${p.id}`}
            />
          ))}
        </View>
      ) : null}
      <View style={styles.group} testID="ai-home-start">
        <Text variant="eyebrow" tone="tertiary" accessibilityRole="header">
          {HOME.start}
        </Text>
        <ListRow
          title={HOME.redesign}
          icon="ai"
          onPress={() =>
            router.push(
              designerOn(features) ? '/ai/designer' : wsOn ? '/ai/workspace' : '/ai/room-photo',
            )
          }
          testID="start-redesign"
        />
        <ListRow
          title={HOME.see3d}
          icon="home"
          onPress={() => router.push(plan ? `/plans/${plan.id}` : '/plans')}
          testID="start-3d"
        />
        <ListRow
          title={HOME.ask}
          icon="ai"
          onPress={() => router.push(plan ? `/plans/${plan.id}?ask=1` : '/plans')}
          testID="start-ask"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { gap: space[16] }, group: { gap: space[4] } });
