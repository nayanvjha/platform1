import type { ProfessionalPage } from '@tatva/contracts';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Tag } from '@/components/Display';
import { Stack } from '@/components/Layout';
import { ErrorState } from '@/components/States';
import { Text } from '@/components/Text';
import { bandLabel, languageLabel, PROFILE_V2 } from '@/lib/profile-page';
import { space } from '@/theme';

function Row({ label, items }: { label: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <Stack gap={8}>
      <Text variant="small" tone="secondary">
        {label}
      </Text>
      <View style={styles.tags}>
        {items.map((i) => (
          <Tag key={i} label={i} />
        ))}
      </View>
    </Stack>
  );
}

/**
 * HZ-07 FR-1 "budget bands and languages": the self-declared HZ-01 facts as chips, labelled as
 * self-declared (P8). Hidden when there is nothing to show (never "No data"); its own error and
 * retry, so a failure never blanks the profile.
 */
export function ProfilePageFacts({
  page,
  failed,
  onRetry,
}: {
  page: ProfessionalPage | null;
  failed: boolean;
  onRetry: () => void;
}) {
  if (!page) {
    return failed ? (
      <ErrorState
        title={PROFILE_V2.factsFailed}
        message="Check your connection and try again."
        onRetry={onRetry}
      />
    ) : null;
  }
  const notes = [
    page.remote_ok ? PROFILE_V2.remote : null,
    page.travel_limit_km !== null ? PROFILE_V2.travel(page.travel_limit_km) : null,
    page.pincodes.length > 0 ? PROFILE_V2.pincodes(page.pincodes.length) : null,
  ].filter((n): n is string => n !== null);
  const empty =
    page.budget_bands.length === 0 &&
    page.languages.length === 0 &&
    page.styles.length === 0 &&
    notes.length === 0;
  if (empty) return null;
  return (
    <View style={styles.section} testID="profile-page-facts">
      <Stack gap={16}>
        <Text variant="title2" accessibilityRole="header">
          {PROFILE_V2.bandsTitle}
        </Text>
        <Row label={PROFILE_V2.bands} items={page.budget_bands.map(bandLabel)} />
        <Row label={PROFILE_V2.languages} items={page.languages.map(languageLabel)} />
        <Row label={PROFILE_V2.styles} items={page.styles.map((s) => s.name)} />
        {notes.map((n) => (
          <Text key={n} variant="body">
            {n}
          </Text>
        ))}
        <Text variant="caption" tone="tertiary">
          {PROFILE_V2.selfDeclared}
        </Text>
      </Stack>
    </View>
  );
}

/** FR-1's last section: report and help, one tap each (HZ-F48). */
export function ReportAndHelp({ onReport, onHelp }: { onReport?: () => void; onHelp: () => void }) {
  return (
    <View style={styles.section} testID="profile-report-help">
      <Stack gap={8}>
        <Text variant="title2" accessibilityRole="header">
          {PROFILE_V2.reportTitle}
        </Text>
        {onReport ? (
          <Button
            label={PROFILE_V2.report}
            variant="tertiary"
            fullWidth={false}
            onPress={onReport}
          />
        ) : null}
        <Button label={PROFILE_V2.help} variant="tertiary" fullWidth={false} onPress={onHelp} />
      </Stack>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingTop: space[40] - space[12] },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});
