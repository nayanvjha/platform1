import type { PublicClaims } from '@tatva/contracts';
import { StyleSheet, View } from 'react-native';
import { Stack } from '@/components/Layout';
import { Text } from '@/components/Text';
import { CLAIM_SELF_DECLARED_LINE, PROFILE_V2, verifiedLine } from '@/lib/profile-page';
import { space } from '@/theme';

/**
 * HZ-07 FR-1 "Checked by Tatva": verified claims with the day staff checked them, then the
 * self-declared ones in smaller type, labelled as such (HZ-03 part 2, `mvx_pro_claims`). Hidden when
 * there is nothing to show (never "No data"); a failed read hides it rather than blanking the profile.
 * TODO(UX-03): the shared states kit will carry the loading and error looks.
 */
export function ProfileClaims({ claims }: { claims: PublicClaims | null }) {
  if (!claims || (claims.verified.length === 0 && claims.self_declared.length === 0)) return null;
  return (
    <View style={styles.section} testID="profile-claims">
      <Stack gap={12}>
        <Text variant="title2" accessibilityRole="header">
          {/* Only a verified claim may stand under "Checked by Tatva". */}
          {claims.verified.length > 0 ? PROFILE_V2.checkedTitle : 'Self-declared details'}
        </Text>
        {claims.verified.map((c) => (
          <View
            key={`${c.kind}:${c.label}`}
            accessible
            accessibilityLabel={`${c.label}. ${verifiedLine(c.decided_on)}`}
          >
            <Text variant="body">{c.label}</Text>
            <Text variant="caption" tone="secondary">
              {verifiedLine(c.decided_on)}
            </Text>
          </View>
        ))}
        {claims.self_declared.length > 0 ? (
          <Stack gap={4}>
            {claims.self_declared.map((c) => (
              <Text key={`${c.kind}:${c.label}`} variant="small" tone="secondary">
                {c.label}
              </Text>
            ))}
            <Text variant="caption" tone="tertiary">
              {CLAIM_SELF_DECLARED_LINE}
            </Text>
          </Stack>
        ) : null}
      </Stack>
    </View>
  );
}

const styles = StyleSheet.create({ section: { paddingTop: space[12] } });
