'use client';

import { scene } from '@tatva/core';
import { useState } from 'react';
import styles from './canvas.module.css';

/** MB-07 FR-1 on the web: a short note with a line to one item, made and undone as one step. */
export function NoteOnItemDialog({
  item,
  onDone,
  onClose,
}: {
  item: string;
  onDone: (words: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="note-on-item"
      className={styles.dialog}
      data-testid="note-on-item-dialog"
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) onDone(text);
        }}
      >
        <h2 id="note-on-item">{`Note on ${item}`}</h2>
        <label className={styles.muted} htmlFor="note-words">
          Your note
        </label>
        <textarea
          id="note-words"
          className={styles.commentInput}
          value={text}
          maxLength={scene.CALLOUT_MAX}
          autoFocus
          onChange={(e) => setText(e.target.value)}
        />
        <p className={styles.muted}>{`${text.length} of ${scene.CALLOUT_MAX}`}</p>
        <div className={styles.dialogActions}>
          <button type="button" className={styles.textButton} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={styles.primary} disabled={!text.trim()}>
            Add the note
          </button>
        </div>
      </form>
    </div>
  );
}
