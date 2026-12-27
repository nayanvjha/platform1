'use client';

import { focusables, restoreFocus } from '@tatva/ui-web/kit/place';
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import styles from './canvas.module.css';

/** What Tab really stops at: of a set of radio buttons, only the chosen one. */
const tabStops = (box: HTMLElement) =>
  focusables(box).filter(
    (el) =>
      !(el instanceof HTMLInputElement && el.type === 'radio' && !el.checked) ||
      ![...box.querySelectorAll<HTMLInputElement>('input[type="radio"]:checked')].some(
        (on) => on.name === el.name,
      ),
  );

/**
 * The box of every moodboard dialog (QA-07 FR-9). Each says `aria-modal`, so the keyboard has to agree:
 * focus moves in when it opens, Tab and Shift+Tab stay inside, Escape closes it wherever the focus is
 * in it (also after the control that had it is switched off or taken away), and the focus goes back to the button that opened it unless the editor has already moved it on.
 */
export function ModalBox({
  labelledBy,
  testId,
  role = 'dialog',
  onClose,
  children,
}: {
  labelledBy: string;
  testId?: string;
  role?: 'dialog' | 'alertdialog';
  /** Left out where the person has to choose, because either answer drops someone's changes. */
  onClose?: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Read before the box is drawn: a field inside may take the focus as it appears.
  const [opener] = useState(() =>
    typeof document === 'undefined' ? null : document.activeElement,
  );
  useLayoutEffect(() => {
    const box = ref.current!;
    if (!box.contains(document.activeElement)) box.focus();
    return () => {
      const now = document.activeElement;
      if (!now || now === document.body || box.contains(now)) restoreFocus(opener);
    };
  }, [opener]);
  // "Suggest" is switched off while it works, then its form goes away: the focus would fall to the page,
  // where Escape and Tab no longer reach the dialog. Looked at after every change to what is inside.
  useLayoutEffect(() => {
    const now = document.activeElement;
    if (!now || now === document.body || (ref.current!.contains(now) && now.matches(':disabled')))
      ref.current!.focus();
  });
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      return onClose?.();
    }
    if (e.key !== 'Tab') return;
    const stops = tabStops(ref.current!);
    const at = document.activeElement;
    const to = e.shiftKey ? stops.at(-1) : stops[0];
    const leaving = e.shiftKey ? at === stops[0] || at === ref.current : at === stops.at(-1);
    if (stops.length && !leaving) return;
    e.preventDefault();
    (to ?? ref.current!).focus();
  };
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role={role}
      aria-modal="true"
      aria-labelledby={labelledBy}
      className={styles.dialog}
      data-testid={testId}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
}
