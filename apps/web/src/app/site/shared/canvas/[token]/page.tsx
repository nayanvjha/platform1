import { AI_PICTURE_LEVEL, SharedCanvas } from '@tatva/contracts';
import { scene } from '@tatva/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { OutputLevelBadge } from '@tatva/ui-web';
import { HonestyLabel } from '@tatva/ui-web/states/HonestyLabel';
import { commentSpots } from '@/components/canvas/comment-spots';
import { SharedCanvasComments } from '@/components/canvas/SharedCanvasComments';
import {
  SHARED_CANVAS_PALETTE,
  SHARED_CANVAS_PALETTE_DARK,
  sharedFileSrc,
} from '@/components/canvas/shared-canvas';
import canvasStyles from '@/components/canvas/canvas.module.css';
import { SHARE_TOKEN } from '@/components/sharing/share-check';
import styles from '@/components/sharing/design-share.module.css';
import { publicRead } from '@/lib/public-api';
import { readAppFeatures } from '@/lib/site-features';
import { presentMode } from '@/components/canvas/shared-canvas';

/**
 * G-15: a canvas shared as a view-only or comment-only link. Read on the server with no sign-in; never
 * indexed; the token keeps its case and never leaves as a referrer. The canvas is drawn with the same
 * renderer as exports, so "Made with Tatva AI" marks, match labels and credits show here too; comment pins
 * are not drawn. A missing, stopped or expired link is a 404 with "This moodboard is no longer
 * shared" (`./not-found.tsx`). A comment link lists the threads; a signed-in member may comment.
 */
export const metadata: Metadata = {
  title: { absolute: 'A moodboard shared with you | Tatva' },
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export const dynamic = 'force-dynamic';

export default async function SharedCanvasRoute({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  // MB-09: "Present" is a view of the same link (`?present=1`), only while `mvx_moodboard_share` is on.
  const flags = (await readAppFeatures())?.flags as
    Record<string, { state: string } | undefined> | undefined;
  const shareOn = flags?.mvx_moodboard_share?.state === 'on';
  const present = presentMode(shareOn, (await searchParams)?.present);
  if (!SHARE_TOKEN.test(token)) notFound();
  const res = await publicRead(`/shared/canvas/${encodeURIComponent(token)}`, SharedCanvas);
  if (res.kind === 'gone' || (res.kind === 'failed' && res.status >= 400 && res.status < 500))
    notFound();
  if (res.kind !== 'ok')
    throw new Error(`shared canvas ${res.kind === 'failed' ? res.status : ''}`);
  const c = res.data;
  const [page] = scene.exportPages(c.elements, { kind: 'board' });
  const images = new Map(
    c.elements
      .map((e) => (typeof e.props.file_id === 'string' ? e.props.file_id : null))
      .filter((f): f is string => !!f)
      .map((f) => [f, sharedFileSrc(token, f)] as const),
  );
  // G-15 gap close: drawn on both themes; CSS shows the one the page is on (G-01 dark_theme rules).
  const draw = (palette: scene.CanvasPalette) =>
    scene.canvasSvg(c.elements, page!.rect, { scale: 1, images, palette });
  const svg = c.elements.length ? draw(SHARED_CANVAS_PALETTE) : null;
  const svgDark = c.elements.length ? draw(SHARED_CANVAS_PALETTE_DARK) : null;
  const empty = <p className={styles.meta}>This moodboard is empty.</p>;
  const drawing =
    svg && svgDark ? (
      <div role="img" aria-label={`The moodboard ${c.title}`}>
        {/* The SVG is built from escaped text by the shared renderer (no markup from the canvas passes through). */}
        <div
          className={`${styles.canvasView} ${canvasStyles.sharedLight}`}
          data-theme-drawing="light"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
        <div
          className={`${styles.canvasView} ${canvasStyles.sharedDark}`}
          data-theme-drawing="dark"
          dangerouslySetInnerHTML={{ __html: svgDark }}
        />
      </div>
    ) : null;
  return (
    <article
      className={styles.page}
      data-testid="canvas-share-view"
      data-present={present ? 'on' : undefined}
    >
      {present ? null : (
        <p className={styles.banner} role="note">
          {c.role === 'commenter'
            ? 'Shared with you to look at and comment on. You cannot change it.'
            : 'Shared with you to look at. You cannot change it.'}
        </p>
      )}
      <h1 className="t-title-1">{c.title}</h1>
      {scene.hasTatvaAiItem(c.elements) ? (
        // W1.01: every Tatva AI picture here is level 1; the renderer prints it on each picture too.
        <>
          <OutputLevelBadge level={1} reason={AI_PICTURE_LEVEL.output_level_reason} />
          {shareOn ? (
            <p data-testid="shared-ai-label">
              <HonestyLabel kind="ai_concept" />
            </p>
          ) : null}
        </>
      ) : null}
      {c.threads && !present ? (
        <SharedCanvasComments
          token={token}
          threads={c.threads}
          spots={drawing ? commentSpots(c.elements, page!.rect) : []}
          rect={drawing ? page!.rect : undefined}
        >
          {drawing ?? empty}
        </SharedCanvasComments>
      ) : (
        (drawing ?? empty)
      )}
      <p className={styles.note}>
        Pictures marked Made with Tatva AI were made with Tatva AI and are Level 1: Visual idea
        only. Product cards show how close a product is to the design; prices are not shown.
      </p>
      {shareOn ? (
        <Link
          href={present ? `/shared/canvas/${token}` : `/shared/canvas/${token}?present=1`}
          data-testid="canvas-present-toggle"
        >
          {present ? 'Exit presentation' : 'Present'}
        </Link>
      ) : null}
      {present ? null : <Link href="/">Make your own on Tatva</Link>}
    </article>
  );
}
