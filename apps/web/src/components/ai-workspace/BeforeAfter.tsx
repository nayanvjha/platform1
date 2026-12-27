'use client';

/*
 * AHS-P06.4 (doc 23 section 5.12): the one compare view of a picture result, behind the photo tools
 * switch. The existing `CompareSlider` (Wall Studio) draws the picture over the member's photo, cut
 * at a divider dragged with the pointer or moved with the arrow keys in 5 percent steps (Home and
 * End go to the ends). "Show original" and "Show idea" do the same without dragging. The label
 * "Tatva AI visual idea" stays visible whatever the divider shows. Nothing animates, so reduced
 * motion needs no special case.
 */

import { useState } from 'react';
import { CompareSlider } from '@/components/wall-studio/CompareSlider';
import { t } from './workspace-copy';
import styles from './workspace.module.css';

/** AI-08 FR-2: the names of the zoom buttons in compare, the same as on the single picture. */
export const compareZoomWords = () => ({
  in: t('ws.canvas.zoom_in'),
  out: t('ws.canvas.zoom_out'),
  fit: t('ws.canvas.zoom_reset'),
});

/** Arrow keys move the divider by this many percent. */
export const BEFORE_AFTER_STEP = 5;

export function BeforeAfter({
  before,
  after,
  afterAlt,
}: {
  /** The member's own photo. */
  before: string;
  /** The Tatva AI picture. */
  after: string;
  afterAlt: string;
}) {
  // The divider's position from the left: 0 shows only the idea, 100 only the original.
  const [pos, setPos] = useState(50);
  return (
    <div className={styles.beforeAfter} data-before-after="">
      <CompareSlider
        before={before}
        after={after}
        afterAlt={afterAlt}
        labels={{
          before: t('ws.compare.before'),
          after: t('ws.compare.after'),
          slider: t('ws.compare.slider'),
          beforeAlt: t('ws.canvas.original'),
        }}
        help={null}
        value={pos}
        onValue={setPos}
        keyStep={BEFORE_AFTER_STEP}
        zoom={compareZoomWords()}
      />
      <div className={styles.beforeAfterBar}>
        <p className={styles.beforeAfterLabel} data-idea-label="">
          {t('ws.compare.idea_label')}
        </p>
        <div className={styles.resultBar} role="group" aria-label={t('ws.compare.views')}>
          <button
            type="button"
            className={styles.iconButton}
            aria-pressed={pos === 100}
            onClick={() => setPos(100)}
          >
            {t('ws.compare.show_original')}
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-pressed={pos === 0}
            onClick={() => setPos(0)}
          >
            {t('ws.compare.show_idea')}
          </button>
        </div>
      </div>
    </div>
  );
}
