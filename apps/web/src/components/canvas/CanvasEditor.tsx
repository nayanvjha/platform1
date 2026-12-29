'use client';

import { scene } from '@tatva/core';
import {
  BOARD_CHECK_WORDS,
  CANVAS_EDIT_WORDS,
  ErrorEnvelope,
  OUTPUT_LEVEL_LABELS,
  pasteName,
  pasteRefusedLine,
  type CanvasElement,
  type CanvasImport,
  type CanvasImportTab,
  type CanvasOp,
  type CanvasTemplate,
  type CanvasThread,
  type DeclaredAi,
} from '@tatva/contracts';
import { Icon } from '@tatva/icons/web';
import type { IconName } from '@tatva/icons';
import type Konva from 'konva';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { webEvent } from '@/lib/web-events';
import {
  canvasFileSrc,
  applyTemplate,
  importInto,
  listThreads,
  pasteInto,
  pictureFocus,
  readDocument,
  sendOps,
  uploadCanvasAsset,
} from './canvas-client';
import { CommentsPanel, type Anchor } from './CommentsPanel';
import { BoardCheckPanel } from './BoardCheckPanel';
import { BoardBriefPanel, COPIED_WARNING, GENERATED_LABEL } from './BoardBriefPanel';
import { CanvasSkeleton, FirstSteps, keyWords, SidePanel, type RightTab } from './CanvasPolish';
import { CropOverlay, type CropPlace } from './CropOverlay';
import { ExportDialog } from './ExportDialog';
import { AssistDialog } from './AssistDialog';
import { colourRowOps, PaletteDialog, RecolourBar, recoloured } from './PaletteDialog';
import { ModalBox } from './ModalBox';
import { MoodboardListDialog } from './MoodboardListDialog';
import { NoteOnItemDialog } from './NoteOnItemDialog';
import { NotesDialog } from './NotesDialog';
import { ImportPanel, importFailureWords, type PlaceFailure } from './ImportPanel';
import { avatarRow, STATUS_WORDS, useRealtimeCanvas } from './realtime';
import {
  axisLock,
  dragDuplicateOps,
  GRID_STEP,
  gridLines,
  marqueeSelect,
  normRect,
  titleBlockOps,
  snapTargets,
} from './geometry';
import {
  hiddenClosure,
  toggleHiddenOps,
  withoutHidden,
  declaredLabel,
  tatvaAiBadge,
} from './layers';
import { LayersPanel } from './LayersPanel';
import { TemplatesPanel } from './templates/TemplatesPanel';
import { FramePageSize } from './templates/PageSizeTiles';
import { filled, hasPlaces, pageOps } from './templates/template-model';
import {
  pendingWriter,
  readPending,
  restore,
  shouldOffer,
  type PendingRecord,
} from './pending-store';
import { productIdOf, ProductSheet } from './ProductSheet';
import { SelectionBar } from './SelectionBar';
import { ShareDialog } from './ShareDialog';
import { VersionsPanel } from './VersionsPanel';
import {
  beginSave,
  change,
  conflicted,
  dropRefused,
  fromServer,
  importStep,
  keepMine,
  keepTheirs,
  liveSaveWords,
  redoStep,
  retryDelay,
  SAVE_DEBOUNCE_MS,
  ITEM_LOCKED,
  PICTURE_GONE,
  SAVE_WORDS,
  saveFailed,
  saved,
  undoStep,
  type DocState,
} from './doc-state';
import {
  clampZoom,
  commandFor,
  SHORTCUT_ROWS,
  type CanvasCommand,
  type CanvasTool,
} from './keyboard';
import editStyles from './canvas-edit.module.css';
import styles from './canvas.module.css';
import polished from './polish.module.css';

/**
 * G-13 (09_CANVAS sections 3 to 7): the Creative Canvas editor on the web. Konva draws the scene
 * (imperative stage; `react-konva` needs a newer React than the app's); the model is `@tatva/core`
 * `scene`. Tools on the rail with tooltips, the keyboard map with menu equivalents, a context menu,
 * an outline for keyboard and screen-reader users, snapping guides, undo and redo, and saving as op
 * batches about 1 s after the last change. Viewport culling: only images on screen load the display
 * picture; the rest load the thumbnail. AI pictures keep a "Made with Tatva AI" badge.
 */
const TOOLS: { tool: CanvasTool; label: string; icon: IconName; key: string }[] = [
  { tool: 'select', label: 'Select', icon: 'select', key: 'V' },
  { tool: 'hand', label: 'Hand (pan)', icon: 'hand', key: 'H' },
  { tool: 'frame', label: 'Frame', icon: 'frame', key: 'F' },
  { tool: 'text', label: 'Text', icon: 'text', key: 'T' },
  { tool: 'sticky', label: 'Sticky note', icon: 'sticky', key: 'N' },
  { tool: 'rectangle', label: 'Rectangle', icon: 'shape', key: 'R' },
  { tool: 'ellipse', label: 'Ellipse', icon: 'shape', key: 'O' },
  { tool: 'line', label: 'Line', icon: 'connector', key: 'L' },
  { tool: 'arrow', label: 'Arrow', icon: 'connector', key: 'Shift+L' },
];

const COMMENT_TOOL = {
  tool: 'comment' as const,
  label: 'Comment',
  icon: 'comment' as IconName,
  key: 'C',
};

const COLOUR_VAR = {
  ink: '--tv-text-primary',
  muted: '--tv-text-secondary',
  accent: '--tv-color-brand',
  sage: '--tv-color-forest-hover',
  clay: '--tv-color-gold-deep',
  sand: '--tv-color-chalk-2',
  sky: '--tv-color-dark-info',
  rose: '--tv-color-err-soft',
  white: '--tv-surface-card',
  inverse: '--tv-surface-inverse',
  onInverse: '--tv-text-on-inverse',
} as const satisfies Record<string, string>;
/** A design token's current value (light or dark theme), read from the page. */
const tok = (name: string) =>
  typeof document === 'undefined'
    ? ''
    : getComputedStyle(document.documentElement).getPropertyValue(name).trim();
/** A canvas colour name (props) resolved through the token map; `fallback` is another colour name. */
const colour = (name: unknown, fallback: keyof typeof COLOUR_VAR) => {
  if (name === 'none') return 'transparent';
  // MB-05: a recoloured item holds the palette's own hex.
  if (typeof name === 'string' && scene.HEX_COLOUR.test(name)) return name;
  const key = (
    typeof name === 'string' && name in COLOUR_VAR ? name : fallback
  ) as keyof typeof COLOUR_VAR;
  return tok(COLOUR_VAR[key]) || 'transparent';
};
/** Every named canvas colour as it looks now, for a recolour to measure from. */
const namedHexes = () =>
  Object.fromEntries(
    (Object.keys(COLOUR_VAR) as (keyof typeof COLOUR_VAR)[]).map((n) => [n, colour(n, n)]),
  );
/** Type sizes from the tokens, in pixels. */
const typePx = (name: string, fallback: string) =>
  parseFloat(tok(name) || tok(fallback)) || parseFloat(tok('--tv-type-body-size')) || 0;
const TYPE = {
  caption: '--tv-type-caption-size',
  body: '--tv-type-body-size',
  title: '--tv-type-title-2-size',
};

const DEFAULT_SIZE: Record<string, [number, number]> = {
  frame: [800, 600],
  text: [240, 40],
  sticky: [200, 200],
  rectangle: [200, 140],
  ellipse: [200, 140],
  line: [200, 0],
  arrow: [200, 0],
};
/** Konva nodes whose opacity is the item's own; marks and credits are never among them. */
const FADES = 'fades';

/** A new item of a tool: its place, its first size, on top of the rest. */
const newItem = (tool: CanvasTool, at: { x: number; y: number }, sc: scene.Scene) => {
  const [w, h] = DEFAULT_SIZE[tool] ?? [200, 140];
  return {
    id: crypto.randomUUID(),
    parent_id: null,
    z: (scene.childrenOf(sc, null).at(-1)?.z ?? 0) + 1,
    x: at.x,
    y: at.y,
    w,
    h,
    rotation: 0,
    locked: false,
  };
};
const newText = (at: { x: number; y: number }, sc: scene.Scene) => ({
  ...newItem('text', at, sc),
  type: 'text' as const,
  props: { text: 'Text', size: 'm', colour: 'ink' },
});
const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** The keyboard never changes while the page is open. */
const noChange = () => () => undefined;
/** SMC-15 (ref-3): the two ways to point stand in the top bar, beside undo and zoom. */
const POINTERS = (t: { tool: CanvasTool }) => t.tool === 'select' || t.tool === 'hand';

type Menu = { x: number; y: number; ids: string[] } | null;

/** G-15: the collaboration switches the page read (each piece hides while its switch is off). */
export interface CanvasFeatures {
  export?: boolean;
  comments?: boolean;
  sharing?: boolean;
  /** G-16: live editing (needs the realtime service; without it the save path carries on). */
  realtime?: boolean;
  /** Scenario 2 W2.02: Make a brief from a project canvas. */
  boardBrief?: boolean;
  /** Scenario 2 W2.03: Show me this room on an approved brief (`features.image_generate`). */
  roomImage?: boolean;
  /** Scenario 2 W2.04: Plan this on an approved brief (`features.plan_studio`). */
  planThis?: boolean;
  /** AI3-12: ask a professional why after a saved version (`features.dataset_signals`). */
  revisionReasons?: boolean;
  /** SMC-09: Check this board (`features.smc_board_check`). */
  boardCheck?: boolean;
  /** SMC-04: crop, flip, opacity and paste between canvases (`features.smc_canvas_edit`). */
  edit?: boolean;
  /** SMC-02: templates, page sizes and fill from a board (`features.smc_templates`). */
  templates?: boolean;
  /** SMC-15: the polished chrome (`features.smc_canvas_polish`). Off: the editor as it was. */
  polish?: boolean;
  /** MB-09: page shapes, a footer and the product list in the export (`features.mvx_moodboard_share`). */
  share?: boolean;
  /** AI-07 (`mvx_ai_references`): "Redesign my room with this moodboard" in the share dialog. */
  redesign?: boolean;
  /** MB-06 (`features.mvx_moodboard_products`): the list of real products on the moodboard. */
  products?: boolean;
  /** MB-07 FR-6 with HZ-08 and HZ-09: the notes can start an enquiry to a saved professional. */
  enquiry?: boolean;
  /** MB-05 (`features.mvx_moodboard_palette`): palettes, finishes and recolour. */
  palette?: boolean;
  /** MB-08 (`features.mvx_moodboard_assist`): "Suggest with Tatva AI". */
  assist?: boolean;
  /** MB-07 (`features.mvx_moodboard_notes`): notes for the professional. */
  notes?: boolean;
  /** PS-02 (`features.mvx_plan_scale_gate`): a plan never scaled is placed without sizes. */
  scaleGate?: boolean;
}

export function CanvasEditor({
  id,
  interior = false,
  openBrief = false,
  openAssist = false,
  features = {},
}: {
  id: string;
  interior?: boolean;
  /** SMC-26: a link asked for the board brief. Opening it this way changes nothing. */
  openBrief?: boolean;
  /** MB-08: started "With Tatva AI", so its brief is open first. */
  openAssist?: boolean;
  features?: CanvasFeatures;
}) {
  const router = useRouter();
  const host = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<Konva.Stage | null>(null);
  const stageBox = useRef<HTMLDivElement | null>(null);
  const layerRef = useRef<Konva.Layer | null>(null);
  const trRef = useRef<Konva.Transformer | null>(null);
  const guidesRef = useRef<Konva.Layer | null>(null);
  const konva = useRef<typeof Konva | null>(null);
  const images = useRef(new Map<string, HTMLImageElement>());
  // G-14 gap: product cards whose product left the catalogue or whose picture was withdrawn.
  const notices = useRef(
    new Map<string, 'product_retired' | 'picture_withdrawn' | 'source_removed'>(),
  );
  /** SMC-07 C: what each picture's own file said about AI, by file, as of the last read. */
  const declared = useRef<ReadonlyMap<string, DeclaredAi>>(new Map());
  const [declaredByFile, setDeclaredByFile] = useState<ReadonlyMap<string, DeclaredAi>>(new Map());
  const [doc, setDoc] = useState<DocState | null>(null);
  const docRef = useRef<DocState | null>(null);
  const [meta, setMeta] = useState<{
    title: string;
    role: string;
    project_id: string | null;
  } | null>(null);
  const [failed, setFailed] = useState(false);
  const [tool, setTool] = useState<CanvasTool>('select');
  const [selected, setSelected] = useState<string[]>([]);
  const [zoom, setZoom] = useState(1);
  const [grid, setGrid] = useState(false);
  const [snapOn, setSnapOn] = useState(true);
  const [sheet, setSheet] = useState(false);
  const [menu, setMenu] = useState<Menu>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [announce, setAnnounce] = useState('');
  const [adding, setAdding] = useState(false);
  /** SMC-15: where the Add panel opens, and whether Layers is open on a narrow window. */
  const [firstTab, setFirstTab] = useState<CanvasImportTab | undefined>();
  const [layersOpen, setLayersOpen] = useState(false);
  const mac = useSyncExternalStore(noChange, isMac, () => false);
  const polish = !!features.polish;
  /** G-15: the right-hand panel (Add, Comments, Versions) and the dialogs. */
  const [side, setSide] = useState<
    'comments' | 'versions' | 'brief' | 'check' | 'templates' | null
  >(openBrief && features.boardBrief ? 'brief' : null);
  /** The brief is open because a link said so, not because the member pressed the button. */
  const [byLink, setByLink] = useState(openBrief);
  /** SMC-02: the history as the last fill left it; the panel's Undo is offered only while it is. */
  const [filledAt, setFilledAt] = useState<scene.History | null>(null);
  /** MB-07: the item a note is being written for. */
  const [noting, setNoting] = useState<string | null>(null);
  /** MB-06 FR-2: the product whose sheet is open, while it is the one selected. */
  const [productAt, setProductAt] = useState<string | null>(null);
  const [dialog, setDialog] = useState<
    'export' | 'share' | 'list' | 'notes' | 'palette' | 'assist' | null
  >(openAssist && features.assist ? 'assist' : null);
  /** MB-05: a recolour being looked at; drawn over the document, never saved until Apply. */
  const [tint, setTint] = useState<{ name: string; colours: scene.PaletteColour[] } | null>(null);
  const [threads, setThreads] = useState<CanvasThread[]>([]);
  const [unread, setUnread] = useState(0);
  const [pending, setPending] = useState<Anchor | null>(null);
  const [focusThread, setFocusThread] = useState<string | null>(null);
  const pinsRef = useRef<Konva.Layer | null>(null);
  const presenceRef = useRef<Konva.Layer | null>(null);
  /** G-14 Present mode: the frames in reading order and the one on screen. */
  const [present, setPresent] = useState<{ frames: string[]; at: number } | null>(null);
  const space = useRef(false);
  /** G-14 fix: true once Konva has loaded, so the drawing and pointer effects run after it (a load race in G-13). */
  const [stageReady, setStageReady] = useState(false);
  /** G-13 gap close: the grid and marquee layers, and kept changes. */
  const gridRef = useRef<Konva.Shape | null>(null);
  const marqueeRef = useRef<Konva.Layer | null>(null);
  /** When a marquee ended: the click that follows it must not clear the selection. */
  const suppressClick = useRef(0);
  const marqueeFrom = useRef<{ x: number; y: number } | null>(null);
  /** Where each dragged node started (the transformer drags the whole selection) and the lead node. */
  const dragFrom = useRef<{ lead: string | null; at: Map<string, { x: number; y: number }> }>({
    lead: null,
    at: new Map(),
  });
  /** SMC-04: the picture being cropped, where it is on the page, and the note after a paste. */
  const [cropping, setCropping] = useState<{
    id: string;
    src: string;
    start: scene.CropStart;
    place: CropPlace;
    focus: scene.FocusBox | null;
  } | null>(null);
  const [pasteNote, setPasteNote] = useState<string | null>(null);
  /** Opens crop mode from the drawing and the menu, which are set up before it is defined. */
  const openCrop = useRef<(elementId: string) => Promise<void>>(() => Promise.resolve());

  /** Unsaved changes found on this device at load, waiting for Restore or Discard. */
  const [offer, setOffer] = useState<PendingRecord | null>(null);
  /** Writes to the device begin once the load has decided about kept changes. */
  const [keepReady, setKeepReady] = useState(false);

  const update = useCallback((fn: (s: DocState) => DocState) => {
    const cur = docRef.current;
    if (!cur) return;
    const next = fn(cur);
    docRef.current = next;
    setDoc(next);
  }, []);
  const apply = useCallback((ops: scene.SceneOp[]) => update((s) => change(s, ops)), [update]);

  // Load.
  useEffect(() => {
    let live = true;
    // Kept changes are looked up alongside the read; a device store that never answers counts as none.
    const keptRead = Promise.race([
      readPending(id),
      new Promise<null>((done) => setTimeout(() => done(null), 1500)),
    ]);
    void Promise.all([readDocument(id), keptRead]).then(([r, kept]) => {
      if (!live) return;
      if (!r.ok) return setFailed(true);
      const s = fromServer(r.data.document.version, r.data.elements);
      notices.current = new Map((r.data.notices ?? []).map((n) => [n.element_id, n.reason]));
      declared.current = new Map((r.data.declared_ai ?? []).map((d) => [d.file_id, d.value]));
      setDeclaredByFile(declared.current);
      docRef.current = s;
      setDoc(s);
      setMeta({
        title: r.data.document.title,
        role: r.data.document.role,
        project_id: r.data.document.project_id,
      });
      const editable = r.data.document.role === 'owner' || r.data.document.role === 'editor';
      if (editable && shouldOffer(kept, r.data.document.version)) setOffer(kept);
      else setKeepReady(true);
    });
    return () => {
      live = false;
    };
  }, [id]);

  // G-13 gap close: changes not yet saved are kept on this device (IndexedDB) until they save.
  const keep = useRef<ReturnType<typeof pendingWriter> | null>(null);
  useEffect(() => {
    keep.current = pendingWriter(id);
  }, [id]);
  useEffect(() => {
    if (!keepReady || !doc) return;
    void keep.current?.(doc);
  }, [doc, keepReady]);
  // Hide and show are saved element changes (they undo); a hidden element leaves the selection.
  const onToggleHidden = useCallback(
    (hid: string) => {
      const sc = docRef.current?.scene;
      if (sc) apply(toggleHiddenOps(sc, hid));
    },
    [apply],
  );
  // Hidden here, by undo or by someone else: what is hidden cannot stay selected.
  const hiddenNow = useMemo(() => (doc ? hiddenClosure(doc.scene) : new Set<string>()), [doc]);
  useEffect(() => {
    if (!hiddenNow.size) return;
    // Drops hidden items from the selection only when they are present (W2.01 owns the canvas).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelected((cur) =>
      cur.some((x) => hiddenNow.has(x)) ? cur.filter((x) => !hiddenNow.has(x)) : cur,
    );
  }, [hiddenNow]);

  const canEdit = meta?.role === 'owner' || meta?.role === 'editor';
  const canComment = !!features.comments && (canEdit || meta?.role === 'commenter');
  // Reload threads by bumping `threadTick`; the read lands in a .then.
  const [threadTick, setThreadTick] = useState(0);
  const loadThreads = useCallback(() => setThreadTick((n) => n + 1), []);
  useEffect(() => {
    if (!features.comments) return;
    let live = true;
    void listThreads(id).then((r) => {
      if (!live || !r.ok) return;
      setThreads(r.data.data);
      setUnread(r.data.unread_count);
    });
    return () => {
      live = false;
    };
  }, [id, features.comments, threadTick]);

  // G-16: live editing. Remote changes replace the scene (any local change not yet sent is laid on
  // top and sent next); while live, local ops go to the live document instead of the save path.
  const onRemote = useCallback(
    (els: scene.SceneElement[]) =>
      update((s) => {
        let sc = scene.sceneFrom(els);
        try {
          sc = scene.applyOps(sc, s.pending);
        } catch {
          // A pending op that no longer fits the live scene is dropped.
        }
        return { ...s, scene: sc };
      }),
    [update],
  );
  const rt = useRealtimeCanvas(id, !!features.realtime, onRemote);
  const live = rt.status === 'live';
  useEffect(() => {
    if (!live || !doc?.pending.length || doc.sending.length) return;
    rt.send(doc.pending);
    // W2.01 (AC-04): sent, not saved; "Saved live" waits for the server's acknowledgement.
    update((s) => ({ ...s, pending: [], status: 'saving', retries: 0 }));
  }, [live, doc, rt, update]);
  // Leaving live mode for the save path: what the server holds now, then send the difference (mine wins).
  const wasLive = useRef(false);
  useEffect(() => {
    if (live) {
      wasLive.current = true;
      return;
    }
    if (!wasLive.current || rt.status !== 'paused') return;
    wasLive.current = false;
    void readDocument(id).then((r) => {
      if (!r.ok) return;
      update((s) => {
        const ops = scene.diffScenes(scene.byId(r.data.elements), new Map(s.scene));
        return {
          ...s,
          version: r.data.document.version,
          pending: [...(ops as CanvasOp[])],
          status: ops.length ? 'unsaved' : 'saved',
        };
      });
    });
  }, [live, rt.status, id, update]);

  // Save loop: about 1 s after the last change; retries 2 s, 5 s, 15 s; a conflict waits for the dialog.
  useEffect(() => {
    if (
      live ||
      offer ||
      !doc ||
      !doc.pending.length ||
      doc.sending.length ||
      doc.status === 'conflict' ||
      doc.status === 'offline'
    )
      return;
    const wait = retryDelay(doc) ?? SAVE_DEBOUNCE_MS;
    const t = setTimeout(() => {
      const cur = docRef.current;
      if (!cur) return;
      const { state, batch } = beginSave(cur);
      if (!batch) return;
      docRef.current = state;
      setDoc(state);
      void sendOps(id, batch.base_version, batch.ops).then((r) => {
        if (r.ok) return update((s) => saved(s, r.data.version));
        if (r.status === 409 && r.code === 'CANVAS_VERSION_CONFLICT') {
          const d = r.details as {
            version: number;
            conflicts: { id: string; field: string }[];
            elements: never[];
          };
          // MB-04: someone locked the item first. There is nothing to choose: it stays where it is.
          if (r.details?.reason === 'locked') {
            setPasteNote(ITEM_LOCKED);
            return update((s) => keepTheirs(conflicted(s, d)));
          }
          return update((s) => conflicted(s, d));
        }
        const { element_id, reason } = r.details ?? {};
        if (reason === 'picture_removed' && typeof element_id === 'string') {
          setPasteNote(PICTURE_GONE);
          return update((s) => dropRefused(s, element_id));
        }
        update(saveFailed);
      });
    }, wait);
    return () => clearTimeout(t);
  }, [doc, id, update, live, offer]);

  // Konva stage.
  useEffect(() => {
    let destroyed = false;
    void import('konva').then((mod) => {
      if (destroyed || !host.current) return;
      const K = mod.default;
      konva.current = K;
      const stage = new K.Stage({
        container: host.current,
        width: host.current.clientWidth,
        height: host.current.clientHeight,
      });
      const layer = new K.Layer();
      const guides = new K.Layer({ listening: false });
      const tr = new K.Transformer({
        rotationSnaps: [
          0, 15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180, 195, 210, 225, 240, 255, 270,
          285, 300, 315, 330, 345,
        ],
        keepRatio: false,
      });
      layer.add(tr);
      // G-13 gap close: the grid sits under the elements and draws only the lines on screen.
      const gridLayer = new K.Layer({ listening: false });
      const gridShape = new K.Shape({
        visible: false,
        listening: false,
        sceneFunc: (ctx, shape) => {
          const st = shape.getStage();
          if (!st) return;
          const k = st.scaleX();
          const view = { x: -st.x() / k, y: -st.y() / k, w: st.width() / k, h: st.height() / k };
          const g = gridLines(view, GRID_STEP);
          ctx.beginPath();
          for (const x of g.xs) {
            ctx.moveTo(x, view.y);
            ctx.lineTo(x, view.y + view.h);
          }
          for (const y of g.ys) {
            ctx.moveTo(view.x, y);
            ctx.lineTo(view.x + view.w, y);
          }
          const ink = shape.stroke();
          if (!ink) return;
          ctx.setAttr('strokeStyle', ink);
          ctx.setAttr('lineWidth', 1 / k);
          ctx.stroke();
        },
      });
      gridLayer.add(gridShape);
      gridRef.current = gridShape;
      stage.add(gridLayer);
      stage.add(layer);
      stage.add(guides);
      const marquee = new K.Layer({ listening: false });
      stage.add(marquee);
      marqueeRef.current = marquee;
      // G-15: comment pins sit above the elements; the server export never draws them.
      const pins = new K.Layer();
      stage.add(pins);
      pinsRef.current = pins;
      // G-16: other people's cursors and selections, above the pins.
      const presence = new K.Layer({ listening: false });
      stage.add(presence);
      presenceRef.current = presence;
      stageRef.current = stage;
      layerRef.current = layer;
      trRef.current = tr;
      guidesRef.current = guides;
      const resize = () =>
        host.current &&
        stage.size({ width: host.current.clientWidth, height: host.current.clientHeight });
      window.addEventListener('resize', resize);
      setZoom(stage.scaleX());
      setStageReady(true);
    });
    return () => {
      destroyed = true;
      stageRef.current?.destroy();
    };
  }, []);

  const viewport = useCallback((): scene.Rect => {
    const st = stageRef.current;
    if (!st) return { x: 0, y: 0, w: 1e6, h: 1e6 };
    const s = st.scaleX();
    return { x: -st.x() / s, y: -st.y() / s, w: st.width() / s, h: st.height() / s };
  }, []);

  // Worked out again when the document changes, so Apply never puts back something old.
  const tintPlan = useMemo(
    () =>
      tint && doc ? scene.recolour([...doc.scene.values()], tint.colours, namedHexes()) : null,
    [tint, doc],
  );

  // Draw the scene (rebuilds the nodes on every model change; pan and zoom only move the stage).
  useEffect(() => {
    const K = konva.current;
    const layer = layerRef.current;
    const tr = trRef.current;
    if (!K || !layer || !tr || !doc) return;
    for (const n of layer.getChildren((c) => c !== tr)) n.destroy();
    const visible = scene.visibleIds(doc.scene, viewport());
    const nodes = new Map<string, Konva.Group>();
    // Hidden layers are not drawn, so they are not hit either; they stay in the document.
    const drawn = withoutHidden(tintPlan ? recoloured(doc.scene, tintPlan) : doc.scene);
    dragFrom.current = { lead: null, at: new Map() };
    for (const e of scene.drawOrder(drawn)) {
      const parent = e.parent_id ? nodes.get(e.parent_id) : undefined;
      const g = new K.Group({
        id: e.id,
        x: e.x,
        y: e.y,
        rotation: e.rotation,
        // W2.01 (AC-01): an item inside a frame moves too; its x and y stay relative to the frame.
        // A group's children still move with their group.
        draggable:
          canEdit &&
          !e.locked &&
          tool === 'select' &&
          (!e.parent_id || drawn.get(e.parent_id)?.type === 'frame'),
      });
      if (e.type === 'frame' && e.props.clip !== false)
        g.clipFunc((ctx) => ctx.rect(0, 0, e.w, e.h));
      const p = e.props;
      if (e.type === 'frame') {
        // W2.03: a Tatva AI room picture's frame is dashed and names its level, so it never looks
        // like a reference picture's frame.
        const made = !!p.generated;
        g.add(
          new K.Rect({
            width: e.w,
            height: e.h,
            fill: colour(p.fill, 'white'),
            stroke: colour(made ? 'ink' : 'muted', 'muted'),
            strokeWidth: made ? 2 : 1,
            ...(made ? { dash: [8, 4] } : {}),
          }),
        );
        g.add(
          new K.Text({
            text: made
              ? `${GENERATED_LABEL}, ${OUTPUT_LEVEL_LABELS[1]}`
              : typeof p.name === 'string'
                ? p.name
                : 'Frame',
            y: -18,
            fontSize: typePx(TYPE.caption, TYPE.body),
            fill: colour('muted', 'muted'),
          }),
        );
      } else if (e.type === 'shape') {
        const common = {
          name: FADES,
          opacity: scene.opacityOf(p),
          fill: colour(p.fill, 'sage'),
          stroke: colour(p.stroke, 'ink'),
          strokeWidth: Number(p.stroke_width ?? 1),
        };
        g.add(
          p.shape === 'ellipse'
            ? new K.Ellipse({
                x: e.w / 2,
                y: e.h / 2,
                radiusX: e.w / 2,
                radiusY: e.h / 2,
                ...common,
              })
            : new K.Rect({ width: e.w, height: e.h, ...common }),
        );
      } else if (e.type === 'line') {
        const pts = (p.points as number[]) ?? [0, 0, e.w, e.h];
        const cfg = {
          points: pts,
          stroke: colour(p.stroke, 'ink'),
          strokeWidth: Number(p.stroke_width ?? 2),
          hitStrokeWidth: 12,
        };
        g.add(p.arrow ? new K.Arrow({ ...cfg, fill: cfg.stroke }) : new K.Line(cfg));
      } else if (e.type === 'sticky') {
        g.add(
          new K.Rect({
            width: e.w,
            height: e.h,
            fill: colour(p.colour ?? 'sand', 'sand'),
            shadowBlur: 4,
            shadowOpacity: 0.15,
          }),
        );
        g.add(
          new K.Text({
            text: typeof p.text === 'string' ? p.text : '',
            width: e.w - 16,
            x: 8,
            y: 8,
            fontSize: typePx(TYPE.body, TYPE.body),
            fill: colour('ink', 'ink'),
          }),
        );
      } else if (e.type === 'text') {
        g.add(
          new K.Text({
            name: FADES,
            opacity: scene.opacityOf(p),
            text: typeof p.text === 'string' ? p.text : '',
            width: e.w,
            fontSize:
              p.size === 'l'
                ? typePx(TYPE.title, TYPE.body)
                : p.size === 's'
                  ? typePx(TYPE.caption, TYPE.body)
                  : typePx(TYPE.body, TYPE.body),
            align:
              p.align === 'right'
                ? 'right'
                : p.align === 'centre' || p.align === 'center'
                  ? 'center'
                  : 'left',
            fill: colour(p.colour, 'ink'),
          }),
        );
      } else if (e.type === 'swatch') {
        // G-14: a swatch always carries its name (never colour alone); the hex is the item's own data.
        const hex =
          typeof p.hex === 'string' && /^#[0-9a-f]{6}$/i.test(p.hex)
            ? p.hex
            : colour('sand', 'sand');
        const labelH = Math.min(e.h * 0.35, 56);
        g.add(
          new K.Rect({
            width: e.w,
            height: e.h,
            fill: colour('white', 'white'),
            stroke: colour('muted', 'muted'),
            strokeWidth: 0.5,
          }),
        );
        g.add(
          new K.Rect({
            name: FADES,
            opacity: scene.opacityOf(p),
            width: e.w,
            height: e.h - labelH,
            fill: hex,
          }),
        );
        g.add(
          new K.Text({
            text: typeof p.name === 'string' ? p.name : '',
            x: 8,
            y: e.h - labelH + 6,
            width: e.w - 16,
            fontSize: typePx(TYPE.caption, TYPE.body),
            fill: colour('ink', 'ink'),
          }),
        );
        if (typeof p.family === 'string' && p.family !== p.name)
          g.add(
            new K.Text({
              text: p.family,
              x: 8,
              y: e.h - labelH / 2 + 2,
              width: e.w - 16,
              fontSize: typePx(TYPE.caption, TYPE.body),
              fill: colour('muted', 'muted'),
            }),
          );
      } else if (e.type === 'image' || e.type === 'product' || e.type === 'plan_snapshot') {
        const fid = typeof p.file_id === 'string' ? p.file_id : null;
        // A product card keeps its lower third for the words: name, match label, size. Never a price.
        const card = e.type === 'product';
        const picH = scene.pictureArea(e).h;
        const opacity = scene.opacityOf(p);
        g.add(
          new K.Rect({
            // A faded picture shows the canvas through it, not its own ground.
            visible: card || !fid || opacity === 1,
            width: e.w,
            height: e.h,
            fill: colour(card ? 'white' : 'sand', 'sand'),
            stroke: card ? colour('muted', 'muted') : undefined,
            strokeWidth: card ? 0.5 : 0,
          }),
        );
        if (card) {
          const label = scene.productLabel({
            from: p.from === 'design' ? 'design' : 'catalogue',
            match: (p.match as scene.MatchLabel | undefined) ?? null,
          });
          const notice = notices.current.get(e.id);
          const lines = [
            typeof p.name === 'string' ? p.name : 'Product',
            typeof p.maker === 'string' ? `by ${p.maker}` : null,
            notice ? productNotice(notice) : label,
            typeof p.size_line === 'string' ? p.size_line : null,
          ].filter((x): x is string => !!x);
          lines.forEach((t, i) =>
            g.add(
              new K.Text({
                text: t,
                x: 8,
                y: picH + 6 + i * (typePx(TYPE.caption, TYPE.body) + 6),
                width: e.w - 16,
                fontSize: typePx(i === 0 ? TYPE.body : TYPE.caption, TYPE.body),
                fill: colour(i === 0 ? 'ink' : 'muted', 'ink'),
              }),
            ),
          );
        }
        if (fid) {
          const variant = visible.has(e.id) ? 'display' : 'thumb';
          const key = `${fid}:${variant}`;
          let img = images.current.get(key);
          if (!img) {
            img = new window.Image();
            img.onload = () => layer.batchDraw();
            img.src = canvasFileSrc(id, fid, variant);
            images.current.set(key, img);
          }
          const flip = scene.flipOf(p);
          const node = new K.Image({
            name: FADES,
            image: img,
            width: e.w,
            height: picH,
            opacity,
            x: flip.x ? e.w : 0,
            y: flip.y ? picH : 0,
            scaleX: flip.x ? -1 : 1,
            scaleY: flip.y ? -1 : 1,
          });
          g.add(node);
          const crop = scene.cropOf(p);
          const pic = img;
          // A picture that could not be read cannot be drawn: drawing it would stop the whole layer.
          // A crop is in the file's own pixels, so it is known once the file is here.
          const settle = () => {
            node.visible(pic.naturalWidth > 0);
            if (!crop || !pic.naturalWidth) return;
            const px = scene.cropPixels({ w: pic.naturalWidth, h: pic.naturalHeight }, crop);
            node.crop({ x: px.left, y: px.top, width: px.width, height: px.height });
          };
          settle();
          if (!pic.complete)
            for (const ev of ['load', 'error'])
              pic.addEventListener(
                ev,
                () => {
                  settle();
                  layer.batchDraw();
                },
                { once: true },
              );
        }
        if (typeof p.credit === 'string' && p.credit) {
          const fontSize = typePx(TYPE.caption, TYPE.body);
          if (scene.creditInside(doc.scene, e.id)) {
            const tag = new K.Label({ x: 0, y: e.h });
            tag.add(new K.Tag({ fill: colour('inverse', 'inverse') }));
            const words = new K.Text({
              text: p.credit,
              fontSize,
              padding: parseFloat(tok('--tv-space-4')) || 0,
              fill: colour('onInverse', 'onInverse'),
            });
            // A long name goes onto more lines, never past the picture's edge.
            if (words.width() > e.w) words.width(e.w);
            tag.add(words);
            tag.y(e.h - words.height());
            g.add(tag);
          } else
            g.add(
              new K.Text({
                text: p.credit,
                x: 4,
                y: e.h + 4,
                width: e.w - 8,
                fontSize,
                fill: colour('muted', 'muted'),
              }),
            );
        }
        if (e.type === 'plan_snapshot' && typeof p.title === 'string') {
          g.add(
            new K.Text({
              text: `Plan: ${p.title}`,
              x: 0,
              y: -18,
              fontSize: typePx(TYPE.caption, TYPE.body),
              fill: colour('muted', 'muted'),
            }),
          );
        }
        if (p.made_with_ai) {
          const tag = new K.Label({ x: 8, y: 8 });
          tag.add(new K.Tag({ fill: colour('inverse', 'inverse'), cornerRadius: 4 }));
          tag.add(
            new K.Text({
              // W1.01: the level words with the mark, as in the exports and share pages; W2.03: a room
              // picture from the board brief says Tatva AI concept.
              text: tatvaAiBadge(p),
              fontSize: typePx(TYPE.caption, TYPE.body),
              padding: parseFloat(tok('--tv-space-4')) || 0,
              fill: colour('onInverse', 'onInverse'),
            }),
          );
          g.add(tag);
        }
        const said = declaredLabel(e, declared.current);
        if (said) {
          const tag = new K.Label({ x: 8, y: 8 });
          tag.add(new K.Tag({ fill: colour('inverse', 'inverse'), cornerRadius: 4 }));
          tag.add(
            new K.Text({
              text: said,
              fontSize: typePx(TYPE.caption, TYPE.body),
              padding: parseFloat(tok('--tv-space-4')) || 0,
              fill: colour('onInverse', 'onInverse'),
            }),
          );
          g.add(tag);
        }
        if ((p.generated as { copied_reference?: boolean } | undefined)?.copied_reference) {
          const warn = new K.Label({ x: 8, y: Math.max(8, e.h - 40) });
          warn.add(new K.Tag({ fill: colour('inverse', 'inverse'), cornerRadius: 4 }));
          warn.add(
            new K.Text({
              text: COPIED_WARNING,
              fontSize: typePx(TYPE.caption, TYPE.body),
              padding: parseFloat(tok('--tv-space-4')) || 0,
              fill: colour('onInverse', 'onInverse'),
            }),
          );
          g.add(warn);
        }
      }
      // MB-08: an item taken from a suggestion keeps saying so.
      if (scene.isSuggested(e)) {
        const tag = new K.Label({ x: 8, y: scene.suggestedTop(e) });
        tag.add(new K.Tag({ fill: colour('inverse', 'inverse'), cornerRadius: 4 }));
        tag.add(
          new K.Text({
            text: scene.SUGGESTED_LABEL,
            fontSize: typePx(TYPE.caption, TYPE.body),
            padding: parseFloat(tok('--tv-space-4')) || 0,
            fill: colour('onInverse', 'onInverse'),
          }),
        );
        g.add(tag);
      }
      g.setAttr('width', e.w);
      g.setAttr('height', e.h);
      (parent ?? layer).add(g);
      nodes.set(e.id, g);
      g.on('dragstart', () => {
        dragFrom.current.lead ??= e.id;
        dragFrom.current.at.set(e.id, { x: e.x, y: e.y });
      });
      g.on('dragmove', (ev) => {
        // Shift+drag keeps to one axis (before snapping, which then only moves along that axis).
        const from = dragFrom.current.at.get(e.id);
        const shift = !!(ev.evt as MouseEvent | undefined)?.shiftKey;
        const lockAxis = () => {
          if (!from || !shift) return;
          const l = axisLock(g.x() - from.x, g.y() - from.y);
          g.position({ x: from.x + l.dx, y: from.y + l.dy });
        };
        lockAxis();
        const guides = guidesRef.current;
        if (!guides || !snapOn) return;
        guides.destroyChildren();
        // W2.01: snap to siblings in the same frame (or the page) and to the frame's own edges.
        const others = snapTargets(drawn, e);
        const s = scene.snap({ x: g.x(), y: g.y(), w: e.w, h: e.h }, others, {
          zoom: stageRef.current?.scaleX() ?? 1,
          grid: grid ? GRID_STEP : null,
        });
        g.position({ x: g.x() + s.dx, y: g.y() + s.dy });
        lockAxis();
        for (const gl of s.guides)
          guides.add(
            new K.Line({
              points: gl.axis === 'x' ? [gl.at, -1e5, gl.at, 1e5] : [-1e5, gl.at, 1e5, gl.at],
              stroke: colour('accent', 'accent'),
              strokeWidth: 1 / (stageRef.current?.scaleX() ?? 1),
            }),
          );
        guides.batchDraw();
      });
      g.on('dragend', (ev) => {
        guidesRef.current?.destroyChildren();
        const drag = dragFrom.current;
        const from = drag.at.get(e.id);
        const lead = drag.lead === e.id;
        drag.at.delete(e.id);
        if (!drag.at.size) drag.lead = null;
        if ((ev.evt as MouseEvent | undefined)?.altKey) {
          // The transformer drags every selected node: only the lead makes the copies, once.
          if (!from || !lead) return;
          // Alt+drag: a copy lands where the drag ended; the original stays (one undo step).
          const dx = Math.round(g.x()) - from.x;
          const dy = Math.round(g.y()) - from.y;
          const ids = (selected.includes(e.id) ? selected : [e.id]).filter(
            (x) => !doc.scene.get(x)?.parent_id,
          );
          const dup = dragDuplicateOps(doc.scene, ids, dx, dy, () => crypto.randomUUID());
          g.position({ x: from.x, y: from.y });
          if (dup.ops.length) {
            apply(dup.ops);
            setSelected(dup.created);
          }
          return;
        }
        const x = Math.round(g.x());
        const y = Math.round(g.y());
        // MB-07: a note that is not dragged itself keeps its place beside the item.
        const notes = scene
          .withCallouts(doc.scene, [e.id])
          .filter((n) => n !== e.id && !selected.includes(n));
        apply([
          { op: 'update', id: e.id, fields: { x, y } },
          ...notes.map((n): scene.SceneOp => {
            const note = doc.scene.get(n)!;
            return {
              op: 'update',
              id: n,
              fields: { x: note.x + x - e.x, y: note.y + y - e.y },
            };
          }),
        ]);
      });
      g.on('transformend', () => {
        const sx = g.scaleX();
        const sy = g.scaleY();
        g.scale({ x: 1, y: 1 });
        apply([
          {
            op: 'update',
            id: e.id,
            fields: {
              x: Math.round(g.x()),
              y: Math.round(g.y()),
              w: Math.max(1, Math.round(e.w * sx)),
              h: Math.max(1, Math.round(e.h * sy)),
              rotation: Math.round(g.rotation()),
            },
          },
        ]);
      });
      g.on('dblclick dbltap', () => {
        if (canEdit && (e.type === 'text' || e.type === 'sticky'))
          setEditing({ id: e.id, text: typeof p.text === 'string' ? p.text : '' });
        else if (scene.hasPicture(e)) void openCrop.current(e.id);
      });
    }
    const chosen = selected.map((s) => nodes.get(s)).filter((n): n is Konva.Group => !!n);
    tr.nodes(canEdit ? chosen.filter((n) => !doc.scene.get(n.id())?.locked) : []);
    tr.keepRatio(
      chosen.some((n) =>
        ['image', 'product', 'plan_snapshot', 'swatch'].includes(doc.scene.get(n.id())?.type ?? ''),
      ),
    );
    tr.moveToTop();
    layer.batchDraw();
  }, [doc, selected, canEdit, tool, snapOn, grid, apply, viewport, id, stageReady, tintPlan]);

  // G-13 gap close: show or hide the grid.
  useEffect(() => {
    const g = gridRef.current;
    if (!g) return;
    g.visible(grid && !present);
    g.stroke(tok('--tv-border-subtle') || colour('muted', 'muted'));
    g.getLayer()?.batchDraw();
  }, [grid, present, zoom, stageReady]);

  // G-15: one numbered pin per open thread (and the pin being placed), above everything.
  useEffect(() => {
    const K = konva.current;
    const pins = pinsRef.current;
    if (!K || !pins) return;
    pins.destroyChildren();
    if (!features.comments || present) return void pins.batchDraw();
    const r = 12 / (stageRef.current?.scaleX() ?? 1);
    const pin = (x: number, y: number, label: string, onClick?: () => void) => {
      const g = new K.Group({ x, y });
      g.add(
        new K.Circle({
          radius: r,
          fill: colour('accent', 'accent'),
          stroke: colour('white', 'white'),
          strokeWidth: r / 6,
        }),
      );
      g.add(
        new K.Text({
          text: label,
          x: -r,
          y: -r * 0.55,
          width: r * 2,
          align: 'center',
          fontSize: r,
          fill: colour('white', 'white'),
        }),
      );
      if (onClick)
        g.on('click tap', (ev) => {
          ev.cancelBubble = true;
          onClick();
        });
      pins.add(g);
    };
    threads
      .filter((t) => !t.resolved_at)
      .forEach((t, i) =>
        pin(t.x, t.y, String(i + 1), () => {
          setSide('comments');
          setFocusThread(t.id);
        }),
      );
    if (pending) {
      const el = pending.kind === 'element' ? doc?.scene.get(pending.element_id) : undefined;
      const a = pending.kind === 'point' ? pending : el ? { x: el.x + el.w, y: el.y } : null;
      if (a) pin(a.x, a.y, '+');
    }
    pins.batchDraw();
  }, [threads, pending, features.comments, present, doc, zoom, stageReady]);

  // G-16: other people's selection outlines and cursors (with their name), in their colour.
  useEffect(() => {
    const K = konva.current;
    const layer = presenceRef.current;
    if (!K || !layer) return;
    layer.destroyChildren();
    if (present || !doc) return void layer.batchDraw();
    const k = 1 / (stageRef.current?.scaleX() ?? 1);
    for (const p of rt.others) {
      const c = colour(p.colour, 'accent');
      for (const sid of p.selection) {
        const r = scene.absoluteRect(doc.scene, sid);
        if (r)
          layer.add(
            new K.Rect({
              x: r.x - 3 * k,
              y: r.y - 3 * k,
              width: r.w + 6 * k,
              height: r.h + 6 * k,
              stroke: c,
              strokeWidth: 2 * k,
              dash: [6 * k, 4 * k],
            }),
          );
      }
      if (p.cursor) {
        const g = new K.Group({ x: p.cursor.x, y: p.cursor.y, scaleX: k, scaleY: k });
        g.add(
          new K.Line({
            points: [0, 0, 0, 16, 4, 12, 10, 12],
            closed: true,
            fill: c,
            stroke: colour('white', 'white'),
            strokeWidth: 1,
          }),
        );
        const tag = new K.Label({ x: 10, y: 14 });
        tag.add(new K.Tag({ fill: c, cornerRadius: 4 }));
        tag.add(
          new K.Text({
            text: p.name,
            padding: 4, // token-lint-ignore: Konva label inset in canvas pixels
            fontSize: typePx(TYPE.caption, TYPE.body),
            fill: colour('white', 'white'),
          }),
        );
        g.add(tag);
        layer.add(g);
      }
    }
    layer.batchDraw();
  }, [rt.others, doc, present, zoom, stageReady]);

  // G-16: share my cursor (mouse only; touch shares the selection alone) and my selection.
  const cursorAt = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!live) return;
    rt.setPresence(cursorAt.current, selected);
  }, [live, selected, rt]);
  useEffect(() => {
    const st = stageRef.current;
    if (!st || !live) return;
    let last = 0;
    const move = (ev: Konva.KonvaEventObject<PointerEvent>) => {
      if (ev.evt.pointerType === 'touch') return;
      const now = Date.now();
      if (now - last < 50) return;
      last = now;
      const p = st.getRelativePointerPosition();
      cursorAt.current = p ? { x: Math.round(p.x), y: Math.round(p.y) } : null;
      rt.setPresence(cursorAt.current, selected);
    };
    st.on('pointermove.presence', move);
    return () => {
      st.off('pointermove.presence');
    };
  }, [live, rt, selected, stageReady]);

  // Stage pointer: create with a tool, select by click, pan with the hand or Space, zoom with Mod+wheel.
  useEffect(() => {
    const st = stageRef.current;
    if (!st || !doc) return;
    st.draggable(tool === 'hand' || space.current);
    const pointer = () => {
      const pos = st.getRelativePointerPosition() ?? { x: 0, y: 0 };
      return { x: Math.round(pos.x), y: Math.round(pos.y) };
    };
    // G-13 gap close: dragging on empty stage with the Select tool draws a marquee.
    st.off('pointerdown.marquee pointermove.marquee pointerup.marquee');
    st.on('pointerdown.marquee', (ev: Konva.KonvaEventObject<PointerEvent>) => {
      if (ev.target !== st || tool !== 'select' || space.current) return;
      if (ev.evt.pointerType === 'touch' || ev.evt.button !== 0) return;
      marqueeFrom.current = st.getRelativePointerPosition();
    });
    st.on('pointermove.marquee', () => {
      const K = konva.current;
      const m = marqueeRef.current;
      const p = st.getRelativePointerPosition();
      const from = marqueeFrom.current;
      if (!from || !K || !m || !p) return;
      const r = normRect(from, p);
      const k = 1 / st.scaleX();
      m.destroyChildren();
      m.add(
        new K.Rect({
          x: r.x,
          y: r.y,
          width: r.w,
          height: r.h,
          stroke: colour('accent', 'accent'),
          strokeWidth: k,
          dash: [4 * k, 4 * k],
        }),
      );
      m.batchDraw();
    });
    st.on('pointerup.marquee', (ev: Konva.KonvaEventObject<PointerEvent>) => {
      const p = st.getRelativePointerPosition();
      const from = marqueeFrom.current;
      marqueeFrom.current = null;
      marqueeRef.current?.destroyChildren();
      marqueeRef.current?.batchDraw();
      if (!from || !p || !docRef.current) return;
      const r = normRect(from, p);
      if (Math.max(r.w, r.h) * st.scaleX() < 4) return;
      // The click that follows this pointerup would clear the selection: skip it once.
      suppressClick.current = Date.now();
      const picked = marqueeSelect(withoutHidden(docRef.current.scene), r);
      const shift = ev.evt.shiftKey;
      setSelected((cur) => (shift ? [...new Set([...cur, ...picked])] : picked));
      setAnnounce(`${picked.length} selected`);
    });
    st.off('click tap');
    st.on('click tap', (ev) => {
      if (Date.now() - suppressClick.current < 400) return;
      // A right click also ends in a click event; the context menu handles it.
      if ((ev.evt as MouseEvent).button === 2) return;
      setMenu(null);
      if (!canEdit && tool !== 'select' && tool !== 'hand') return;
      if (tool === 'select') {
        const target =
          ev.target === st
            ? null
            : ev.target.findAncestor(
                (n: Konva.Node) => !!n.id() && docRef.current?.scene.has(n.id()),
                true,
              );
        const hit = target ? scene.selectable(docRef.current!.scene, target.id()) : null;
        const shift = (ev.evt as MouseEvent).shiftKey;
        setSelected((cur) =>
          hit
            ? shift
              ? cur.includes(hit)
                ? cur.filter((x) => x !== hit)
                : [...cur, hit]
              : [hit]
            : [],
        );
        setProductAt(
          features.products && hit && !shift && productIdOf(docRef.current!.scene.get(hit))
            ? hit
            : null,
        );
        if (hit) {
          const el = docRef.current!.scene.get(hit)!;
          const said = declaredLabel(el, declared.current);
          setAnnounce(
            `${el.type}${el.props.generated ? `, ${GENERATED_LABEL}, ${OUTPUT_LEVEL_LABELS[1]}` : el.props.made_with_ai ? `, made with Tatva AI, ${OUTPUT_LEVEL_LABELS[1]}, ${scene.TATVA_AI_LABEL}` : ''}${said ? `, ${said}` : ''}${scene.isSuggested(el) ? `, ${scene.SUGGESTED_LABEL}` : ''}, at ${Math.round(el.x)}, ${Math.round(el.y)}`,
          );
        }
        return;
      }
      if (tool === 'hand') return;
      if (tool === 'comment') {
        if (!canComment) return;
        const target =
          ev.target === st
            ? null
            : ev.target.findAncestor(
                (n: Konva.Node) => !!n.id() && docRef.current?.scene.has(n.id()),
                true,
              );
        const hit = target ? scene.selectable(docRef.current!.scene, target.id()) : null;
        const p = pointer();
        setPending(hit ? { kind: 'element', element_id: hit } : { kind: 'point', x: p.x, y: p.y });
        setSide('comments');
        setAdding(false);
        setTool('select');
        return;
      }
      const base = newItem(tool, pointer(), docRef.current!.scene);
      const { id: newId, w } = base;
      const element =
        tool === 'frame'
          ? { ...base, type: 'frame' as const, props: { name: 'Frame', clip: true, fill: 'white' } }
          : tool === 'text'
            ? { ...newText(base, docRef.current!.scene), id: newId }
            : tool === 'sticky'
              ? { ...base, type: 'sticky' as const, props: { text: '', colour: 'sand' } }
              : tool === 'line' || tool === 'arrow'
                ? {
                    ...base,
                    type: 'line' as const,
                    props: {
                      points: [0, 0, w, 0],
                      arrow: tool === 'arrow',
                      stroke: 'ink',
                      stroke_width: 2,
                    },
                  }
                : {
                    ...base,
                    type: 'shape' as const,
                    props: {
                      shape: tool === 'ellipse' ? 'ellipse' : 'rectangle',
                      fill: 'sage',
                      stroke: 'none',
                    },
                  };
      apply([{ op: 'create', element }]);
      setSelected([newId]);
      setTool('select');
      if (tool === 'text' || tool === 'sticky')
        setEditing({ id: newId, text: element.props.text as string });
    });
    st.off('wheel');
    st.on('wheel', (ev) => {
      ev.evt.preventDefault();
      if (ev.evt.ctrlKey || ev.evt.metaKey) {
        const old = st.scaleX();
        const p = st.getPointerPosition() ?? { x: 0, y: 0 };
        const next = clampZoom(old * (ev.evt.deltaY > 0 ? 0.9 : 1.1));
        const anchor = { x: (p.x - st.x()) / old, y: (p.y - st.y()) / old };
        st.scale({ x: next, y: next });
        st.position({ x: p.x - anchor.x * next, y: p.y - anchor.y * next });
        setZoom(next);
      } else st.position({ x: st.x() - ev.evt.deltaX, y: st.y() - ev.evt.deltaY });
      st.batchDraw();
    });
    st.off('contextmenu');
    st.on('contextmenu', (ev) => {
      ev.evt.preventDefault();
      const target =
        ev.target === st
          ? null
          : ev.target.findAncestor(
              (n: Konva.Node) => !!n.id() && docRef.current?.scene.has(n.id()),
              true,
            );
      const hit = target ? scene.selectable(docRef.current!.scene, target.id()) : null;
      const ids = hit ? (selected.includes(hit) ? selected : [hit]) : [];
      if (hit && !selected.includes(hit)) setSelected([hit]);
      const box = host.current?.getBoundingClientRect();
      setMenu({ x: ev.evt.clientX - (box?.left ?? 0), y: ev.evt.clientY - (box?.top ?? 0), ids });
    });
  }, [doc, tool, canEdit, canComment, apply, selected, stageReady, features.products]);

  const zoomTo = useCallback(
    (to: 'in' | 'out' | 'fit' | 'selection' | '100') => {
      const st = stageRef.current;
      const d = docRef.current;
      if (!st || !d) return;
      if (to === 'in' || to === 'out') {
        const next = clampZoom(st.scaleX() * (to === 'in' ? 1.25 : 0.8));
        st.scale({ x: next, y: next });
        setZoom(next);
      } else if (to === '100') {
        st.scale({ x: 1, y: 1 });
        setZoom(1);
      } else {
        const ids = to === 'selection' && selected.length ? selected : [...d.scene.keys()];
        const r = scene.unionRect(
          ids.map((x) => scene.absoluteRect(d.scene, x)).filter((x): x is scene.Rect => !!x),
        );
        if (!r) return;
        const next = clampZoom(Math.min(st.width() / (r.w + 80), st.height() / (r.h + 80)));
        st.scale({ x: next, y: next });
        st.position({ x: -r.x * next + 40, y: -r.y * next + 40 });
        setZoom(next);
      }
      st.batchDraw();
    },
    [selected],
  );

  /** Rows the server has already stored (an import, a paste) join the scene as one undo step. */
  const join = useCallback(
    (created: CanvasElement[], version: number) => {
      update((s) => {
        const next = new Map(s.scene);
        for (const e of created) {
          const { file_id: _f, ...rest } = e;
          next.set(e.id, rest);
        }
        // W2.01 (AC-07): the import is one undo step; undo deletes what it placed.
        const merged = {
          ...s,
          scene: next,
          version: Math.max(s.version, version),
          history: scene.record(s.history, importStep(created)),
        };
        // The server stacked the import over what it had saved; a local change not saved yet can sit at
        // the same height. Lift the new items above it (saved with the next batch, not an undo step).
        let top = Math.max(0, ...[...s.scene.values()].filter((e) => !e.parent_id).map((e) => e.z));
        const lift = created
          .filter((e) => !e.parent_id && e.z <= top)
          .map((e) => ({ op: 'reorder' as const, id: e.id, z: ++top }));
        return lift.length ? change(merged, lift, { record: false }) : merged;
      });
      setSelected(
        created
          .filter((e) => !e.parent_id || !created.some((o) => o.id === e.parent_id))
          .map((e) => e.id),
      );
    },
    [update],
  );
  /** The server places an import; its rows join the scene (the server already holds them). */
  const place = useCallback(
    async (body: CanvasImport): Promise<PlaceFailure> => {
      const r = await importInto(id, body);
      if (!r.ok) return { code: r.code, details: r.details };
      join(r.data.elements, r.data.version);
      return null;
    },
    [id, join],
  );

  const only = selected.length === 1 ? doc?.scene.get(selected[0]!) : undefined;
  const selectedFrame = only?.type === 'frame' ? only : null;

  /** SMC-02: a template becomes a new canvas in this canvas's project; this one stays as it is. */
  const newFromTemplate = async (t: CanvasTemplate): Promise<string | null> => {
    if (!meta?.project_id) return 'This moodboard is not in a project. Use Browse all templates.';
    const r = await applyTemplate(t.id, { home_project_id: meta.project_id }, crypto.randomUUID());
    if (!r.ok)
      return r.status === 404
        ? 'This template is no longer available. Pick another.'
        : 'The moodboard could not be made. Try again.';
    router.push(`/canvas/${r.data.id}`);
    return null;
  };

  /** Fits one rectangle (scene units) into the view with a margin. */
  const fitRect = useCallback((r: scene.Rect, margin = 40, most = Infinity) => {
    const st = stageRef.current;
    if (!st) return;
    const next = clampZoom(
      Math.min(
        most,
        (st.width() - margin * 2) / Math.max(r.w, 1),
        (st.height() - margin * 2) / Math.max(r.h, 1),
      ),
    );
    st.scale({ x: next, y: next });
    st.position({
      x: (st.width() - r.w * next) / 2 - r.x * next,
      y: (st.height() - r.h * next) / 2 - r.y * next,
    });
    setZoom(next);
    st.batchDraw();
  }, []);

  // Opened with something out of view: show all of it, never larger than life. A moodboard made on the
  // phone starts around the middle of its page, which here is the top left corner.
  const opened = useRef(false);
  useEffect(() => {
    const st = stageRef.current;
    if (!doc || !stageReady || !st || opened.current) return;
    const sc = doc.scene;
    const all = scene.unionRect([...sc.keys()].flatMap((x) => scene.absoluteRect(sc, x) ?? []));
    const inView =
      !all ||
      (all.x >= 0 && all.y >= 0 && all.x + all.w <= st.width() && all.y + all.h <= st.height());
    if (inView) {
      opened.current = true;
      return;
    }
    const raf = requestAnimationFrame(() => {
      opened.current = true;
      fitRect(all, 40, 1);
    });
    return () => cancelAnimationFrame(raf);
  }, [doc, stageReady, fitRect]);

  /** SMC-04: one item's top left corner on the page, its turn and the zoom, as Konva draws it. */
  const placeOf = useCallback((elementId: string): CropPlace | null => {
    const node = layerRef.current?.findOne(`#${elementId}`);
    if (!node) return null;
    const m = node.getAbsoluteTransform().decompose();
    return { x: m.x, y: m.y, rotation: m.rotation, scale: stageRef.current?.scaleX() ?? 1 };
  }, []);

  /** Crop mode: the whole picture has to be in reach, so the view moves to it when it is not. */
  const beginCrop = useCallback(
    async (elementId: string) => {
      const e = docRef.current?.scene.get(elementId);
      const st = stageRef.current;
      if (!features.edit || !canEdit || !st || !scene.hasPicture(e) || e.locked) return;
      const fileId = e.props.file_id as string;
      const src = canvasFileSrc(id, fileId);
      const img = new window.Image();
      img.src = src;
      const [loaded, focus] = await Promise.all([
        img.decode().then(
          () => true,
          () => false,
        ),
        pictureFocus(id, fileId),
      ]);
      const now = docRef.current?.scene.get(elementId);
      if (!loaded || !scene.hasPicture(now)) return setPasteNote(CANVAS_EDIT_WORDS.pictureFailed);
      const start = scene.startCrop(now, { w: img.naturalWidth, h: img.naturalHeight });
      const at = scene.absoluteRect(docRef.current!.scene, elementId)!;
      const full = { ...start.full, x: at.x + start.full.x, y: at.y + start.full.y };
      const v = viewport();
      const inReach =
        full.x >= v.x &&
        full.y >= v.y &&
        full.x + full.w <= v.x + v.w &&
        full.y + full.h <= v.y + v.h;
      if (!inReach || now.rotation) fitRect(full, 96);
      const where = placeOf(elementId);
      if (!where) return;
      setSelected([elementId]);
      setCropping({
        id: elementId,
        src,
        start,
        place: where,
        focus: focus.ok ? focus.data.focus_box : null,
      });
    },
    [id, features.edit, canEdit, viewport, fitRect, placeOf],
  );
  useEffect(() => {
    openCrop.current = beginCrop;
  }, [beginCrop]);
  const endCrop = useCallback(() => {
    setCropping(null);
    stageBox.current?.focus();
  }, []);
  // While cropping, the zoom buttons stay in reach: the overlay follows the stage.
  const croppingId = cropping?.id ?? null;
  useEffect(() => {
    const st = stageRef.current;
    if (!st || !croppingId) return;
    const follow = () =>
      setCropping((c) => {
        const where = c ? placeOf(c.id) : null;
        return c && where ? { ...c, place: where } : c;
      });
    const on = 'xChange.crop yChange.crop scaleXChange.crop scaleYChange.crop';
    st.on(on, follow);
    // The resize handles would show through under the crop's own.
    trRef.current?.visible(false);
    return () => {
      st.off(on);
      trRef.current?.visible(true);
    };
  }, [croppingId, placeOf]);

  // Present: each frame fills the screen in turn; the editor's tools hide.
  useEffect(() => {
    const d = docRef.current;
    const st = stageRef.current;
    if (!d || !st) return;
    // The tools hide or return (or the window changes): the stage takes its box's size, then the frame fits.
    let raf = 0;
    const fit = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (host.current)
          st.size({ width: host.current.clientWidth, height: host.current.clientHeight });
        const r = present ? scene.absoluteRect(d.scene, present.frames[present.at]!) : null;
        if (r) fitRect(r, 24);
        else st.batchDraw();
      });
    };
    fit();
    if (present) window.addEventListener('resize', fit);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', fit);
    };
  }, [present, fitRect]);

  const run = useCallback(
    async (c: CanvasCommand) => {
      const d = docRef.current;
      if (!d) return;
      const sel = selected.filter((s) => d.scene.has(s));
      const write = canEdit;
      switch (c.kind) {
        case 'tool':
          return setTool(c.tool);
        case 'undo':
          return write && update(undoStep);
        case 'redo':
          return write && update(redoStep);
        case 'copy':
        case 'cut': {
          if (!sel.length) return;
          const data = scene.copyToClipboard(d.scene, sel, features.edit ? id : undefined);
          await navigator.clipboard?.writeText(JSON.stringify(data)).catch(() => undefined);
          if (c.kind === 'cut' && write) apply(sel.map((s) => ({ op: 'delete', id: s })));
          return;
        }
        case 'paste': {
          if (!write) return;
          const txt = await navigator.clipboard?.readText().catch(() => '');
          let data: unknown = null;
          try {
            data = JSON.parse(txt ?? '');
          } catch {
            return;
          }
          if (!scene.isClipboardData(data)) return;
          const top = scene.childrenOf(d.scene, null).at(-1)?.z ?? 0;
          const ops = scene.pasteOps(data, () => crypto.randomUUID(), 16, top);
          if (features.edit && data.from_document_id && data.from_document_id !== id) {
            // SMC-04: from another canvas, so the server checks every picture again, and the items
            // land in view instead of where they were over there.
            const v = viewport();
            const elements = scene.pasteAt(ops, { x: v.x + v.w / 2, y: v.y + v.h / 2 });
            setPasteNote(null);
            const r = await pasteInto(id, { from_document_id: data.from_document_id, elements });
            if (!r.ok) return setPasteNote(CANVAS_EDIT_WORDS.pasteFailed);
            if (r.data.elements.length) join(r.data.elements, r.data.version);
            return setPasteNote(
              pasteRefusedLine(r.data.refused, (x) => pasteName(elements.find((e) => e.id === x))),
            );
          }
          apply(ops);
          return setSelected(
            ops
              .filter((o) => o.op === 'create' && !o.element.parent_id)
              .map((o) => (o as { element: { id: string } }).element.id),
          );
        }
        case 'duplicate': {
          if (!write || !sel.length) return;
          const top = scene.childrenOf(d.scene, null).at(-1)?.z ?? 0;
          const ops = scene.pasteOps(
            scene.copyToClipboard(d.scene, sel),
            () => crypto.randomUUID(),
            16,
            top,
          );
          apply(ops);
          return setSelected(
            ops
              .filter((o) => o.op === 'create' && !o.element.parent_id)
              .map((o) => (o as { element: { id: string } }).element.id),
          );
        }
        case 'delete':
          if (!write || !sel.length) return;
          // MB-07: a note goes with the item its line points at.
          apply(
            scene
              .withCallouts(
                d.scene,
                sel.filter((s) => !d.scene.get(s)?.locked),
              )
              .map((s) => ({ op: 'delete', id: s })),
          );
          return setSelected([]);
        case 'note':
          return write && sel.length === 1 ? setNoting(sel[0]!) : undefined;
        case 'group': {
          if (!write || sel.length < 2) return;
          const rects = sel.map((s) => scene.absoluteRect(d.scene, s)!);
          const b = scene.unionRect(rects)!;
          const gid = crypto.randomUUID();
          const top = scene.childrenOf(d.scene, null).at(-1)?.z ?? 0;
          apply([
            {
              op: 'create',
              element: {
                id: gid,
                type: 'group',
                parent_id: null,
                z: top + 1,
                x: b.x,
                y: b.y,
                w: b.w,
                h: b.h,
                rotation: 0,
                props: {},
                locked: false,
              },
            },
            ...sel.map((s, i) => ({
              op: 'update' as const,
              id: s,
              fields: { parent_id: gid, x: rects[i]!.x - b.x, y: rects[i]!.y - b.y },
            })),
          ]);
          return setSelected([gid]);
        }
        case 'ungroup': {
          if (!write) return;
          const groups = sel.filter((s) => d.scene.get(s)?.type === 'group');
          const ops: scene.SceneOp[] = [];
          for (const g of groups) {
            const gr = d.scene.get(g)!;
            for (const ch of scene.childrenOf(d.scene, g))
              ops.push({
                op: 'update',
                id: ch.id,
                fields: { parent_id: gr.parent_id, x: ch.x + gr.x, y: ch.y + gr.y },
              });
            ops.push({ op: 'delete', id: g });
          }
          return apply(ops);
        }
        case 'arrange':
          if (!write) return;
          return apply(
            sel
              .map((s) => ({ s, z: scene.zFor(d.scene, s, c.move) }))
              .filter((x) => x.z !== null)
              .map((x) => ({ op: 'reorder', id: x.s, z: x.z! })),
          );
        case 'lock':
          if (!write) return;
          return apply(
            sel.map((s) => ({ op: 'update', id: s, fields: { locked: !d.scene.get(s)!.locked } })),
          );
        case 'zoom':
          return zoomTo(c.to);
        case 'select_all':
          return setSelected(scene.childrenOf(withoutHidden(d.scene), null).map((e) => e.id));
        case 'nudge':
          if (!write) return;
          return apply(
            sel
              .filter((s) => !d.scene.get(s)?.locked)
              .map((s) => ({
                op: 'update',
                id: s,
                fields: { x: d.scene.get(s)!.x + c.dx, y: d.scene.get(s)!.y + c.dy },
              })),
          );
        case 'grid':
          return setGrid((g) => !g);
        case 'snap':
          return setSnapOn((v) => !v);
        case 'shortcuts':
          return setSheet(true);
        case 'preset': {
          // G-14: arrange a frame's direct children in a preset, one undoable step.
          const f = sel.length === 1 ? d.scene.get(sel[0]!) : undefined;
          if (!write || !f || f.type !== 'frame') return;
          return apply(scene.arrangeOps(f, scene.childrenOf(d.scene, f.id), c.preset));
        }
        case 'title_block': {
          const f = sel.length === 1 ? d.scene.get(sel[0]!) : undefined;
          if (!write || !f || f.type !== 'frame') return;
          const top = scene.childrenOf(d.scene, f.id).reduce((z, c) => Math.max(z, c.z), 0);
          const date = new Date().toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          });
          return apply(titleBlockOps(f, top, { project: meta?.title ?? 'Moodboard', date }));
        }
        case 'edit_in_studio': {
          const el = sel.length === 1 ? d.scene.get(sel[0]!) : undefined;
          const src = el?.props.source as { kind?: string; project_id?: string } | undefined;
          if (src?.kind === 'redesign_version' && src.project_id)
            router.push(`/studio/ai/workspace/${encodeURIComponent(src.project_id)}`);
          return;
        }
        case 'crop':
          return sel.length === 1 ? void openCrop.current(sel[0]!) : undefined;
        case 'flip': {
          const el = sel.length === 1 ? d.scene.get(sel[0]!) : undefined;
          if (!write || !features.edit || !scene.hasPicture(el) || el.locked) return;
          return apply([
            { op: 'update', id: el.id, fields: { props: scene.flipProps(el, c.axis) } },
          ]);
        }
        case 'palette': {
          // G-14: 3 to 7 named colours from the picture, placed to its right.
          const el = sel.length === 1 ? d.scene.get(sel[0]!) : undefined;
          if (!write || !el || typeof el.props.file_id !== 'string') return;
          const failed = await place({
            source: 'palette',
            file_id: el.props.file_id,
            x: el.x + el.w + 24,
            y: el.y,
          });
          if (!failed) webEvent('canvas_import_used', { tab: 'uploads' });
          return setAnnounce(
            !failed
              ? 'Palette added.'
              : failed.code === 'VALIDATION_FAILED'
                ? 'Colours are still being read for this picture. Try again later.'
                : importFailureWords(failed),
          );
        }
        case 'present': {
          const frames = presentFrames(d.scene);
          if (!frames.length) return setAnnounce('Add a frame to present.');
          setSelected([]);
          setMenu(null);
          setPresent({ frames, at: 0 });
          webEvent('canvas_present_started', { frames: Math.min(frames.length, 500) });
          return;
        }
        case 'escape':
          setPending(null);
          setDialog(null);
          setPresent(null);
          setMenu(null);
          setEditing(null);
          setTool('select');
          return setSelected([]);
      }
    },
    [selected, canEdit, update, apply, zoomTo, router, place],
  );

  const onKey = (e: React.KeyboardEvent) => {
    if (present) {
      e.preventDefault();
      const n = present.frames.length;
      if (e.key === 'Escape') return setPresent(null);
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey))
        return setPresent({ ...present, at: Math.min(n - 1, present.at + 1) });
      if (e.key === 'ArrowLeft' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey))
        return setPresent({ ...present, at: Math.max(0, present.at - 1) });
      return;
    }
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
    if (e.key === ' ' && !typing) {
      space.current = true;
      stageRef.current?.draggable(true);
    }
    const c = commandFor(e, { mac: isMac(), typing });
    if (!c) return;
    e.preventDefault();
    void run(c);
  };
  const onKeyUp = (e: React.KeyboardEvent) => {
    if (e.key === ' ') {
      space.current = false;
      stageRef.current?.draggable(tool === 'hand');
    }
  };

  // Drop or paste pictures: uploaded as `canvas_asset`, then placed by the server.
  const placeFiles = async (files: File[], at: { x: number; y: number }) => {
    for (const f of files.filter((x) => x.type.startsWith('image/'))) {
      const fileId = await uploadCanvasAsset(f);
      if (!fileId) {
        setAnnounce(`${f.name} could not be added. Try again.`);
        continue;
      }
      await place({ source: 'file', file_id: fileId, x: at.x, y: at.y });
    }
  };

  // SMC-09: a finding selects its items and brings them into view. Nothing on the canvas moves.
  const selectFound = (ids: string[]) => {
    const sc = docRef.current?.scene;
    const here = ids.filter((x) => sc?.has(x));
    if (!sc || !here.length) return setAnnounce(BOARD_CHECK_WORDS.gone);
    setSelected(here);
    const rects = here.flatMap((x) => scene.absoluteRect(sc, x) ?? []);
    const v = viewport();
    const inView = rects.every(
      (r) => r.x >= v.x && r.y >= v.y && r.x + r.w <= v.x + v.w && r.y + r.h <= v.y + v.h,
    );
    const all = scene.unionRect(rects);
    if (!inView && all) fitRect(all, 80);
    stageBox.current?.focus();
    setAnnounce(BOARD_CHECK_WORDS.selected(here.length));
  };

  // Each import lands a step down and to the right of the last, so items do not pile up.
  const middle = () => {
    const v = viewport();
    const step = ((docRef.current?.scene.size ?? 0) % 8) * 40;
    return { x: Math.round(v.x + v.w / 2 - 240 + step), y: Math.round(v.y + v.h / 2 - 200 + step) };
  };

  // SMC-04: the bar is for one unlocked item whose look it can change.
  const single =
    features.edit &&
    canEdit &&
    only &&
    !only.locked &&
    (scene.hasPicture(only) || scene.canFade(only))
      ? only
      : null;
  const cropEl = cropping ? doc?.scene.get(cropping.id) : undefined;

  if (failed)
    return (
      <div className={styles.state} role="alert">
        <p>This moodboard is no longer shared with you, or it was deleted.</p>
        <Link href="/canvas">All moodboards</Link>
      </div>
    );

  const tip = (words: string) => (polish ? keyWords(words, mac) : words);
  /** A hint the editor did not have before the polish. */
  const newTip = (words: string) => (polish ? tip(words) : undefined);
  /** Faces only of people who are here now: none without live editing, or while it is away. */
  const others = polish && rt.status !== 'live' ? [] : rt.others;
  const closeSide = () => {
    setSide(null);
    setAdding(false);
    setLayersOpen(false);
    if (polish) stageBox.current?.focus();
  };
  const openLayers = () => {
    setSide(null);
    setAdding(false);
    setLayersOpen(true);
  };
  const closeDialog = () => {
    setDialog(null);
    if (polish) stageBox.current?.focus();
  };
  const sideOpen = layersOpen || adding || side !== null;
  const rightTab: RightTab | null =
    side === 'comments' && features.comments
      ? 'comments'
      : side === 'versions' && features.sharing
        ? 'versions'
        : (side === null && !adding) || !canEdit
          ? 'layers'
          : null;
  const rightTabs: { key: RightTab; label: string }[] = [
    { key: 'layers', label: 'Layers' },
    ...(features.comments
      ? [{ key: 'comments' as const, label: `Comments${unread ? ` (${unread} new)` : ''}` }]
      : []),
    ...(features.sharing ? [{ key: 'versions' as const, label: 'Versions' }] : []),
  ];
  const addFrom = (tab?: CanvasImportTab) => {
    setSide(null);
    setFirstTab(tab);
    setAdding(true);
  };
  const addText = () => {
    const sc = docRef.current?.scene;
    if (!sc) return;
    const element = newText(middle(), sc);
    apply([{ op: 'create', element }]);
    setSelected([element.id]);
    setEditing({ id: element.id, text: element.props.text });
  };
  const empty =
    !!doc && stageReady && canEdit && doc.scene.size === 0 && tool === 'select' && !editing;
  const toolButtons = (wanted: (t: { tool: CanvasTool }) => boolean, named = false) =>
    [...TOOLS, ...(canComment ? [COMMENT_TOOL] : [])]
      .filter((t) => canEdit || t.tool === 'select' || t.tool === 'hand' || t.tool === 'comment')
      .filter(wanted)
      .map((t) => (
        <button
          key={t.tool}
          type="button"
          className={styles.toolButton}
          aria-pressed={tool === t.tool}
          title={`${t.label} (${t.key})`}
          aria-label={`${t.label} (${t.key})`}
          onClick={() => setTool(t.tool)}
          data-tool={t.tool}
        >
          <Icon name={t.icon} size={20} />
          {named ? <span aria-hidden="true">{t.label}</span> : null}
        </button>
      ));
  const history = (
    <>
      <button
        type="button"
        className={styles.iconButton}
        onClick={() => void run({ kind: 'undo' })}
        disabled={!canEdit || !doc?.history.past.length}
        title={tip('Undo (Mod+Z)')}
        aria-label="Undo"
      >
        <Icon name="undo" size={16} />
      </button>
      <button
        type="button"
        className={styles.iconButton}
        onClick={() => void run({ kind: 'redo' })}
        disabled={!canEdit || !doc?.history.future.length}
        title={tip('Redo (Mod+Shift+Z)')}
        aria-label="Redo"
      >
        <Icon name="redo" size={16} />
      </button>
    </>
  );
  const zoomBar = (
    <>
      <button
        type="button"
        className={styles.iconButton}
        onClick={() => zoomTo('out')}
        title={newTip('Zoom out (Mod+minus)')}
        aria-label="Zoom out"
      >
        <Icon name="zoom-out" size={16} />
      </button>
      <span className={styles.zoom} aria-live="polite">
        {Math.round(zoom * 100)}%
      </span>
      <button
        type="button"
        className={styles.iconButton}
        onClick={() => zoomTo('in')}
        title={newTip('Zoom in (Mod+=)')}
        aria-label="Zoom in"
      >
        <Icon name="zoom-in" size={16} />
      </button>
      <button
        type="button"
        className={styles.textButton}
        onClick={() => zoomTo('fit')}
        title={newTip('Show everything (Shift+1)')}
      >
        Fit
      </button>
    </>
  );
  const view = (
    <>
      <button
        type="button"
        className={styles.textButton}
        aria-pressed={grid}
        onClick={() => setGrid((g) => !g)}
        title={tip("Show grid (Mod+')")}
        data-testid="canvas-grid"
      >
        Grid
      </button>
      <button
        type="button"
        className={styles.textButton}
        aria-pressed={snapOn}
        onClick={() => setSnapOn((v) => !v)}
        title={tip("Snap (Mod+Shift+')")}
        data-testid="canvas-snap"
      >
        Snap
      </button>
      <button
        type="button"
        className={styles.textButton}
        onClick={() => setSheet(true)}
        title={newTip('Keyboard shortcuts (?)')}
        data-testid="canvas-shortcuts"
        aria-haspopup="dialog"
      >
        Shortcuts
      </button>
    </>
  );
  const addButtons = (
    <>
      {canEdit ? (
        <button
          type="button"
          className={styles.textButton}
          aria-pressed={adding}
          onClick={() => {
            setSide(null);
            setFirstTab(undefined);
            setAdding((a) => !a);
          }}
          data-testid="canvas-add"
        >
          {polish ? <Icon name="add" size={20} /> : null}
          Add
        </button>
      ) : null}
      {canEdit && features.templates ? (
        <button
          type="button"
          className={styles.textButton}
          aria-pressed={side === 'templates'}
          onClick={() => {
            setAdding(false);
            setSide((v) => (v === 'templates' ? null : 'templates'));
          }}
          data-testid="canvas-templates"
        >
          {polish ? <Icon name="view-grid" size={20} /> : null}
          Templates
        </button>
      ) : null}
    </>
  );
  const presentButton = (
    <>
      {interior ? (
        <button
          type="button"
          className={styles.textButton}
          onClick={() => void run({ kind: 'present' })}
          data-testid="canvas-present"
        >
          Present
        </button>
      ) : null}
    </>
  );
  const commentsButton = (
    <>
      {features.comments ? (
        <button
          type="button"
          className={styles.textButton}
          aria-pressed={side === 'comments'}
          onClick={() => setSide((v) => (v === 'comments' ? null : 'comments'))}
          data-testid="canvas-comments"
        >
          Comments{unread ? ` (${unread} new)` : ''}
        </button>
      ) : null}
    </>
  );
  const checkButton = (
    <>
      {features.boardCheck ? (
        <button
          type="button"
          className={styles.textButton}
          aria-pressed={side === 'check'}
          onClick={() => setSide((v) => (v === 'check' ? null : 'check'))}
          data-testid="canvas-check"
        >
          {BOARD_CHECK_WORDS.title}
        </button>
      ) : null}
    </>
  );
  const briefButton = (
    <>
      {features.boardBrief && meta?.project_id ? (
        <button
          type="button"
          className={styles.textButton}
          aria-pressed={side === 'brief'}
          onClick={() => {
            setByLink(false);
            setSide((v) => (v === 'brief' ? null : 'brief'));
          }}
          data-testid="canvas-brief"
        >
          Board brief
        </button>
      ) : null}
    </>
  );
  const versionsButton = (
    <>
      {features.sharing ? (
        <button
          type="button"
          className={styles.textButton}
          aria-pressed={side === 'versions'}
          onClick={() => setSide((v) => (v === 'versions' ? null : 'versions'))}
          data-testid="canvas-versions"
        >
          Versions
        </button>
      ) : null}
    </>
  );
  const outButtons = (
    <>
      {features.export && canEdit ? (
        <button
          type="button"
          className={styles.textButton}
          aria-haspopup="dialog"
          onClick={() => setDialog('export')}
          data-testid="canvas-export"
        >
          Export
        </button>
      ) : null}
      {features.assist && canEdit ? (
        <button
          type="button"
          className={styles.textButton}
          aria-haspopup="dialog"
          onClick={() => setDialog('assist')}
          data-testid="canvas-assist"
        >
          Suggest with Tatva AI
        </button>
      ) : null}
      {features.palette && canEdit ? (
        <button
          type="button"
          className={styles.textButton}
          aria-haspopup="dialog"
          onClick={() => setDialog('palette')}
          data-testid="canvas-colours"
        >
          Colours
        </button>
      ) : null}
      {features.products ? (
        <button
          type="button"
          className={styles.textButton}
          aria-haspopup="dialog"
          onClick={() => setDialog('list')}
          data-testid="canvas-list"
        >
          Products
        </button>
      ) : null}
      {features.notes ? (
        <button
          type="button"
          className={styles.textButton}
          aria-haspopup="dialog"
          onClick={() => setDialog('notes')}
          data-testid="canvas-notes"
        >
          Notes
        </button>
      ) : null}
      {features.sharing && meta?.role === 'owner' ? (
        <button
          type="button"
          className={styles.textButton}
          aria-haspopup="dialog"
          onClick={() => setDialog('share')}
          data-testid="canvas-share"
        >
          Share
        </button>
      ) : null}
    </>
  );
  const liveChip = (
    <>
      {rt.status !== 'off' ? (
        <span className={styles.presence} data-testid="canvas-live">
          {avatarRow(others).shown.map((p) => (
            <span
              key={p.clientId}
              className={styles.avatar}
              data-colour={p.colour}
              title={p.name}
              aria-label={p.name}
            >
              {p.name.slice(0, 1).toUpperCase()}
            </span>
          ))}
          {avatarRow(others).more ? (
            <span className={styles.muted}>+{avatarRow(others).more}</span>
          ) : null}
          <span className={styles.liveChip} data-status={rt.status} role="status">
            <Icon
              name={rt.status === 'live' ? 'check' : rt.status === 'paused' ? 'pause' : 'refresh'}
              size={16}
            />{' '}
            {STATUS_WORDS[rt.status]}
            {rt.access === 'read' ? ' · view only' : ''}
          </span>
        </span>
      ) : null}
    </>
  );
  const saveState = (
    <span className={styles.saveState} role="status">
      {doc ? (live ? liveSaveWords(rt.unsynced) : SAVE_WORDS[doc.status]) : 'Loading'}
    </span>
  );
  const panel =
    side === 'comments' && features.comments ? (
      <CommentsPanel
        docId={id}
        threads={threads}
        canComment={canComment}
        isOwner={meta?.role === 'owner'}
        pending={pending}
        focus={focusThread}
        onChanged={() => {
          setPending(null);
          loadThreads();
        }}
        onClose={() => {
          closeSide();
          setPending(null);
        }}
      />
    ) : side === 'versions' && features.sharing ? (
      <VersionsPanel
        docId={id}
        canEdit={canEdit}
        askReasons={!!features.revisionReasons}
        onRestored={(r) => {
          update(() => fromServer(r.version, r.elements));
          setSelected([]);
          loadThreads();
          if (polish) stageBox.current?.focus();
        }}
        onClose={closeSide}
      />
    ) : side === 'check' && features.boardCheck ? (
      <BoardCheckPanel
        docId={id}
        onSelect={selectFound}
        onClose={closeSide}
        // SMC-09: a product to replace opens the catalogue.
        onReplace={interior && canEdit ? () => addFrom('catalogue') : undefined}
      />
    ) : side === 'brief' && features.boardBrief && meta?.project_id ? (
      <BoardBriefPanel
        docId={id}
        canEdit={!!canEdit}
        names={briefNames(doc?.scene)}
        onHighlight={(ids) => setSelected(ids.filter((x) => doc?.scene.has(x)))}
        onClose={closeSide}
        roomImage={!!features.roomImage}
        planThis={!!features.planThis}
        place={place}
        placeOnOpen={!byLink}
        where={middle}
      />
    ) : side === 'templates' && features.templates && canEdit ? (
      <TemplatesPanel
        docId={id}
        projectId={meta?.project_id ?? null}
        places={!!doc && hasPlaces(doc.scene)}
        saved={doc?.status === 'saved'}
        live={rt.status !== 'off'}
        onFilled={(r) => {
          if (!r.result) return;
          const got = r.result;
          const was = docRef.current?.history;
          update((s) =>
            filled(
              s,
              r.assignments.map((a) => a.slot_id),
              got,
            ),
          );
          // A fill that changed nothing here has no step of its own: Undo would take back an older one.
          const now = docRef.current?.history ?? null;
          setFilledAt(now === was ? null : now);
          setSelected([]);
          setAnnounce('Filled from your board');
        }}
        undoable={!!filledAt && doc?.history === filledAt}
        onUndo={() => update(undoStep)}
        use={newFromTemplate}
        onClose={closeSide}
      >
        {selectedFrame ? (
          <FramePageSize
            key={selectedFrame.id}
            frame={selectedFrame}
            disabled={selectedFrame.locked}
            onPick={(page) => apply(pageOps(selectedFrame, page))}
          />
        ) : null}
      </TemplatesPanel>
    ) : adding && canEdit ? (
      <ImportPanel
        docId={id}
        interior={interior}
        inProject={!!meta?.project_id}
        where={middle}
        place={place}
        key={firstTab}
        first={firstTab}
        products={!!features.products}
        scaleGate={!!features.scaleGate}
        onClose={closeSide}
      />
    ) : (
      <LayersPanel
        sc={doc?.scene ?? new Map()}
        selected={selected}
        canEdit={!!canEdit}
        onSelect={(x) => setSelected([x])}
        onToggleHidden={onToggleHidden}
        apply={apply}
        pageSizes={!!features.templates}
        declared={declaredByFile}
      />
    );

  return (
    <div
      className={polish ? `${styles.editor} ${polished.editor}` : styles.editor}
      data-presenting={present ? 'true' : undefined}
    >
      <header className={styles.topBar}>
        <Link href="/canvas" className={styles.back}>
          <Icon name="chevron-left" size={16} /> All moodboards
        </Link>
        <h1 className={styles.title}>{meta?.title ?? 'Canvas'}</h1>
        {polish ? saveState : null}
        <div className={styles.topActions} role="toolbar" aria-label="Edit">
          {polish ? (
            <>
              {history}
              {toolButtons(POINTERS)}
              {zoomBar}
              {view}
              <button
                type="button"
                className={`${styles.textButton} ${polished.narrowOnly}`}
                aria-expanded={sideOpen}
                onClick={() => (sideOpen ? closeSide() : openLayers())}
                data-testid="canvas-panels"
              >
                {features.comments && unread ? `Layers and comments (${unread} new)` : 'Layers'}
              </button>
              {presentButton}
              {checkButton}
              {briefButton}
              {outButtons}
              {liveChip}
            </>
          ) : (
            <>
              {history}
              {zoomBar}
              {view}
              {addButtons}
              {presentButton}
              {commentsButton}
              {checkButton}
              {briefButton}
              {versionsButton}
              {outButtons}
              {liveChip}
              {saveState}
            </>
          )}
        </div>
      </header>
      <div className={polish ? `${styles.body} ${polished.body}` : styles.body}>
        <nav className={polish ? polished.rail : styles.rail} aria-label="Tools">
          {polish ? (
            <>
              {addButtons}
              {toolButtons((t) => !POINTERS(t) && t.tool !== 'comment', true)}
              {toolButtons((t) => t.tool === 'comment', true)}
            </>
          ) : (
            toolButtons(() => true)
          )}
        </nav>
        <div
          ref={stageBox}
          className={styles.stage}
          tabIndex={0}
          role="application"
          aria-label="Moodboard. Press question mark for keyboard shortcuts."
          aria-roledescription="canvas"
          onKeyDown={onKey}
          onKeyUp={onKeyUp}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const st = stageRef.current;
            const box = host.current?.getBoundingClientRect();
            const s = st?.scaleX() ?? 1;
            void placeFiles([...e.dataTransfer.files], {
              x: Math.round((e.clientX - (box?.left ?? 0) - (st?.x() ?? 0)) / s),
              y: Math.round((e.clientY - (box?.top ?? 0) - (st?.y() ?? 0)) / s),
            });
          }}
          onPaste={(e) => {
            const files = [...e.clipboardData.files];
            if (files.length) void placeFiles(files, { x: 40, y: 40 });
          }}
          data-testid="canvas-stage"
          data-ready={stageReady && doc ? 'true' : undefined}
        >
          <div ref={host} className={styles.konva} />
          {polish && !doc ? <CanvasSkeleton /> : null}
          {polish && empty ? (
            <FirstSteps
              onImport={() => addFrom()}
              onText={addText}
              onSwatch={interior ? () => addFrom('catalogue') : undefined}
            />
          ) : null}
          {editing ? (
            <textarea
              className={styles.textEdit}
              aria-label="Edit text"
              autoFocus
              value={editing.text}
              onChange={(e) => setEditing({ ...editing, text: e.target.value })}
              onBlur={() => {
                // It may have gone while its text was open (undone, or removed by someone else).
                const el = docRef.current?.scene.get(editing.id);
                if (el)
                  apply([
                    {
                      op: 'update',
                      id: el.id,
                      fields: { props: { ...el.props, text: editing.text.slice(0, 2000) } },
                    },
                  ]);
                setEditing(null);
              }}
            />
          ) : null}
          {menu ? (
            <ContextMenu
              menu={menu}
              canEdit={!!canEdit}
              interior={interior}
              edit={!!features.edit}
              notes={!!features.notes}
              target={menu.ids.length === 1 ? doc?.scene.get(menu.ids[0]!) : undefined}
              onPick={(c) => {
                setMenu(null);
                void run(c);
              }}
            />
          ) : null}
          {single && !cropping && !present && !editing ? (
            <SelectionBar
              key={single.id}
              el={single}
              onCrop={() => void beginCrop(single.id)}
              onProps={(props) => apply([{ op: 'update', id: single.id, fields: { props } }])}
              onFade={(o) => {
                const node = layerRef.current?.findOne<Konva.Group>(`#${single.id}`);
                for (const n of node?.find(`.${FADES}`) ?? []) n.opacity(o);
                layerRef.current?.batchDraw();
              }}
            />
          ) : null}
          {only && only.id === productAt && productIdOf(only) && !cropping && !present ? (
            <ProductSheet
              key={only.id}
              element={only}
              onApply={
                canEdit && !only.locked
                  ? (props) => apply([{ op: 'update', id: only.id, fields: { props } }])
                  : undefined
              }
              onClose={() => {
                setProductAt(null);
                stageBox.current?.focus();
              }}
            />
          ) : null}
          {cropping && cropEl ? (
            <CropOverlay
              key={cropping.id}
              src={cropping.src}
              start={cropping.start}
              place={cropping.place}
              focus={cropping.focus}
              flip={scene.flipOf(cropEl.props)}
              onCancel={endCrop}
              onApply={(shown) => {
                apply([{ op: 'update', id: cropEl.id, fields: scene.cropFields(cropEl, shown) }]);
                endCrop();
              }}
            />
          ) : null}
          {pasteNote ? (
            <div className={editStyles.note} role="status" data-testid="canvas-note">
              <span>{pasteNote}</span>
              <button
                type="button"
                className={editStyles.button}
                onClick={() => setPasteNote(null)}
              >
                Close
              </button>
            </div>
          ) : null}
          {present ? (
            <div className={styles.presentBar} role="status" data-testid="present-bar">
              Frame {present.at + 1} of {present.frames.length}. Arrow keys move; Escape leaves.
              <button
                type="button"
                className={styles.textButton}
                onClick={() => setPresent({ ...present, at: Math.max(0, present.at - 1) })}
                disabled={present.at === 0}
              >
                Previous
              </button>
              <button
                type="button"
                className={styles.textButton}
                onClick={() =>
                  setPresent({
                    ...present,
                    at: Math.min(present.frames.length - 1, present.at + 1),
                  })
                }
                disabled={present.at === present.frames.length - 1}
              >
                Next
              </button>
              <button type="button" className={styles.textButton} onClick={() => setPresent(null)}>
                Leave
              </button>
            </div>
          ) : null}
        </div>
        {polish ? (
          <SidePanel
            tabs={rightTabs}
            value={rightTab}
            onChange={(t) => {
              setAdding(false);
              setSide(t === 'layers' ? null : t);
              setLayersOpen(true);
            }}
            open={sideOpen}
            onClose={closeSide}
          >
            {panel}
          </SidePanel>
        ) : (
          panel
        )}
      </div>
      <p className="visually-hidden" aria-live="polite">
        {announce}
      </p>
      {dialog === 'export' && doc ? (
        <ExportDialog
          docId={id}
          share={!!features.share}
          frames={scene
            .childrenOf(doc.scene, null)
            .filter((e) => e.type === 'frame')
            .map((e, i) => ({
              id: e.id,
              name:
                typeof e.props.name === 'string' && e.props.name ? e.props.name : `Frame ${i + 1}`,
            }))}
          selection={selected.filter((x) => doc.scene.has(x))}
          inProject={!!meta?.project_id}
          polish={polish}
          onClose={closeDialog}
        />
      ) : null}
      {noting && doc?.scene.has(noting) ? (
        <NoteOnItemDialog
          item={briefNames(doc.scene).get(noting) ?? 'this item'}
          onClose={() => setNoting(null)}
          onDone={(words) => {
            const top = scene.childrenOf(doc.scene, doc.scene.get(noting)!.parent_id).at(-1)?.z;
            const ops = scene.calloutOps(
              doc.scene,
              noting,
              words,
              () => crypto.randomUUID(),
              top ?? 0,
              briefNames(doc.scene).get(noting) ?? 'item',
            );
            apply(ops);
            if (ops[0]?.op === 'create') setSelected([ops[0].element.id]);
            setNoting(null);
          }}
        />
      ) : null}
      {dialog === 'assist' && doc && canEdit ? (
        <AssistDialog
          docId={id}
          version={doc.version}
          saved={doc.status === 'saved'}
          onApplied={(elements, version) => {
            join(elements, version);
            closeDialog();
            setAnnounce('Added, each item marked as a Tatva AI suggestion. Undo takes them off.');
          }}
          onClose={closeDialog}
        />
      ) : null}
      {dialog === 'palette' && doc ? (
        <PaletteDialog
          docId={id}
          one={only}
          share={{
            ids: scene.swatchesToShare(doc.scene, selected),
            saved: doc.status === 'saved',
          }}
          onAdd={(colours) => {
            const top = scene.childrenOf(doc.scene, null).at(-1)?.z ?? 0;
            const at = middle();
            apply(colourRowOps(at, colours, top, () => crypto.randomUUID()));
            closeDialog();
            setAnnounce('Colours added.');
          }}
          onFinish={(props) => {
            if (!only) return;
            apply([{ op: 'update', id: only.id, fields: { props: { ...only.props, ...props } } }]);
            setAnnounce(`${props.name} chosen.`);
          }}
          onRecolour={(name, colours) => {
            setTint({ name, colours });
            closeDialog();
          }}
          onClose={closeDialog}
        />
      ) : null}
      {tint && tintPlan ? (
        <RecolourBar
          name={tint.name}
          plan={tintPlan}
          onApply={() => {
            apply(tintPlan.ops);
            setTint(null);
            setAnnounce('New colours applied.');
          }}
          onCancel={() => setTint(null)}
        />
      ) : null}
      {dialog === 'list' ? (
        <MoodboardListDialog
          docId={id}
          onClose={closeDialog}
          canEdit={canEdit}
          onOpen={(el) => {
            setDialog(null);
            setSelected([el]);
            setProductAt(el);
          }}
        />
      ) : null}
      {dialog === 'notes' ? (
        <NotesDialog
          docId={id}
          askFor={features.enquiry ? (meta?.project_id ?? null) : null}
          onClose={closeDialog}
        />
      ) : null}
      {dialog === 'share' ? (
        <ShareDialog
          docId={id}
          projectId={meta?.project_id ?? null}
          polish={polish}
          share={!!features.share}
          redesign={!!features.redesign}
          ownPhotos={doc ? scene.ownPhotoCount([...doc.scene.values()]) : 0}
          onClose={closeDialog}
        />
      ) : null}
      {offer ? (
        <ModalBox role="alertdialog" labelledBy="restore-title" testId="canvas-restore">
          <h2 id="restore-title">Changes on this device were not saved</h2>
          <p>
            {offer.ops.length} change{offer.ops.length === 1 ? '' : 's'} from{' '}
            {new Date(offer.saved_at).toLocaleString('en-IN')} did not reach Tatva before the page
            closed.
          </p>
          <div className={styles.dialogActions}>
            <button
              type="button"
              className={styles.textButton}
              onClick={() => {
                setOffer(null);
                setKeepReady(true);
              }}
            >
              Discard
            </button>
            <button
              type="button"
              className={styles.primary}
              autoFocus
              onClick={() => {
                const cur = docRef.current;
                const next = cur ? restore(cur, offer) : null;
                if (next) {
                  docRef.current = next;
                  setDoc(next);
                } else
                  setAnnounce(
                    'Those changes no longer fit this moodboard, so they were discarded.',
                  );
                setOffer(null);
                setKeepReady(true);
              }}
            >
              Restore unsaved changes
            </button>
          </div>
        </ModalBox>
      ) : null}
      {doc?.status === 'conflict' && doc.conflict ? (
        <ModalBox role="alertdialog" labelledBy="conflict-title">
          <h2 id="conflict-title">Someone else changed this at the same time</h2>
          <p>
            {doc.conflict.fields.length} change{doc.conflict.fields.length === 1 ? '' : 's'}{' '}
            clashed. Keep yours, or take theirs.
          </p>
          <div className={styles.dialogActions}>
            <button type="button" className={styles.textButton} onClick={() => update(keepTheirs)}>
              Keep theirs
            </button>
            <button type="button" className={styles.primary} onClick={() => update(keepMine)}>
              Keep mine
            </button>
          </div>
        </ModalBox>
      ) : null}
      {doc?.status === 'offline' ? (
        <div role="status" className={styles.banner}>
          Saved on this device. We could not reach Tatva.{' '}
          <button
            type="button"
            className={styles.textButton}
            onClick={() => update((s) => ({ ...s, retries: 0, status: 'unsaved' }))}
          >
            Retry
          </button>
        </div>
      ) : null}
      {sheet ? (
        <ModalBox labelledBy="sheet-title" onClose={() => setSheet(false)}>
          <h2 id="sheet-title">Keyboard shortcuts</h2>
          <table className={styles.sheet}>
            <thead>
              <tr>
                <th scope="col">Action</th>
                <th scope="col">Keys</th>
                <th scope="col">Without the keyboard</th>
              </tr>
            </thead>
            <tbody>
              {SHORTCUT_ROWS.map((r) => (
                <tr key={r.action}>
                  <td>{r.action}</td>
                  <td>{keyWords(r.keys, isMac())}</td>
                  <td>{r.other}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <button
            type="button"
            className={styles.primary}
            autoFocus
            onClick={() => setSheet(false)}
          >
            Close
          </button>
        </ModalBox>
      ) : null}
    </div>
  );
}

/** 09 section 5: the context menu by target; items for features not built yet are absent. */
/** G-14: the frames in reading order (top to bottom, then left to right), for Present. */
export function presentFrames(sc: Map<string, scene.SceneElement>): string[] {
  return [...sc.values()]
    .filter((e) => e.type === 'frame' && !e.parent_id)
    .sort((a, b) => (Math.abs(a.y - b.y) > 40 ? a.y - b.y : a.x - b.x))
    .map((e) => e.id);
}

export function menuItems(
  ids: string[],
  canEdit: boolean,
  ctx: {
    interior?: boolean;
    edit?: boolean;
    notes?: boolean;
    target?: scene.SceneElement;
  } = {},
): { label: string; command: CanvasCommand }[] {
  const t = ctx.interior ? ctx.target : undefined;
  const src = t?.props.source as { kind?: string; project_id?: string } | undefined;
  // MB-07: a note with a line, on one item that is not a page or a note already.
  const noted = ctx.notes && canEdit && ids.length === 1 && ctx.target;
  // G-14: interior items for one target; absent while the interior tools are off.
  const extra: { label: string; command: CanvasCommand }[] = [
    ...(noted && noted.type !== 'frame' && !noted.props.callout_for
      ? [{ label: 'Add a note', command: { kind: 'note' } as CanvasCommand }]
      : []),
    ...(t?.type === 'frame' && canEdit
      ? [
          {
            label: 'Arrange as grid',
            command: { kind: 'preset', preset: 'grid' } as CanvasCommand,
          },
          {
            label: 'Arrange as hero and four',
            command: { kind: 'preset', preset: 'hero_four' } as CanvasCommand,
          },
          {
            label: 'Arrange as three panels',
            command: { kind: 'preset', preset: 'triptych' } as CanvasCommand,
          },
          // G-14 gap: the presentation frame preset.
          { label: 'Add title block', command: { kind: 'title_block' } as CanvasCommand },
        ]
      : []),
    ...(src?.kind === 'redesign_version' && src.project_id
      ? [{ label: 'Edit in Studio', command: { kind: 'edit_in_studio' } as CanvasCommand }]
      : []),
    ...(t?.type === 'image' && typeof t.props.file_id === 'string' && canEdit
      ? [{ label: 'Make a palette', command: { kind: 'palette' } as CanvasCommand }]
      : []),
    ...(ctx.edit && canEdit && scene.hasPicture(ctx.target) && !ctx.target.locked
      ? [
          { label: CANVAS_EDIT_WORDS.crop, command: { kind: 'crop' } as CanvasCommand },
          {
            label: CANVAS_EDIT_WORDS.flipX,
            command: { kind: 'flip', axis: 'x' } as CanvasCommand,
          },
          {
            label: CANVAS_EDIT_WORDS.flipY,
            command: { kind: 'flip', axis: 'y' } as CanvasCommand,
          },
        ]
      : []),
  ];
  if (!canEdit)
    return ids.length
      ? [{ label: 'Copy', command: { kind: 'copy' } }, ...extra]
      : [
          { label: 'Select all', command: { kind: 'select_all' } },
          { label: 'Zoom to fit', command: { kind: 'zoom', to: 'fit' } },
        ];
  if (!ids.length)
    return [
      { label: 'Paste', command: { kind: 'paste' } },
      { label: 'Select all', command: { kind: 'select_all' } },
      { label: 'Zoom to fit', command: { kind: 'zoom', to: 'fit' } },
    ];
  return [
    { label: 'Copy', command: { kind: 'copy' } },
    { label: 'Cut', command: { kind: 'cut' } },
    { label: 'Duplicate', command: { kind: 'duplicate' } },
    { label: 'Bring forward', command: { kind: 'arrange', move: 'forward' } },
    { label: 'Send backward', command: { kind: 'arrange', move: 'backward' } },
    { label: 'Bring to front', command: { kind: 'arrange', move: 'front' } },
    { label: 'Send to back', command: { kind: 'arrange', move: 'back' } },
    ...(ids.length > 1
      ? [{ label: 'Group', command: { kind: 'group' } as CanvasCommand }]
      : [{ label: 'Ungroup', command: { kind: 'ungroup' } as CanvasCommand }]),
    { label: 'Lock or unlock', command: { kind: 'lock' } },
    { label: 'Delete', command: { kind: 'delete' } },
    ...extra,
  ];
}

function ContextMenu({
  menu,
  canEdit,
  interior,
  edit,
  notes,
  target,
  onPick,
}: {
  menu: NonNullable<Menu>;
  canEdit: boolean;
  interior: boolean;
  edit: boolean;
  notes: boolean;
  target?: scene.SceneElement;
  onPick: (c: CanvasCommand) => void;
}) {
  return (
    <ul
      role="menu"
      className={styles.menu}
      style={{ left: menu.x, top: menu.y }}
      aria-label="Moodboard menu"
    >
      {menuItems(menu.ids, canEdit, { interior, edit, notes, target }).map((m) => (
        <li key={m.label} role="none">
          <button
            type="button"
            role="menuitem"
            className={styles.menuItem}
            onClick={() => onPick(m.command)}
          >
            {m.label}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Errors from the op route, for tests. */
export const conflictOf = (body: unknown) => ErrorEnvelope.safeParse(body);
export type { CanvasOp };

/** G-14 gap: the line a product card shows when its source changed after it was placed. */
export function productNotice(
  reason: 'product_retired' | 'picture_withdrawn' | 'source_removed',
): string {
  if (reason === 'source_removed') return 'Source removed';
  return reason === 'product_retired' ? 'No longer listed' : 'Picture no longer available';
}

/** W2.02: a short name per board item for the brief's source chips. */
function briefNames(
  sc: ReadonlyMap<string, { type: string; props: Record<string, unknown> }> | undefined,
) {
  const out = new Map<string, string>();
  if (!sc) return out;
  for (const [id, e] of sc) {
    const p = e.props;
    const words = [p.name, p.alt, p.text].find(
      (v): v is string => typeof v === 'string' && v.trim().length > 0,
    );
    out.set(id, words ? words.trim().slice(0, 40) : e.type === 'image' ? 'Picture' : e.type);
  }
  return out;
}
