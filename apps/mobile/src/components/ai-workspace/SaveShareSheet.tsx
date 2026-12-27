/*
 * AI-12 (`mvx_ai_save_share`): one "Save and share" step on the results screen. It does not add a
 * new path: each row calls what the screen already does (Keep, Add to a project, the share sheet
 * with links and Send to someone, Download). What it adds is the words: one line per row saying
 * what happens and what the receiver sees, and the one label every concept picture carries,
 * "Tatva AI concept, not measured". A picture still being checked can be seen but not shared or
 * downloaded; a held one never reaches here.
 * TODO(UX-03): the shared sheet kit replaces the row layout.
 */

import { AI_SELECTION_COPY, SAVE_SHARE_COPY, aiConceptLabelLine } from '@tatva/contracts';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { BottomSheet } from '@/components/Overlays';
import { space } from '@/theme';
import { PUBLISH_CONCEPT } from '../publications/publish-copy';
import { HonestyLabel } from '../states/StateKit';
import { t } from './workspace-copy';
import { WsButton, WsText } from './ws-kit';

export interface SaveShareRow {
  id: 'keep' | 'project' | 'share' | 'download' | 'moodboard' | 'ask' | 'publish' | 'remove';
  title: string;
  says: string;
  /** Absent: the row is not offered. */
  onPress: (() => void) | null;
  /** Shown instead of the button (the design is already kept). */
  done?: boolean;
  disabled?: boolean;
}

/** The rows in their fixed order; rows with no action (a switch off, nothing to add to) are left out. */
export function saveShareRows(i: {
  saved: boolean;
  onKeep: (() => void) | null;
  onProject: (() => void) | null;
  onShare: (() => void) | null;
  onDownload: (() => void) | null;
  /** FR-8 and FR-9: the existing ways to a moodboard and to a professional. */
  onMoodboard?: (() => void) | null;
  onAsk?: (() => void) | null;
  /** PT-08 FR-1: absent while publishing is off. */
  onPublish?: (() => void) | null;
  /** FR-10: deletes this one picture. Absent for the member's own photo. */
  onRemove?: (() => void) | null;
  /** Checking: sharing and download wait for the check. */
  checking: boolean;
  /** Offline or a saved copy: nothing that writes. */
  readOnly?: boolean;
}): SaveShareRow[] {
  const off = i.readOnly === true;
  const rows: (SaveShareRow | null)[] = [
    i.onKeep || i.saved
      ? {
          id: 'keep',
          title: t('ws.saveshare.keep'),
          says: t('ws.saveshare.keep_says'),
          onPress: i.saved ? null : i.onKeep,
          done: i.saved,
          ...(off ? { disabled: true } : {}),
        }
      : null,
    i.onProject
      ? {
          id: 'project',
          title: t('ws.saveshare.project'),
          says: t('ws.saveshare.project_says'),
          onPress: i.onProject,
          ...(off ? { disabled: true } : {}),
        }
      : null,
    i.onShare
      ? {
          id: 'share',
          title: t('ws.saveshare.share'),
          says: t('ws.saveshare.share_says'),
          onPress: i.onShare,
          disabled: i.checking || off,
        }
      : null,
    i.onDownload
      ? {
          id: 'download',
          title: t('ws.saveshare.download'),
          says: t('ws.saveshare.download_says'),
          onPress: i.onDownload,
          disabled: i.checking || off,
        }
      : null,
    i.onMoodboard
      ? {
          id: 'moodboard',
          title: SAVE_SHARE_COPY.moodboard,
          says: SAVE_SHARE_COPY.moodboardSays,
          onPress: i.onMoodboard,
          disabled: i.checking || off,
        }
      : null,
    i.onAsk
      ? {
          id: 'ask',
          title: SAVE_SHARE_COPY.ask,
          says: SAVE_SHARE_COPY.askSays,
          onPress: i.onAsk,
          disabled: i.checking || off,
        }
      : null,
    i.onPublish
      ? {
          id: 'publish',
          title: PUBLISH_CONCEPT.row,
          says: PUBLISH_CONCEPT.row_says,
          onPress: i.onPublish,
          disabled: i.checking || off,
        }
      : null,
    i.onRemove
      ? {
          id: 'remove',
          title: SAVE_SHARE_COPY.remove,
          says: SAVE_SHARE_COPY.removeSays,
          onPress: i.onRemove,
          ...(off ? { disabled: true } : {}),
        }
      : null,
  ];
  return rows.filter((r): r is SaveShareRow => r !== null);
}

export function SaveShareSheet({
  rows,
  checking,
  offline = false,
  pictureDate,
  project,
  onClose,
}: {
  rows: readonly SaveShareRow[];
  checking: boolean;
  /** Says why nothing can be pressed (MVP-D-053: nothing is queued offline). */
  offline?: boolean;
  /** The picture's own date (ISO), for the label line. */
  pictureDate: string | null;
  /** INT-02: the save button that files the picture for a room, in place of the "project" row's. */
  project?: ReactNode;
  onClose: () => void;
}) {
  return (
    <BottomSheet visible onClose={onClose} title={t('ws.saveshare.title')} tabletPanel>
      <View style={s.body} testID="ws-saveshare-sheet">
        <HonestyLabel
          kind="ai_concept"
          line={aiConceptLabelLine(pictureDate)}
          testID="ws-saveshare-label"
        />
        {checking ? (
          <WsText variant="small" live testID="ws-saveshare-checking">
            {t('ws.saveshare.checking')}
          </WsText>
        ) : offline ? (
          <WsText variant="small" live testID="ws-saveshare-offline">
            {AI_SELECTION_COPY.offline}
          </WsText>
        ) : null}
        {rows.map((r) => (
          <View key={r.id} style={s.row} testID={`ws-saveshare-${r.id}`}>
            {r.done ? (
              <WsText variant="label">{t('ws.saveshare.kept')}</WsText>
            ) : r.id === 'project' && project ? (
              project
            ) : (
              <WsButton
                label={r.title}
                variant={r.id === 'remove' ? 'tertiary' : 'secondary'}
                disabled={r.disabled === true || r.onPress === null}
                onPress={() => r.onPress?.()}
                testID={`ws-saveshare-${r.id}-button`}
              />
            )}
            <WsText variant="caption" tone="secondary">
              {r.says}
            </WsText>
          </View>
        ))}
      </View>
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  body: { gap: space[12] },
  row: { gap: space[4] },
});
