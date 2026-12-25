import { scene } from '@tatva/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  FlatList,
  Pressable,
  StatusBar,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { PresentPage } from '@/lib/canvas/moodboard-share';
import { useKeepAwake } from '@/lib/keep-awake';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { color, radius, space } from '@/theme';
import { IconButton } from '../../IconButton';
import { Text } from '../../Text';
import { TurnModal } from '../../TurnModal';
import { ScenePage } from '../SceneView';
import { TAP } from './parts';
import { PRESENT_WORDS as W } from './share-copy';

/** Room kept clear at the top and bottom for the bar and the chips. */
const EDGE = 64;

/**
 * MB-09 (FR-5): the moodboard full screen, one page at a time. It draws what the phone already has,
 * so it works offline; it holds no editing gesture; the screen stays on. The app is upright only, so
 * a wide page has its own "Turn sideways".
 */
export function PresentBoard({
  visible,
  onClose,
  docId,
  pages,
  files,
  declared,
}: {
  visible: boolean;
  onClose: () => void;
  docId: string;
  pages: readonly PresentPage[];
  files: Map<string, string | null>;
  declared: React.ComponentProps<typeof ScenePage>['declared'];
}) {
  return (
    <TurnModal
      visible={visible}
      onRequestClose={onClose}
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
    >
      {visible ? <Pages {...{ onClose, docId, pages, files, declared }} /> : null}
    </TurnModal>
  );
}

function Pages({
  onClose,
  docId,
  pages,
  files,
  declared,
}: Omit<React.ComponentProps<typeof PresentBoard>, 'visible'>) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const list = useRef<FlatList<PresentPage>>(null);
  const [at, setAt] = useState(0);
  const [bar, setBar] = useState(true);
  const [reader, setReader] = useState(false);
  const [turned, setTurned] = useState(false);
  useKeepAwake(true, 'tatva-present');
  useEffect(() => {
    void AccessibilityInfo.isScreenReaderEnabled().then(setReader, () => undefined);
  }, []);

  const n = Math.min(at, pages.length - 1);
  const page = pages[n];
  const say = (i: number) =>
    AccessibilityInfo.announceForAccessibility(W.page(i + 1, pages.length));
  const go = (to: number) => {
    const i = Math.max(0, Math.min(pages.length - 1, to));
    if (i === n) return;
    list.current?.scrollToOffset({ offset: i * width, animated: !reduced });
    setAt(i);
    say(i);
  };
  // Buttons are the way through for a screen reader, so they never hide from one.
  const controls = bar || reader;
  if (!page) return null;
  return (
    <View style={styles.root} testID="present-board">
      <StatusBar hidden />
      <FlatList
        ref={list}
        data={pages}
        keyExtractor={(p) => p.id}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        getItemLayout={(_d, i) => ({ length: width, offset: width * i, index: i })}
        onMomentumScrollEnd={(e) => {
          const i = Math.round(e.nativeEvent.contentOffset.x / width);
          if (i !== n) {
            setAt(i);
            say(i);
          }
        }}
        renderItem={({ item }) => (
          <Pressable
            style={{ width, height }}
            onPress={() => setBar((b) => !b)}
            // With a screen reader the controls never hide, and a stop here would cover the items.
            accessible={!reader}
            accessibilityLabel={reader ? undefined : W.controls}
            testID={`present-page-${item.id}`}
          >
            <Page {...{ page: item, turned, width, height, docId, files, declared }} />
          </Pressable>
        )}
      />
      {controls ? (
        <View style={[styles.bar, { top: insets.top + space[8] }]}>
          <IconButton touch={TAP} icon="close" label={W.exit} onPress={onClose} />
          <View style={styles.grow} />
          {page.rect.w > page.rect.h ? (
            <IconButton
              touch={TAP}
              icon={turned ? 'rotate-left' : 'rotate-right'}
              label={turned ? W.turnBack : W.turn}
              onPress={() => setTurned((t) => !t)}
            />
          ) : null}
          {pages.length > 1 ? (
            <>
              <IconButton
                touch={TAP}
                icon="chevron-left"
                label={W.previous}
                disabled={n === 0}
                onPress={() => go(n - 1)}
              />
              <IconButton
                touch={TAP}
                icon="chevron-right"
                label={W.next}
                disabled={n === pages.length - 1}
                onPress={() => go(n + 1)}
              />
            </>
          ) : null}
        </View>
      ) : null}
      <View pointerEvents="none" style={[styles.foot, { bottom: insets.bottom + space[12] }]}>
        {/* The label stays whatever the controls do (FR-5). */}
        {page.tatvaAi ? (
          <View style={styles.chip} testID="present-label">
            <Text variant="caption" accessible>
              {scene.TATVA_AI_LABEL}
            </Text>
          </View>
        ) : null}
        <View style={styles.grow} />
        {pages.length > 1 ? (
          <View style={styles.chip}>
            <Text variant="caption">{W.page(n + 1, pages.length)}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function Page({
  page,
  turned,
  width,
  height,
  docId,
  files,
  declared,
}: {
  page: PresentPage;
  turned: boolean;
  width: number;
  height: number;
} & Pick<React.ComponentProps<typeof PresentBoard>, 'docId' | 'files' | 'declared'>) {
  const side = turned && page.rect.w > page.rect.h;
  // Turned: the page is laid out for the long side, then the whole of it is rotated about its centre.
  const w = side ? height - EDGE * 2 : width;
  const h = side ? width : height - EDGE * 2;
  const pad = space[12];
  // Not `fitRect`: its zoom limits are for editing, and a very large page must still fit.
  const r = page.rect;
  const scale = Math.min((w - pad * 2) / Math.max(1, r.w), (h - pad * 2) / Math.max(1, r.h));
  const v = {
    scale,
    x: (w - r.w * scale) / 2 - r.x * scale,
    y: (h - r.h * scale) / 2 - r.y * scale,
  };
  const visible = useMemo(() => new Set(page.sc.keys()), [page.sc]);
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: (width - w) / 2,
        top: (height - h) / 2,
        width: w,
        height: h,
        transform: side ? [{ rotate: '90deg' }] : [],
      }}
    >
      <ScenePage
        testID={`present-drawing-${page.id}`}
        at={v}
        docId={docId}
        sc={page.sc}
        files={files}
        selected={[]}
        visible={visible}
        declared={declared}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bgSubtle },
  grow: { flex: 1 },
  bar: {
    position: 'absolute',
    left: space[12],
    right: space[12],
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: color.surfaceRaised,
    borderRadius: radius.ctl,
  },
  foot: {
    position: 'absolute',
    left: space[12],
    right: space[12],
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space[8],
  },
  chip: {
    flexShrink: 1,
    backgroundColor: color.surfaceRaised,
    borderRadius: radius.ctl,
    paddingHorizontal: space[12],
    paddingVertical: space[8],
  },
});
