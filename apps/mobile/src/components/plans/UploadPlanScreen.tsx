import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { PushedScreen } from '@/components/PushedScreen';
import { Text } from '@/components/Text';
import { websiteUrl } from '@/lib/links';
import { shareLink } from '@/lib/share';
import { space } from '@/theme';

/**
 * PS-06 (FR-1 and FR-6): the phone's half of "Upload a plan". Choosing the file and setting the
 * scale are done on a computer (section 12 keeps phone upload out), so this screen says that and
 * hands over the link. Nothing is read from the phone and nothing is sent.
 */
export const UPLOAD_PLAN_COPY = {
  title: 'Upload a plan',
  lead: 'Bring a plan from your builder or architect.',
  where: 'Upload and scale are done on a computer. Sign in there with the same number.',
  inProject: 'The plan goes into the project you came from.',
  copy: 'Copy the link',
  share: 'Send the link',
  copied: 'Link copied. Open it on a computer.',
  noLink: 'Open Tatva on a computer and choose Create, then Upload a plan.',
} as const;

export function UploadPlanScreen({ projectId }: { projectId?: string }) {
  const [said, setSaid] = useState<string | null>(null);
  // The same address as the website's own "Upload a plan" on a project.
  const link = websiteUrl(
    `/studio/plan?upload=1${projectId ? `&project=${encodeURIComponent(projectId)}` : ''}`,
  );
  return (
    <PushedScreen title={UPLOAD_PLAN_COPY.title}>
      <View style={styles.block} testID="upload-plan-screen">
        <Text variant="body">{UPLOAD_PLAN_COPY.lead}</Text>
        <Text variant="body" tone="secondary">
          {link ? UPLOAD_PLAN_COPY.where : UPLOAD_PLAN_COPY.noLink}
        </Text>
        {link && projectId ? (
          <Text variant="body" tone="secondary">
            {UPLOAD_PLAN_COPY.inProject}
          </Text>
        ) : null}
        {link ? (
          <>
            <Button
              label={UPLOAD_PLAN_COPY.copy}
              icon="link"
              onPress={() => {
                void Clipboard.setStringAsync(link).then(
                  () => setSaid(UPLOAD_PLAN_COPY.copied),
                  () => setSaid(UPLOAD_PLAN_COPY.noLink),
                );
              }}
              testID="upload-plan-copy"
            />
            <Button
              label={UPLOAD_PLAN_COPY.share}
              icon="share"
              variant="secondary"
              onPress={() => void shareLink(UPLOAD_PLAN_COPY.title, link)}
              testID="upload-plan-share"
            />
          </>
        ) : null}
        {said ? (
          <Text variant="small" accessibilityLiveRegion="polite">
            {said}
          </Text>
        ) : null}
      </View>
    </PushedScreen>
  );
}

const styles = StyleSheet.create({ block: { gap: space[12] } });
