'use client';

/*
 * AHS-P06.4: the three actions under a Tatva AI picture on the web, behind the photo tools switch
 * (the phone has its own `ResultActionRow`). Each calls what the screen passes in, so the server
 * calls stay the existing ones:
 * - Save: keeps the design (the existing Keep); once kept it says "Saved".
 * - Continue from this: opens "Change one part" with this picture as the base of the next edit.
 * - Redo with changes: an edit opens again on the picture it changed, with its words filled in; a
 *   design takes the person to the description, where the settings it was made with are kept.
 * An action the screen cannot offer here is left out, never shown as a dead button.
 */

import { Button } from '@/components/ui/Button';
import { t } from './workspace-copy';
import styles from './workspace.module.css';

export function ResultActions({
  saved,
  disabled,
  onSave,
  onContinue,
  onRedo,
}: {
  /** True once the design is kept (a saved version is always saved). */
  saved: boolean;
  /** Offline, or an image still being checked: nothing that writes. */
  disabled: boolean;
  onSave: (() => void) | null;
  onContinue: (() => void) | null;
  onRedo: (() => void) | null;
}) {
  return (
    <div className={styles.resultBar} role="group" aria-label={t('ws.result.actions')}>
      {saved ? (
        <span className={styles.badge} data-result-saved="">
          {t('ws.result.saved')}
        </span>
      ) : onSave ? (
        <Button size="sm" disabled={disabled} onClick={onSave} data-result-action="save">
          {t('ws.result.save')}
        </Button>
      ) : null}
      {onContinue ? (
        <button
          type="button"
          className={styles.iconButton}
          disabled={disabled}
          data-result-action="continue"
          onClick={onContinue}
        >
          {t('ws.result.continue')}
        </button>
      ) : null}
      {onRedo ? (
        <button
          type="button"
          className={styles.iconButton}
          disabled={disabled}
          data-result-action="redo"
          onClick={onRedo}
        >
          {t('ws.result.redo')}
        </button>
      ) : null}
    </div>
  );
}
