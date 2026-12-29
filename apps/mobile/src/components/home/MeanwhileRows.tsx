import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { featureOn, useFeatures } from '@/lib/features';
import { boardsHref } from '@/lib/nav-v3';
import { space } from '@/theme';
import { ListRow } from '../Display';
import { Text } from '../Text';

export const MEANWHILE = {
  title: 'You can already use',
  ideas: 'Ideas',
  ideasLine: 'Look at homes and save what you like.',
  boards: 'Moodboards',
  boardsLine: 'Put photos and colours together for a client.',
  plans: 'Home plans',
  plansLine: 'Draw a plan and see it in 3D.',
} as const;

/** A professional's Home before their profile is done: what works without it. */
export function MeanwhileRows() {
  const features = useFeatures();
  const ideas = featureOn(features, 'inspiration_feed');
  const boards = featureOn(features, 'collections');
  const plans = featureOn(features, 'plan_app_viewer');
  if (!ideas && !boards && !plans) return null;
  return (
    <View style={styles.block} testID="home-meanwhile">
      <Text variant="title3" accessibilityRole="header">
        {MEANWHILE.title}
      </Text>
      {ideas ? (
        <ListRow
          title={MEANWHILE.ideas}
          supporting={MEANWHILE.ideasLine}
          onPress={() => router.push('/canvas')}
        />
      ) : null}
      {boards ? (
        <ListRow
          title={MEANWHILE.boards}
          supporting={MEANWHILE.boardsLine}
          onPress={() => router.push(boardsHref('professional'))}
        />
      ) : null}
      {plans ? (
        <ListRow
          title={MEANWHILE.plans}
          supporting={MEANWHILE.plansLine}
          onPress={() => router.push('/plans')}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ block: { marginTop: space[32] } });
