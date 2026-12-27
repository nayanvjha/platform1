'use client';

import { Icon } from '@tatva/icons/web';
import { useRef, useState } from 'react';
import styles from './studio.module.css';

export const UPLOAD_COPY = {
  title: 'Upload your plan',
  drop: 'Drop your plan here, or choose it from this computer.',
  release: 'Let go to read this plan.',
  choose: 'Choose a file',
  kinds: 'PNG, JPEG, PDF or DXF, up to 20 MB',
  /** While `features.plan_input` is off, drawings are not read. */
  kindsNoDrawing: 'PNG, JPEG or PDF, up to 20 MB',
  sample: 'Try a sample plan',
} as const;

const hasFile = (e: React.DragEvent) => [...e.dataTransfer.types].includes('Files');

/**
 * PS-06 (section 6): where a plan is chosen or dropped. The button is the keyboard and touch way in
 * and names what can be read; dropping is only a shortcut, so nothing depends on it. While a file
 * is being read (`busy`) a second one is not taken.
 */
export function UploadDropZone({
  accept,
  kinds,
  busy,
  onFile,
}: {
  accept: string;
  kinds: string;
  busy: boolean;
  onFile: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      className={`${styles.dropZone} ${over ? styles.dropZoneOver : ''}`}
      data-testid="upload-drop-zone"
      onDragOver={(e) => {
        if (!hasFile(e)) return;
        // Without this the browser opens the file in place of the studio.
        e.preventDefault();
        e.dataTransfer.dropEffect = busy ? 'none' : 'copy';
        if (!busy) setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        if (!hasFile(e)) return;
        e.preventDefault();
        setOver(false);
        const file = e.dataTransfer.files[0];
        if (file && !busy) onFile(file);
      }}
    >
      <Icon name="file-upload" size={24} />
      <p>{over ? UPLOAD_COPY.release : UPLOAD_COPY.drop}</p>
      <button
        type="button"
        className={`${styles.btnPrimary} ${styles.dropZoneChoose}`}
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        {UPLOAD_COPY.choose}
      </button>
      <p className={styles.caption}>{kinds}</p>
      <input
        ref={input}
        type="file"
        hidden
        accept={accept}
        aria-label="Plan file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Cleared, so the same file can be chosen again after a problem.
          e.target.value = '';
          if (file) onFile(file);
        }}
      />
    </div>
  );
}
