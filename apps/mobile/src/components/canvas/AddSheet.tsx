import type { CanvasImportCandidate, CanvasImportTab } from '@tatva/contracts';
import * as Crypto from 'expo-crypto';
import { useEffect, useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, View } from 'react-native';
import {
  addTabs,
  clusterPositions,
  importBody,
  importsApi,
  MULTI_MAX,
  ownThumb,
} from '@/lib/canvas/imports';
import { API_BASE_URL } from '@/lib/config';
import { sessionStore } from '@/lib/session/store';
import { color, radius, space } from '@/theme';
import { Button } from '../Button';
import { SegmentTabs } from '../SegmentTabs';
import { Banner, Skeleton } from '../States';
import { Text } from '../Text';
import { CanvasSheet } from './CanvasSheet';
import { IMPORT_WORDS as W } from './editing-copy';

/**
 * MB-03 "Add" (`mvx_moodboard_imports`): saved ideas, products, the member's photos and the
 * project's pictures in one sheet, plus Camera. A tap adds one at the middle of the view; a long press
 * starts picking (up to 12), and "Add 5" lays them out in a tidy three-column cluster. The server
 * checks the rights of each again and keeps where it came from (`props.source`).
 */
export function AddSheet({
  visible,
  onClose,
  docId,
  interior,
  inProject,
  centre,
  offline,
  onAdded,
  onCamera,
}: {
  visible: boolean;
  onClose: () => void;
  docId: string;
  interior: boolean;
  inProject: boolean;
  /** The middle of what the member sees, in canvas units. */
  centre: { x: number; y: number };
  offline: boolean;
  onAdded: (count: number) => void;
  /** Opens the camera; answers 'denied' when the member has not allowed it. */
  onCamera: () => Promise<'denied' | void>;
}) {
  const tabs = addTabs(interior, inProject);
  const [tab, setTab] = useState<CanvasImportTab>(tabs[0]!.id);
  const [list, setList] = useState<CanvasImportCandidate[] | 'failed' | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [cameraDenied, setCameraDenied] = useState(false);
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    let live = true;
    void importsApi.candidates(docId, tab).then(
      (r) => live && setList(r.data.filter((c) => importBody(c, centre) !== null)),
      () => live && setList('failed'),
    );
    return () => {
      live = false;
    };
    // The centre only matters when adding, not for which candidates there are.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, docId, tab]);
  useEffect(() => {
    let live = true;
    void sessionStore
      .get()
      .then((t) => live && setToken(t))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const close = () => {
    setPicked([]);
    setCameraDenied(false);
    onClose();
  };
  const add = async (items: CanvasImportCandidate[]) => {
    if (busy || offline || !items.length) return;
    setBusy(true);
    const spots =
      items.length === 1
        ? [{ x: Math.round(centre.x - 110), y: Math.round(centre.y - 110) }]
        : clusterPositions(items.length, centre);
    let done = 0;
    for (const [i, c] of items.entries()) {
      const body = importBody(c, spots[i]!);
      if (!body) continue;
      try {
        await importsApi.add(docId, body, Crypto.randomUUID());
        done += 1;
      } catch {
        // One refused picture (a licence that changed) does not stop the others.
      }
    }
    setBusy(false);
    setPicked([]);
    onAdded(done);
    if (done) close();
  };
  const toggle = (id: string) =>
    setPicked((p) =>
      p.includes(id) ? p.filter((x) => x !== id) : p.length >= MULTI_MAX ? p : [...p, id],
    );
  const items = Array.isArray(list) ? list : [];

  return (
    <CanvasSheet visible={visible} onClose={close} title={W.title}>
      <View style={styles.body} testID="canvas-add-sheet">
        {offline ? <Banner tone="neutral" title={W.offline} /> : null}
        <Button
          label={W.camera}
          icon="camera"
          variant="secondary"
          disabled={offline || busy}
          onPress={() =>
            void onCamera().then((r) => {
              if (r === 'denied') setCameraDenied(true);
              else close();
            })
          }
          testID="canvas-add-camera"
        />
        {cameraDenied ? (
          <View style={styles.body}>
            <Banner tone="neutral" title={W.cameraDenied} />
            <Button
              label={W.openSettings}
              variant="tertiary"
              onPress={() => void Linking.openSettings()}
            />
          </View>
        ) : null}
        {tabs.length > 1 ? (
          <SegmentTabs
            items={tabs}
            value={tab}
            onChange={(t) => {
              setTab(t);
              setList(null);
              setPicked([]);
            }}
          />
        ) : null}
        {picked.length ? (
          <Button
            label={W.addMany(picked.length)}
            loading={busy}
            loadingLabel={W.adding}
            disabled={offline}
            onPress={() => void add(items.filter((c) => picked.includes(c.id)))}
            testID="canvas-add-many"
          />
        ) : (
          <Text variant="caption" tone="secondary">
            {W.hint}
          </Text>
        )}
        {list === 'failed' ? (
          <Banner tone="neutral" title={W.failed} />
        ) : list === null ? (
          <Skeleton preset="row" />
        ) : items.length === 0 ? (
          <Text variant="body" tone="secondary">
            {W.empty[tab] ?? W.emptyAny}
          </Text>
        ) : (
          <View style={styles.grid}>
            {items.map((c) => {
              const on = picked.includes(c.id);
              return (
                <Pressable
                  key={`${c.source}:${c.id}`}
                  accessibilityRole={picked.length ? 'checkbox' : 'button'}
                  accessibilityState={picked.length ? { checked: on } : undefined}
                  accessibilityLabel={W.itemLabel(c.title || W.untitled, c.made_with_ai)}
                  accessibilityHint={W.itemHint}
                  disabled={busy || offline}
                  onPress={() => (picked.length ? toggle(c.id) : void add([c]))}
                  onLongPress={() => toggle(c.id)}
                  style={[styles.cell, on && styles.cellOn]}
                  testID={`canvas-add-${c.id}`}
                >
                  <View style={styles.thumb}>
                    {ownThumb(c) && token ? (
                      <Image
                        source={[
                          {
                            uri: `${API_BASE_URL}/files/${encodeURIComponent(c.file_id!)}?variant=thumb`,
                            headers: { Authorization: `Bearer ${token}` },
                          },
                        ]}
                        style={StyleSheet.absoluteFill}
                        resizeMode="cover"
                      />
                    ) : c.hex ? (
                      // A finish's own colour, drawn as it is; not a theme colour.
                      <View style={[StyleSheet.absoluteFill, { backgroundColor: c.hex }]} />
                    ) : null}
                  </View>
                  <Text variant="caption" numberOfLines={2}>
                    {c.title || W.untitled}
                  </Text>
                  {c.made_with_ai ? (
                    <Text variant="caption" tone="secondary">
                      {W.ai}
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        )}
      </View>
    </CanvasSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[12] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  cell: {
    width: '31%',
    minHeight: 48,
    gap: space[4],
    padding: space[4],
    borderRadius: radius.field,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  cellOn: { borderColor: color.borderSelected },
  thumb: {
    width: '100%',
    aspectRatio: 1,
    overflow: 'hidden',
    borderRadius: radius.field,
    backgroundColor: color.bgSunken,
  },
});
