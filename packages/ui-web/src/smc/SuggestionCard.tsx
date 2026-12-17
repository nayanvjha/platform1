'use client';

import { Icon } from '@tatva/icons/web';
import { useId, useState, type ReactNode } from 'react';
import { Button } from '../ui/Button';
import styles from './smc.module.css';

export type SuggestionState = 'proposed' | 'applied' | 'dismissed' | 'failed';

/**
 * SMC-17 Tatva AI suggestion card shell (doc 19 section 2; P3 the model proposes, P6 undoable).
 * Nothing changes until the member presses Apply; an applied suggestion offers Undo; a failure
 * says so and offers to try again. The caller owns the change itself: this card only asks.
 * Consumers: UXP-21 + A9, SMC-12, SMC-02 layout proposals, SMC-09 fixes.
 */
export function SuggestionCard({
  title,
  why,
  state,
  onApply,
  onUndo,
  onDismiss,
  onRetry,
  failure,
  children,
}: {
  title: string;
  why?: string;
  state: SuggestionState;
  onApply: () => void;
  onUndo?: () => void;
  onDismiss: () => void;
  onRetry?: () => void;
  failure?: string;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const whyId = useId();
  if (state === 'dismissed') return null;
  return (
    <section
      className={styles.suggestion}
      aria-label={`Tatva AI suggestion: ${title}`}
      data-state={state}
    >
      <p className={styles.suggestionEyebrow}>
        <Icon name="ai" size={16} aria-hidden="true" />
        <span>Tatva AI suggestion</span>
      </p>
      <p className={styles.suggestionTitle}>{title}</p>
      {children}
      {why ? (
        <>
          <button
            type="button"
            className={styles.textButton}
            aria-expanded={open}
            aria-controls={whyId}
            onClick={() => setOpen((v) => !v)}
          >
            Why
          </button>
          <p id={whyId} hidden={!open} className={styles.suggestionWhy}>
            {why}
          </p>
        </>
      ) : null}
      <div className={styles.suggestionActions} aria-live="polite">
        {state === 'proposed' ? (
          <>
            <Button variant="primary" onClick={onApply}>
              Apply
            </Button>
            <Button variant="tertiary" onClick={onDismiss}>
              Not now
            </Button>
          </>
        ) : null}
        {state === 'applied' ? (
          <>
            <span className={styles.suggestionDone}>
              <Icon name="check" size={16} aria-hidden="true" /> Applied
            </span>
            {onUndo ? (
              <Button variant="secondary" onClick={onUndo}>
                Undo
              </Button>
            ) : null}
          </>
        ) : null}
        {state === 'failed' ? (
          <>
            <span role="alert" className={styles.suggestionFailed}>
              {failure ?? 'This suggestion could not be applied. Nothing on your board changed.'}
            </span>
            {onRetry ? (
              <Button variant="secondary" onClick={onRetry}>
                Try again
              </Button>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  );
}
