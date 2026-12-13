import type { CaptureKind, CaptureMethod, SiteCaptureRoom } from '@tatva/contracts';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { measurementBody, previewState, SINGLE_KINDS, siteCaptureApi } from '@/lib/site-capture';
import { space } from '@/theme';
import { Button } from '../Button';
import { Radio, Switch } from '../Choice';
import { FilterChip } from '../Display';
import { BottomSheet } from '../Overlays';
import { Banner, useOffline } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { CAPTURE, KIND_LABEL, METHOD_LABEL } from './capture-copy';
import { StateChip } from './StateChip';

const KINDS: CaptureKind[] = ['length', 'width', 'height', 'wall', 'opening', 'other'];
const METHODS: CaptureMethod[] = ['tape', 'laser', 'assumed'];

/**
 * Design parity P2.10, screen 109: one measurement. What it is (length, width, height, a wall, an
 * opening or other, with a name for the last three), the size in millimetres, how it was measured
 * (tape, laser meter or a best guess), "I measured this in the room", a note, and the state it will
 * show as (D-TB-03, the server's own rule, which the server applies again on save). Saved with
 * `POST /plans/{id}/site-capture/rooms/{roomId}/measurements`.
 */
export function MeasurementSheet({
  planId,
  roomId,
  initialKind,
  onClose,
  onSaved,
}: {
  planId: string;
  roomId: string;
  initialKind: CaptureKind;
  onClose: () => void;
  onSaved: (room: SiteCaptureRoom) => void;
}) {
  const offline = useOffline();
  const [kind, setKind] = useState<CaptureKind>(initialKind);
  const [label, setLabel] = useState('');
  const [value, setValue] = useState('');
  const [method, setMethod] = useState<CaptureMethod>('tape');
  const [onSite, setOnSite] = useState(true);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<'value' | 'label' | null>(null);
  const single = SINGLE_KINDS.includes(kind);

  const save = async () => {
    setError(null);
    const built = measurementBody({ kind, label, value, method, onSite, note });
    if (!built.ok) {
      setFieldError(built.reason);
      return;
    }
    setFieldError(null);
    setBusy(true);
    try {
      onSaved(await siteCaptureApi.addMeasurement(planId, roomId, built.body));
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === 'BLOCKED_TEXT'
          ? CAPTURE.blocked
          : e instanceof ApiError && e.code === 'LIMIT_REACHED'
            ? CAPTURE.measurementLimit
            : offline
              ? CAPTURE.offline
              : CAPTURE.saveFailed,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      visible
      onClose={onClose}
      dismissible={!busy}
      title={CAPTURE.sheetTitle}
      footer={
        <Button
          label={CAPTURE.save}
          loading={busy}
          loadingLabel={CAPTURE.saving}
          disabled={offline}
          reason={offline ? CAPTURE.offline : undefined}
          onPress={() => void save()}
          testID="measure-save"
        />
      }
    >
      <View style={styles.form} testID="measure-sheet">
        <View style={styles.chips} accessibilityRole="radiogroup">
          {KINDS.map((k) => (
            <FilterChip
              key={k}
              single
              label={KIND_LABEL[k]}
              selected={kind === k}
              onPress={() => setKind(k)}
              testID={`measure-kind-${k}`}
            />
          ))}
        </View>
        {single ? null : (
          <TextField
            label={CAPTURE.name}
            value={label}
            onChangeText={setLabel}
            placeholder={CAPTURE.namePlaceholder}
            maxLength={60}
            error={fieldError === 'label' ? CAPTURE.needLabel : null}
            testID="measure-label"
          />
        )}
        <TextField
          label={CAPTURE.measurement}
          value={value}
          onChangeText={setValue}
          keyboardType="number-pad"
          suffix={<Text tone="secondary">mm</Text>}
          helper={CAPTURE.example}
          error={fieldError === 'value' ? CAPTURE.needValue : null}
          testID="measure-value"
        />
        <View accessibilityRole="radiogroup">
          {METHODS.map((m) => (
            <Radio
              key={m}
              label={METHOD_LABEL[m]}
              selected={method === m}
              onSelect={() => setMethod(m)}
            />
          ))}
        </View>
        <Switch label={CAPTURE.onSite} value={onSite} onChange={setOnSite} />
        <TextField
          label={CAPTURE.note}
          value={note}
          onChangeText={setNote}
          multiline
          maxLength={500}
          showCounter
          counterStyle="spaced"
          optional
          testID="measure-note"
        />
        <View style={styles.preview} testID="measure-preview">
          <Text variant="body" tone="secondary">
            {CAPTURE.showsAs}
          </Text>
          <StateChip state={previewState(method, onSite)} testID="measure-preview-state" />
        </View>
        {error ? <Banner tone="danger" title={error} /> : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  form: { gap: space[16] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  preview: { flexDirection: 'row', alignItems: 'center', gap: space[12], flexWrap: 'wrap' },
});
