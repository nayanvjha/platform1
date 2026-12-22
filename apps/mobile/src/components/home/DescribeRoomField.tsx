import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { DESIGNER_SENTENCE_MAX } from '@/components/ai-workspace/designer-model';
import { featureOn, useFeatures } from '@/lib/features';
import { space } from '@/theme';
import { Button } from '../Button';
import { useOffline } from '../States';
import { TextField } from '../TextField';

export const DESCRIBE_COPY = {
  label: 'Describe the room you want',
  hint: 'For example: a calm bedroom with warm wood',
  helper: 'Tatva AI starts only after you check the details and choose Go.',
  go: 'Continue with Tatva AI',
  offline: 'You are offline. Connect to continue with Tatva AI.',
} as const;

/** The designer route with the sentence; `?brief=` only fills the step 4 sentence (AI-01). */
export function describeHref(sentence: string): string {
  return `/ai/designer?brief=${encodeURIComponent(sentence.trim())}`;
}

/**
 * UX-04 FR-4 (SH-F05 one-sentence design): one field on the homeowner Home. The sentence goes to
 * the guided Tatva AI flow as `?brief=` and nothing is called here; the model runs only after the
 * person confirms there with Go. Home never stores the sentence. Present only while the guided
 * flow can open (`ai_workspace` and `mvx_ai_designer_entry`) and `mvx_home_next_step` is on;
 * otherwise absent, never greyed. Offline (FR-7) it stays visible with the field and its action
 * disabled; the reason shows once, under the field, and the action speaks it as its hint. The action is secondary: the next-step card holds Home's one primary button.
 */
export function DescribeRoomField() {
  const features = useFeatures();
  const offline = useOffline();
  const [text, setText] = useState('');
  const on =
    featureOn(features, 'mvx_home_next_step') &&
    featureOn(features, 'ai_workspace') &&
    featureOn(features, 'mvx_ai_designer_entry');
  if (!on) return null;
  const empty = text.trim().length === 0;
  const send = () => {
    if (empty || offline) return;
    router.push(describeHref(text));
  };
  return (
    <View style={styles.stack} testID="home-describe">
      <TextField
        label={DESCRIBE_COPY.label}
        placeholder={DESCRIBE_COPY.hint}
        helper={offline ? DESCRIBE_COPY.offline : DESCRIBE_COPY.helper}
        disabled={offline}
        value={text}
        onChangeText={setText}
        maxLength={DESIGNER_SENTENCE_MAX}
        wraps
        returnKeyType="go"
        onSubmitEditing={send}
        testID="home-describe-input"
      />
      <Button
        label={DESCRIBE_COPY.go}
        variant="secondary"
        onPress={send}
        disabled={empty || offline}
        accessibilityHint={offline ? DESCRIBE_COPY.offline : undefined}
        testID="home-describe-go"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space[8] },
});
