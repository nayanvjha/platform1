import type { scene } from '@tatva/core';
import { useEffect, useRef, useState } from 'react';
import type { PhoneDoc } from '@/lib/canvas/doc';
import type { PageListener } from '@/lib/canvas/use-canvas-doc';
import { ScenePage } from './SceneView';

interface Ahead {
  /** The document the page already shows. */
  now: PhoneDoc;
  /** The scenes it replaces: while the editor still holds one of them, the page is ahead of it. */
  over: ReadonlySet<scene.Scene>;
}

/**
 * MB-04 AC-2: the page of the moodboard editor. An undo or redo is drawn here at once; the editor
 * round it (bars, tools, open panel) takes several times as long to draw and follows. As soon as the
 * editor holds the same scene or a newer one, the page shows what the editor gives it again.
 */
export function LivePage({
  base,
  onPage,
  ...page
}: Parameters<typeof ScenePage>[0] & {
  /** The editor's scene, without what a finger is moving right now (`sc` has that on top). */
  base: scene.Scene;
  onPage: (draw: PageListener) => () => void;
}) {
  const [ahead, setAhead] = useState<Ahead | null>(null);
  const held = useRef(base);
  useEffect(() => {
    held.current = base;
  }, [base]);
  useEffect(
    () =>
      onPage((was, now) => {
        const editor = held.current;
        setAhead((a) => ({
          now,
          // A second undo before the editor caught up still replaces what the first one replaced.
          over: new Set([...(a?.over.has(editor) ? a.over : []), editor, was.scene]),
        }));
      }),
    [onPage],
  );
  const first = ahead && page.sc === base && ahead.over.has(base) ? ahead.now : null;
  return <ScenePage {...page} sc={first?.scene ?? page.sc} files={first?.files ?? page.files} />;
}
