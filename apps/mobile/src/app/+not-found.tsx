import { Link } from 'expo-router';
import { StyleSheet } from 'react-native';
import { EmptyState } from '@/components/EmptyState';
import { Screen } from '@/components/Screen';
import { Text } from '@/components/Text';

/** Unknown deep links (spec §22 order 13: links are validated against known routes). */
export default function NotFound() {
  return (
    <Screen title="Not available">
      <EmptyState
        icon="status-attention"
        tone="danger"
        title="This page is not available"
        body="The link may be old, or the page may no longer be public."
        action={
          // The empty state centres its text, and this action is a plain link rather than a
          // full-width button, so it has to centre itself.
          <Link href="/" style={styles.link}>
            <Text variant="label" tone="link">
              Back to Discover
            </Text>
          </Link>
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({ link: { alignSelf: 'center' } });
