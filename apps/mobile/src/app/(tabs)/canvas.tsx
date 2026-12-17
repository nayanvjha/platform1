import { Redirect } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AiCanvasHero } from '@/components/ai/AiCanvasHero';
import {
  CanvasSegments,
  takeCanvasSegment,
  type CanvasSegment,
} from '@/components/boards/CanvasSegments';
import { BOARDS } from '@/components/boards/copy';
import { MyBoards } from '@/components/boards/MyBoards';
import { useRootBar } from '@/components/AccountAvatar';
import { AppBar } from '@/components/AppBar';
import { IdeasFeed } from '@/components/ideas/IdeasFeed';
import { InspirationRails } from '@/components/ideas/InspirationRails';
import { useOffline } from '@/components/States';
import { ProductsHome } from '@/components/products/ProductsHome';
import { CollectionsHomeView } from '@/components/collections/CollectionsHome';
import { collectionsAppOn } from '@/lib/collections';
import { Screen } from '@/components/Screen';
import { StudioEntry } from '@/components/studio/StudioEntry';
import { Text } from '@/components/Text';
import { useAuth } from '@/lib/auth';
import { useAppFlags } from '@/lib/boards';
import { featureOn, useFeatures } from '@/lib/features';
import { boardsHref, navV3On } from '@/lib/nav-v3';
import { color, size, space } from '@/theme';
import { SafeAreaView } from 'react-native-safe-area-context';

/**
 * The Ideas tab (MB-3, shared rule with MB-4; renamed from Canvas by EC-019, D-EC-11): shown while
 * `features.canvas`, `features.boards` or (EC-019, EC-S-07) `catalogue` is on, opening on Ideas.
 * The Ideas segment follows `features.canvas` (C-01, MB-4), Products follows `catalogue` (EC-P-01),
 * Boards follows `features.boards`. With only one of them on there is no segment control. Ideas is
 * a windowed feed, so it is the screen's one list (no outer ScrollView): the C-01 hero (with
 * "Design with Tatva AI" only while `features.ai` is on, MB-8) and the segments ride in its header, and
 * once the hero has scrolled away the AppBar gains its rule and the centred tab word.
 */
export default function CanvasTab() {
  const flags = useAppFlags();
  const features = useFeatures();
  const rootBar = useRootBar();
  const offline = useOffline();
  const { state } = useAuth();
  const v3 = navV3On(features);
  const products = featureOn(features, 'catalogue');
  // G-08: order Collections, Ideas, Products, Boards (no founder order recorded); guests see
  // Collections and Products too.
  const on: CanvasSegment[] = [
    ...(collectionsAppOn(features) ? (['collections'] as const) : []),
    ...(flags.canvas ? (['ideas'] as const) : []),
    ...(products ? (['products'] as const) : []),
    // SMC-16: with navigation V3, boards live in Projects (or a professional's Portfolio).
    ...(flags.boards && !v3 ? (['boards'] as const) : []),
  ];
  const [segment, setSegment] = useState<CanvasSegment>(() => takeCanvasSegment() ?? 'ideas');
  const [stuck, setStuck] = useState(false);
  if (v3 && segment === 'boards' && flags.boards && state.kind === 'signed_in')
    return <Redirect href={boardsHref(state.me.active_role)} />;
  if (on.length === 0) return <Redirect href="/" />;
  // Design 032: a member's Ideas opens on the pictures; the curated parts sit under Collections.
  const compact = v3 && state.kind === 'signed_in' && on.includes('collections');
  const shown: CanvasSegment = on.includes(segment) ? segment : on[0]!;
  const segments =
    on.length > 1 ? <CanvasSegments value={shown} onChange={setSegment} shown={on} /> : null;
  if (shown === 'ideas') {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        <AppBar
          {...rootBar}
          scrolled={stuck}
          title={
            // With navigation V3 the header's icons leave no room for the word.
            stuck && !v3 ? (
              <Text variant="title3" style={styles.centred} accessibilityElementsHidden>
                {BOARDS.canvas}
              </Text>
            ) : undefined
          }
        />
        <IdeasFeed hero compact={compact} segments={segments} onStuckChange={setStuck} />
      </SafeAreaView>
    );
  }
  if (shown === 'collections') {
    return (
      <Screen title={BOARDS.canvas} appBar={rootBar}>
        <CollectionsHomeView
          header={
            compact ? (
              <View style={styles.lead}>
                {segments}
                <StudioEntry screen="B-01" />
              </View>
            ) : (
              segments
            )
          }
        />
        {compact && flags.canvas ? (
          <View style={styles.rails}>
            <InspirationRails signedIn offline={offline} />
          </View>
        ) : null}
      </Screen>
    );
  }
  if (shown === 'products') {
    return (
      <Screen title={BOARDS.canvas} appBar={rootBar}>
        <ProductsHome segments={segments} />
      </Screen>
    );
  }
  return (
    <Screen title={BOARDS.canvas} appBar={rootBar}>
      <View style={styles.body}>
        <AiCanvasHero />
        <StudioEntry screen="B-01" />
        {segments}
        <MyBoards onBrowseIdeas={flags.canvas ? () => setSegment('ideas') : undefined} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[24] },
  lead: { gap: space[16] },
  // The rails run edge to edge with their own gutter; this page has one already.
  rails: { marginHorizontal: -size.gutter, marginTop: space[24] },
  safe: { flex: 1, backgroundColor: color.bgPage },
  // The wordmark leads, so the word sits centred in the space it leaves (sheet `x-mid`).
  centred: { textAlign: 'center', marginRight: space[80] },
});
