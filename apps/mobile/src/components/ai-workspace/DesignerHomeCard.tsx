/*
 * AI-01 FR-1 and FR-8 on Home: "Redesign my room", and "Resume your redesign" while a draft from the
 * last 24 hours is kept on the phone. Plain rows, no images, so a low-end phone draws them at once.
 * Shown only while `designerOn` (the host checks it, so nothing is read when it is off).
 */

import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/Text';
import { color, radius, size, space } from '@/theme';
import { readDesignerDraft } from './DesignerFlow';
import { DESIGNER_COPY as COPY, stepNumber, type DesignerDraft } from './designer-model';

/** `resumeOnly`: Home's photo lead is already the entry, so only a kept draft is offered. */
export function DesignerHomeCard({ resumeOnly = false }: { resumeOnly?: boolean }) {
  const [draft, setDraft] = useState<DesignerDraft | null>(null);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      void readDesignerDraft().then((d) => {
        if (live) setDraft(d);
      });
      return () => {
        live = false;
      };
    }, []),
  );
  if (resumeOnly && !draft) return null;
  return (
    <View style={s.wrap} testID="designer-home">
      {draft ? (
        <Row
          testID="designer-resume"
          quiet={resumeOnly}
          title={COPY.resumeTitle}
          body={COPY.resumeBody(stepNumber(draft.step))}
          onPress={() => router.push({ pathname: '/ai/designer', params: { resume: '1' } })}
        />
      ) : null}
      {resumeOnly ? null : (
        <Row
          testID="designer-entry"
          title={COPY.entryTitle}
          body={COPY.entryBody}
          onPress={() => router.push('/ai/designer')}
        />
      )}
    </View>
  );
}

function Row({
  quiet = false,
  title,
  body,
  onPress,
  testID,
}: {
  /** A hairline row instead of a box, under Home's photo lead. */
  quiet?: boolean;
  title: string;
  body: string;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${body}`}
      onPress={onPress}
      style={({ pressed }) => [s.row, quiet && s.quiet, pressed ? s.pressed : null]}
    >
      <Text variant="title3">{title}</Text>
      <Text variant="small" tone="secondary">
        {body}
      </Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  wrap: { gap: space[8] },
  row: {
    gap: space[4],
    minHeight: size.target,
    padding: space[16],
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.borderSubtle,
    borderRadius: radius.card,
    backgroundColor: color.surfaceCard,
  },
  quiet: {
    paddingHorizontal: 0,
    borderLeftWidth: 0,
    borderRightWidth: 0,
    borderRadius: 0,
    backgroundColor: 'transparent',
  },
  pressed: { opacity: 0.85 },
});
