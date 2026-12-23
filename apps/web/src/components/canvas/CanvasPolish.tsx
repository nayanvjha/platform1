'use client';

import { Icon } from '@tatva/icons/web';
import type { IconName } from '@tatva/icons';
import { useEffect, useRef, type ReactNode } from 'react';
import { Skeleton } from '@/components/ui/Skeleton';
import { tabId, tabPanelId, Tabs } from '@tatva/ui-web/ui/Tabs';
import styles from './polish.module.css';

/**
 * SMC-15 (S-09, ref-3 order): the polished chrome of the web canvas. Chrome only: no tool, save path
 * or scene change. Drawn while `features.smc_canvas_polish` is on.
 */

/** "Mod" in the shortcut table, as this computer's keyboard names it. */
export const keyWords = (keys: string, mac: boolean) =>
  keys.replaceAll('Mod', mac ? 'Cmd' : 'Ctrl');

/** A dialog takes the focus when it opens, so Escape and Tab work inside it at once. */
export function useFocusOnOpen(on: boolean) {
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (on) box.current?.focus();
  }, [on]);
  return box;
}

export type RightTab = 'layers' | 'comments' | 'versions';
const PREFIX = 'canvas-side';

/** Layers, Comments and Versions as one panel. On a narrow window it opens over the canvas. */
export function SidePanel({
  tabs,
  value,
  onChange,
  open,
  onClose,
  children,
}: {
  tabs: { key: RightTab; label: string }[];
  /** Null while another panel (Add, Templates, Board brief) is open: that one has its own heading. */
  value: RightTab | null;
  onChange: (t: RightTab) => void;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className={styles.side} data-open={open || undefined} data-testid="canvas-side">
      {value ? (
        <>
          <div className={styles.sideTabs}>
            <Tabs
              label="Moodboard panels"
              tabs={tabs}
              value={value}
              onChange={onChange}
              idPrefix={PREFIX}
            />
            <button type="button" className={styles.sideClose} onClick={onClose}>
              Close
            </button>
          </div>
          <div
            role="tabpanel"
            id={tabPanelId(PREFIX, value)}
            aria-labelledby={tabId(PREFIX, value)}
            className={styles.sidePanel}
            data-tabbed="true"
          >
            {children}
          </div>
        </>
      ) : (
        <div className={styles.sidePanel}>{children}</div>
      )}
    </div>
  );
}

/** An empty canvas offers its first step instead of a blank page. */
export function FirstSteps({
  onImport,
  onText,
  onSwatch,
}: {
  onImport: () => void;
  onText: () => void;
  /** Only where this canvas may take colours and materials (`canvas_interior_tools`). */
  onSwatch?: () => void;
}) {
  const step = (label: string, icon: IconName, onPick: () => void) => (
    <button type="button" onClick={onPick}>
      <Icon name={icon} size={20} />
      {label}
    </button>
  );
  return (
    <section className={styles.first} aria-labelledby="first-title" data-testid="canvas-first">
      <h2 id="first-title">Start this moodboard</h2>
      <p>Choose a tool on the left, drop a picture here, or begin with one of these.</p>
      <div className={styles.firstSteps}>
        {step('Import', 'image-add', onImport)}
        {step('Add text', 'text', onText)}
        {onSwatch ? step('Add swatch', 'palette', onSwatch) : null}
      </div>
    </section>
  );
}

/** The canvas is on its way: the shape of a page, never an empty stage that looks finished. */
export function CanvasSkeleton() {
  return (
    <div className={styles.skeleton} data-testid="canvas-skeleton">
      <Skeleton variant="card" label="Loading the moodboard" />
    </div>
  );
}
