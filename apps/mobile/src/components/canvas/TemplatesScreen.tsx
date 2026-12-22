import type { CanvasTemplate, CanvasTemplateFull, DeclaredAi } from '@tatva/contracts';
import { ROOM_LABEL, scene } from '@tatva/core';
import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { canvasDocsApi } from '@/lib/canvas/api';
import { PAPER } from '@/lib/canvas/palette';
import { color, radius, size, space } from '@/theme';
import { AppBar } from '../AppBar';
import { Button } from '../Button';
import { EmptyState } from '../EmptyState';
import { FieldMessage } from '../FieldMessage';
import { BottomSheet } from '../Overlays';
import { ProjectChip } from '../projects/ProjectChip';
import { Select } from '../Select';
import { ErrorState, Skeleton } from '../States';
import { Text } from '../Text';
import { CANVAS_WORDS } from './phone-boards-copy';
import { SceneView } from './SceneView';
import { useBoardChoices } from './use-board-choices';

const ANY = '';
const any = (label: string) => ({ value: ANY, label });

/** The preview is decorative; a canvas made from the template reads its own picture labels. */
const NO_LABELS: ReadonlyMap<string, DeclaredAi> = new Map();

/** The first page of a template, drawn by the canvas renderer inside a box. Decorative. */
function Drawing({
  full,
  width,
  height,
  thumb,
}: {
  full: CanvasTemplateFull;
  width: number;
  height: number;
  thumb: boolean;
}) {
  const drawn = useMemo(() => {
    const sc = scene.sceneFrom(full.elements.map(({ file_id: _f, ...e }) => e));
    const top = scene.childrenOf(sc, null);
    const page = top.find((e) => e.type === 'frame' && e.props.artboard) ?? top[0];
    const keep = page ? [page.id, ...scene.descendantsOf(sc, page.id)] : [];
    return {
      page,
      sc: new Map(keep.map((id) => [id, sc.get(id)!])),
      files: new Map(full.elements.map((e) => [e.id, e.file_id])),
      // "Visible" asks for the large picture; a card only ever needs the small one.
      visible: new Set(thumb ? [] : keep),
    };
  }, [full, thumb]);
  if (!drawn.page) return null;
  const { page } = drawn;
  const pad = space[8];
  const scale = Math.min((width - pad * 2) / page.w, (height - pad * 2) / page.h);
  return (
    <View
      style={[styles.paper, { width, height }]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="template-drawing"
    >
      <View
        style={{
          position: 'absolute',
          left: (width - page.w * scale) / 2 - page.x * scale,
          top: (height - page.h * scale) / 2 - page.y * scale,
          transform: [{ scale }],
          transformOrigin: 'top left',
        }}
      >
        <SceneView
          docId={full.template.id}
          from="templates"
          sc={drawn.sc}
          files={drawn.files}
          selected={[]}
          visible={drawn.visible}
          declared={NO_LABELS}
        />
      </View>
    </View>
  );
}

function Card({ t, width, onPress }: { t: CanvasTemplate; width: number; onPress: () => void }) {
  const [full, setFull] = useState<CanvasTemplateFull | null>(null);
  useEffect(() => {
    let live = true;
    void canvasDocsApi
      .template(t.id)
      .then((r) => live && setFull(r))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [t.id]);
  const match = scene.matchWords(t);
  const height = Math.round(width * 0.75);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[scene.cardName(t), match].filter(Boolean).join('. ')}
      onPress={onPress}
      style={[styles.card, { width }]}
    >
      {full ? (
        <Drawing full={full} width={width} height={height} thumb />
      ) : (
        <View style={[styles.paper, { width, height }]} />
      )}
      <Text variant="label" numberOfLines={2}>
        {t.title}
      </Text>
      <Text variant="caption" tone="secondary" numberOfLines={2}>
        {match ?? scene.roomWords(t)}
      </Text>
    </Pressable>
  );
}

/**
 * SMC-06 (S-11 on the phone): templates by room, style and kind, or the closest to one of my boards
 * first. Using one makes a new canvas in the home project; the template never changes.
 */
export function TemplatesScreen({ projectId }: { projectId: string | null }) {
  const win = useWindowDimensions();
  const w = CANVAS_WORDS.gallery;
  const boards = useBoardChoices();
  const [board, setBoard] = useState(ANY);
  const [list, setList] = useState<CanvasTemplate[] | 'failed' | null>(null);
  const [f, setF] = useState<scene.TemplateFilter>(scene.NO_FILTER);
  const [open, setOpen] = useState<CanvasTemplate | null>(null);
  // The order for a board chosen before is neither shown while the new one is read, nor after it.
  const [ordering, setOrdering] = useState(false);
  const turn = useRef(0);
  const read = useCallback(() => {
    const mine = ++turn.current;
    const show = (next: CanvasTemplate[] | 'failed') => {
      if (mine !== turn.current) return;
      setList(next);
      setOrdering(false);
    };
    return canvasDocsApi.templates(board || undefined).then(
      (r) => show(r.data),
      () => show('failed'),
    );
  }, [board]);
  useEffect(() => {
    // read changes state only once the answer is back, never synchronously.
    void read();
  }, [read]);

  const all = Array.isArray(list) ? list : [];
  const options = scene.filterOptions(all);
  const shown = ordering ? [] : scene.filterTemplates(all, f);
  const columns = win.width >= size.tabletMin ? 4 : 2;
  const width = Math.floor((win.width - space[16] * 2 - space[12] * (columns - 1)) / columns);
  const picker = (
    label: string,
    first: string,
    value: string | null,
    rows: readonly { value: string; label: string }[],
    onChange: (v: string | null) => void,
  ) =>
    rows.length ? (
      <View style={styles.filter}>
        <Select
          label={label}
          value={value ?? ANY}
          options={[any(first), ...rows]}
          onChange={(v) => onChange(v || null)}
        />
      </View>
    ) : null;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <AppBar variant="back" title={CANVAS_WORDS.templates} />
      <View style={styles.project}>
        <ProjectChip projectId={projectId} />
      </View>
      {list === 'failed' ? (
        <ErrorState
          title={w.failedTitle}
          message={w.failedBody}
          onRetry={() => {
            setList(null);
            void read();
          }}
        />
      ) : (
        <FlatList
          key={columns}
          testID="template-list"
          data={shown}
          keyExtractor={(t) => t.id}
          numColumns={columns}
          initialNumToRender={6}
          windowSize={5}
          columnWrapperStyle={styles.row}
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            all.length ? (
              <View style={styles.filters}>
                {picker(
                  w.room,
                  w.allRooms,
                  f.room,
                  options.rooms.map((r) => ({ value: r, label: ROOM_LABEL[r] })),
                  (v) => setF({ ...f, room: v as scene.TemplateFilter['room'] }),
                )}
                {picker(
                  w.style,
                  w.allStyles,
                  f.style,
                  options.styles.map(([value, label]) => ({ value, label })),
                  (v) => setF({ ...f, style: v }),
                )}
                {picker(
                  w.kind,
                  w.allKinds,
                  f.category,
                  options.categories.map((c) => ({
                    value: c,
                    label: scene.TEMPLATE_CATEGORY_LABEL[c],
                  })),
                  (v) => setF({ ...f, category: v as scene.TemplateFilter['category'] }),
                )}
                {picker(w.closest, w.anyOrder, board, boards ?? [], (v) => {
                  if ((v ?? ANY) === board) return;
                  setOrdering(true);
                  setBoard(v ?? ANY);
                })}
              </View>
            ) : null
          }
          ListEmptyComponent={
            list === null || ordering ? (
              <View style={styles.row}>
                <Skeleton block={width} />
              </View>
            ) : all.length ? (
              <EmptyState
                icon="view-grid"
                title={w.noMatch}
                body={w.fewer}
                action={
                  <Button
                    variant="secondary"
                    label={w.clear}
                    onPress={() => setF(scene.NO_FILTER)}
                  />
                }
              />
            ) : (
              <EmptyState icon="view-grid" title={w.none} body={w.noneBody} />
            )
          }
          renderItem={({ item }) => <Card t={item} width={width} onPress={() => setOpen(item)} />}
        />
      )}
      {open ? (
        <Preview
          key={open.id}
          t={open}
          projectId={projectId}
          width={Math.min(win.width, size.sheetMax) - space[16] * 2}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </SafeAreaView>
  );
}

function Preview({
  t,
  projectId,
  width,
  onClose,
}: {
  t: CanvasTemplate;
  projectId: string | null;
  width: number;
  onClose: () => void;
}) {
  const [full, setFull] = useState<CanvasTemplateFull | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  // One key for this preview, so a second try after a lost answer makes one canvas, not two.
  const [key] = useState(() => Crypto.randomUUID());
  useEffect(() => {
    let live = true;
    void canvasDocsApi
      .template(t.id)
      .then((r) => live && setFull(r))
      .catch(() => live && setState('failed'));
    return () => {
      live = false;
    };
  }, [t.id]);
  const w = CANVAS_WORDS.gallery;
  const shape = t.page ? t.page.height_mm / t.page.width_mm : 0.75;
  const height = Math.round(Math.min(width * shape, width * 1.1));
  const places = full ? scene.placeWords(full.elements) : null;
  const use = async () => {
    if (!projectId) return;
    setState('busy');
    try {
      const made = await canvasDocsApi.applyTemplate(t.id, projectId, key);
      onClose();
      router.replace({ pathname: '/canvases/[id]', params: { id: made.id } });
    } catch {
      setState('failed');
    }
  };
  return (
    <BottomSheet
      visible
      onClose={onClose}
      title={t.title}
      footer={
        projectId ? (
          <Button label={w.use} loading={state === 'busy'} onPress={() => void use()} />
        ) : undefined
      }
    >
      <View style={styles.preview}>
        {full ? (
          <Drawing full={full} width={width} height={height} thumb={false} />
        ) : (
          <View style={[styles.paper, { width, height }]} />
        )}
        <Text tone="secondary">
          {[
            scene.roomWords(t),
            ...t.styles.map((s) => s.name),
            t.page ? scene.pageWords(t.page) : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        {places ? <Text tone="secondary">{places}</Text> : null}
        <Text tone="secondary">{projectId ? w.ownCopy : w.fromCanvas}</Text>
        {state === 'failed' ? <FieldMessage message={w.useFailed} /> : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  list: { padding: space[16], gap: space[16] },
  project: { paddingHorizontal: space[16] },
  row: { gap: space[12] },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: space[12] },
  filter: { flexGrow: 1, flexBasis: '45%' },
  card: { gap: space[4] },
  paper: { backgroundColor: PAPER, borderRadius: radius.float, overflow: 'hidden' },
  preview: { gap: space[12] },
});
