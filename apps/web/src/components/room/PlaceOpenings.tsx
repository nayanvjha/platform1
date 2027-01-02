'use client';

import type { Side } from '../room-view/types';
import { SegmentedControl } from '@tatva/ui-web/kit/SegmentedControl';
import { Button } from '@tatva/ui-web/ui/Button';
import { Field } from '@tatva/ui-web/ui/Field';
import { useRef, useState, type PointerEvent } from 'react';
import {
  centredAt,
  cornerOf,
  distance,
  draftError,
  feet,
  feetWords,
  isFlat,
  kept,
  nearestWall,
  USUAL,
  usually,
  wallOf,
  type Draft,
  type Placed,
  type Room,
} from './openings';
import styles from './openings.module.css';

const SIDES = [
  { value: 'top', label: 'Top' },
  { value: 'right', label: 'Right' },
  { value: 'bottom', label: 'Bottom' },
  { value: 'left', label: 'Left' },
] as const;
const WALL = 150;
const PAD = 360;
const INCH = 25.4;
const NAME = { door: 'Door', window: 'Window' } as const;

/**
 * A finger on the handle slides it and does not scroll the page. `touch-action` alone is not enough
 * on a shape inside a drawing, and React cannot refuse a touch, so it is refused here.
 */
function holdStill(el: SVGRectElement | null) {
  if (!el) return;
  const refuse = (e: TouchEvent) => e.preventDefault();
  el.addEventListener('touchstart', refuse, { passive: false });
  return () => el.removeEventListener('touchstart', refuse);
}

/** The strip of wall an opening stands in, `deep` across and centred on the wall. */
function strip(r: Room, o: Placed, deep: number) {
  const across = { top: 0, left: 0, bottom: r.length_mm, right: r.width_mm }[o.side];
  const out = o.side === 'top' || o.side === 'left' ? -WALL / 2 : WALL / 2;
  const from = across + out - deep / 2;
  return isFlat(o.side)
    ? { x: o.at_mm, y: from, width: o.width_mm, height: deep }
    : { x: from, y: o.at_mm, width: deep, height: o.width_mm };
}

/**
 * The empty room from above. A person picks the door or the window, taps a wall and slides it; the
 * wall buttons, the arrow keys and the typed distance do the same without a pointer. What they leave
 * out stays Tatva's to assume.
 */
export function PlaceOpenings({
  room,
  value,
  onChange,
  draft,
  onDraft,
}: {
  room: Room;
  value: readonly Placed[];
  onChange: (next: Placed[]) => void;
  /** A distance being typed. The form holds it, so that no plan is made from one that is wrong. */
  draft: Draft | null;
  onDraft: (next: Draft | null) => void;
}) {
  // What is placed, and the kinds that are not placed yet.
  const missing = (['door', 'window'] as const).filter((k) => !value.some((o) => o.kind === k));
  const count = { door: 0, window: 0 };
  const total = (k: Placed['kind']) => value.filter((o) => o.kind === k).length;
  const list = [
    ...value.map((o, i) => ({
      key: String(i),
      kind: o.kind,
      name: total(o.kind) > 1 ? `${NAME[o.kind]} ${++count[o.kind]}` : NAME[o.kind],
    })),
    ...missing.map((kind) => ({ key: kind, kind, name: NAME[kind] })),
  ].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'door' ? -1 : 1));
  const [picked, setPicked] = useState(list[0]!.key);
  const svg = useRef<SVGSVGElement>(null);
  const grab = useRef<{ side: Side; by: number; moved: boolean } | null>(null);

  const item = list.find((x) => x.key === picked) ?? list[0]!;
  const index = /^\d+$/.test(item.key) ? Number(item.key) : -1;
  const now = value[index] ?? null;
  const settle = () => onDraft(null);
  const pick = (key: string) => {
    settle();
    setPicked(key);
  };
  const put = (o: Placed) => {
    if (index < 0) setPicked(String(value.length));
    onChange(index < 0 ? [...value, o] : value.map((x, i) => (i === index ? o : x)));
  };
  const move = (o: Placed) => {
    settle();
    put(o);
  };
  const blank = { kind: item.kind, ...USUAL[item.kind] };
  const onWall = (side: Side) =>
    now?.side === side ? null : move(usually(room, side, now ?? blank));

  const at = (e: { clientX: number; clientY: number }) => {
    const m = svg.current?.getScreenCTM();
    return m ? new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()) : null;
  };
  const slide = (e: PointerEvent) => {
    const p = grab.current && now ? at(e) : null;
    if (!p) return;
    const { side, along } = nearestWall(room, p);
    if (side !== grab.current!.side) grab.current = { side, by: 0, moved: true };
    const next = centredAt(room, now!, side, along - grab.current!.by);
    if (next.side === now!.side && next.at_mm === now!.at_mm) return;
    grab.current!.moved = true;
    move(next);
  };

  const shown = draft ?? (now ? feet(now.at_mm) : { ft: '', in: '' });
  const error = draftError(room, value, draft);
  const type = (next: { ft?: string; in?: string }) => {
    if (!now) return;
    const all = { index, ft: shown.ft, in: shown.in, ...next };
    onDraft(all);
    const d = distance(room, now, all);
    if ('mm' in d) put(kept(room, { ...now, at_mm: d.mm }));
  };
  const free = now ? wallOf(room, now.side) - now.width_mm : 0;
  const slug = item.kind;

  return (
    <div className={styles.place}>
      <SegmentedControl
        label="What to place"
        value={item.key}
        onChange={pick}
        options={list.map((x) => ({ value: x.key, label: x.name }))}
      />
      <svg
        ref={svg}
        className={styles.room}
        viewBox={`${-PAD} ${-PAD} ${room.width_mm + 2 * PAD} ${room.length_mm + 2 * PAD}`}
        role="group"
        aria-label={`Your empty room from above. Tap a wall to put the ${slug} there.`}
        onClick={(e) => {
          const p = at(e);
          if (!p) return;
          const { side, along } = nearestWall(room, p);
          const o = usually(room, side, now ?? blank);
          move(centredAt(room, o, side, along));
        }}
      >
        <rect
          x={-WALL / 2}
          y={-WALL / 2}
          width={room.width_mm + WALL}
          height={room.length_mm + WALL}
          strokeWidth={WALL}
          className={styles.walls}
        />
        {value.map((o, i) => {
          const mine = i === index;
          const s = strip(room, o, WALL + 8);
          const [cx, cy] = [s.x + s.width / 2, s.y + s.height / 2];
          const inward = 330;
          const label = {
            top: [cx, inward],
            bottom: [cx, room.length_mm - inward + 120],
            left: [180, cy],
            right: [room.width_mm - 180, cy],
          }[o.side];
          return (
            <g key={i} data-mine={mine || undefined} className={styles.opening}>
              <rect {...s} strokeWidth={mine ? 40 : 20} data-kind={o.kind} className={styles.gap} />
              <text
                x={label[0]}
                y={label[1]}
                textAnchor={isFlat(o.side) ? 'middle' : o.side === 'left' ? 'start' : 'end'}
                fontSize={190}
                className={styles.name}
                aria-hidden="true"
              >
                {list.find((x) => x.key === String(i))?.name}
              </text>
              {mine ? (
                <rect
                  {...strip(room, o, 2 * PAD - WALL)}
                  rx={60}
                  strokeWidth={40}
                  ref={holdStill}
                  className={styles.handle}
                  tabIndex={0}
                  role="slider"
                  aria-label={`${item.name} on the ${o.side} wall`}
                  aria-orientation={isFlat(o.side) ? 'horizontal' : 'vertical'}
                  aria-valuemin={0}
                  aria-valuemax={wallOf(room, o.side) - o.width_mm}
                  aria-valuenow={o.at_mm}
                  aria-valuetext={`${feetWords(o.at_mm)} from the ${cornerOf(o.side)} corner`}
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => {
                    const p = at(e);
                    if (!p) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    e.currentTarget.focus({ preventScroll: true });
                    const along = isFlat(o.side) ? p.x : p.y;
                    const by = along - o.at_mm - o.width_mm / 2;
                    grab.current = { side: o.side, by, moved: false };
                  }}
                  onPointerMove={slide}
                  onPointerUp={() => (grab.current = null)}
                  onPointerCancel={() => (grab.current = null)}
                  onKeyDown={(e) => {
                    const step = {
                      ArrowLeft: -INCH,
                      ArrowUp: -INCH,
                      ArrowRight: INCH,
                      ArrowDown: INCH,
                      PageUp: -12 * INCH,
                      PageDown: 12 * INCH,
                      Home: -free,
                      End: free,
                    }[e.key];
                    if (step === undefined) return;
                    e.preventDefault();
                    move(kept(room, { ...o, at_mm: Math.round(o.at_mm + step) }));
                  }}
                />
              ) : null}
            </g>
          );
        })}
      </svg>
      <div className={styles.row}>
        <p id="room-wall">
          {now
            ? `Wall for the ${slug}`
            : `Tap a wall in the drawing, or choose one for the ${slug}`}
        </p>
        <SegmentedControl
          label={`Wall for the ${slug}`}
          value={now?.side ?? ('' as Side)}
          onChange={onWall}
          options={SIDES}
        />
      </div>
      {now ? (
        <>
          <fieldset className={styles.typed}>
            <legend>
              From the {cornerOf(now.side)} corner to the {slug}
            </legend>
            <Field
              label="Feet"
              inputMode="numeric"
              maxLength={2}
              value={shown.ft}
              error={error?.at === 'ft' ? error.error : null}
              onChange={(e) => type({ ft: e.target.value })}
              onBlur={() => !error && settle()}
            />
            <Field
              label="Inches"
              inputMode="decimal"
              maxLength={4}
              value={shown.in}
              error={error?.at === 'in' ? error.error : null}
              onChange={(e) => type({ in: e.target.value })}
              onBlur={() => !error && settle()}
            />
          </fieldset>
          <Button
            variant="tertiary"
            size="sm"
            onClick={() => {
              settle();
              setPicked(
                value.some((x, i) => i !== index && x.kind === now.kind)
                  ? String(
                      value.filter((_, i) => i !== index).findIndex((x) => x.kind === now.kind),
                    )
                  : now.kind,
              );
              onChange(value.filter((_, i) => i !== index));
            }}
          >
            Take the {slug} off the drawing
          </Button>
        </>
      ) : null}
    </div>
  );
}
