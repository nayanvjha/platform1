'use client';

import type { MoodboardPalettes } from '@tatva/contracts';
import { type scene } from '@tatva/core';
import type { FinishInfo } from '@tatva/design';
import { useEffect, useState } from 'react';
import { loadCatalogueFinishes } from '@/lib/catalogue';
import { pictureColours, readPalettes } from './canvas-client';
import styles from './canvas.module.css';
import { SharePalette } from './SharePalette';

type Colour = { hex: string; family: string };
type Palette = { name: string; colours: Colour[] };
const SIDE = 96;
const GAP = 8;

/** The scene with a recolour laid over it, for the preview; the document itself is unchanged. */
export function recoloured(
  sc: Map<string, scene.SceneElement>,
  plan: scene.Recolour,
): Map<string, scene.SceneElement> {
  const out = new Map(sc);
  for (const o of plan.ops) {
    const e = o.op === 'update' ? out.get(o.id) : undefined;
    if (e && o.op === 'update' && o.fields.props) out.set(e.id, { ...e, props: o.fields.props });
  }
  return out;
}

/** A row of swatches as one group (the phone's rule), so it moves as one thing. */
export function colourRowOps(
  at: { x: number; y: number },
  colours: readonly Colour[],
  topZ: number,
  newId: () => string,
): scene.SceneOp[] {
  const group = newId();
  const base = { rotation: 0, locked: false };
  return [
    {
      op: 'create',
      element: {
        ...base,
        id: group,
        type: 'group',
        parent_id: null,
        z: topZ + 1,
        x: Math.round(at.x),
        y: Math.round(at.y),
        w: colours.length * (SIDE + GAP) - GAP,
        h: SIDE,
        props: { name: 'Palette' },
      },
    },
    ...colours.map((c, i): scene.SceneOp => ({
      op: 'create',
      element: {
        ...base,
        id: newId(),
        type: 'swatch',
        parent_id: group,
        z: i + 1,
        x: i * (SIDE + GAP),
        y: 0,
        w: SIDE,
        h: SIDE,
        props: { hex: c.hex, name: c.family, family: c.family },
      },
    })),
  ];
}

/**
 * MB-05 (TODO(UX-03): the shared sheet kit replaces this dialog): the colours of a chosen photo, the
 * ready palettes and, with a colour chosen, the finish it stands for. Measured by code or from the
 * library, never Tatva AI.
 */
export function PaletteDialog({
  docId,
  one,
  share,
  onAdd,
  onFinish,
  onRecolour,
  onClose,
}: {
  docId: string;
  /** The one thing chosen on the canvas. */
  one: scene.SceneElement | undefined;
  /** FR-7: the colours on the moodboard to share, and whether the server has them all. */
  share: { ids: string[]; saved: boolean };
  onAdd: (colours: Colour[]) => void;
  onFinish: (props: { hex: string; name: string; finish: object }) => void;
  onRecolour: (name: string, colours: { hex: string; name: string }[]) => void;
  onClose: () => void;
}) {
  const photo = one && (one.type === 'image' || one.type === 'product') ? one : undefined;
  const [list, setList] = useState<MoodboardPalettes['palettes'] | 'error' | null>(null);
  const [picked, setPicked] = useState<Palette | null>(null);
  const [note, setNote] = useState('');
  const [finishes, setFinishes] = useState<readonly FinishInfo[]>([]);
  const swatch = one?.type === 'swatch';
  useEffect(() => {
    void readPalettes().then((r) => setList(r.ok ? r.data.palettes : 'error'));
    if (swatch) void loadCatalogueFinishes().then(setFinishes);
  }, [swatch]);
  const read = async () => {
    if (!photo) return;
    setNote('Finding colours.');
    const r = await pictureColours(docId, photo.id);
    if (!r.ok) return setNote('We could not read colours from this photo. Try another.');
    setPicked({ name: 'your photo', colours: r.data.colours });
    setNote('Colours measured from your photo. Real paint can look different.');
  };
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="palette-title"
      className={styles.dialog}
      data-testid="palette-dialog"
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <h2 id="palette-title">Palette and finishes</h2>
      {swatch ? (
        <label>
          Finish for this colour{' '}
          <select
            value={(one.props.finish as { finish_id?: string } | undefined)?.finish_id ?? ''}
            onChange={(e) => {
              const f = finishes.find((x) => x.id === e.target.value);
              if (!f) return;
              const surface = f.surfaces[0] ?? 'furniture';
              const finish = { finish_id: f.id, name: f.label, family: f.family, surface };
              onFinish({ hex: f.hex.toLowerCase(), name: f.label, finish });
            }}
          >
            <option value="">No finish</option>
            {finishes.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {photo ? (
        <button type="button" className={styles.textButton} onClick={() => void read()}>
          Find colours in this photo
        </button>
      ) : null}
      <fieldset className={styles.fields}>
        <legend>From style</legend>
        {list === null ? <p className={styles.muted}>Loading palettes.</p> : null}
        {list === 'error' ? (
          <p className={styles.muted}>Palettes could not load. Close this and try again.</p>
        ) : null}
        {(Array.isArray(list) ? list : []).map((p) => (
          <label key={p.id}>
            <input
              type="radio"
              name="palette"
              checked={picked?.name === p.name}
              onChange={() => {
                setNote('');
                setPicked({ name: p.name, colours: p.colours });
              }}
            />
            {p.name}
            <Strip colours={p.colours} />
          </label>
        ))}
      </fieldset>
      {picked ? (
        <ul className={styles.importGrid} aria-label={`Colours of ${picked.name}`}>
          {picked.colours.map((c) => (
            <li key={c.hex}>
              <Strip colours={[c]} /> {c.family}{' '}
              <button
                type="button"
                className={styles.textButton}
                aria-label={`Copy ${c.family}, ${c.hex.toUpperCase()}`}
                onClick={() =>
                  void navigator.clipboard.writeText(c.hex.toUpperCase()).then(
                    () => setNote(`${c.hex.toUpperCase()} copied.`),
                    () => setNote('The colour value was not copied. Try again.'),
                  )
                }
              >
                {c.hex.toUpperCase()}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <p className={styles.muted} role="status">
        {note}
      </p>
      {/* Other colours to share: a picture already made is no longer the one asked for. */}
      <SharePalette key={share.ids.join()} docId={docId} ids={share.ids} saved={share.saved} />
      <div className={styles.dialogActions}>
        <button type="button" className={styles.textButton} onClick={onClose}>
          Close
        </button>
        <button
          type="button"
          className={styles.textButton}
          disabled={!picked}
          onClick={() => picked && onAdd(picked.colours)}
        >
          Add to moodboard
        </button>
        <button
          type="button"
          className={styles.textButton}
          disabled={!picked}
          onClick={() =>
            picked &&
            onRecolour(
              picked.name,
              picked.colours.map((c) => ({ hex: c.hex, name: c.family })),
            )
          }
        >
          Recolour moodboard
        </button>
      </div>
    </div>
  );
}

function Strip({ colours }: { colours: readonly Colour[] }) {
  return (
    <span aria-hidden="true" className={styles.paletteStrip}>
      {colours.map((c) => (
        <span key={c.hex} style={{ background: c.hex }} />
      ))}
    </span>
  );
}

/** The recolour being looked at: what changes, what is kept, and the two ways out. */
export function RecolourBar({
  name,
  plan,
  onApply,
  onCancel,
}: {
  name: string;
  plan: scene.Recolour;
  onApply: () => void;
  onCancel: () => void;
}) {
  return (
    <section className={styles.presentBar} aria-label="Recolour preview" data-testid="recolour-bar">
      <p role="status">
        Previewing {name}.{' '}
        {plan.changed
          ? `${plan.changed} ${plan.changed === 1 ? 'item changes' : 'items change'}`
          : 'Nothing changes'}
        {plan.kept ? `, ${plan.kept} locked ${plan.kept === 1 ? 'item' : 'items'} kept` : ''}.
        Photos stay as they are.
      </p>
      <button
        type="button"
        className={styles.textButton}
        disabled={!plan.ops.length}
        onClick={onApply}
      >
        Apply
      </button>
      <button type="button" className={styles.textButton} onClick={onCancel}>
        Cancel
      </button>
    </section>
  );
}
