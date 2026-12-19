/*
 * AI-12 (`mvx_ai_save_share`): one "Save and share" step on the results screen. It does not add a
 * new path: each row calls what the screen already does (Keep, Add to a project, the share sheet
 * with links and Send to someone, Download). What it adds is the words: one line per row saying
 * what happens and what the receiver sees, and the one label every concept picture carries,
 * "Tatva AI concept, not measured". A picture still being checked can be seen but not shared or
 * downloaded; a held one never reaches here.
 * TODO(UX-03): the shared sheet kit replaces the row layout.
 */

import { aiConceptLabelLine } from '@tatva/contracts';
import { StyleSheet, View } from 'react-native';
import { BottomSheet } from '@/components/Overlays';
import { space } from '@/theme';
import { t, type WsKey } from './workspace-copy';
import { WsButton, WsText } from './ws-kit';

export interface SaveShareRow {
  id: 'keep' | 'project' | 'share' | 'download';
  title: WsKey;
  says: WsKey;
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
          title: 'ws.saveshare.keep',
          says: 'ws.saveshare.keep_says',
          onPress: i.saved ? null : i.onKeep,
          done: i.saved,
          ...(off ? { disabled: true } : {}),
        }
      : null,
    i.onProject
      ? {
          id: 'project',
          title: 'ws.saveshare.project',
          says: 'ws.saveshare.project_says',
          onPress: i.onProject,
          ...(off ? { disabled: true } : {}),
        }
      : null,
    i.onShare
      ? {
          id: 'share',
          title: 'ws.saveshare.share',
          says: 'ws.saveshare.share_says',
          onPress: i.onShare,
          disabled: i.checking || off,
        }
      : null,
    i.onDownload
      ? {
          id: 'download',
          title: 'ws.saveshare.download',
          says: 'ws.saveshare.download_says',
          onPress: i.onDownload,
          disabled: i.checking || off,
        }
      : null,
  ];
  return rows.filter((r): r is SaveShareRow => r !== null);
}

export function SaveShareSheet({
  rows,
  checking,
  pictureDate,
  onClose,
}: {
  rows: readonly SaveShareRow[];
  checking: boolean;
  /** The picture's own date (ISO), for the label line. */
  pictureDate: string | null;
  onClose: () => void;
}) {
  return (
    <BottomSheet visible onClose={onClose} title={t('ws.saveshare.title')} tabletPanel>
      <View style={s.body} testID="ws-saveshare-sheet">
        <WsText variant="caption" tone="secondary" testID="ws-saveshare-label">
          {aiConceptLabelLine(pictureDate)}
        </WsText>
        {checking ? (
          <WsText variant="small" live testID="ws-saveshare-checking">
            {t('ws.saveshare.checking')}
          </WsText>
        ) : null}
        {rows.map((r) => (
          <View key={r.id} style={s.row} testID={`ws-saveshare-${r.id}`}>
            {r.done ? (
              <WsText variant="label">{t('ws.saveshare.kept')}</WsText>
            ) : (
              <WsButton
                label={t(r.title)}
                variant="secondary"
                disabled={r.disabled === true || r.onPress === null}
                onPress={() => r.onPress?.()}
                testID={`ws-saveshare-${r.id}-button`}
              />
            )}
            <WsText variant="caption" tone="secondary">
              {t(r.says)}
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
