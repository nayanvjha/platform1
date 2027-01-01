import {
  BOARD_CHECK_WORDS,
  pasteName,
  pasteRefusedLine,
  type CanvasOpResult,
  REFERENCE_COPY,
} from '@tatva/contracts';
import { scene } from '@tatva/core';
import { Icon } from '@tatva/icons/native';
import type { IconName } from '@tatva/icons';
import { router } from 'expo-router';
import * as Crypto from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { canvasDocsApi } from '@/lib/canvas/api';
import { hold, useHeld } from '@/lib/canvas/clipboard';
import { alignOps, distributeOps } from '@/lib/canvas/doc';
import { PAPER } from '@/lib/canvas/palette';
import { useCanvasDoc } from '@/lib/canvas/use-canvas-doc';
import {
  grabbed,
  hitStack,
  itemName,
  nextHit,
  stackOps,
  stepLabel,
  twisted,
} from '@/lib/canvas/arrange';
import { tapHaptic } from '@/lib/haptics';
import {
  centreOn,
  clampZoom,
  draggedBy,
  fitRect,
  handleAt,
  handleSpots,
  hitTest,
  keepInView,
  toCanvas,
  visibleRect,
  zoomAt,
  type View as Vp,
} from '@/lib/canvas/viewport';
import { pinsOf, useComments } from '@/lib/canvas/comments';
import { useIsOffline } from '@/lib/connection';
import { leftBeside, mergeResults, newPlace, settleIn, spaceAt } from '@/lib/canvas/imports';
import { useCanvasUploads } from '@/lib/canvas/uploads';
import { featureOn, useFeatures } from '@/lib/features';
import { OwnsOfflineNotice } from '@/lib/screen-offline';
import { SIDE_PANE, useTwoPane } from '@/lib/use-two-pane';
import { EDGE_GUARD, HANDLE_TARGET, TAP_SLOP } from '@/lib/editor/gestures';
import { useSteady } from '@/lib/use-steady';
import { pickImage, uploadFile } from '@/lib/upload';
import { color, radius, space } from '@/theme';
import { Button } from '../Button';
import { ListRow } from '../Display';
import { CanvasToolbar, type Tool as BarTool } from '../editor/CanvasToolbar';
import { EditorTopBar, type TopStatus } from '../editor/EditorTopBar';
import { BottomSheet, Dialog } from '../Overlays';
import { PushedScreen } from '../PushedScreen';
import { OverflowMenu } from '../safety/OverflowMenu';
import { Banner, ErrorState, Skeleton } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { ArrangeSheet } from './ArrangeSheet';
import { BoardCheckSheet } from './BoardCheckSheet';
import { CANVAS_EDIT } from './canvas-edit-copy';
import {
  FirstSteps,
  MiniBar,
  MINI_TARGET,
  miniBarAt,
  MoveSheet,
  ToolBar,
  WordsSheet as KeptWordsSheet,
} from './CanvasChrome';
import { DockedSheets } from './CanvasSheet';
import { CommentsSheet, LayersSheet, VersionsSheet } from './CanvasSheets';
import { ColourSheet } from './ColourSheet';
import { CommentPins } from './CommentPins';
import { CommentsPanel, type CommentsAt } from './CommentsPanel';
import { COMMENT_WORDS, PEOPLE_WORDS } from './comments-copy';
import { CropMode } from './CropMode';
import { OpacitySheet } from './OpacitySheet';
import { FillSheet } from './FillSheet';
import { CANVAS_WORDS } from './phone-boards-copy';
import { POLISH_WORDS } from './phone-polish-copy';
import { AddHost, type AddHandle } from './AddSheet';
import { useBoardHub } from './board/BoardHub';
import { EDITING_WORDS, CUTOUT_WORDS, IMPORT_WORDS, PALETTE_WORDS } from './editing-copy';
import { paletteApi, swatchRowOps } from '@/lib/canvas/palette-extract';
import { CutoutBar } from './CutoutBar';
import { ChosenItem, EditorToast, EmptyPage, GapMarks, TurnBadge, type Said } from './EditorAids';
import { EDITOR_WORDS } from './ergonomics-copy';
import { LayerList } from './LayerList';
import { BarButton, MoodboardTopBar, type SaveState } from './MoodboardTopBar';
import { NoteSheet, NotesSummarySheet } from './NoteSheets';
import { PeopleSheet } from './PeopleSheet';
import { designerOn } from '../ai-workspace/designer-model';
import { PinnedSheets } from './PinnedSheet';
import { PlanThisSheet } from './PlanThisSheet';
import { LivePage } from './LivePage';
import { ScenePage } from './SceneView';
import {
  guideOnScreen,
  smartSnap,
  type SmartGap,
  type SmartGuide,
} from '@/lib/canvas/smart-guides';

/** The sheets drawn with `CanvasSheet`: on a tablet they stand beside the canvas. */
const BESIDE: ReadonlySet<string> = new Set([
  'layers',
  'comments',
  'versions',
  'templates',
  'plan',
  'add',
  'arrange',
  'colour',
  'note',
  'people',
  'summary',
]);

/** The turn handle sits this far above the item; both handles are drawn this big. */
const ROTATE_GAP = 32;
const KNOB = 16;

/**
 * G-17 (09_CANVAS sections 3, 9, 13, 14, 15): a canvas on the phone. The same scene model and op
 * batches as the web (`@tatva/core` `scene`, `/canvas/documents`). One finger pans the empty canvas or
 * moves the selected item; two fingers zoom (or resize the selected item); tap selects; long press
 * adds to the selection; the corner handle resizes and the round handle rotates (15 degree snap).
 * The gesture rules are the A4 editor's: 4 pt tap slop, 24 pt edge guard, 44 pt handles. Gestures run
 * on the JS thread (`runOnJS(true)`, TD-55): no Reanimated in this step.
 */
type Tool = 'select' | 'frame' | 'text' | 'note';
/** The save line in the header, in the board editor's words; a conflict has its own dialog. */
const STATUS: Record<'saved' | 'unsaved' | 'saving' | 'offline' | 'conflict', TopStatus> = {
  saved: 'Saved',
  unsaved: 'Saving',
  saving: 'Saving',
  offline: 'Saved on this phone',
  conflict: null,
};
const TOOLS: { tool: Tool; label: string; icon: IconName }[] = [
  { tool: 'select', label: 'Select', icon: 'select' },
  { tool: 'frame', label: 'Frame', icon: 'frame' },
  { tool: 'text', label: 'Text', icon: 'text' },
  { tool: 'note', label: 'Note', icon: 'sticky' },
];
const SIZE: Record<Exclude<Tool, 'select'>, [number, number]> = {
  frame: [800, 600],
  text: [240, 40],
  note: [200, 200],
};

export function CanvasScreen({
  id,
  openPlan = false,
  nameFirst = false,
  assistFirst = false,
  thread,
}: {
  id: string;
  /** SMC-26: a link asked for "Plan this"; opened once, for someone who may edit. */
  openPlan?: boolean;
  /** MB-01: a blank moodboard opens on its name. */
  nameFirst?: boolean;
  /** MB-08: a moodboard started "With Tatva AI" opens on the Tatva AI brief. Nothing is asked yet. */
  assistFirst?: boolean;
  /** MB-07: a notice about a comment opens the moodboard on that thread. */
  thread?: string;
}) {
  const features = useFeatures();
  const phoneBoards = featureOn(features, 'smc_phone_boards');
  const templates = phoneBoards && featureOn(features, 'smc_templates');
  const planThis =
    phoneBoards && featureOn(features, 'board_brief') && featureOn(features, 'plan_generation');
  // SMC-15: large tools, a small toolbar by the selection and the tablet layout. Off: none of it.
  // MB-04: the moodboard editor: its own bars, panels that slide over the page, every item's layers
  // and numbers, fingers that take the item they touch. It stands on SMC-15's layout.
  const ergonomics = featureOn(features, 'mvx_moodboard_editing');
  const polish = ergonomics || featureOn(features, 'smc_canvas_polish');
  const [snapOn, setSnapOn] = useState(true);
  // MB-03: one Add sheet (saved ideas, products, my photos, the project, camera).
  const importsOn = featureOn(features, 'mvx_moodboard_imports');
  const cutoutOn = ergonomics && importsOn && featureOn(features, 'mvx_moodboard_cutout');
  const interior = featureOn(features, 'canvas_interior_tools');
  // MB-05: "Colours from this photo" adds the photo's measured colours as swatches under it.
  const paletteOn = featureOn(features, 'mvx_moodboard_palette');
  // MB-06: "What is on this moodboard" lists the real products, with the size in words and no price.
  // MB-09: Present is offered beside Share, in the strip under the title.
  const shareOn = featureOn(features, 'mvx_moodboard_share');
  // MB-07: notes with a line to an item, comment pins, who can open this, notes for the professional.
  const notesOn = featureOn(features, 'mvx_moodboard_notes');
  const commentsOn = notesOn && featureOn(features, 'canvas_comments');
  const peopleOn = notesOn && featureOn(features, 'canvas_sharing');
  // AI-07: the page's pictures and colours lead a room redesign; the same gate as in People.
  const roomOn = featureOn(features, 'mvx_ai_references') && designerOn(features);
  const [commentsAt, setCommentsAt] = useState<CommentsAt>(
    thread ? { on: 'thread', id: thread } : { on: 'all' },
  );
  const [showResolved, setShowResolved] = useState(false);
  const [guides, setGuides] = useState<SmartGuide[]>([]);
  const [gaps, setGaps] = useState<SmartGap[]>([]);
  /** The angle to show while two fingers turn an item. */
  const [turn, setTurn] = useState<number | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  /** How far up the screen the open panel reaches, and the height of the bar it covers first. */
  const [sheetHeight, setSheetHeight] = useState(0);
  const [footHeight, setFootHeight] = useState(0);
  const c = useCanvasDoc(id, phoneBoards, ergonomics);
  const offline = useIsOffline();
  /** SMC-26: the link's "Plan this" has been answered. */
  const [planOpened, setPlanOpened] = useState(false);
  const [notice, setNotice] = useState('');
  const [chosen, setSelected] = useState<string[]>([]);
  /** Moves the view to what was just added; set further down, once the view is known. */
  const bringIntoView = useRef<
    (all: readonly scene.SceneElement[], roots: readonly scene.SceneElement[]) => void
  >(() => undefined);
  /** MB-03: what the server placed becomes one undo step, is chosen, and can be taken back at once. */
  function showAdded(results: CanvasOpResult[], text: string) {
    const all = mergeResults(results);
    const step = all && c.added(all);
    if (!all || !step) return;
    const ids = new Set(all.elements.map((e) => e.id));
    const roots = all.elements.filter((e) => !ids.has(e.parent_id ?? ''));
    setSelected(roots.map((e) => e.id));
    // What lands beside or below the screen is brought into view, or it looks as if nothing came.
    bringIntoView.current(all.elements, roots);
    setSaid({
      text,
      ms: 3000,
      onUndo: () => {
        if (!c.undoStep(step)) return;
        setSelected([]);
        AccessibilityInfo.announceForAccessibility(IMPORT_WORDS.undone);
      },
    });
  }
  // SMC-06 (F-73): a photo that did not finish is sent again when the canvas opens or comes back.
  const uploads = useCanvasUploads(id, phoneBoards && c.canEdit && !offline, (r) => {
    if (importsOn) {
      const e = r.elements[0];
      const at = e ? { x: e.x, y: e.y } : { x: 0, y: 0 };
      return void settleIn(id, [r], c.doc?.scene, at).then((placed) =>
        showAdded(placed, CANVAS_WORDS.upload.placed),
      );
    }
    setNotice(CANVAS_WORDS.upload.placed);
    void c.reload();
  });
  const canCheck = featureOn(features, 'smc_board_check');
  // SMC-04: crop, flip, opacity, copy and paste, behind their own switch.
  const canStyle = featureOn(features, 'smc_canvas_edit');
  const held = useHeld();
  const [cropping, setCropping] = useState<string | null>(null);
  const endCrop = useCallback(() => setCropping(null), []);
  const { lockedAway, apply } = c;
  const lockedSaid = useMemo(
    () => (lockedAway ? { text: EDITOR_WORDS.lockedAway(itemName(lockedAway)) } : null),
    [lockedAway],
  );
  /** An empty change is no change: it must not become an undo step. */
  const applySome = useCallback(
    (ops: scene.SceneOp[]) => {
      if (ops.length) apply(ops);
    },
    [apply],
  );
  const win = useWindowDimensions();
  const [view, setView] = useState<Vp | null>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [sheet, setSheet] = useState<
    | 'layers'
    | 'comments'
    | 'versions'
    | 'check'
    | 'opacity'
    | 'more'
    | 'words'
    | 'rename'
    | 'templates'
    | 'plan'
    | 'elements'
    | 'item'
    | 'move'
    | 'add'
    | 'arrange'
    | 'tools'
    | 'colour'
    | 'note'
    | 'people'
    | 'summary'
    | null
  >(nameFirst ? 'rename' : thread ? 'comments' : null);
  const closeSheet = useCallback(() => setSheet(null), []);
  const addHost = useRef<AddHandle>(null);
  // MB-07: the server says this person may no longer look: opening it again tells them so.
  const comments = useComments(
    id,
    commentsOn,
    sheet === 'comments',
    offline,
    () => void c.reload(),
  );
  const [deleting, setDeleting] = useState<'ask' | 'busy' | 'failed' | null>(null);
  /** What a finger is doing right now: the items follow it, and are saved once on release. */
  const [live, setLive] = useState<scene.SceneElement[]>([]);
  const [present, setPresent] = useState<number | null>(null);
  const drag = useRef<{
    kind: 'pan' | 'move' | 'resize' | 'rotate';
    v: Vp;
    start: Map<string, scene.SceneElement>;
    from: { x: number; y: number };
    /** What this finger moves. */
    ids: string[];
  } | null>(null);
  /** MB-04: two fingers on the chosen item: its size and its angle together, saved once. */
  const twist = useRef<{ el: scene.SceneElement; scale: number; degrees: number } | null>(null);
  /** Where the last tap was, so a second one on the spot reaches the item beneath. */
  /** The last tap: where on the page, and where on the screen. */
  const tapped = useRef<{ x: number; y: number; sx: number; sy: number } | null>(null);
  // Where the chosen item's small bar is, and whether the touch now down began on it. The page
  // hears a press on that bar too, and only after the wait for a second tap, by which time the
  // bar's own button may have moved the page: such a touch is the bar's alone.
  const barAt = useRef<{ left: number; top: number; width: number } | null>(null);
  const onBar = useRef(false);
  /** The guide lines last felt, so one line is one small vibration. */
  const felt = useRef('');
  const pinch = useRef<{ v: Vp; start: Map<string, scene.SceneElement> } | null>(null);
  const insets = useSafeAreaInsets();
  // SMC-06 (F-72): on a tablet a sheet stands beside the canvas, which takes the room that is left.
  // "More options" and the small sheets it opens still cover the canvas, so they take no room.
  const wide = useTwoPane();
  const docked = wide && (phoneBoards || polish);
  const beside = docked && sheet !== null && BESIDE.has(sheet);
  /** SMC-15: the room the canvas really has, once it is on screen. */
  const [room, setRoom] = useState<{ w: number; h: number } | null>(null);
  const area =
    polish && room
      ? room
      : {
          w: win.width - (beside ? SIDE_PANE : 0),
          h: Math.max(1, win.height - 180 - insets.top - insets.bottom),
        };

  const sc = c.doc?.scene;
  // An undo, a restore or somebody else can take a chosen item away.
  const selected = useMemo(() => chosen.filter((i) => sc?.has(i)), [chosen, sc]);
  const hub = useBoardHub({
    id,
    canvas: c,
    offline,
    selected,
    otherOpen: sheet !== null,
    onOpen: closeSheet,
    assistFirst,
  });
  const covered = ergonomics && !docked ? Math.max(0, sheetHeight - footHeight) : 0;
  const v: Vp = useMemo(() => {
    if (!sc) return view ?? { x: 0, y: 0, scale: 1 };
    const at =
      view ??
      fitRect(
        scene.unionRect(
          scene.childrenOf(sc, null).map((e) => ({ x: e.x, y: e.y, w: e.w, h: e.h })),
        ),
        area.w,
        area.h,
      );
    // MB-04 FR-2: above an open panel the chosen items stay in sight. The view itself is not changed,
    // so closing the panel puts the page back where it was.
    if (!covered) return at;
    const chosenAt = scene.unionRect(selected.flatMap((i) => scene.absoluteRect(sc, i) ?? []));
    return chosenAt ? keepInView(at, chosenAt, area.w, Math.max(1, area.h - covered)) : at;
  }, [view, sc, area.w, area.h, covered, selected]);
  useEffect(() => {
    bringIntoView.current = (all, roots) => {
      const now = new Map([...(sc ?? []), ...all.map((e) => [e.id, e] as const)]);
      const at = scene.unionRect(roots.flatMap((e) => scene.absoluteRect(now, e.id) ?? []));
      if (at) setView(keepInView(v, at, area.w, area.h));
    };
  }, [sc, v, area.w, area.h]);
  const shown = useMemo(() => {
    if (!sc || !live.length) return sc;
    const m = new Map(sc);
    for (const e of live) m.set(e.id, e);
    return m;
  }, [sc, live]);
  const visible = useMemo(
    () => (sc ? scene.visibleIds(sc, visibleRect(v, area.w, area.h)) : new Set<string>()),
    [sc, v, area.w, area.h],
  );
  const frames = useMemo(
    () =>
      sc
        ? scene
            .childrenOf(sc, null)
            .filter((e) => e.type === 'frame')
            .sort((a, b) => (Math.abs(a.y - b.y) > 40 ? a.y - b.y : a.x - b.x))
        : [],
    [sc],
  );

  // MB-04 FR-8: changes made without a connection go out by themselves once it is back.
  const stalled = c.doc?.status === 'offline';
  const { retry, reload, meta } = c;
  useEffect(() => {
    if (!ergonomics || offline || !stalled) return;
    if (meta) retry();
    else void reload();
    // Only when the connection comes back, not each time a save fails with one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offline]);

  /** A screen reader's double-tap: chooses what a tap on the item chooses, wherever it lies. */
  const choose = useSteady((itemId: string) => {
    let e = sc?.get(itemId);
    while (sc && e?.parent_id && sc.get(e.parent_id)?.type === 'group') e = sc.get(e.parent_id);
    if (!sc || !e || present !== null) return;
    const edit = c.canEdit && (ergonomics || !offline);
    tapped.current = null;
    if (edit && e.locked) setSaid({ text: EDITOR_WORDS.locked });
    setSelected([e.id]);
    if (edit && importsOn && scene.emptyPlace(sc, e.id)) setSheet('add');
  });
  if (notesOn && c.load === 'missing')
    return (
      <PushedScreen title={EDITOR_WORDS.untitled}>
        <ErrorState title={COMMENT_WORDS.gone} message={COMMENT_WORDS.goneBody} />
      </PushedScreen>
    );
  if (c.load === 'loading' || !c.doc || !sc || !shown)
    return c.load === 'missing' ? (
      <PushedScreen title={EDITOR_WORDS.untitled}>
        <ErrorState title={EDITOR_WORDS.notShared} message={EDITOR_WORDS.notSharedBody} />
      </PushedScreen>
    ) : c.load === 'failed' ? (
      <PushedScreen title={EDITOR_WORDS.untitled}>
        <ErrorState
          title={ergonomics ? EDITOR_WORDS.notOpened : 'This moodboard did not load'}
          message="Check your connection and try again."
          onRetry={() => void c.reload()}
        />
      </PushedScreen>
    ) : (
      <View style={[styles.fill, { paddingTop: insets.top }]}>
        {polish ? (
          <View accessible accessibilityLabel={POLISH_WORDS.loading} testID="canvas-skeleton">
            <Skeleton block={area.h} />
          </View>
        ) : (
          <Skeleton block={area.h} />
        )}
      </View>
    );

  // MB-04 FR-8: without a connection the page can still be changed; it is kept here and sent later.
  const edit = c.canEdit && (ergonomics || !offline);
  // SMC-26: opening the panel only reads the briefs; a plan starts when the member says so.
  if (openPlan && !planOpened && c.meta) {
    setPlanOpened(true);
    if (planThis && edit) setSheet('plan');
  }
  const one = selected.length === 1 ? sc.get(selected[0]!) : undefined;
  const top = () => scene.childrenOf(sc, null).at(-1)?.z ?? 0;
  /** Where new things go: into the chosen empty place of a template, else the middle of the view. */
  const addAt = () => {
    const place = importsOn && one && scene.emptyPlace(sc, one.id);
    const r = place ? scene.absoluteRect(sc, one.id) : null;
    return r ? { x: r.x + r.w / 2, y: r.y + r.h / 2 } : toCanvas(v, area.w / 2, area.h / 2);
  };
  /** MB-07: an item's notes go where it goes. */
  const withNotes = (ids: string[]) => (notesOn ? scene.withCallouts(sc, ids) : ids);
  const noteWords = notesOn && one ? scene.calloutWords(sc, one.id) : null;
  const openComments = (at: CommentsAt) => {
    setCommentsAt(at);
    setSheet('comments');
  };

  /** SMC-09: a finding selects its items and brings them into view. Nothing on the canvas moves. */
  const selectFound = (ids: string[]) => {
    setSheet(null);
    const here = ids.filter((x) => sc.has(x));
    if (!here.length) return setNotice(BOARD_CHECK_WORDS.gone);
    setSelected(here);
    const at = scene.unionRect(here.flatMap((x) => scene.absoluteRect(sc, x) ?? []));
    if (at) setView(fitRect(at, area.w, area.h, 48));
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    AccessibilityInfo.announceForAccessibility(BOARD_CHECK_WORDS.selected(here.length));
  };

  const paste = async () => {
    if (!held || !edit) return;
    const centre = toCanvas(v, area.w / 2, area.h / 2);
    const elements = scene.pasteAt(
      scene.pasteOps(held, () => Crypto.randomUUID(), 0, top()),
      centre,
    );
    const ids = elements.filter((e) => !e.parent_id).map((e) => e.id);
    // Within one canvas nothing about a picture's rights changes, so it is an ordinary edit.
    if (!held.from_document_id || held.from_document_id === id) {
      c.apply(elements.map((element) => ({ op: 'create', element })));
      setSelected(ids);
      return AccessibilityInfo.announceForAccessibility(CANVAS_EDIT.pasted);
    }
    try {
      const r = await canvasDocsApi.paste(id, {
        from_document_id: held.from_document_id,
        elements,
      });
      const left = pasteRefusedLine(r.refused, (x) => pasteName(elements.find((e) => e.id === x)));
      setNotice(left ?? CANVAS_EDIT.pasted);
      if (!r.elements.length) return;
      await c.reload();
      setSelected(ids.filter((x) => r.elements.some((e) => e.id === x)));
    } catch {
      setNotice(CANVAS_EDIT.pasteFailed);
    }
  };

  /**
   * `placed`: the person tapped the spot, so it goes just there. Otherwise a free place nearest the
   * middle of the view. Words and notes belong to the page they are on, as added pictures do.
   */
  const create = (at: { x: number; y: number }, tool: Tool, placed = false) => {
    if (tool === 'select') return;
    const [w, h] = SIZE[tool];
    const space = tool === 'frame' ? null : spaceAt(sc, at);
    const free = space && !placed ? newPlace(sc, space, w, h) : null;
    const spot = free ?? (space?.page ? space.centre : at);
    const page = space?.page;
    const off =
      !!page && placed && (spot.x < 0 || spot.y < 0 || spot.x > page.w || spot.y > page.h);
    const to = off ? at : spot;
    const id2 = Crypto.randomUUID();
    const base = {
      id: id2,
      parent_id: off ? null : free ? free.parent_id : (space?.parent_id ?? null),
      z: (off || !space ? top() : (free ?? space).z) + 1,
      x: Math.round(to.x),
      y: Math.round(to.y),
      w,
      h,
      rotation: 0,
      locked: false,
    };
    const el =
      tool === 'frame'
        ? {
            ...base,
            type: 'frame' as const,
            props: { name: `Frame ${frames.length + 1}`, clip: true, fill: 'white' },
          }
        : tool === 'text'
          ? { ...base, type: 'text' as const, props: { text: 'Text', size: 'm', colour: 'ink' } }
          : { ...base, type: 'sticky' as const, props: { text: 'Note', colour: 'sand' } };
    c.apply([{ op: 'create', element: el }]);
    // The page stays as the person sees it; only an untouched page fits itself to its items.
    setView(v);
    setSelected([id2]);
    setTool('select');
    if (tool !== 'frame') setSheet('words');
    if (free?.beside) setSaid({ text: IMPORT_WORDS.addedBeside(1, 1) });
    AccessibilityInfo.announceForAccessibility(`${tool} added`);
  };

  const box = one ? scene.absoluteRect(sc, one.id) : null;
  const handleUnder = (x: number, y: number) =>
    box && edit && !one!.locked && present === null
      ? handleAt(v, box, { x, y }, ROTATE_GAP, ergonomics ? MINI_TARGET : HANDLE_TARGET)
      : null;
  // The gesture callbacks below run on touch events, not during render; the React compiler rule
  // cannot see that through the gesture-handler builder chain (W0.01; W2.01 owns the canvas).
  /* eslint-disable react-hooks/refs */
  const began = (e: { x: number; y: number }) => {
    const b = barAt.current;
    onBar.current =
      !!b && e.x >= b.left && e.x <= b.left + b.width && e.y >= b.top && e.y <= b.top + MINI_TARGET;
  };
  const tap = Gesture.Tap()
    .runOnJS(true)
    .withTestId('canvas-tap')
    .maxDistance(TAP_SLOP)
    .onBegin(began)
    .onEnd((e) => {
      if (present !== null || onBar.current) return;
      const p = toCanvas(v, e.x, e.y);
      if (tool !== 'select' && edit) return create(p, tool, true);
      if (handleUnder(e.x, e.y)) return;
      if (ergonomics) {
        const under = hitStack(sc, p);
        const was = tapped.current;
        // The same spot, on the page or under the finger: choosing a photo opens a strip below, which
        // moves the page between two taps.
        const again =
          was &&
          Math.min(
            Math.hypot(was.x - p.x, was.y - p.y) * v.scale,
            Math.hypot(was.sx - e.x, was.sy - e.y),
          ) <=
            MINI_TARGET / 2;
        const next = (again ? nextHit(under, one?.id) : under[0]) ?? null;
        tapped.current = { ...p, sx: e.x, sy: e.y };
        if (edit && next && sc.get(next)?.locked) setSaid({ text: EDITOR_WORDS.locked });
        setSelected(next ? [next] : []);
        if (next && hub.openProduct(next)) return;
        // A template's empty place asks what goes in it.
        if (edit && importsOn && next && scene.emptyPlace(sc, next)) setSheet('add');
        return;
      }
      const hit = hitTest(sc, p);
      setSelected(hit ? [hit] : []);
      if (hit) hub.openProduct(hit);
    });
  // MB-04 FR-9: two fingers tapped together fit everything on the page to the screen.
  // With no wait: one finger's tap is held until this one fails, and by default that takes 200 ms
  // more after the finger is up, so choosing an item answered late.
  const fit = Gesture.Tap()
    .runOnJS(true)
    .withTestId('canvas-fit')
    .minPointers(2)
    .maxDelay(0)
    .maxDistance(TAP_SLOP * 4)
    .onEnd(() => {
      if (!ergonomics || present !== null) return;
      setView(null);
      AccessibilityInfo.announceForAccessibility(EDITING_WORDS.fitted);
    });
  const long = Gesture.LongPress()
    .runOnJS(true)
    .withTestId('canvas-long')
    .onBegin(began)
    .onStart((e) => {
      if ((present !== null && commentsOn) || onBar.current) return;
      const p = toCanvas(v, e.x, e.y);
      const hit = hitTest(sc, p);
      if (!hit && commentsOn && c.canComment) {
        tapHaptic();
        return openComments({
          on: 'new',
          anchor: { kind: 'point', x: Math.round(p.x), y: Math.round(p.y) },
          item: null,
        });
      }
      if (hit) setSelected((s) => (s.includes(hit) ? s.filter((x) => x !== hit) : [...s, hit]));
    });
  const pan = Gesture.Pan()
    .runOnJS(true)
    .withTestId('canvas-pan')
    .minDistance(TAP_SLOP)
    .maxPointers(1)
    .onStart((e) => {
      const now = c.settle() ?? sc;
      const sx = e.x - e.translationX;
      const sy = e.y - e.translationY;
      // The edge guard: a drag that starts at the screen edge is the system's, never the canvas's.
      if (sx < EDGE_GUARD || sx > area.w - EDGE_GUARD) return (drag.current = null);
      const from = { x: sx, y: sy };
      if (present !== null) return (drag.current = { kind: 'pan', v, start: now, from, ids: [] });
      const p = toCanvas(v, sx, sy);
      const hit = hitTest(now, p);
      const old = hit && selected.includes(hit) && !now.get(hit)?.locked ? selected : [];
      const handle = handleUnder(sx, sy);
      const taken = !edit || handle ? [] : ergonomics ? grabbed(now, p, selected) : old;
      const ids = withNotes(taken);
      const kind = handle ?? (ids.length ? 'move' : 'pan');
      drag.current = { kind, v, start: now, from, ids };
      felt.current = '';
      if (ergonomics && taken.length && !taken.every((i) => selected.includes(i)))
        setSelected(taken);
      setView(v);
    })
    .onUpdate((e) => {
      const d = drag.current;
      if (!d || present !== null) return;
      if (d.kind === 'pan')
        return setView({ ...d.v, x: d.v.x + e.translationX, y: d.v.y + e.translationY });
      if (d.kind === 'resize' || d.kind === 'rotate') {
        if (!one || !box) return;
        const el = d.start.get(one.id)!;
        return setLive([{ ...el, ...draggedBy(d.kind, el, box, d.v, d.from, e) }]);
      }
      const movers = d.ids.filter((s) => d.start.get(s) && !d.start.get(s)!.locked);
      const snapped = smartSnap(
        d.start,
        movers,
        e.translationX / v.scale,
        e.translationY / v.scale,
        v.scale,
        ergonomics && snapOn,
      );
      const dx = Math.round(snapped.dx);
      const dy = Math.round(snapped.dy);
      setGuides(snapped.guides);
      if (ergonomics) {
        setGaps(snapped.gaps);
        const lines = [
          ...snapped.guides.map((g) => `${g.axis}${g.at}`),
          ...snapped.gaps.map((g) => `gap${g.axis}`),
        ].join();
        if (lines && lines !== felt.current) tapHaptic();
        felt.current = lines;
      }
      setLive(movers.map((s) => d.start.get(s)!).map((s) => ({ ...s, x: s.x + dx, y: s.y + dy })));
    })
    .onFinalize(() => {
      setLive([]);
      setGuides([]);
      setGaps([]);
    })
    .onEnd((e) => {
      const d = drag.current;
      drag.current = null;
      if (present !== null) {
        if (Math.abs(e.translationX) > 60)
          setPresent((n) =>
            Math.max(0, Math.min(frames.length - 1, (n ?? 0) + (e.translationX < 0 ? 1 : -1))),
          );
        return;
      }
      if (d && one && box && (d.kind === 'resize' || d.kind === 'rotate')) {
        const fields = draggedBy(d.kind, d.start.get(one.id)!, box, d.v, d.from, e);
        return void c.apply([{ op: 'update', id: one.id, fields }]);
      }
      if (!d || d.kind !== 'move') return;
      const end = smartSnap(
        d.start,
        d.ids.filter((s) => d.start.get(s) && !d.start.get(s)!.locked),
        e.translationX / v.scale,
        e.translationY / v.scale,
        v.scale,
        ergonomics && snapOn,
      );
      const dx = Math.round(end.dx);
      const dy = Math.round(end.dy);
      if (ergonomics && !dx && !dy) return;
      c.apply(
        d.ids
          .filter((s) => sc.has(s) && !sc.get(s)?.locked)
          .map((s) => ({
            op: 'update',
            id: s,
            fields: { x: d.start.get(s)!.x + dx, y: d.start.get(s)!.y + dy },
          })),
      );
    });
  /** The chosen item, when two fingers came down on it: they change it, anywhere else they zoom. */
  const twistable = (x: number, y: number) => {
    const p = toCanvas(v, x, y);
    const on = box && p.x >= box.x && p.x <= box.x + box.w && p.y >= box.y && p.y <= box.y + box.h;
    return on && edit && one && !one.locked && present === null
      ? { el: one, scale: 1, degrees: 0 }
      : null;
  };
  const showTwist = () => {
    const t = twist.current;
    if (!t) return;
    const next = { ...t.el, ...twisted(t.el, t.scale, t.degrees) };
    setLive([next]);
    setTurn(next.rotation === t.el.rotation ? null : next.rotation);
  };
  /** Size and angle end together, whichever finger leaves first, as one undo step. */
  const settleTwist = () => {
    const t = twist.current;
    twist.current = null;
    setLive([]);
    setTurn(null);
    if (!t || !sc.has(t.el.id)) return;
    const next = twisted(t.el, t.scale, t.degrees);
    const same = (['x', 'y', 'w', 'h', 'rotation'] as const).every((k) => next[k] === t.el[k]);
    if (!same) c.apply([{ op: 'update', id: t.el.id, fields: next }]);
  };
  const rotate = Gesture.Rotation()
    .runOnJS(true)
    .withTestId('canvas-rotate')
    .onStart((e) => {
      twist.current ??= twistable(e.anchorX, e.anchorY);
    })
    .onUpdate((e) => {
      if (!twist.current) return;
      twist.current.degrees = (e.rotation * 180) / Math.PI;
      showTwist();
    })
    .onFinalize(settleTwist);
  const zoom = Gesture.Pinch()
    .runOnJS(true)
    .withTestId('canvas-pinch')
    .onStart((e) => {
      if (ergonomics) twist.current ??= twistable(e.focalX, e.focalY);
      pinch.current = { v, start: sc };
      setView(v);
    })
    .onUpdate((e) => {
      const p = pinch.current;
      if (!p || present !== null) return;
      if (twist.current) {
        twist.current.scale = e.scale;
        return showTwist();
      }
      if (ergonomics) return setView(zoomAt(p.v, e.scale, e.focalX, e.focalY));
      // Two fingers on a selected item resize it; anywhere else they zoom.
      if (edit && one && !one.locked)
        return setLive([
          {
            ...one,
            w: Math.max(8, Math.round(one.w * e.scale)),
            h: Math.max(8, Math.round(one.h * e.scale)),
          },
        ]);
      setView(zoomAt(p.v, e.scale, e.focalX, e.focalY));
    })
    .onFinalize(() => (ergonomics ? settleTwist() : setLive([])))
    .onEnd((e) => {
      const p = pinch.current;
      pinch.current = null;
      if (!ergonomics && p && edit && one && !one.locked) {
        const s = p.start.get(one.id)!;
        c.apply([
          {
            op: 'update',
            id: one.id,
            fields: {
              w: Math.max(8, Math.round(s.w * e.scale)),
              h: Math.max(8, Math.round(s.h * e.scale)),
            },
          },
        ]);
      }
    });
  /* eslint-enable react-hooks/refs */
  // MB-04: the two-finger fit joins only with its switch on, so off is exactly the old arbitration.
  const gestures = Gesture.Race(
    ergonomics ? Gesture.Simultaneous(pan, zoom, rotate) : Gesture.Simultaneous(pan, zoom),
    ergonomics ? Gesture.Exclusive(fit, long, tap) : Gesture.Exclusive(long, tap),
  );

  // The two handles of the one selected item, drawn small inside a 44 pt touch area.
  const abs = one ? scene.absoluteRect(shown, one.id) : null;
  const spots = abs && edit && !one?.locked ? handleSpots(v, abs, ROTATE_GAP) : null;

  const addPhoto = async (from: 'library' | 'camera' = 'library'): Promise<'denied' | void> => {
    const picked = await pickImage(from);
    if (picked === 'denied') return 'denied';
    if (!picked) return;
    if (phoneBoards)
      return void uploads.add(picked, addAt()).catch(() => setNotice(CANVAS_WORDS.upload.failed));
    setNotice('Adding the photo');
    try {
      const up = await uploadFile(picked, 'canvas_asset');
      const centre = toCanvas(v, area.w / 2, area.h / 2);
      const imp = await importPhoto(id, up.fileId, centre);
      setNotice(
        imp
          ? 'Photo added. It shows once it has been checked.'
          : 'The photo could not be added. Try again.',
      );
      if (imp) void c.reload();
    } catch {
      setNotice('The photo could not be added. Try again.');
    }
  };

  const bar = (label: string, icon: IconName, onPress: () => void, disabled = false) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={[styles.barBtn, disabled && styles.dim]}
      hitSlop={8}
    >
      <Icon name={icon} size={20} color={color.textPrimary} />
    </Pressable>
  );

  const words =
    one && (one.type === 'text' || one.type === 'sticky')
      ? typeof one.props.text === 'string'
        ? one.props.text
        : ''
      : null;
  const unlocked = one && !one.locked ? one : null;
  const stack = (to: 'forward' | 'backward') =>
    c.apply(
      selected
        .map((s) => ({ s, z: scene.zFor(sc, s, to) }))
        .filter((x) => x.z !== null)
        .map((x) => ({ op: 'reorder', id: x.s, z: x.z! })),
    );
  const item = (label: string, icon: IconName, onPress: () => void, disabled = false): BarTool => ({
    key: label.toLowerCase().replace(/ /g, '-'),
    label,
    icon,
    onPress,
    disabled,
  });
  const toggleLock = () => {
    const locked = !selected.every((s) => sc.get(s)?.locked);
    // One press leaves them all the same, whatever each was before.
    c.apply(
      selected
        .filter((s) => sc.get(s)!.locked !== locked)
        .map((s) => ({ op: 'update', id: s, fields: { locked } })),
    );
  };
  const duplicate = () => {
    const ops = scene.pasteOps(
      scene.copyToClipboard(sc, selected),
      () => Crypto.randomUUID(),
      16,
      top(),
    );
    c.apply(ops);
    if (!ergonomics) return;
    const made = ops.flatMap((o) => (o.op === 'create' ? [o.element] : []));
    const inside = new Set(made.map((e) => e.id));
    setSelected(made.filter((e) => !inside.has(e.parent_id ?? '')).map((e) => e.id));
  };
  /** MB-04 FR-4: deletes what is not locked, and offers it back. */
  const removeItems = (ids: readonly string[]) => {
    const going = ids.filter((i) => sc.has(i) && !sc.get(i)!.locked);
    if (!going.length) return setSaid({ text: EDITOR_WORDS.locked });
    c.apply(withNotes(going).map((i) => ({ op: 'delete', id: i })));
    setSelected((was) => was.filter((i) => !going.includes(i)));
    const step = c.lastStep();
    const what = going.length === 1 ? itemName(sc.get(going[0]!)!) : `${going.length} items`;
    setSaid({
      text: EDITOR_WORDS.deleted(what),
      onUndo: step
        ? () => {
            if (c.undoStep(step)) AccessibilityInfo.announceForAccessibility(EDITOR_WORDS.undone);
          }
        : undefined,
    });
  };
  const selectionTools: BarTool[] = [
    ...(unlocked && words !== null ? [item('Edit words', 'edit', () => setSheet('words'))] : []),
    ...(canStyle && unlocked && scene.hasPicture(unlocked)
      ? [item(CANVAS_EDIT.crop, 'crop', () => setCropping(unlocked.id), offline)]
      : []),
    ...(paletteOn && one && (one.type === 'image' || one.type === 'product') && one.props.file_id
      ? [
          item(
            PALETTE_WORDS.extract,
            'palette',
            () => {
              setNotice(PALETTE_WORDS.measuring);
              void paletteApi.extract(id, one.id).then(
                (p) => {
                  c.apply(swatchRowOps(one, p.colours, () => Crypto.randomUUID(), top()));
                  setNotice(PALETTE_WORDS.added(p.colours.length));
                },
                () => setNotice(PALETTE_WORDS.failed),
              );
            },
            offline,
          ),
        ]
      : []),
    item('Duplicate', 'duplicate', () =>
      c.apply(
        scene.pasteOps(scene.copyToClipboard(sc, selected), () => Crypto.randomUUID(), 16, top()),
      ),
    ),
    item('Delete', 'delete', () => {
      c.apply(selected.filter((s) => !sc.get(s)?.locked).map((s) => ({ op: 'delete', id: s })));
      setSelected([]);
    }),
    ...(canStyle && unlocked && scene.canFade(unlocked)
      ? [item(CANVAS_EDIT.opacity, 'show', () => setSheet('opacity'))]
      : []),
    ...(canStyle
      ? [
          item(CANVAS_EDIT.copy, 'document', () => {
            hold(scene.copyToClipboard(sc, selected, id));
            setNotice(CANVAS_EDIT.copied);
          }),
        ]
      : []),
    item('Forward', 'arrow-up', () => stack('forward')),
    item('Backward', 'arrow-down', () => stack('backward')),
    item(selected.every((s) => sc.get(s)?.locked) ? 'Unlock' : 'Lock', 'locked', () =>
      c.apply(
        selected.map((s) => ({ op: 'update', id: s, fields: { locked: !sc.get(s)!.locked } })),
      ),
    ),
    ...(ergonomics
      ? [
          item(snapOn ? EDITING_WORDS.snapOff : EDITING_WORDS.snapOn, 'align-centre-vertical', () =>
            setSnapOn((on) => !on),
          ),
        ]
      : []),
    ...(selected.length > 1
      ? [
          item('Align left', 'align-start-horizontal', () =>
            c.apply(alignOps(c.doc!, selected, 'left')),
          ),
          item('Align top', 'align-start-vertical', () =>
            c.apply(alignOps(c.doc!, selected, 'top')),
          ),
        ]
      : []),
    ...(selected.length > 2
      ? [
          item('Spread out', 'align-centre-horizontal', () =>
            c.apply(distributeOps(c.doc!, selected)),
          ),
        ]
      : []),
  ];
  const pageTools: BarTool[] = [
    ...TOOLS.map((t) => ({
      key: t.tool,
      label: t.label,
      icon: t.icon,
      active: tool === t.tool,
      onPress: () => setTool(t.tool),
    })),
    ...(importsOn ? [item(IMPORT_WORDS.add, 'add', () => setSheet('add'), offline)] : []),
    item('Photo', 'image-add', () => void addPhoto(), offline),
    ...(templates
      ? [item(CANVAS_WORDS.templates, 'view-grid', () => setSheet('templates'), offline)]
      : []),
    ...(planThis
      ? [item(CANVAS_WORDS.planThis, 'plan-view', () => setSheet('plan'), offline)]
      : []),
    ...(canStyle && held
      ? [
          item(
            CANVAS_EDIT.paste,
            'add-to-list',
            () => void paste(),
            offline && held.from_document_id !== id,
          ),
        ]
      : []),
  ];

  const target = cropping ? sc.get(cropping) : undefined;
  if (canStyle && edit && scene.hasPicture(target) && !target.locked)
    return (
      <CropMode
        docId={id}
        el={target}
        onCancel={endCrop}
        onApply={(fields) => {
          if (fields) c.apply([{ op: 'update', id: target.id, fields }]);
          endCrop();
        }}
      />
    );

  if (present !== null && frames.length) {
    const f = frames[present]!;
    const pv = fitRect({ x: f.x, y: f.y, w: f.w, h: f.h }, win.width, win.height - 80, 16);
    return (
      <GestureDetector gesture={pan}>
        <View style={[styles.fill, { backgroundColor: PAPER }]}>
          <ScenePage
            at={pv}
            docId={id}
            sc={sc}
            files={c.doc.files}
            selected={[]}
            visible={visible}
            declared={c.declared}
          />
          <View style={styles.presentBar}>
            <Text variant="body">
              Frame {present + 1} of {frames.length}
            </Text>
            {bar(
              'Previous frame',
              'chevron-left',
              () => setPresent(Math.max(0, present - 1)),
              present === 0,
            )}
            {bar(
              'Next frame',
              'chevron-right',
              () => setPresent(Math.min(frames.length - 1, present + 1)),
              present === frames.length - 1,
            )}
            {bar('Leave', 'close', () => setPresent(null))}
          </View>
        </View>
      </GestureDetector>
    );
  }

  const up = CANVAS_WORDS.upload;

  // SMC-15 from here: where the selection is, and the tools drawn round it.
  const onCanvas = scene.unionRect(
    selected.flatMap((s) => scene.absoluteRect(shown ?? sc, s) ?? []),
  );
  const free = selected.filter((s) => !sc.get(s)!.locked);
  const openSheet = (next: NonNullable<typeof sheet>) => {
    // On a phone the sheet covers the lower half, so the selection moves into the upper half first.
    if (polish && !docked && onCanvas)
      setView({
        ...v,
        x: area.w / 2 - (onCanvas.x + onCanvas.w / 2) * v.scale,
        y: area.h / 4 - (onCanvas.y + onCanvas.h / 2) * v.scale,
      });
    setSheet(next);
  };
  const moveBy = (dx: number, dy: number) =>
    c.apply(
      withNotes(free).map((s) => ({
        op: 'update',
        id: s,
        fields: { x: sc.get(s)!.x + dx, y: sc.get(s)!.y + dy },
      })),
    );
  const scaleBy = (by: number) =>
    c.apply(
      free.map((s) => ({
        op: 'update',
        id: s,
        fields: {
          w: Math.max(8, Math.round(sc.get(s)!.w * by)),
          h: Math.max(8, Math.round(sc.get(s)!.h * by)),
        },
      })),
    );
  // What stands by the item, or in Arrange, is not listed again in its menu.
  const IN_ARRANGE = ['forward', 'backward', 'lock', 'unlock', 'snap-on', 'snap-off'];
  const alsoBeside = (t: BarTool) =>
    t.key === 'duplicate' ||
    t.key === 'delete' ||
    (ergonomics &&
      (IN_ARRANGE.includes(t.key) || t.key.startsWith('align-') || t.key === 'spread-out'));
  const allLocked = selected.length > 0 && selected.every((s) => sc.get(s)?.locked);
  const commentTool =
    commentsOn && c.canComment && one
      ? [
          item(COMMENT_WORDS.comment, 'comment', () =>
            openComments({
              on: 'new',
              anchor: { kind: 'element', element_id: one.id },
              item: itemName(one),
            }),
          ),
        ]
      : [];
  const noteTool =
    notesOn && one && one.type !== 'frame' && !noteWords
      ? [item(COMMENT_WORDS.note, 'sticky', () => setSheet('note'))]
      : [];
  const editMini = ergonomics
    ? [
        item(EDITOR_WORDS.duplicate, 'duplicate', duplicate),
        item(EDITOR_WORDS.arrange, 'layers', () => setSheet('arrange')),
        ...(unlocked && (words !== null || noteWords)
          ? [item(EDITOR_WORDS.editWords, 'edit', () => setSheet(noteWords ? 'note' : 'words'))]
          : canStyle && unlocked && !offline && scene.hasPicture(unlocked)
            ? [item(EDITOR_WORDS.crop, 'crop', () => setCropping(unlocked.id))]
            : []),
        item(
          allLocked ? EDITOR_WORDS.unlock : EDITOR_WORDS.lock,
          allLocked ? 'unlocked' : 'locked',
          toggleLock,
        ),
        ...noteTool,
        ...commentTool,
        item(EDITOR_WORDS.remove, 'delete', () => removeItems(selected)),
      ]
    : [
        ...selectionTools.filter(alsoBeside),
        item(POLISH_WORDS.more, 'more', () => openSheet('item')),
      ];
  // Someone who may only comment gets that one tool by the item.
  const mini = edit ? editMini : commentTool;
  const selRect = onCanvas
    ? {
        x: v.x + onCanvas.x * v.scale,
        y: v.y + onCanvas.y * v.scale,
        w: onCanvas.w * v.scale,
        h: onCanvas.h * v.scale,
      }
    : null;
  const pageTool = (key: string) => pageTools.filter((t) => t.key === key);
  const shaping = tool === 'frame' || tool === 'note';
  // ref-3 order. A tool whose own switch is off is not there.
  const insert = [
    ...(templates ? pageTools.filter((t) => t.label === CANVAS_WORDS.templates) : []),
    {
      label: POLISH_WORDS.elements,
      icon: 'shape' as const,
      onPress: () => (shaping ? setTool('select') : setSheet('elements')),
      on: shaping,
    },
    ...pageTool('photo').map((t) => ({ ...t, label: POLISH_WORDS.upload })),
    {
      label: 'Text',
      icon: 'text' as const,
      onPress: () => setTool((was) => (was === 'text' ? 'select' : 'text')),
      on: tool === 'text',
    },
    ...pageTools.filter((t) => t.label === CANVAS_EDIT.paste),
  ];
  const layersTool = {
    label: POLISH_WORDS.layers,
    icon: 'layers' as const,
    onPress: () => openSheet('layers'),
    on: sheet === 'layers',
  };
  const panels = [
    {
      label: POLISH_WORDS.edit,
      icon: 'select' as const,
      onPress: () => setSheet(null),
      on: !sheet,
    },
    layersTool,
    {
      label: 'Comments',
      icon: 'comment' as const,
      onPress: () => setSheet('comments'),
      on: sheet === 'comments',
    },
    {
      label: 'Versions',
      icon: 'history' as const,
      onPress: () => setSheet('versions'),
      on: sheet === 'versions',
    },
  ];
  const toggleSheet = (name: 'layers' | 'colour') => () =>
    setSheet((was) => (was === name ? null : name));
  // MB-04: the five tools of the moodboard editor. Text goes on the page at once, ready to type.
  const middle = (kind: Exclude<Tool, 'select'>) => {
    const p = toCanvas(v, area.w / 2, Math.max(1, area.h - covered) / 2);
    // A page is drawn around the middle; words and notes look for a free place near it.
    return kind === 'frame' ? { x: p.x - SIZE.frame[0] / 2, y: p.y - SIZE.frame[1] / 2 } : p;
  };
  const editorTools = [
    {
      label: EDITOR_WORDS.add,
      icon: 'add' as const,
      onPress: () => {
        if (!importsOn) return setSheet('elements');
        addHost.current?.open();
        startTransition(() => setSheet('add'));
      },
      on: sheet === 'add',
    },
    {
      label: EDITOR_WORDS.layers,
      icon: 'layers' as const,
      onPress: toggleSheet('layers'),
      on: sheet === 'layers',
    },
    {
      label: EDITOR_WORDS.colour,
      icon: 'palette' as const,
      onPress: toggleSheet('colour'),
      on: sheet === 'colour',
    },
    {
      label: EDITOR_WORDS.text,
      icon: 'text' as const,
      onPress: () => create(middle('text'), 'text'),
    },
    {
      label: EDITOR_WORDS.moreTools,
      icon: 'more' as const,
      onPress: () => setSheet(selected.length ? 'item' : 'tools'),
    },
  ];
  const editorBasics = [
    ...(importsOn
      ? []
      : [
          {
            label: EDITOR_WORDS.photo,
            icon: 'image-add' as const,
            onPress: () => void addPhoto(),
            disabled: offline,
          },
        ]),
    {
      label: EDITOR_WORDS.note,
      icon: 'sticky' as const,
      onPress: () => create(middle('note'), 'note'),
    },
    {
      label: EDITOR_WORDS.page,
      icon: 'frame' as const,
      onPress: () => create(middle('frame'), 'frame'),
    },
  ];
  const past = c.doc.history.past.at(-1);
  const future = c.doc.history.future.at(-1);
  const saveState: SaveState = !c.canEdit
    ? c.meta
      ? 'viewing'
      : 'offline'
    : offline
      ? 'offline'
      : c.doc.status === 'conflict'
        ? null
        : c.doc.status === 'offline'
          ? 'waiting'
          : c.doc.status === 'saved'
            ? 'saved'
            : 'saving';
  const empty = edit && tool === 'select' && scene.childrenOf(sc, null).length === 0;
  // MB-08 FR-1: a page with an edge and nothing on it yet is an empty page too.
  const bare = edit && tool === 'select' && ![...sc.values()].some((e) => e.type !== 'frame');
  const suggest = bare && !selected.length ? hub.suggest : undefined;
  const canvas = (
    <GestureDetector gesture={gestures}>
      <View style={[styles.canvas, { backgroundColor: PAPER }]} collapsable={false}>
        <LivePage
          base={sc}
          onPage={c.onPage}
          testID="canvas-page"
          at={{ x: v.x, y: v.y, scale: clampZoom(v.scale) }}
          docId={id}
          sc={shown}
          files={c.doc.files}
          selected={selected}
          scale={v.scale}
          visible={visible}
          declared={c.declared}
          places={edit && importsOn}
          onChoose={choose}
        />
        {spots
          ? (['resize', 'rotate'] as const).map((k) => (
              <View
                key={k}
                pointerEvents="none"
                testID={`canvas-handle-${k}`}
                style={[styles.handle, { left: spots[k].x - KNOB / 2, top: spots[k].y - KNOB / 2 }]}
              />
            ))
          : null}
        {ergonomics && one && selRect && edit ? (
          <ChosenItem
            name={itemName(one)}
            rect={selRect}
            locked={one.locked}
            onMove={moveBy}
            onAct={(what) => {
              if (what === 'delete') return removeItems([one.id]);
              if (what === 'arrange') return setSheet('arrange');
              const ops = stackOps(sc, [one.id], what);
              if (ops.length) c.apply(ops);
            }}
          />
        ) : null}
        <GapMarks gaps={gaps} v={v} />
        {turn !== null && selRect ? (
          <TurnBadge
            degrees={turn}
            at={{ x: selRect.x + selRect.w / 2, y: selRect.y + selRect.h / 2 }}
          />
        ) : null}
        {guides.map((g) => (
          <View
            key={`${g.axis}:${g.at}`}
            pointerEvents="none"
            testID={`canvas-guide-${g.axis}`}
            style={[styles.guide, guideOnScreen(g, v)]}
          />
        ))}
        {scene.childrenOf(sc, null).length === 0 && !(polish && edit) ? (
          <Text variant="body" tone="secondary" style={styles.empty}>
            {edit
              ? 'Nothing here yet. Choose Note or Text below, then tap the page, or add a photo.'
              : 'Nothing here yet.'}
          </Text>
        ) : null}
      </View>
    </GestureDetector>
  );
  return (
    <PinnedSheets.Provider value={ergonomics ? setSheetHeight : null}>
      <DockedSheets.Provider value={docked}>
        <View style={[styles.fill, styles.row]} testID="canvas-screen">
          {ergonomics || importsOn ? <EditorToast said={said} /> : null}
          {ergonomics && c.lockedAway ? <EditorToast said={lockedSaid} /> : null}
          {polish && !ergonomics && wide && edit ? <ToolBar rail tools={insert} /> : null}
          <View style={styles.fill}>
            {ergonomics ? (
              <MoodboardTopBar
                name={c.title ?? EDITOR_WORDS.untitled}
                state={saveState}
                undoWhat={edit && past ? stepLabel(past, sc) : null}
                redoWhat={edit && future ? stepLabel(future, sc) : null}
                readOnly={!c.canEdit}
                onBack={() => router.back()}
                onUndo={c.undo}
                onRedo={c.redo}
                onSay={(text) => setSaid({ text })}
                onMore={() => setSheet('more')}
                extra={
                  commentsOn ? (
                    <BarButton
                      icon="comment"
                      label={comments.unread ? COMMENT_WORDS.commentsNew : COMMENT_WORDS.comments}
                      dot={comments.unread}
                      onPress={() => openComments({ on: 'all' })}
                    />
                  ) : null
                }
              />
            ) : (
              <EditorTopBar
                name={c.title ?? EDITOR_WORDS.untitled}
                status={STATUS[c.doc.status]}
                readOnly={!c.canEdit}
                canUndo={edit && c.doc.history.past.length > 0}
                canRedo={edit && c.doc.history.future.length > 0}
                onDone={() => router.back()}
                onUndo={c.undo}
                onRedo={c.redo}
                onMore={() => setSheet('more')}
              />
            )}
            {offline && ergonomics ? <OwnsOfflineNotice /> : null}
            {offline && !ergonomics ? (
              <>
                <OwnsOfflineNotice />
                <Banner
                  tone="warning"
                  title="You're offline"
                  message={
                    c.doc.pending.length || c.doc.sending.length
                      ? 'Your last change is kept on this phone and is sent when you are back. You can look until then.'
                      : 'You can look at this moodboard. To change it, reconnect.'
                  }
                />
              </>
            ) : null}
            {hub.strip}
            {c.pictureGone ? (
              <Banner
                tone="warning"
                title="That picture is no longer available"
                message="Its owner removed it, so it was not brought back. Nothing else changed."
              />
            ) : null}
            {edit && uploads.stuck ? (
              <Banner
                tone="warning"
                title={up.stuck(uploads.stuck)}
                message={uploads.gone ? up.gone : undefined}
                action={
                  <View style={styles.row}>
                    <Button
                      size="sm"
                      variant="secondary"
                      fullWidth={false}
                      label={uploads.gone ? up.again : up.retry}
                      onPress={() => {
                        if (!uploads.gone) return uploads.retry();
                        uploads.remove();
                        void addPhoto();
                      }}
                    />
                    <Button
                      size="sm"
                      variant="tertiary"
                      fullWidth={false}
                      label={up.remove}
                      onPress={uploads.remove}
                    />
                  </View>
                }
              />
            ) : null}
            {polish ? (
              <View
                style={styles.canvas}
                testID="canvas-area"
                onLayout={(e) => {
                  const { width, height } = e.nativeEvent.layout;
                  if (width && height) setRoom({ w: width, h: height });
                }}
              >
                {canvas}
                {(empty || suggest) && ergonomics ? <EmptyPage onSuggest={suggest} /> : null}
                {(empty || suggest) && !ergonomics ? (
                  <FirstSteps
                    onPhoto={offline ? undefined : () => void addPhoto()}
                    onText={() => create(toCanvas(v, area.w / 2, area.h / 2), 'text')}
                    onSuggest={suggest}
                  />
                ) : null}
                {commentsOn && !live.length ? (
                  <CommentPins
                    pins={pinsOf(sc, comments.threads ?? [], showResolved)}
                    v={v}
                    area={area}
                    onOpen={(p) =>
                      openComments(
                        p.threads.length === 1
                          ? { on: 'thread', id: p.threads[0]!.id }
                          : { on: 'pin', ids: p.threads.map((t) => t.id) },
                      )
                    }
                  />
                ) : null}
                {selRect && mini.length && !(ergonomics && live.length) ? (
                  <MiniBar
                    at={miniBarAt(
                      selRect,
                      { w: area.w, h: Math.max(MINI_TARGET, area.h - covered) },
                      mini.length,
                    )}
                    tools={mini}
                    placeRef={barAt}
                  />
                ) : null}
              </View>
            ) : (
              canvas
            )}
            <View onLayout={(e) => setFootHeight(e.nativeEvent.layout.height)}>
              {cutoutOn && edit ? (
                <CutoutBar
                  docId={id}
                  pictureId={
                    one &&
                    (one.type === 'image' || one.type === 'product') &&
                    c.doc.files.get(one.id)
                      ? one.id
                      : null
                  }
                  offline={offline}
                  onPlaced={(r) => showAdded([r], CUTOUT_WORDS.placed)}
                  onSay={(text) => setSaid({ text })}
                />
              ) : null}
              {notice || uploads.sending ? (
                <Text variant="caption" style={styles.status} accessibilityLiveRegion="polite">
                  {uploads.sending ? up.sending : notice}
                </Text>
              ) : null}
              {polish && edit && tool !== 'select' ? (
                <Text variant="caption" style={styles.status} accessibilityLiveRegion="polite">
                  {POLISH_WORDS.place}
                </Text>
              ) : null}
              {ergonomics ? (
                edit ? (
                  <ToolBar tools={editorTools} />
                ) : null
              ) : polish ? (
                wide ? (
                  <ToolBar tools={panels} />
                ) : edit ? (
                  <ToolBar tools={[...insert, layersTool]} />
                ) : null
              ) : edit ? (
                <CanvasToolbar tools={selected.length ? selectionTools : pageTools} />
              ) : null}
              {ergonomics ? <View style={{ height: insets.bottom }} /> : null}
              {c.doc.status === 'offline' && !offline ? (
                <Banner
                  tone="info"
                  title="Saved on this phone"
                  message="We could not reach Tatva."
                  action={
                    <Button
                      size="sm"
                      variant="secondary"
                      fullWidth={false}
                      label="Retry"
                      onPress={c.retry}
                    />
                  }
                />
              ) : null}
            </View>
          </View>
          <BottomSheet
            visible={sheet === 'more'}
            onClose={() => setSheet(null)}
            title="More options"
          >
            {canCheck ? (
              <ListRow
                title={BOARD_CHECK_WORDS.title}
                onPress={() => setSheet('check')}
                testID="canvas-check"
              />
            ) : null}
            {/* SMC-15: what already stands on the screen as a tool is not listed here again. */}
            {polish && (edit || (wide && !ergonomics)) ? null : (
              <ListRow title="Layers" onPress={() => setSheet('layers')} />
            )}
            {polish && wide && !ergonomics ? null : (
              <>
                {commentsOn && ergonomics ? null : (
                  <ListRow title="Comments" onPress={() => openComments({ on: 'all' })} />
                )}
                <ListRow title="Versions" onPress={() => setSheet('versions')} />
              </>
            )}
            {peopleOn ? (
              <ListRow
                title={PEOPLE_WORDS.title}
                onPress={() => setSheet('people')}
                testID="canvas-people"
              />
            ) : null}
            {roomOn && c.meta?.role === 'owner' ? (
              <ListRow
                title={REFERENCE_COPY.useMoodboard}
                disabled={offline}
                onPress={() => {
                  setSheet(null);
                  router.push({ pathname: '/ai/designer', params: { moodboard: id } });
                }}
                testID="canvas-redesign"
              />
            ) : null}
            {commentsOn ? (
              <ListRow
                title={COMMENT_WORDS.summary}
                onPress={() => setSheet('summary')}
                testID="canvas-notes-summary"
              />
            ) : null}
            {polish && planThis && edit ? (
              <ListRow title={CANVAS_WORDS.planThis} onPress={() => setSheet('plan')} />
            ) : null}
            {polish && !shareOn && !frames.length ? (
              <ListRow title="Present" disabled disabledReason={POLISH_WORDS.noFrames} />
            ) : null}
            {/* With sharing on, Present is in the strip under the title. */}
            {!shareOn && frames.length ? (
              <ListRow
                title="Present"
                onPress={() => {
                  setSheet(null);
                  setPresent(0);
                }}
              />
            ) : null}
            {c.canEdit && !offline ? (
              <ListRow title="Rename" onPress={() => setSheet('rename')} testID="canvas-rename" />
            ) : null}
            {c.meta?.role === 'owner' && !offline ? (
              <ListRow
                title="Delete moodboard"
                onPress={() => {
                  setSheet(null);
                  setDeleting('ask');
                }}
                testID="canvas-delete"
              />
            ) : null}
          </BottomSheet>
          <WordsSheet
            key={`title-${c.meta?.title ?? ''}`}
            visible={sheet === 'rename'}
            title="Rename"
            label="Name"
            max={120}
            initial={c.meta?.title ?? ''}
            onClose={() => setSheet(null)}
            onSave={(title) => {
              setSheet(null);
              canvasDocsApi
                .rename(id, title)
                .then(c.renamed)
                .catch(() => setNotice('The name was not saved. Try again.'));
            }}
          />
          <Dialog
            visible={deleting !== null}
            title="Delete this moodboard?"
            body="It goes away for everyone in the project, with everything on it."
            confirmLabel="Delete"
            submittingLabel="Deleting"
            destructive
            submitting={deleting === 'busy'}
            error={deleting === 'failed' ? 'It was not deleted. Try again.' : undefined}
            onConfirm={() => {
              setDeleting('busy');
              canvasDocsApi
                .remove(id)
                .then(() => router.back())
                .catch(() => setDeleting('failed'));
            }}
            onCancel={() => setDeleting(null)}
          />
          {polish && sheet === 'words' && one && words !== null ? (
            // SMC-15: typed words are kept however the sheet closes.
            <KeptWordsSheet
              key={one.id}
              text={words}
              max={one.type === 'text' ? 5000 : 2000}
              onClose={(text) => {
                setSheet(null);
                if (text !== words)
                  c.apply([
                    { op: 'update', id: one.id, fields: { props: { ...one.props, text } } },
                  ]);
              }}
            />
          ) : null}
          {!polish && one && words !== null ? (
            <WordsSheet
              key={one.id}
              visible={sheet === 'words'}
              title="Your words"
              label="Words"
              max={2000}
              multiline
              initial={words === 'Note' || words === 'Text' ? '' : words}
              onClose={() => setSheet(null)}
              onSave={(text) => {
                setSheet(null);
                if (text !== words)
                  c.apply([
                    { op: 'update', id: one.id, fields: { props: { ...one.props, text } } },
                  ]);
              }}
            />
          ) : null}
          {/* After the canvas and the toolbar, like every sheet here, or they are drawn over it. */}
          {hub.sheets}
          {ergonomics ? (
            <>
              <LayerList
                visible={sheet === 'layers'}
                onClose={closeSheet}
                docId={id}
                sc={sc}
                files={c.doc.files}
                removed={c.sourceGone}
                canEdit={edit}
                selected={selected}
                onSelect={(i) => {
                  setSelected([i]);
                  const at = scene.absoluteRect(sc, i);
                  if (at) setView(centreOn(v, at, area.w, Math.max(1, area.h - covered)));
                }}
                onDelete={(i) => removeItems([i])}
                onLocked={() => setSaid({ text: EDITOR_WORDS.locked })}
                apply={applySome}
              />
              <ArrangeSheet
                visible={sheet === 'arrange'}
                onClose={closeSheet}
                sc={sc}
                selected={selected}
                snap={snapOn}
                onSnap={setSnapOn}
                onDuplicate={duplicate}
                onLock={toggleLock}
                apply={c.apply}
              />
              <ColourSheet
                visible={sheet === 'colour'}
                onClose={closeSheet}
                sc={sc}
                selected={selected.filter((i) => !sc.get(i)?.locked)}
                apply={c.apply}
              />
            </>
          ) : (
            <LayersSheet
              visible={sheet === 'layers'}
              onClose={() => setSheet(null)}
              sc={sc}
              canEdit={edit}
              selected={selected}
              onSelect={(i) => {
                setSelected([i]);
                setSheet(null);
              }}
              apply={c.apply}
            />
          )}
          {canCheck ? (
            <BoardCheckSheet
              visible={sheet === 'check'}
              onClose={() => setSheet(null)}
              docId={id}
              offline={offline}
              onSelect={selectFound}
            />
          ) : null}
          {importsOn && edit ? (
            <AddHost
              ref={addHost}
              visible={sheet === 'add'}
              onClose={() => setSheet(null)}
              docId={id}
              interior={interior}
              inProject={!!c.meta?.project_id}
              centre={addAt()}
              sc={sc}
              offline={offline}
              onAdded={(results, asked) => {
                const n = results.length;
                if (!n) return setSaid({ text: IMPORT_WORDS.noneAdded });
                const beside = leftBeside(results, sc);
                showAdded(
                  results,
                  n < asked
                    ? IMPORT_WORDS.addedSome(n, asked)
                    : beside
                      ? IMPORT_WORDS.addedBeside(n, beside)
                      : IMPORT_WORDS.added(n),
                );
              }}
              onCamera={() => addPhoto('camera')}
              onSuggest={hub.suggest}
            />
          ) : null}
          {canStyle && edit && one && scene.canFade(one) ? (
            <OpacitySheet
              visible={sheet === 'opacity'}
              onClose={() => setSheet(null)}
              el={one}
              onProps={(props) => c.apply([{ op: 'update', id: one.id, fields: { props } }])}
            />
          ) : null}
          {commentsOn ? (
            <CommentsPanel
              visible={sheet === 'comments'}
              onClose={closeSheet}
              docId={id}
              comments={comments}
              at={commentsAt}
              onAt={setCommentsAt}
              itemOf={(t) => {
                const el = t.element_id && !t.orphaned ? sc.get(t.element_id) : undefined;
                return el ? itemName(el) : null;
              }}
              canComment={c.canComment}
              offline={offline}
              showResolved={showResolved}
              onShowResolved={setShowResolved}
            />
          ) : (
            <CommentsSheet
              visible={sheet === 'comments'}
              onClose={() => setSheet(null)}
              docId={id}
              canComment={c.canComment && !offline}
              at={toCanvas(v, area.w / 2, area.h / 2)}
            />
          )}
          {notesOn && sheet === 'note' && one && edit ? (
            <NoteSheet
              key={one.id}
              item={itemName(one)}
              initial={typeof noteWords?.props.text === 'string' ? noteWords.props.text : ''}
              onClose={closeSheet}
              onDone={(text) => {
                setSheet(null);
                const ops = noteWords
                  ? scene.calloutTextOps(sc, one.id, text)
                  : scene.calloutOps(
                      sc,
                      one.id,
                      text,
                      () => Crypto.randomUUID(),
                      scene.childrenOf(sc, one.parent_id).at(-1)?.z ?? 0,
                      itemName(one),
                    );
                applySome(ops);
                const made = noteWords ? null : ops[0];
                if (made?.op === 'create') setSelected([made.element.id]);
              }}
            />
          ) : null}
          {peopleOn && sheet === 'people' ? (
            <PeopleSheet
              docId={id}
              title={c.title ?? EDITOR_WORDS.untitled}
              offline={offline}
              onClose={closeSheet}
            />
          ) : null}
          {commentsOn && sheet === 'summary' ? (
            <NotesSummarySheet
              docId={id}
              projectId={c.meta?.project_id ?? null}
              offline={offline}
              onClose={closeSheet}
            />
          ) : null}
          <VersionsSheet
            visible={sheet === 'versions'}
            onClose={() => setSheet(null)}
            docId={id}
            settled={c.doc.status === 'saved'}
            canEdit={edit}
            onRestored={() => void c.reload()}
          />
          {polish ? (
            <>
              <OverflowMenu
                visible={sheet === 'elements'}
                title={POLISH_WORDS.elements}
                items={
                  ergonomics
                    ? editorBasics
                    : [
                        { label: 'Frame', icon: 'frame', onPress: () => setTool('frame') },
                        { label: 'Note', icon: 'sticky', onPress: () => setTool('note') },
                      ]
                }
                onClose={() => setSheet(null)}
              />
              <OverflowMenu
                visible={sheet === 'tools'}
                title={EDITOR_WORDS.moreTools}
                items={[
                  ...(importsOn ? editorBasics : []),
                  ...pageTools
                    .filter((t) =>
                      [CANVAS_WORDS.templates, CANVAS_WORDS.planThis, CANVAS_EDIT.paste].includes(
                        t.label,
                      ),
                    )
                    .map(({ label, icon, onPress, disabled }) => ({
                      label,
                      icon,
                      onPress,
                      disabled,
                    })),
                  { label: EDITOR_WORDS.fit, icon: 'view-grid', onPress: () => setView(null) },
                ]}
                onClose={() => setSheet(null)}
              />
              <OverflowMenu
                visible={sheet === 'item' && selected.length > 0}
                title={
                  selected.length > 1
                    ? POLISH_WORDS.moreItems(selected.length)
                    : POLISH_WORDS.moreItem
                }
                items={[
                  ...selectionTools
                    .filter((t) => !alsoBeside(t))
                    .map(({ label, icon, onPress, disabled }) => ({
                      label,
                      icon,
                      onPress,
                      disabled,
                    })),
                  {
                    label: POLISH_WORDS.moveResize,
                    icon: 'hand' as const,
                    disabled: !free.length,
                    disabledReason: POLISH_WORDS.lockedItem,
                    onPress: () => setSheet('move'),
                  },
                ]}
                onClose={() => setSheet(null)}
              />
              <MoveSheet
                visible={sheet === 'move' && selected.length > 0}
                onClose={() => setSheet(null)}
                onMove={moveBy}
                onScale={scaleBy}
              />
            </>
          ) : null}
          {sheet === 'templates' ? (
            <FillSheet
              docId={id}
              projectId={c.meta?.project_id ?? null}
              places={scene.hasPlaces(sc)}
              saved={c.doc.status === 'saved'}
              onFilled={c.filled}
              undoable={c.fillUndoable}
              onUndo={c.undo}
              onClose={() => setSheet(null)}
            />
          ) : null}
          {sheet === 'plan' ? (
            <PlanThisSheet
              docId={id}
              projectId={c.meta?.project_id ?? null}
              onClose={() => setSheet(null)}
            />
          ) : null}
          <Dialog
            visible={edit && c.held > 0}
            title={CANVAS_WORDS.restore.title}
            body={CANVAS_WORDS.restore.body}
            confirmLabel={CANVAS_WORDS.restore.yes}
            cancelLabel={CANVAS_WORDS.restore.no}
            onConfirm={c.restore}
            onCancel={c.discard}
            // Android back leaves the question, and the changes, for next time.
            onRequestClose={() => router.back()}
          />
          <Dialog
            visible={c.doc.status === 'conflict'}
            title="This design changed on another device"
            body="Keep your changes, or use the version saved elsewhere."
            confirmLabel="Keep mine"
            cancelLabel="Use theirs"
            onConfirm={() => void c.keepMine()}
            onCancel={() => void c.useTheirs()}
          />
        </View>
      </DockedSheets.Provider>
    </PinnedSheets.Provider>
  );
}

/** One text to write: a note's words, or the canvas's name. The phone could change neither. */
function WordsSheet({
  visible,
  title,
  label,
  max,
  multiline = false,
  initial,
  onClose,
  onSave,
}: {
  visible: boolean;
  title: string;
  label: string;
  max: number;
  multiline?: boolean;
  initial: string;
  onClose: () => void;
  onSave: (text: string) => void;
}) {
  const [text, setText] = useState(initial);
  return (
    <BottomSheet visible={visible} onClose={onClose} title={title}>
      <View style={styles.words}>
        <TextField
          label={label}
          value={text}
          onChangeText={setText}
          multiline={multiline}
          maxLength={max}
          testID="canvas-words"
        />
        <Button
          label="Save"
          disabled={!text.trim()}
          onPress={() => onSave(text.trim())}
          testID="canvas-words-save"
        />
      </View>
    </BottomSheet>
  );
}

async function importPhoto(
  docId: string,
  fileId: string,
  at: { x: number; y: number },
): Promise<boolean> {
  try {
    const { api } = await import('@/lib/api');
    const { CanvasOpResult } = await import('@tatva/contracts');
    await api.request(`/canvas/documents/${encodeURIComponent(docId)}/import`, {
      method: 'POST',
      body: { source: 'file', file_id: fileId, x: Math.round(at.x), y: Math.round(at.y) },
      schema: CanvasOpResult,
      screenId: 'B-04',
    });
    return true;
  } catch {
    return false;
  }
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: color.bgPage },
  row: { flexDirection: 'row' },
  words: { gap: space[16] },
  status: { paddingHorizontal: space[16], paddingVertical: space[4] },
  canvas: { flex: 1, overflow: 'hidden' },
  barBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.float,
  },
  dim: { opacity: 0.4 },
  // MB-04: a smart guide, one hairline in the selection colour.
  guide: { position: 'absolute', backgroundColor: color.borderSelected },
  handle: {
    position: 'absolute',
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
    borderWidth: 2,
    borderColor: color.borderSelected,
    backgroundColor: color.surfaceRaised,
  },
  empty: {
    position: 'absolute',
    top: '45%',
    alignSelf: 'center',
    textAlign: 'center',
    paddingHorizontal: space[24],
  },
  presentBar: {
    position: 'absolute',
    bottom: space[16],
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[8],
    backgroundColor: color.surfaceRaised,
    borderRadius: radius.float,
    paddingHorizontal: space[12],
  },
});
