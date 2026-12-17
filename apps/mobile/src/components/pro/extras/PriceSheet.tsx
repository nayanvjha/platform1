import {
  PROFESSIONAL_EXTRAS_LIMITS as LIMIT,
  type ProfessionalRate,
  type ProfessionalRateBasis,
} from '@tatva/contracts';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { BottomSheet } from '@/components/Overlays';
import { Select } from '@/components/Select';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { paiseFrom } from '@/lib/pro-tools';
import { space } from '@/theme';
import { basisLabel, EXTRAS, PRICE_ERROR } from './copy';

const typed = (paise: number | null | undefined) =>
  paise == null ? '' : (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });

function amountError(text: string, paise: number | null): string | null {
  if (paise === null) return PRICE_ERROR.amount;
  return text && paise > LIMIT.amount_paise_max ? PRICE_ERROR.tooHigh : null;
}

/** One typical price, typed in rupees and kept in whole paise. Mounted fresh for each entry. */
export function PriceSheet({
  initial,
  bases,
  onSave,
  onRemove,
  onClose,
}: {
  initial: ProfessionalRate | null;
  /** The bases that suit the professional's categories (the server's list). */
  bases: readonly ProfessionalRateBasis[];
  onSave: (r: ProfessionalRate) => void;
  onRemove?: () => void;
  onClose: () => void;
}) {
  const [basis, setBasis] = useState<ProfessionalRateBasis | null>(
    initial && bases.includes(initial.basis) ? initial.basis : null,
  );
  const [min, setMin] = useState(typed(initial?.amount_min_paise));
  const [max, setMax] = useState(typed(initial?.amount_max_paise));
  const [note, setNote] = useState(initial?.note ?? '');
  const [tried, setTried] = useState(false);

  const minPaise = paiseFrom(min);
  const maxPaise = max.trim() ? paiseFrom(max) : null;
  const minError = amountError(min, minPaise);
  const maxError = max.trim()
    ? (amountError(max, maxPaise) ??
      (minPaise !== null && maxPaise !== null && maxPaise < minPaise
        ? PRICE_ERROR.maxBelowMin
        : null))
    : null;

  function save() {
    setTried(true);
    if (!basis || minPaise === null || minError || maxError) return;
    onSave({
      basis,
      amount_min_paise: minPaise,
      amount_max_paise: maxPaise === minPaise ? null : maxPaise,
      note: note.trim() || null,
    });
  }

  return (
    <BottomSheet
      visible
      onClose={onClose}
      title={initial ? EXTRAS.editPrice : EXTRAS.addPrice}
      footer={
        <View style={styles.foot}>
          <Button label={initial ? 'Done' : 'Add'} size="md" onPress={save} />
          {onRemove ? (
            <Button label="Remove" variant="destructive" size="md" onPress={onRemove} />
          ) : null}
        </View>
      }
    >
      <View style={styles.body}>
        <Select
          label="Price is"
          value={basis}
          options={bases.map((b) => ({ value: b, label: basisLabel(b) }))}
          error={tried && !basis ? PRICE_ERROR.basis : null}
          onChange={(v) => setBasis(v as ProfessionalRateBasis)}
        />
        <TextField
          label="Amount in rupees"
          value={min}
          onChangeText={setMin}
          keyboardType="decimal-pad"
          prefix={<Text variant="bodyLg">Rs</Text>}
          error={tried ? minError : null}
        />
        <TextField
          label="Up to, in rupees"
          optional
          value={max}
          onChangeText={setMax}
          keyboardType="decimal-pad"
          prefix={<Text variant="bodyLg">Rs</Text>}
          helper="For a range, add the higher amount."
          error={tried ? maxError : null}
        />
        <TextField
          label="Note"
          optional
          placeholder="Labour only, material extra"
          value={note}
          onChangeText={setNote}
          maxLength={LIMIT.text_max}
          showCounter
          wraps
        />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[16] },
  foot: { gap: space[8] },
});
