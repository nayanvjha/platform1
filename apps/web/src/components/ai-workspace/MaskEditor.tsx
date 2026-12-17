'use client';

/*
 * ARD 09 (prompt 09 E.Frontend web 1 and 2, 02-SCREEN-SPECS 4.5): the mask layer over the base
 * picture in region edit mode, and its toolbar. The layer is an SVG drawn in the picture's own
 * pixels (viewBox = the picture's size, fitted like the picture with `object-fit: contain`), so a
 * mark lands where it was drawn at any width. Every mark is kept as geometry in normalised image
 * coordinates (`mask-model.ts`) and the preview is drawn from that same geometry: an SVG mask of
 * paint (white) and erase (black) parts in order, tinted with the overlay token. The soft edge
 * preview blurs that mask by `limits.edit_feather_px`. No raster is ever made or sent here.
 *
 * Tools: brush, eraser, box, lasso and tap to select (only when the objects are ready), brush
 * size, undo and redo (50 steps), clear, soft edge, and "Select whole picture" (Lighting). Mouse,
 * pen and touch through pointer events; a stroke's points are batched per animation frame.
 * Escape cancels the stroke being drawn. Shortcuts B, E, X (box), L, Ctrl or Cmd Z and Shift Ctrl
 * or Cmd Z; every one is also a labelled button. The box key is X here and M in `mask-tool.ts`
 * (conflict C9, a founder open point): neither changes until it is recorded.
 *
 * AHS-P06.3 (only while `ahs_photo_tools` is on, `photoTools`; off renders exactly as before): the
 * toolbar sits above the picture (48 px, wrapping to two rows on a narrow screen), every tool has a
 * tooltip with its key, `[` and `]` change the brush size, the painted region also gets a dashed
 * outline (not colour alone), a line says how much of the picture the mask covers, "Keep
 * unchanged" boxes (walls, ceiling, floor) go with the edit, and the soft edge is sent with it.
 */

import type { EditKeepSurface, WorkspaceSegments } from '@tatva/contracts';
import { Icon } from '@tatva/icons/web';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import {
  DEFAULT_WIDTH,
  KEEP_SURFACES,
  MAX_WIDTH,
  MIN_WIDTH,
  boxFrom,
  canAdd,
  clampWidth,
  coverageLine,
  finishLasso,
  finishStroke,
  hitRects,
  opsCoverage,
  opsPaint,
  outsideMarkLine,
  segmentAt,
  selectedLabels,
  sizeWord,
  toNormal,
  toggleSegment,
  type HistoryAction,
  type MaskHistory,
  type MaskOp,
  type MaskTool,
  type OutsideVerdict,
  type Pt,
} from './mask-model';
import { SegmentChips } from './SegmentChips';
import { t } from './workspace-copy';
import styles from './workspace.module.css';

/** Points closer than this (normalised) to the last one are not kept. */
const MIN_STEP = 0.002;
/** AHS-P06.3: one `[` or `]` press changes the brush width by this share of the short edge. */
const SIZE_KEY_STEP = 0.01;

const useIsoLayout = typeof window === 'undefined' ? useEffect : useLayoutEffect;

type Draft =
  { tool: 'brush' | 'eraser' | 'lasso'; points: Pt[] } | { tool: 'box'; from: Pt; to: Pt } | null;

const raf = (fn: () => void) =>
  typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(fn, 16);
const cancelRaf = (id: number | ReturnType<typeof setTimeout>) => {
  if (typeof cancelAnimationFrame === 'function' && typeof id === 'number')
    cancelAnimationFrame(id);
  else clearTimeout(id);
};

const typing = (el: EventTarget | null) => {
  const e = el as HTMLElement | null;
  if (!e || !e.tagName) return false;
  return (
    e.tagName === 'INPUT' ||
    e.tagName === 'TEXTAREA' ||
    e.tagName === 'SELECT' ||
    e.isContentEditable === true
  );
};

export interface MaskEditorProps {
  /** The base version's picture. */
  src: string;
  alt: string;
  /** The picture's size in pixels; read from the picture when it loads when not given. */
  natural?: { w: number; h: number } | null;
  history: MaskHistory;
  dispatch: Dispatch<HistoryAction>;
  /** Tap to select (null: flag off, nothing rendered). */
  segments: WorkspaceSegments | null;
  /** The base version (objects found for another version are not offered). */
  baseVersionId: string;
  onFindObjects: (() => void) | null;
  /** "Select whole picture": choose Lighting with no selection. */
  onWhole: () => void;
  /** `limits.edit_feather_px`: the soft edge preview. */
  featherPx: number;
  /** The AI chip on the picture (none on the member's own photo). */
  aiChip?: 'ai_image' | 'ai_edit' | null;
  disabled?: boolean;
  /** The edit bar's note under the picture (scope and selection lines). */
  note?: ReactNode;
  /** AHS-P06.3: `ahs_photo_tools` is on (off: the editor renders exactly as before). */
  photoTools?: boolean;
  /** AHS-P06.3: the soft edge sent with the edit (photo tools only; otherwise a preview). */
  softEdge?: boolean;
  onSoftEdge?: (on: boolean) => void;
  /** AHS-P06.3: "Keep unchanged" surfaces sent with the edit (photo tools only). */
  keep?: readonly EditKeepSurface[];
  onKeep?: (next: EditKeepSurface[]) => void;
}

/** Objects for this version only: a found set for another version reads as "none yet". */
export function segmentsFor(
  segments: WorkspaceSegments | null,
  baseVersionId: string,
): WorkspaceSegments | null {
  if (!segments) return null;
  if (
    (segments.state === 'ready' || segments.state === 'loading' || segments.state === 'failed') &&
    segments.version_id !== null &&
    segments.version_id !== baseVersionId
  )
    return { ...segments, state: 'none', items: [] };
  return segments;
}

export function MaskEditor({
  src,
  alt,
  natural: givenNatural = null,
  history,
  dispatch,
  segments: allSegments,
  baseVersionId,
  onFindObjects,
  onWhole,
  featherPx,
  aiChip = null,
  disabled = false,
  note,
  photoTools = false,
  softEdge,
  onSoftEdge,
  keep = [],
  onKeep,
}: MaskEditorProps) {
  const ids = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const maskId = `ws-mask-${ids}`;
  const blurId = `ws-feather-${ids}`;
  const ringId = `ws-ring-${ids}`;
  const edgeId = `ws-edge-${ids}`;
  const dashId = `ws-dash-${ids}`;
  const helpId = `ws-mask-help-${ids}`;
  const segments = segmentsFor(allSegments, baseVersionId);
  const ready = segments?.state === 'ready' && segments.items.length > 0;
  const runId = ready ? segments.run_id : null;

  const [tool, setToolState] = useState<MaskTool>('brush');
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const [previewFeather, setFeather] = useState(false);
  // With the photo tools the soft edge is the parent's (it is sent); otherwise it is a preview only.
  const controlled = photoTools && softEdge !== undefined && onSoftEdge !== undefined;
  const feather = controlled ? softEdge : previewFeather;
  const toggleFeather = () => (controlled ? onSoftEdge(!softEdge) : setFeather((f) => !f));
  const [loaded, setLoaded] = useState<{ w: number; h: number } | null>(null);
  const [draft, setDraft] = useState<Draft>(null);
  const natural = givenNatural ?? loaded;
  const activeTool: MaskTool = tool === 'tap' && !ready ? 'brush' : tool;

  // The stage takes the picture's own shape (through the CSSOM, allowed under the nonce CSP), so the
  // tools below never sit under the picture on a short screen.
  useIsoLayout(() => {
    if (stage.current && natural) stage.current.style.aspectRatio = `${natural.w} / ${natural.h}`;
  }, [natural]);

  const layer = useRef<SVGSVGElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const live = useRef<Draft>(null);
  const frame = useRef<number | ReturnType<typeof setTimeout> | null>(null);
  const opsRef = useRef<MaskOp[]>(history.present);
  useEffect(() => {
    opsRef.current = history.present;
  }, [history.present]);

  const setTool = useCallback((next: MaskTool) => setToolState(next), []);

  const flush = useCallback(() => {
    frame.current = null;
    const d = live.current;
    setDraft(d ? (d.tool === 'box' ? { ...d } : { tool: d.tool, points: [...d.points] }) : null);
  }, []);
  const schedule = useCallback(() => {
    if (frame.current === null) frame.current = raf(flush);
  }, [flush]);
  const cancelStroke = useCallback(() => {
    if (frame.current !== null) cancelRaf(frame.current);
    frame.current = null;
    live.current = null;
    setDraft(null);
  }, []);
  useEffect(
    () => () => {
      if (frame.current !== null) cancelRaf(frame.current);
    },
    [],
  );

  const commit = (op: MaskOp | null) => {
    if (!op) return;
    const ops = opsRef.current;
    if (!canAdd(ops, op, runId)) return;
    const next = [...ops, op];
    opsRef.current = next;
    dispatch({ type: 'set', ops: next });
  };

  const pointAt = (e: { clientX: number; clientY: number }): Pt | null => {
    const el = layer.current;
    if (!el || !natural) return null;
    return toNormal(e.clientX, e.clientY, el.getBoundingClientRect(), natural);
  };

  const onDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (disabled || !natural) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const p = pointAt(e);
    if (!p) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (activeTool === 'tap') return;
    live.current =
      activeTool === 'box' ? { tool: 'box', from: p, to: p } : { tool: activeTool, points: [p] };
    schedule();
  };

  const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = live.current;
    if (!d) return;
    const p = pointAt(e);
    if (!p) return;
    if (d.tool === 'box') d.to = p;
    else {
      const last = d.points[d.points.length - 1]!;
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) < MIN_STEP) return;
      d.points.push(p);
    }
    schedule();
  };

  const onUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (disabled) return;
    if (activeTool === 'tap') {
      const p = pointAt(e);
      if (!p || !ready) return;
      const hit = segmentAt(segments.items, p[0], p[1]);
      if (hit) {
        const next = toggleSegment(opsRef.current, hit.label);
        if (next.length > opsRef.current.length && !canAdd(opsRef.current, next.at(-1)!, runId))
          return;
        opsRef.current = next;
        dispatch({ type: 'set', ops: next });
      }
      return;
    }
    const d = live.current;
    if (!d) return;
    const p = pointAt(e);
    if (p) {
      if (d.tool === 'box') d.to = p;
      else if (p[0] !== d.points.at(-1)![0] || p[1] !== d.points.at(-1)![1]) d.points.push(p);
    }
    cancelStroke();
    if (d.tool === 'box') commit(boxFrom(d.from, d.to));
    else if (d.tool === 'lasso') {
      const pts = finishLasso(d.points);
      commit(pts ? { kind: 'lasso', points: pts } : null);
    } else {
      const pts = finishStroke(d.points);
      commit(
        pts
          ? {
              kind: 'stroke',
              mode: d.tool === 'eraser' ? 'erase' : 'paint',
              width: clampWidth(width),
              points: pts,
            }
          : null,
      );
    }
  };

  // Shortcuts while edit mode is open (never while typing in a field).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (live.current) {
          e.preventDefault();
          e.stopPropagation();
          cancelStroke();
        }
        return;
      }
      if (typing(e.target) || disabled) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'z') {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? 'redo' : 'undo' });
        return;
      }
      if (mod || e.altKey) return;
      if (photoTools && (e.key === '[' || e.key === ']')) {
        e.preventDefault();
        setWidth((w) => clampWidth(w + (e.key === ']' ? SIZE_KEY_STEP : -SIZE_KEY_STEP)));
        return;
      }
      const to: MaskTool | null =
        k === 'b' ? 'brush' : k === 'e' ? 'eraser' : k === 'x' ? 'box' : k === 'l' ? 'lasso' : null;
      if (to) {
        e.preventDefault();
        setTool(to);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [dispatch, disabled, cancelStroke, setTool, photoTools]);

  const ops = history.present;
  const labels = selectedLabels(ops);
  const W = natural?.w ?? 0;
  const H = natural?.h ?? 0;
  const short = Math.min(W, H);
  const segFor = (label: string) => segments?.items.find((s) => s.label === label) ?? null;

  const strokeEl = (
    key: string,
    mode: 'paint' | 'erase',
    w: number,
    points: readonly Pt[],
  ): ReactNode => (
    <polyline
      key={key}
      points={points.map(([x, y]) => `${x * W},${y * H}`).join(' ')}
      fill="none"
      stroke={mode === 'paint' ? 'white' : 'black'}
      strokeWidth={Math.max(1, w * short)}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );

  const shapes: ReactNode[] = ops.map((op, i) => {
    if (op.kind === 'stroke') return strokeEl(`s${i}`, op.mode, op.width, op.points);
    if (op.kind === 'box')
      return (
        <rect
          key={`b${i}`}
          x={op.x * W}
          y={op.y * H}
          width={op.w * W}
          height={op.h * H}
          fill="white"
        />
      );
    if (op.kind === 'lasso')
      return (
        <polygon
          key={`l${i}`}
          points={op.points.map(([x, y]) => `${x * W},${y * H}`).join(' ')}
          fill="white"
        />
      );
    const seg = segFor(op.label);
    return seg ? (
      <g key={`g${i}`} fill="white" data-segment={op.label}>
        {hitRects(seg).map((r, j) => (
          <rect key={j} x={r.x * W} y={r.y * H} width={r.w * W} height={r.h * H} />
        ))}
      </g>
    ) : null;
  });
  if (draft && draft.tool !== 'box' && draft.tool !== 'lasso' && draft.points.length > 0) {
    const pts = draft.points.length === 1 ? [draft.points[0]!, draft.points[0]!] : draft.points;
    shapes.push(strokeEl('draft', draft.tool === 'eraser' ? 'erase' : 'paint', width, pts));
  }

  const draftOutline =
    draft?.tool === 'box' ? (
      <rect
        className={styles.maskDraft}
        x={Math.min(draft.from[0], draft.to[0]) * W}
        y={Math.min(draft.from[1], draft.to[1]) * H}
        width={Math.abs(draft.to[0] - draft.from[0]) * W}
        height={Math.abs(draft.to[1] - draft.from[1]) * H}
      />
    ) : draft?.tool === 'lasso' ? (
      <polyline
        className={styles.maskDraft}
        points={draft.points.map(([x, y]) => `${x * W},${y * H}`).join(' ')}
      />
    ) : null;

  // AHS-P06.3: the share of the picture the marks cover (the API's own estimate), photo tools only.
  const aspect = natural ? natural.w / natural.h : null;
  const coverage = useMemo(
    () =>
      photoTools && aspect && opsPaint(ops)
        ? opsCoverage(ops, runId, ready ? segments.items : [], aspect)
        : null,
    [photoTools, aspect, ops, runId, ready, segments],
  );
  // The dashed outline's ring and dash, in the picture's own pixels.
  const ringR = Math.max(1, Math.round(short * 0.003));
  const dash = Math.max(4, Math.round(short * 0.012));

  const toolButton = (value: MaskTool, label: string, icon: ReactNode, keys: string | null) => (
    <button
      type="button"
      className={styles.maskTool}
      aria-pressed={activeTool === value}
      aria-keyshortcuts={keys ?? undefined}
      title={
        photoTools
          ? keys
            ? t('ws.edit.tool_tip', { name: label, key: keys })
            : t('ws.edit.tap_help')
          : undefined
      }
      data-tool={value}
      disabled={disabled}
      onClick={() => setTool(value)}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
  // Off the size scale (18 px), kept from before G-02; the Icon hides itself from assistive tech.
  const icon = { px: 18 } as const;
  const brushy = activeTool === 'brush' || activeTool === 'eraser';
  const tip = (name: string, key: string) =>
    photoTools ? t('ws.edit.tool_tip', { name, key }) : undefined;

  const stageNode = (
    <div ref={stage} className={`${styles.stage} ${styles.editStage}`} data-edit-stage="">
      <div className={styles.maskStage}>
        {/* A private image through the API (cookie, then a signed redirect); never next/image. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          className={styles.canvasImage}
          src={src}
          alt={alt}
          draggable={false}
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth > 0 && img.naturalHeight > 0)
              setLoaded({ w: img.naturalWidth, h: img.naturalHeight });
          }}
        />
        {natural ? (
          <svg
            ref={layer}
            className={styles.maskLayer}
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="xMidYMid meet"
            role="img"
            aria-label={t('ws.edit.title')}
            aria-describedby={helpId}
            data-tool={activeTool}
            data-parts={ops.length}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={cancelStroke}
          >
            <defs>
              <filter id={blurId} x="-10%" y="-10%" width="120%" height="120%">
                <feGaussianBlur stdDeviation={Math.max(0.5, featherPx / 2)} />
              </filter>
              <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width={W} height={H}>
                <g filter={feather ? `url(#${blurId})` : undefined}>
                  <rect x="0" y="0" width={W} height={H} fill="black" />
                  {shapes}
                </g>
              </mask>
              {photoTools ? (
                <>
                  {/* The ring just outside the painted region: grow it, take the region away. */}
                  <filter
                    id={ringId}
                    x="-5%"
                    y="-5%"
                    width="110%"
                    height="110%"
                    colorInterpolationFilters="sRGB"
                  >
                    <feColorMatrix type="luminanceToAlpha" result="painted" />
                    <feMorphology in="painted" operator="dilate" radius={ringR} result="grown" />
                    <feComposite in="grown" in2="painted" operator="out" result="ring" />
                    <feFlood floodColor="white" result="white" />
                    <feComposite in="white" in2="ring" operator="in" />
                  </filter>
                  <mask id={edgeId} maskUnits="userSpaceOnUse" x="0" y="0" width={W} height={H}>
                    <g filter={`url(#${ringId})`}>{shapes}</g>
                  </mask>
                  <pattern
                    id={dashId}
                    patternUnits="userSpaceOnUse"
                    width={dash * 2}
                    height={dash * 2}
                    patternTransform="rotate(45)"
                  >
                    <rect className={styles.maskDash} x="0" y="0" width={dash} height={dash * 2} />
                  </pattern>
                </>
              ) : null}
            </defs>
            <rect
              className={styles.maskTint}
              data-feather={feather ? '' : undefined}
              x="0"
              y="0"
              width={W}
              height={H}
              mask={`url(#${maskId})`}
            />
            {photoTools ? (
              <rect
                data-mask-outline=""
                x="0"
                y="0"
                width={W}
                height={H}
                fill={`url(#${dashId})`}
                mask={`url(#${edgeId})`}
                pointerEvents="none"
              />
            ) : null}
            {draftOutline}
          </svg>
        ) : null}
      </div>
      {aiChip ? (
        <span className={styles.aiChip}>
          {aiChip === 'ai_edit' ? t('ws.canvas.ai_edit_chip') : t('ws.canvas.ai_chip')}
        </span>
      ) : null}
    </div>
  );

  const toolbar = (
    <div
      role="toolbar"
      aria-label={t('ws.edit.title')}
      className={photoTools ? `${styles.maskToolbar} ${styles.maskToolbarTop}` : styles.maskToolbar}
    >
      {toolButton('brush', t('ws.edit.brush'), <Icon name="edit" {...icon} />, 'B')}
      {toolButton('eraser', t('ws.edit.eraser'), <Icon name="eraser" {...icon} />, 'E')}
      {toolButton('box', t('ws.edit.box'), <Icon name="shape-square" {...icon} />, 'X')}
      {toolButton('lasso', t('ws.edit.lasso'), <Icon name="crop" {...icon} />, 'L')}
      {ready ? toolButton('tap', t('ws.edit.tap'), <Icon name="select" {...icon} />, null) : null}
      <button
        type="button"
        className={styles.maskTool}
        aria-keyshortcuts="Control+Z Meta+Z"
        title={tip(t('ws.edit.undo'), 'Ctrl or Cmd Z')}
        data-edit-action="undo"
        disabled={disabled || history.past.length === 0}
        onClick={() => dispatch({ type: 'undo' })}
      >
        <Icon name="undo" {...icon} />
        <span>{t('ws.edit.undo')}</span>
      </button>
      <button
        type="button"
        className={styles.maskTool}
        aria-keyshortcuts="Shift+Control+Z Shift+Meta+Z"
        title={tip(t('ws.edit.redo'), 'Shift Ctrl or Cmd Z')}
        data-edit-action="redo"
        disabled={disabled || history.future.length === 0}
        onClick={() => dispatch({ type: 'redo' })}
      >
        <Icon name="redo" {...icon} />
        <span>{t('ws.edit.redo')}</span>
      </button>
      <button
        type="button"
        className={styles.maskTool}
        data-edit-action="clear"
        disabled={disabled || ops.length === 0}
        onClick={() => dispatch({ type: 'clear' })}
      >
        <Icon name="delete" {...icon} />
        <span>{t('ws.edit.clear')}</span>
      </button>
      <button
        type="button"
        className={styles.maskTool}
        data-edit-action="whole"
        disabled={disabled}
        onClick={onWhole}
      >
        <Icon name="scan" {...icon} />
        <span>{t('ws.edit.select_whole')}</span>
      </button>
    </div>
  );

  const options = (
    <div className={styles.maskOptions}>
      {brushy ? (
        <label className={styles.maskSize} title={photoTools ? t('ws.edit.size_tip') : undefined}>
          <span>{t('ws.edit.size')}</span>
          <input
            type="range"
            min={Math.round(MIN_WIDTH * 1000)}
            max={Math.round(MAX_WIDTH * 1000)}
            step={2}
            value={Math.round(width * 1000)}
            aria-valuetext={sizeWord(width)}
            aria-keyshortcuts={photoTools ? '[ ]' : undefined}
            disabled={disabled}
            onChange={(e) => setWidth(clampWidth(Number(e.target.value) / 1000))}
          />
          <span className={styles.meta}>{sizeWord(width)}</span>
        </label>
      ) : null}
      <button
        type="button"
        className={styles.iconButton}
        aria-pressed={feather}
        data-edit-action="feather"
        aria-describedby={feather ? `${helpId}-feather` : undefined}
        onClick={toggleFeather}
      >
        {controlled ? t('ws.edit.soft_edge') : t('ws.edit.feather')}
      </button>
      {feather ? (
        <p id={`${helpId}-feather`} className={styles.help}>
          {controlled ? t('ws.edit.soft_edge_on_help') : t('ws.edit.feather_help')}
        </p>
      ) : null}
    </div>
  );

  const chips = segments ? (
    <SegmentChips
      segments={segments}
      selected={labels}
      disabled={disabled}
      onFind={onFindObjects}
      onToggle={(label) => {
        const next = toggleSegment(opsRef.current, label);
        if (next.length > opsRef.current.length && !canAdd(opsRef.current, next.at(-1)!, runId))
          return;
        opsRef.current = next;
        dispatch({ type: 'set', ops: next });
      }}
    />
  ) : null;

  const help = (
    <p id={helpId} className={styles.help}>
      {t('ws.edit.help')}
    </p>
  );

  if (!photoTools)
    return (
      <>
        {stageNode}
        <div className={styles.editTools}>
          {help}
          {toolbar}
          {options}
          {note}
          {chips}
        </div>
      </>
    );

  return (
    <>
      <div className={styles.editTools} data-mask-top="">
        {toolbar}
        {options}
      </div>
      {stageNode}
      <div className={styles.editTools}>
        {help}
        <p className={styles.meta} aria-live="polite" data-mask-coverage="">
          {coverage !== null ? coverageLine(coverage) : null}
        </p>
        {onKeep ? (
          <fieldset className={styles.maskKeep} disabled={disabled} data-mask-keep="">
            <legend className={styles.label}>{t('ws.edit.keep_title')}</legend>
            {KEEP_SURFACES.map((s) => (
              <label key={s} className={styles.maskKeepItem}>
                <input
                  type="checkbox"
                  checked={keep.includes(s)}
                  data-keep={s}
                  onChange={(e) =>
                    onKeep(
                      e.target.checked
                        ? KEEP_SURFACES.filter((k) => k === s || keep.includes(k))
                        : keep.filter((k) => k !== s),
                    )
                  }
                />
                <span>{t(`ws.edit.keep.${s}`)}</span>
              </label>
            ))}
          </fieldset>
        ) : null}
        {note}
        {chips}
      </div>
    </>
  );
}

/**
 * AHS-P06.3: the line after an edit's result, from the preservation checks (AHS-P06.7) when they
 * reach the screen: an icon plus words, never colour alone. Nothing while there is no verdict.
 */
export function OutsideMarkLine({ verdict }: { verdict: OutsideVerdict }) {
  const line = outsideMarkLine(verdict);
  if (!line) return null;
  return (
    <p className={styles.meta} role="status" data-outside-mark={verdict ?? undefined}>
      <Icon name={verdict === 'unchanged' ? 'check' : 'status-warning'} size={16} />
      <span>{line}</span>
    </p>
  );
}
