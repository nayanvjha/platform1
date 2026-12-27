'use client';

/*
 * AI-07 FR-3 on the web: "Use these furniture pieces" on the look step, for a moodboard with listed
 * products on it. A press writes their names into the design's sentence, where they can be changed;
 * no photo of a maker is sent and nothing runs. A moodboard without products shows nothing here.
 */

import { REFERENCE_COPY as COPY, moodboardPieces, piecesIn, withPieces } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { readMoodboardProducts } from '@/components/canvas/canvas-client';
import { buttonClass } from '@/components/ui/button-class';
import styles from './workspace.module.css';

export function MoodboardPieces({
  documentId,
  sentence,
  online,
  onUse,
}: {
  documentId: string;
  /** The design's sentence as it is now. */
  sentence: string;
  online: boolean;
  onUse: (sentence: string) => void;
}) {
  const [read, setRead] = useState<{ of: string; names: string[] | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const of = `${documentId}|${attempt}`;
  useEffect(() => {
    if (!online) return;
    let live = true;
    void readMoodboardProducts(documentId).then((r) => {
      if (live)
        setRead({
          of: `${documentId}|${attempt}`,
          // A moodboard deleted since has no pieces to offer, and trying again would not help.
          names: r.ok ? moodboardPieces(r.data.items) : r.status === 404 ? [] : null,
        });
    });
    return () => {
      live = false;
    };
  }, [documentId, attempt, online]);

  if (read?.of !== of) return null;
  if (!read.names)
    return (
      <p className={styles.help} role="status" data-look-pieces="failed">
        {COPY.piecesFailed}{' '}
        <button
          type="button"
          className={styles.linkButton}
          disabled={!online}
          onClick={() => setAttempt((n) => n + 1)}
        >
          {COPY.piecesRetry}
        </button>
      </p>
    );
  const names = read.names;
  if (names.length === 0) return null;
  const used = piecesIn(sentence, names);
  const next = withPieces(sentence, names);
  const more = next !== sentence;
  return (
    <section className={styles.panel} aria-label={COPY.pieces} data-look-pieces="">
      <h2 className="t-title-3">{COPY.pieces}</h2>
      <ul>
        {names.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
      <p className={styles.help} role="status">
        {used === names.length
          ? COPY.piecesAdded
          : more
            ? COPY.piecesHelp
            : used > 0
              ? COPY.piecesSome(used, names.length)
              : COPY.piecesNoRoom}
      </p>
      {more ? (
        <button
          type="button"
          className={buttonClass('secondary')}
          data-use-pieces=""
          onClick={() => onUse(next)}
        >
          {COPY.usePieces}
        </button>
      ) : null}
    </section>
  );
}
