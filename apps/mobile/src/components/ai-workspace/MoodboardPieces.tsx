/*
 * AI-07 FR-3: "Use these furniture pieces" on the look step, for a moodboard with listed products on
 * it. A press writes their names into the design's sentence, where they can be changed; no photo of
 * a maker is sent and nothing runs. A moodboard without products shows nothing here.
 */

import { REFERENCE_COPY as COPY, moodboardPieces, piecesIn, withPieces } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { ApiError } from '@/lib/api';
import { productsApi } from '@/lib/canvas/moodboard-products';
import { WsButton, WsNote } from './ws-kit';

export function MoodboardPieces({
  documentId,
  sentence,
  offline,
  onUse,
}: {
  documentId: string;
  /** The design's sentence as it is now. */
  sentence: string;
  offline: boolean;
  onUse: (sentence: string) => void;
}) {
  const [read, setRead] = useState<{ of: string; names: string[] | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const of = `${documentId}|${attempt}`;
  useEffect(() => {
    if (offline) return;
    let live = true;
    productsApi.list(documentId).then(
      (r) => live && setRead({ of: `${documentId}|${attempt}`, names: moodboardPieces(r.items) }),
      // A moodboard deleted since has no pieces to offer, and trying again would not help.
      (e: unknown) =>
        live &&
        setRead({
          of: `${documentId}|${attempt}`,
          names: e instanceof ApiError && e.status === 404 ? [] : null,
        }),
    );
    return () => {
      live = false;
    };
  }, [documentId, attempt, offline]);

  if (read?.of !== of) return null;
  if (!read.names)
    return (
      <WsNote
        title={COPY.piecesFailed}
        testID="look-pieces-failed"
        action={
          <WsButton
            label={COPY.piecesRetry}
            small
            disabled={offline}
            onPress={() => setAttempt((n) => n + 1)}
            testID="look-pieces-retry"
          />
        }
      />
    );
  const names = read.names;
  if (names.length === 0) return null;
  const used = piecesIn(sentence, names);
  const next = withPieces(sentence, names);
  const more = next !== sentence;
  return (
    <WsNote
      title={COPY.pieces}
      body={[
        names.join(', '),
        used === names.length
          ? COPY.piecesAdded
          : more
            ? COPY.piecesHelp
            : used > 0
              ? COPY.piecesSome(used, names.length)
              : COPY.piecesNoRoom,
      ].join('\n')}
      testID="look-pieces"
      {...(more
        ? {
            action: (
              <WsButton
                label={COPY.usePieces}
                small
                onPress={() => onUse(next)}
                testID="look-pieces-use"
              />
            ),
          }
        : {})}
    />
  );
}
