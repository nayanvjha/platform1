import { consultationDayOk, consultationDays, consultationPartsLeft } from '@tatva/contracts';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { CONSULT_COPY as C, todayHere } from '@/lib/consultation';
import { space } from '@/theme';
import { FilterChip } from '../Display';
import { DateField } from '../project-record/MilestoneParts';
import { Text } from '../Text';

/**
 * HZ-09 section 6: the day of a time window as chips: Today, Tomorrow, Weekend (with its day), and
 * "Another date", which opens a date to type. Answers the day, or null until there is one that can
 * be asked for.
 */
export function DayChoice({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (day: string | null) => void;
}) {
  const today = todayHere();
  const open = (day: string) =>
    consultationDayOk(day, today) && consultationPartsLeft(day).length > 0;
  const [other, setOther] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <View style={styles.block}>
      <Text variant="label">{C.day}</Text>
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={C.day}>
        {consultationDays(today).map((d) => (
          <FilterChip
            key={d.key}
            label={d.label}
            single
            selected={!other && value === d.date}
            onPress={() => {
              setOther(false);
              setTyped(null);
              onChange(d.date);
            }}
            testID={`day-${d.key}`}
          />
        ))}
        <FilterChip
          label={C.anotherDay}
          single
          selected={other}
          onPress={() => {
            if (other) return;
            setOther(true);
            onChange(null);
          }}
          testID="day-other"
        />
      </View>
      {other ? (
        <DateField
          label={C.anotherDay}
          initial={null}
          onChange={(day) => {
            setTyped(day);
            onChange(day && open(day) ? day : null);
          }}
          error={typed && !open(typed) ? C.dayRange : null}
          testID="day-date"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: space[8] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});
