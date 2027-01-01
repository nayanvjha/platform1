'use client';

import {
  type BoardCard,
  BoardList,
  type PlanScene,
  PlanVersionDetailWithLocks,
} from '@tatva/contracts';
import { type ReactNode, useEffect, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import { PlanThumb } from '../plan-studio/PlanThumb';
import styles from './share-preview.module.css';

/**
 * HZ-09 FR-3 on the web: the small picture beside a tick. The tick names it, so it is hidden from a
 * screen reader. Read after the list is drawn; one that cannot be read leaves the plain ground.
 */
function Frame({ kind, children }: { kind: string; children?: ReactNode }) {
  return (
    <span className={styles.frame} aria-hidden="true" data-preview={kind}>
      {children}
    </span>
  );
}

function Picture({ src }: { src: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (failed === src) return null;
  // A signed, private picture: the image optimiser must not keep a copy.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" loading="lazy" onError={() => setFailed(src)} />;
}

/** The member's boards, read once when the project has any to show. */
export function useBoardCards(wanted: boolean): Map<string, BoardCard> | null {
  const [boards, setBoards] = useState<Map<string, BoardCard> | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void memberFetch('/boards?limit=50', BoardList).then((r) => {
      if (live && r.ok) setBoards(new Map(r.data.data.map((b) => [b.id, b])));
    });
    return () => {
      live = false;
    };
  }, [wanted]);
  return boards;
}

export function BoardPreview({ card }: { card: BoardCard | undefined }) {
  const image = card?.cover ?? card?.thumbs[0];
  return (
    <Frame kind="board">
      {image ? (
        <Picture src={image.url} />
      ) : (
        card?.cover_swatches.map((s, i) => (
          <span key={`${s.hex}-${i}`} className={styles.band} style={{ background: s.hex }} />
        ))
      )}
    </Frame>
  );
}

export function PlanPreview({ id, version }: { id: string; version: number }) {
  const [scene, setScene] = useState<PlanScene | null>(null);
  useEffect(() => {
    let live = true;
    void memberFetch(
      `/plans/${encodeURIComponent(id)}/versions/${version}`,
      PlanVersionDetailWithLocks,
    ).then((r) => {
      if (live && r.ok) setScene(r.data.scene);
    });
    return () => {
      live = false;
    };
  }, [id, version]);
  return <Frame kind="plan">{scene ? <PlanThumb scene={scene} label="" /> : null}</Frame>;
}

export function ConceptPreview({ src }: { src: string | undefined }) {
  return <Frame kind="concept">{src ? <Picture src={src} /> : null}</Frame>;
}
