import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { canvasDocsApi } from '@/lib/canvas/api';
import { useLoad } from '@/lib/design';
import { messageFor } from '@/lib/errors';
import { featureOn, useFeatures } from '@/lib/features';
import { localised } from '@/lib/i18n';
import { useReloadOnReturn } from '@/lib/reload-on-return';
import { space } from '@/theme';
import { Button } from '../Button';
import { ListRow } from '../Display';
import { EmptyState } from '../EmptyState';
import { homeProjectApi } from '../plans/HomeProjectScreen';
import { ProjectChip } from '../projects/ProjectChip';
import { PushedScreen } from '../PushedScreen';
import { Banner, ErrorState, Skeleton, useOffline } from '../States';

export const CANVAS_LIST = localised({
  en: {
    title: 'Canvas',
    create: 'New canvas',
    creating: 'Making the canvas',
    name: (n: number) => `Canvas ${n}`,
    items: (n: number) => `${n} item${n === 1 ? '' : 's'}`,
    emptyTitle: 'No canvas yet',
    emptyBody: 'Make one to gather photos, notes and ideas for a room on a free page.',
    emptyView: 'When someone makes a canvas for this project, it shows here.',
    failed: 'The canvases did not load.',
    offline: 'Connect to make a canvas.',
    tryAgain: 'Try again',
    off: 'This canvas is not available on the phone yet',
    offBody: 'Open it on the web.',
  },
  hi: {
    title: 'कैनवस',
    create: 'नया कैनवस',
    creating: 'कैनवस बन रहा है',
    name: (n: number) => `कैनवस ${n}`,
    items: (n: number) => `${n} चीज़ें`,
    emptyTitle: 'अभी कोई कैनवस नहीं है',
    emptyBody: 'एक कमरे की फ़ोटो, नोट और आइडिया एक खुले पन्ने पर रखने के लिए कैनवस बनाएँ।',
    emptyView: 'जब कोई इस प्रोजेक्ट के लिए कैनवस बनाएगा, वह यहाँ दिखेगा।',
    failed: 'कैनवस नहीं खुले।',
    offline: 'कैनवस बनाने के लिए इंटरनेट से जुड़ें।',
    tryAgain: 'फिर कोशिश करें',
    off: 'यह कैनवस अभी फ़ोन पर नहीं खुलता',
    offBody: 'इसे वेबसाइट पर खोलें।',
  },
});

/**
 * G-17: the free canvases filed under one home project, newest first, and "New canvas" for the
 * people who may edit it (the same rule the server applies). A viewer reads the list only.
 */
export function CanvasListScreen({ projectId }: { projectId: string }) {
  const features = useFeatures();
  const offline = useOffline();
  const list = useLoad(canvasDocsApi.list, projectId);
  const people = useLoad(() => homeProjectApi.people(projectId), projectId);
  useReloadOnReturn(list.reload);
  const [making, setMaking] = useState(false);
  // One key until a canvas is made, so a second try after a lost answer never makes two.
  const key = useRef<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  if (!featureOn(features, 'canvas_phone'))
    return <ErrorState title={CANVAS_LIST.off} message={CANVAS_LIST.offBody} />;

  const docs = (list.data?.data ?? [])
    .filter((d) => d.project_id === projectId)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const me = people.data?.people.find((p) => p.is_me)?.role;
  const canMake = me === 'owner' || me === 'editor';

  const make = async () => {
    if (making) return;
    setMaking(true);
    setProblem(null);
    try {
      key.current ??= Crypto.randomUUID();
      const d = await canvasDocsApi.create(
        CANVAS_LIST.name(docs.length + 1),
        projectId,
        key.current,
      );
      key.current = null;
      router.push({ pathname: '/canvases/[id]', params: { id: d.id } });
    } catch (e) {
      setProblem(messageFor(e));
    } finally {
      setMaking(false);
    }
  };

  return (
    <PushedScreen
      title={CANVAS_LIST.title}
      footer={
        canMake && list.data ? (
          <Button
            label={CANVAS_LIST.create}
            icon="add"
            loading={making}
            loadingLabel={CANVAS_LIST.creating}
            disabled={offline}
            reason={offline ? CANVAS_LIST.offline : undefined}
            onPress={() => void make()}
            testID="canvas-new"
          />
        ) : undefined
      }
    >
      <ProjectChip projectId={projectId || null} />
      {problem ? <Banner tone="danger" title={problem} /> : null}
      {list.error && !list.data ? (
        <View style={styles.block}>
          <Banner tone="neutral" title={CANVAS_LIST.failed} />
          <Button label={CANVAS_LIST.tryAgain} variant="secondary" onPress={list.reload} />
        </View>
      ) : !list.data || (!people.data && !people.error) ? (
        <Skeleton preset="row" />
      ) : docs.length === 0 ? (
        <EmptyState
          icon="layers"
          title={CANVAS_LIST.emptyTitle}
          body={canMake ? CANVAS_LIST.emptyBody : CANVAS_LIST.emptyView}
        />
      ) : (
        docs.map((d) => (
          <ListRow
            key={d.id}
            icon="layers"
            title={d.title}
            supporting={CANVAS_LIST.items(d.element_count)}
            onPress={() => router.push({ pathname: '/canvases/[id]', params: { id: d.id } })}
            testID={`canvas-row-${d.id}`}
          />
        ))
      )}
    </PushedScreen>
  );
}

const styles = StyleSheet.create({ block: { gap: space[8] } });
