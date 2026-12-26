import {
  StyleSlug,
  type CanvasFrameBrief,
  type CanvasTemplate,
  type CanvasTemplateFull,
  type DeclaredAi,
} from '@tatva/contracts';
import { ROOM_LABEL, scene } from '@tatva/core';
import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { canvasDocsApi } from '@/lib/canvas/api';
import { paletteApi } from '@/lib/canvas/palette-extract';
import { PAPER } from '@/lib/canvas/palette';
import { featureOn, useFeatures } from '@/lib/features';
import { useIsOffline } from '@/lib/connection';
import { color, radius, size, space } from '@/theme';
import { AppBar } from '../AppBar';
import { Button } from '../Button';
import { EmptyState } from '../EmptyState';
import { FieldMessage } from '../FieldMessage';
import { MOODBOARD } from '../moodboards/copy';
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

/** The filters last used, kept while the app is open (MB-02). */
let lastFilter: scene.TemplateFilter = scene.NO_FILTER;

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

/** "A4 portrait, 6 places to fill". */
function cardFacts(t: CanvasTemplate): string {
  return [
    t.page ? scene.pageName(t.page) : null,
    t.slot_count ? CANVAS_WORDS.gallery.items(t.slot_count) : null,
  ]
    .filter(Boolean)
    .join(', ');
}

function Card({
  t,
  width,
  onPress,
  onUse,
}: {
  t: CanvasTemplate;
  width: number;
  onPress: () => void;
  /** Uses it without the preview first; absent where nothing can be made. */
  onUse?: () => void;
}) {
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
  const card = (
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
      <Text variant="label" numberOfLines={3}>
        {t.title}
      </Text>
      <Text variant="caption" tone="secondary" numberOfLines={2}>
        {match ?? scene.roomWords(t)}
      </Text>
      <Text variant="caption" tone="secondary" numberOfLines={3}>
        {cardFacts(t)}
      </Text>
    </Pressable>
  );
  if (!onUse) return card;
  return (
    <View style={[styles.cell, { width }]}>
      {card}
      <Button
        label={CANVAS_WORDS.gallery.useNow}
        accessibilityLabel={CANVAS_WORDS.gallery.useNowLabel(t.title)}
        variant="secondary"
        onPress={onUse}
        testID={`template-use-${t.id}`}
      />
    </View>
  );
}

/**
 * SMC-06 (S-11 on the phone): templates by room, style and kind, or the closest to one of my boards
 * first. Using one makes a new canvas in the home project; the template never changes.
 */
export function TemplatesScreen({
  projectId,
  brief,
}: {
  projectId: string | null;
  /** MB-02: the starting brief that led here; the list opens narrowed to it. */
  brief?: CanvasFrameBrief;
}) {
  const win = useWindowDimensions();
  const w = CANVAS_WORDS.gallery;
  const boards = useBoardChoices();
  const [board, setBoard] = useState(ANY);
  const [list, setList] = useState<CanvasTemplate[] | 'failed' | null>(null);
  const features = useFeatures();
  const briefOn = featureOn(features, 'mvx_moodboard_brief');
  const paletteOn = briefOn && featureOn(features, 'mvx_moodboard_palette');
  const offline = useIsOffline();
  // Coming back in the same session finds the filters as they were; a new brief replaces them.
  const [f, setF] = useState<scene.TemplateFilter>(() =>
    brief
      ? { ...scene.NO_FILTER, room: brief.room ?? null, style: brief.style ?? null }
      : briefOn
        ? lastFilter
        : scene.NO_FILTER,
  );
  useEffect(() => {
    lastFilter = f;
  }, [f]);
  const [palette, setPalette] = useState(ANY);
  const [palettes, setPalettes] = useState<{ value: string; label: string }[]>([]);
  useEffect(() => {
    if (!paletteOn) return;
    let live = true;
    void paletteApi.ready().then(
      (r) => live && setPalettes(r.palettes.map((p) => ({ value: p.id, label: p.name }))),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [paletteOn]);
  const [open, setOpen] = useState<{ t: CanvasTemplate; now: boolean } | null>(null);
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
    return (
      palette
        ? canvasDocsApi.templates(board || undefined, palette)
        : canvasDocsApi.templates(board || undefined)
    ).then(
      (r) => show(r.data),
      () => show('failed'),
    );
  }, [board, palette]);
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
            all.length || palette ? (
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
                {briefOn
                  ? picker(
                      w.size,
                      w.allSizes,
                      f.size ?? null,
                      options.sizes.map(([value, label]) => ({ value, label })),
                      (v) => setF({ ...f, size: v as scene.TemplateFilter['size'] }),
                    )
                  : null}
                {picker(w.colours, w.allColours, palette, palettes, (v) => {
                  if ((v ?? ANY) === palette) return;
                  setOrdering(true);
                  setPalette(v ?? ANY);
                })}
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
            ) : briefOn && projectId && (all.length || palette) ? (
              <NoMix
                projectId={projectId}
                filter={f}
                colours={brief?.palette}
                offline={offline}
                onClear={() => {
                  setF(scene.NO_FILTER);
                  setPalette(ANY);
                }}
              />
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
          renderItem={({ item }) => (
            <Card
              t={item}
              width={width}
              onPress={() => setOpen({ t: item, now: false })}
              onUse={
                briefOn && projectId && !offline ? () => setOpen({ t: item, now: true }) : undefined
              }
            />
          )}
        />
      )}
      {open ? (
        <Preview
          key={open.t.id}
          t={open.t}
          now={open.now}
          projectId={projectId}
          brief={briefOn ? briefOf(f, brief?.palette) : undefined}
          offline={offline}
          width={Math.min(win.width, size.sheetMax) - space[16] * 2}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </SafeAreaView>
  );
}

/** The filters as a brief: what was chosen here is what the person wants, whatever came before. */
function briefOf(f: scene.TemplateFilter, palette?: string[]): CanvasFrameBrief | undefined {
  const style = StyleSlug.safeParse(f.style).data;
  if (!f.room && !style) return undefined;
  return {
    ...(f.room ? { room: f.room } : {}),
    ...(style ? { style } : {}),
    ...(palette ? { palette } : {}),
  };
}

/** MB-02 (FR-2): nothing fits the mix, so the same answers start a labelled blank page. */
function NoMix({
  projectId,
  filter,
  colours,
  offline,
  onClear,
}: {
  projectId: string;
  filter: scene.TemplateFilter;
  colours?: string[];
  offline: boolean;
  onClear: () => void;
}) {
  const w = CANVAS_WORDS.gallery;
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const [key] = useState(() => Crypto.randomUUID());
  const start = async () => {
    setState('busy');
    try {
      const made = await canvasDocsApi.create(MOODBOARD.untitled, projectId, key, {
        ...briefOf(filter, colours),
        ...(filter.size ? { page_size: filter.size } : {}),
      });
      router.replace({ pathname: '/canvases/[id]', params: { id: made.id } });
    } catch {
      setState('failed');
    }
  };
  return (
    <View style={styles.mix} testID="templates-no-mix">
      <Text variant="body">{w.noMix}</Text>
      {state === 'failed' ? <FieldMessage message={w.blankFailed} /> : null}
      <Button
        label={w.startBlank}
        loading={state === 'busy'}
        disabled={offline}
        onPress={() => void start()}
      />
      {offline ? (
        <Text variant="small" tone="secondary">
          {w.offline}
        </Text>
      ) : null}
      <Button variant="secondary" label={w.clear} onPress={onClear} />
    </View>
  );
}

function Preview({
  t,
  now,
  projectId,
  brief,
  offline,
  width,
  onClose,
}: {
  t: CanvasTemplate;
  /** MB-02 AC-2: chosen on the card, so it is made at once; a failure stays here to try again. */
  now: boolean;
  projectId: string | null;
  brief?: CanvasFrameBrief;
  offline: boolean;
  width: number;
  onClose: () => void;
}) {
  const [full, setFull] = useState<CanvasTemplateFull | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>(now ? 'busy' : 'idle');
  // One key for this preview, so a second try after a lost answer makes one canvas, not two.
  const [key] = useState(() => Crypto.randomUUID());
  useEffect(() => {
    let live = true;
    void canvasDocsApi
      .template(t.id)
      .then((r) => live && setFull(r))
      .catch(() => live && !now && setState('failed'));
    return () => {
      live = false;
    };
  }, [t.id, now]);
  const w = CANVAS_WORDS.gallery;
  const shape = t.page ? t.page.height_mm / t.page.width_mm : 0.75;
  const height = Math.round(Math.min(width * shape, width * 1.1));
  const places = full ? scene.placeWords(full.elements) : null;
  const make = async () => {
    if (!projectId) return;
    try {
      const made = await canvasDocsApi.applyTemplate(t.id, projectId, key, brief);
      onClose();
      router.replace({ pathname: '/canvases/[id]', params: { id: made.id } });
    } catch {
      setState('failed');
    }
  };
  const use = () => {
    setState('busy');
    void make();
  };
  const started = useRef(false);
  useEffect(() => {
    if (!now || started.current) return;
    started.current = true;
    void make();
  });
  return (
    <BottomSheet
      visible
      onClose={onClose}
      title={t.title}
      footer={
        projectId ? (
          <Button
            label={w.use}
            loading={state === 'busy'}
            disabled={offline}
            reason={offline ? w.offline : undefined}
            onPress={use}
          />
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
            t.page ? scene.pageName(t.page) : null,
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
  cell: { gap: space[8], justifyContent: 'space-between' },
  safe: { flex: 1, backgroundColor: color.bgPage },
  list: { padding: space[16], gap: space[16] },
  project: { paddingHorizontal: space[16] },
  row: { gap: space[12] },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: space[12] },
  filter: { flexGrow: 1, flexBasis: '45%' },
  card: { gap: space[4] },
  paper: { backgroundColor: PAPER, borderRadius: radius.float, overflow: 'hidden' },
  preview: { gap: space[12] },
  mix: { gap: space[12], paddingVertical: space[24] },
});
