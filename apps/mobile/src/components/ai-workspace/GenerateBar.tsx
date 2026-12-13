/*
 * 02-SCREEN-SPECS.md section 3.8 "Generate footer" on the phone: the full-width primary button in
 * the sheet footer, visible at every snap point, with one line under it (the reason when it cannot
 * run, else "Uses 1 of N left until <date>" from the payload, never invented). The state and its
 * order of reasons come from `generateState` in `workspace-model.ts`, the same as the web bar.
 * ARD 08: a second line when the latest run used reference pictures as words only.
 * AHS-P08.5: with the photo tools on, "Change photo" (secondary) sits beside Generate (primary) in
 * the same sticky bar; the quota stays one line under both.
 */

import { View, StyleSheet } from 'react-native';
import { space } from '@/theme';
import { t } from './workspace-copy';
import { wordsOnlyLine, type GenState } from './workspace-model';
import { WsButton, WsText } from './ws-kit';

export function GenerateBar({
  state,
  onPress,
  wordsOnly,
  changePhoto,
}: {
  /** AHS-P08.5 (photo tools switch only): "Change photo" beside Generate; absent: as before. */
  changePhoto?: { disabled: boolean; onPress: () => void };
  state: GenState;
  onPress: () => void;
  /** ARD 08: the latest run's `references_as_words` ("1 reference was used as words only"). */
  wordsOnly?: number | null;
}) {
  const words = wordsOnlyLine(wordsOnly);
  const generate = (
    <WsButton
      testID="ws-generate"
      label={state.label}
      disabled={state.disabled}
      hint={state.line ?? undefined}
      onPress={onPress}
    />
  );
  return (
    <View style={s.bar} testID="ws-generate-bar">
      {changePhoto ? (
        <View style={s.row}>
          <View style={s.half}>
            <WsButton
              testID="ws-change-photo"
              label={t('ws.photo.change')}
              variant="secondary"
              hint={t('ws.photo.new_design_help')}
              disabled={changePhoto.disabled}
              onPress={changePhoto.onPress}
            />
          </View>
          <View style={s.half}>{generate}</View>
        </View>
      ) : (
        generate
      )}
      {state.line ? (
        <WsText variant="caption" tone="secondary" testID="ws-generate-line">
          {state.line}
        </WsText>
      ) : null}
      {words ? (
        <WsText variant="caption" tone="secondary" testID="ws-generate-words-only">
          {words}
        </WsText>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  bar: { gap: space[4] },
  row: { flexDirection: 'row', gap: space[8] },
  half: { flex: 1 },
});
