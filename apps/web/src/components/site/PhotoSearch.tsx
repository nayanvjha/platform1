'use client';

import {
  CROP_START,
  CROP_STEP,
  dragRect,
  narrowVisualHits,
  VISUAL_SEARCH_COPY as C,
  VisualSearchResult,
  VisualSearchStatus,
  visualCountLine,
  type CropPart,
  type VisualChip,
  type VisualChipPick,
  type VisualSearchCrop,
  type VisualSearchHit,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import Link from 'next/link';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import { SaveIdea } from '@/components/ideas/SaveIdea';
import { memberFetch } from '@/lib/member-api';
import { PHOTO_MAX_BYTES, PHOTO_TYPES, preparePhoto } from './photo-search';
import styles from './photo-search.module.css';

/**
 * PT-07 "Find this look" on the search page: pick a photo, mark an area with a pointer or the arrow
 * keys, and see library designs that look similar. The photo stays in this tab; only the small copy
 * of the marked area is sent. Drawn only when the server says this member may use it (FR-9).
 */

export const PHOTO_WORDS = {
  choose: 'Choose a photo',
  wrong: 'Choose a JPEG, PNG or WebP photo of up to 8 MB.',
  keys: 'Drag a corner, or focus it and use the arrow keys.',
} as const;

const NAME: Record<CropPart, string> = {
  move: 'The chosen area',
  tl: 'Top left corner of the area',
  tr: 'Top right corner of the area',
  bl: 'Bottom left corner of the area',
  br: 'Bottom right corner of the area',
};
const KEYS: Record<string, [number, number]> = {
  ArrowLeft: [-CROP_STEP, 0],
  ArrowRight: [CROP_STEP, 0],
  ArrowUp: [0, -CROP_STEP],
  ArrowDown: [0, CROP_STEP],
};
const pct = (n: number) => `${n * 100}%`;

function Grip({
  part,
  rect,
  stage,
  onChange,
  className,
  style,
}: {
  part: CropPart;
  rect: VisualSearchCrop;
  stage: RefObject<HTMLDivElement | null>;
  onChange: (r: VisualSearchCrop) => void;
  className: string | undefined;
  style: CSSProperties;
}) {
  // Where the pointer and the box were when this drag began.
  const start = useRef({ rect, x: 0, y: 0 });
  const onKeyDown = (e: KeyboardEvent) => {
    const step = KEYS[e.key];
    if (!step) return;
    e.preventDefault();
    onChange(dragRect(rect, part, ...step));
  };
  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    start.current = { rect, x: e.clientX, y: e.clientY };
  };
  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const box = stage.current?.getBoundingClientRect();
    if (e.buttons === 0 || !box?.width || !box.height) return;
    const from = start.current;
    const dx = (e.clientX - from.x) / box.width;
    const dy = (e.clientY - from.y) / box.height;
    onChange(dragRect(from.rect, part, dx, dy));
  };
  return (
    <button
      type="button"
      aria-label={NAME[part]}
      className={className}
      style={style}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
    />
  );
}

function Crop({
  src,
  rect,
  onChange,
}: {
  src: string;
  rect: VisualSearchCrop;
  onChange: (r: VisualSearchCrop) => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const grip = { rect, stage, onChange };
  return (
    <div ref={stage} className={styles.stage}>
      {/* eslint-disable-next-line @next/next/no-img-element -- the member's own photo, in this tab */}
      <img src={src} alt="Your photo" className={styles.photo} draggable={false} />
      <Grip
        {...grip}
        part="move"
        className={styles.area}
        style={{ left: pct(rect.x), top: pct(rect.y), width: pct(rect.w), height: pct(rect.h) }}
      />
      {(['tl', 'tr', 'bl', 'br'] as const).map((part) => (
        <Grip
          key={part}
          {...grip}
          part={part}
          className={styles.handle}
          style={{
            left: pct(part === 'tl' || part === 'bl' ? rect.x : rect.x + rect.w),
            top: pct(part === 'tl' || part === 'tr' ? rect.y : rect.y + rect.h),
          }}
        />
      ))}
    </div>
  );
}

type State =
  | { at: 'crop' }
  | { at: 'searching' }
  | { at: 'results'; hits: VisualSearchHit[] }
  | { at: 'problem'; message: string; words?: true };

function values(hits: readonly VisualSearchHit[], of: (h: VisualSearchHit) => VisualChip[]) {
  return [...new Map(hits.flatMap(of).map((c) => [c.slug, c])).values()];
}

export function PhotoSearch({
  save,
  findPros = false,
  roomNames,
}: {
  save: boolean;
  /** FR-6: each result leads to professionals (`mvx_look_search`). */
  findPros?: boolean;
  /** Room labels, from the server page: this file stays clear of `@tatva/core`. */
  roomNames: Readonly<Record<string, string>>;
}) {
  const [available, setAvailable] = useState(false);
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [rect, setRect] = useState<VisualSearchCrop>(CROP_START);
  const [state, setState] = useState<State>({ at: 'crop' });
  const [pick, setPick] = useState<VisualChipPick>({});
  const [wrong, setWrong] = useState(false);
  const inputId = useId();
  // Only the newest search may answer: a new photo makes an answer still on its way out of date.
  const seq = useRef(0);

  useEffect(() => {
    let live = true;
    void memberFetch('/ideas/visual-search', VisualSearchStatus).then(
      (res) => live && setAvailable(res.ok),
    );
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => () => void (photo && URL.revokeObjectURL(photo.url)), [photo]);

  if (!available) return null;

  const choose = (file: File | undefined) => {
    if (!file) return;
    const ok = PHOTO_TYPES.includes(file.type) && file.size <= PHOTO_MAX_BYTES;
    setWrong(!ok);
    if (!ok) return;
    seq.current += 1;
    setPhoto({ file, url: URL.createObjectURL(file) });
    setRect(CROP_START);
    setState({ at: 'crop' });
  };

  const search = async (area: VisualSearchCrop | null) => {
    if (!photo) return;
    const mine = ++seq.current;
    setState({ at: 'searching' });
    let image: string;
    try {
      image = await preparePhoto(photo.file, area);
    } catch {
      if (mine === seq.current) setState({ at: 'problem', message: C.failed });
      return;
    }
    if (mine !== seq.current) return;
    const res = await memberFetch('/ideas/visual-search', VisualSearchResult, {
      method: 'POST',
      body: { mime: 'image/jpeg', image_base64: image },
    });
    if (mine !== seq.current) return;
    if (res.ok) {
      setPick({});
      return setState({ at: 'results', hits: res.data.data });
    }
    if (res.details.reason === 'index_not_ready')
      return setState({ at: 'problem', message: C.not_ready, words: true });
    setState({
      at: 'problem',
      message: res.status === 0 ? C.offline : res.status === 429 ? C.rate_limited : C.failed,
    });
  };

  const chips = (kind: keyof VisualChipPick, list: readonly VisualChip[]) =>
    list.length === 0 ? null : (
      <div className={styles.chips}>
        {list.map((c) => (
          <button
            key={c.slug}
            type="button"
            className={styles.chip}
            aria-pressed={pick[kind] === c.slug}
            onClick={() =>
              setPick((p) => ({ ...p, [kind]: p[kind] === c.slug ? undefined : c.slug }))
            }
          >
            {c.name}
          </button>
        ))}
      </div>
    );

  const hits = state.at === 'results' ? state.hits : [];
  const shown = narrowVisualHits(hits, pick);

  return (
    <section aria-labelledby={`${inputId}-title`} className={styles.panel}>
      <h2 id={`${inputId}-title`} className="t-title-3">
        {C.title}
      </h2>
      <label htmlFor={inputId}>{photo ? C.change_photo : PHOTO_WORDS.choose}</label>
      <input
        id={inputId}
        type="file"
        accept={PHOTO_TYPES.join(',')}
        onChange={(e) => choose(e.target.files?.[0])}
      />
      {wrong ? <p role="alert">{PHOTO_WORDS.wrong}</p> : null}
      {photo ? (
        <>
          <p>
            {C.choose_area}. {PHOTO_WORDS.keys}
          </p>
          <Crop src={photo.url} rect={rect} onChange={setRect} />
          <div className={styles.actions}>
            <button
              type="button"
              className={buttonClass('primary', 'md')}
              disabled={state.at === 'searching'}
              onClick={() => void search(rect)}
            >
              {C.search}
            </button>
            <button
              type="button"
              className={buttonClass('secondary', 'md')}
              disabled={state.at === 'searching'}
              onClick={() => void search(null)}
            >
              {C.whole_photo}
            </button>
          </div>
        </>
      ) : null}
      <p role="status">
        {state.at === 'searching'
          ? C.searching
          : state.at === 'results'
            ? visualCountLine(shown.length)
            : ''}
      </p>
      {state.at === 'problem' ? (
        <p role="alert">
          {state.message} {state.words ? <a href="#site-q">{C.not_ready_action}</a> : null}
        </p>
      ) : null}
      {state.at === 'results' ? (
        <>
          <h3 className="t-title-3">{C.heading}</h3>
          {chips(
            'room',
            values(hits, (h) =>
              h.design.room
                ? [{ slug: h.design.room, name: roomNames[h.design.room] ?? h.design.room }]
                : [],
            ),
          )}
          {chips(
            'colour',
            values(hits, (h) => h.colours),
          )}
          {chips(
            'material',
            values(hits, (h) => h.materials),
          )}
          {shown.length === 0 ? <p>{C.nothing}</p> : null}
          <ul className={styles.grid}>
            {shown.map(({ design: d }) => (
              <li key={d.id} className={styles.card}>
                {/* eslint-disable-next-line @next/next/no-img-element -- immutable public image route */}
                <img
                  src={d.image.w400 ?? d.image.display}
                  alt={d.image.alt}
                  loading="lazy"
                  className={styles.picture}
                />
                {/* Only Tatva AI concepts have a page of their own on the website today. */}
                {d.label === 'ai_concept' ? (
                  <Link href={`/ideas/tatva-ai/${d.id}`} prefetch={false}>
                    {d.title}
                  </Link>
                ) : (
                  <span>{d.title}</span>
                )}
                <span className={styles.meta}>
                  {d.source_name}
                  {d.label === 'ai_concept' ? ' · Made with Tatva AI' : ''}
                </span>
                <span className={styles.meta}>{d.attribution.text}</span>
                {findPros ? (
                  <Link href={`/professionals/look?design=${d.id}`} prefetch={false}>
                    Find professionals for this look
                  </Link>
                ) : null}
                {save ? (
                  <SaveIdea
                    ideaId={d.id}
                    libraryDesign
                    title={d.title}
                    roomType={d.room}
                    sections={false}
                    boardsPage={false}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
