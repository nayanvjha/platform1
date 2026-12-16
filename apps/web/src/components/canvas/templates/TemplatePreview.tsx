'use client';

import type { CanvasTemplateFull } from '@tatva/contracts';
import { scene } from '@tatva/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { readTemplate, templateFileSrc } from '../canvas-client';
import { SHARED_CANVAS_PALETTE, SHARED_CANVAS_PALETTE_DARK } from '../shared-canvas';
import canvas from '../canvas.module.css';
import styles from './templates.module.css';

/** The first page of a template, or everything when it has no page. */
function firstPage(elements: CanvasTemplateFull['elements']) {
  const page = elements
    .filter((e) => e.type === 'frame' && !e.parent_id && e.props.artboard)
    .sort((a, b) => a.y - b.y || a.x - b.x)[0];
  return scene.exportPages(
    elements,
    page ? { kind: 'frames', ids: [page.id] } : { kind: 'board' },
  )[0]!.rect;
}

/**
 * SMC-02: a template drawn by the renderer exports use, so it looks here as it will on paper. Both
 * themes are drawn and the page shows one (G-01). Decorative: the card or dialog carries the words.
 */
export function TemplatePreview({
  full,
  variant,
  pages = 'first',
  fileSrc = templateFileSrc,
}: {
  full: { template: { id: string }; elements: CanvasTemplateFull['elements'] };
  variant: 'thumb' | 'display';
  /** Staff see every page before they publish; members see the first. */
  pages?: 'first' | 'all';
  fileSrc?: typeof templateFileSrc;
}) {
  const [light, dark] = useMemo(() => {
    const images = new Map(
      full.elements.flatMap((e) =>
        typeof e.props.file_id === 'string'
          ? [[e.props.file_id, fileSrc(full.template.id, e.props.file_id, variant)] as const]
          : [],
      ),
    );
    const rect =
      pages === 'all'
        ? scene.exportPages(full.elements, { kind: 'board' })[0]!.rect
        : firstPage(full.elements);
    return [SHARED_CANVAS_PALETTE, SHARED_CANVAS_PALETTE_DARK].map((palette) =>
      scene.canvasSvg(full.elements, rect, { scale: 1, images, palette }),
    );
  }, [full, variant, pages, fileSrc]);
  // The renderer escapes every word and takes no markup from the template.
  return (
    <div className={styles.drawing} aria-hidden="true" data-testid="template-drawing">
      <div className={canvas.sharedLight} dangerouslySetInnerHTML={{ __html: light! }} />
      <div className={canvas.sharedDark} dangerouslySetInnerHTML={{ __html: dark! }} />
    </div>
  );
}

/** A card's picture, read only once the card is near the screen. */
export function TemplateThumb({ id }: { id: string }) {
  const host = useRef<HTMLSpanElement>(null);
  const [full, setFull] = useState<CanvasTemplateFull | null>(null);
  useEffect(() => {
    let live = true;
    const read = () =>
      void readTemplate(id).then((r) => {
        if (live && r.ok) setFull(r.data);
      });
    if (!host.current || typeof IntersectionObserver === 'undefined') {
      read();
      return () => {
        live = false;
      };
    }
    const seen = new IntersectionObserver(
      (rows) => {
        if (!rows.some((x) => x.isIntersecting)) return;
        seen.disconnect();
        read();
      },
      { rootMargin: '200px' },
    );
    seen.observe(host.current);
    return () => {
      live = false;
      seen.disconnect();
    };
  }, [id]);
  return (
    <span ref={host} className={styles.thumb}>
      {full ? <TemplatePreview full={full} variant="thumb" /> : null}
    </span>
  );
}
