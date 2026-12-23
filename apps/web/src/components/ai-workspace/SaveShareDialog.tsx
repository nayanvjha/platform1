'use client';

/*
 * AI-12 (`mvx_ai_save_share`) on the web: one "Save and share" step beside the picture, the same
 * rows and words as the phone. Each row calls what the page already does; it adds what happens, what
 * the receiver sees, and the one label "Tatva AI concept, not measured". Closed while the picture is
 * still being checked. No model call.
 */

import {
  AI_SELECTION_COPY,
  SAVE_SHARE_COPY,
  SavedMoodboardBoard,
  aiConceptLabelLine,
  type RedesignVersion,
} from '@tatva/contracts';
import { useRouter } from 'next/navigation';
import { useRef, useState, type ReactNode } from 'react';
import { UseInProject } from '@/components/member/UseInProject';
import { Dialog } from '@/components/ui/Dialog';
import { memberFetch } from '@/lib/member-api';
import { t } from './workspace-copy';
import styles from './workspace.module.css';

export function SaveShareDialog({
  projectId,
  version,
  outputId,
  kept,
  online,
  checking,
  records,
  onKeep,
  onShare,
  onDownload,
  askHref,
  onClose,
}: {
  projectId: string;
  version: RedesignVersion;
  /** The made picture behind this version, when it is one; a moodboard starts from it. */
  outputId: string | null;
  kept: boolean;
  online: boolean;
  checking: boolean;
  /** `mvx_ai_project_records` is on. */
  records: boolean;
  /** Absent: the row is not offered (its own switch is off, or nothing to do). */
  onKeep: (() => void) | null;
  onShare: (() => void) | null;
  onDownload: (() => void) | null;
  askHref: string | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const boardKey = useRef<string | null>(null);
  const closed = !online || checking;

  const moodboard = async () => {
    if (!outputId || busy) return;
    boardKey.current ??= crypto.randomUUID();
    setBusy(true);
    setFailed(false);
    const r = await memberFetch(
      `/workspace/projects/${projectId}/concepts/${outputId}/moodboard`,
      SavedMoodboardBoard,
      { method: 'POST', headers: { 'idempotency-key': boardKey.current } },
    );
    setBusy(false);
    if (r.ok) router.push(`/boards/${r.data.board_id}`);
    else setFailed(true);
  };
  const row = (
    id: string,
    title: string,
    says: string,
    onPress: (() => void) | null,
    off: boolean,
    node?: ReactNode,
  ) =>
    onPress || node ? (
      <div data-save-share={id}>
        {node ?? (
          <button
            type="button"
            className={styles.iconButton}
            disabled={off}
            onClick={() => onPress?.()}
          >
            {title}
          </button>
        )}
        <p className={styles.help}>{says}</p>
      </div>
    ) : null;

  return (
    <Dialog
      open
      title={t('ws.saveshare.title')}
      body={aiConceptLabelLine(version.created_at)}
      confirmLabel={t('ws.saveshare.done')}
      onConfirm={onClose}
      onClose={onClose}
    >
      <div className={styles.dialogFields}>
        {checking ? (
          <p role="status">{t('ws.saveshare.checking')}</p>
        ) : !online ? (
          <p role="status">{AI_SELECTION_COPY.offline}</p>
        ) : null}
        {row(
          'keep',
          t('ws.saveshare.keep'),
          t('ws.saveshare.keep_says'),
          kept ? null : onKeep,
          !online,
          kept ? <strong>{t('ws.saveshare.kept')}</strong> : undefined,
        )}
        {records
          ? row(
              'project',
              '',
              t('ws.saveshare.project_says'),
              null,
              closed,
              <UseInProject
                key={version.id}
                versionId={version.id}
                asConcept
                disabledReason={
                  !online ? AI_SELECTION_COPY.offline : checking ? AI_SELECTION_COPY.checking : null
                }
              />,
            )
          : null}
        {row('share', t('ws.saveshare.share'), t('ws.saveshare.share_says'), onShare, closed)}
        {row(
          'download',
          t('ws.saveshare.download'),
          t('ws.saveshare.download_says'),
          onDownload,
          closed,
        )}
        {row(
          'moodboard',
          SAVE_SHARE_COPY.moodboard,
          SAVE_SHARE_COPY.moodboardSays,
          outputId ? () => void moodboard() : null,
          closed || busy,
        )}
        {failed ? <p role="alert">{t('ws.saveshare.moodboard_failed')}</p> : null}
        {row(
          'ask',
          SAVE_SHARE_COPY.ask,
          SAVE_SHARE_COPY.askSays,
          askHref ? () => router.push(askHref) : null,
          closed,
        )}
      </div>
    </Dialog>
  );
}
