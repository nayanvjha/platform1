import {
  PROFESSIONAL_EXTRAS_LIMITS as LIMIT,
  QualificationKind,
  type OwnQualification,
} from '@tatva/contracts';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { BottomSheet } from '@/components/Overlays';
import { Select } from '@/components/Select';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { space } from '@/theme';
import { EXTRAS, KIND_LABEL, QUALIFICATION_ERROR, yearMax } from './copy';

/** A qualification on the phone: no id until Tatva has saved it. */
export type DraftQualification = Omit<OwnQualification, 'id'> & { id?: string };

/** One qualification. The host mounts it fresh for each entry, as the quotation's line sheet. */
export function QualificationSheet({
  initial,
  onSave,
  onRemove,
  onClose,
}: {
  initial: DraftQualification | null;
  onSave: (q: DraftQualification) => void;
  onRemove?: () => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<QualificationKind | null>(initial?.kind ?? null);
  const [title, setTitle] = useState(initial?.title ?? '');
  const [institution, setInstitution] = useState(initial?.institution ?? '');
  const [year, setYear] = useState(initial?.year ? String(initial.year) : '');
  const [tried, setTried] = useState(false);

  const name = title.trim();
  const place = institution.trim();
  const y = year.trim();
  const titleOk = name.length >= 2 && name.length <= LIMIT.text_max;
  const placeOk = place.length !== 1;
  const yearOk = !y || (/^\d{4}$/.test(y) && Number(y) >= LIMIT.year_min && Number(y) <= yearMax());

  function save() {
    setTried(true);
    if (!kind || !titleOk || !placeOk || !yearOk) return;
    const words = {
      kind,
      title: name,
      institution: place || null,
      year: y ? Number(y) : null,
    };
    const same =
      !!initial &&
      initial.kind === words.kind &&
      initial.title === words.title &&
      initial.institution === words.institution &&
      initial.year === words.year;
    if (same) {
      onClose();
      return;
    }
    // New words have not been checked: the server takes the check away too (D-PM-08).
    onSave({ ...(initial?.id ? { id: initial.id } : {}), ...words, checked: false });
  }

  return (
    <BottomSheet
      visible
      onClose={onClose}
      title={initial ? EXTRAS.editQualification : EXTRAS.addQualification}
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
        {initial?.checked ? (
          <Text variant="small" tone="secondary">
            Tatva has checked this one. If you change it, it shows as not checked until our team
            looks again.
          </Text>
        ) : null}
        <Select
          label="Type"
          value={kind}
          options={QualificationKind.options.map((k) => ({ value: k, label: KIND_LABEL[k] }))}
          error={tried && !kind ? 'Choose a type.' : null}
          onChange={(v) => setKind(v as QualificationKind)}
        />
        <TextField
          label="Qualification"
          placeholder="B.Arch, wireman's licence"
          value={title}
          onChangeText={setTitle}
          maxLength={LIMIT.text_max}
          wraps
          error={tried && !titleOk ? QUALIFICATION_ERROR.title : null}
        />
        <TextField
          label="College, board or company"
          optional
          value={institution}
          onChangeText={setInstitution}
          maxLength={LIMIT.text_max}
          wraps
          error={tried && !placeOk ? QUALIFICATION_ERROR.institution : null}
        />
        <TextField
          label="Year"
          optional
          value={year}
          onChangeText={setYear}
          keyboardType="number-pad"
          maxLength={4}
          error={tried && !yearOk ? QUALIFICATION_ERROR.year() : null}
        />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[16] },
  foot: { gap: space[8] },
});
