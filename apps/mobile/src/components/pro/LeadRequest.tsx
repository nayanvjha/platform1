import type { ConsultationRequest } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { consultationApi, requestFacts, statusLine } from '@/lib/consultation';
import { color, radius, size, space } from '@/theme';
import { Button } from '../Button';
import { Skeleton, useOffline } from '../States';
import { Text } from '../Text';

const COPY = {
  title: 'Consultation request',
  failed: 'The request did not load.',
  offline: 'You are offline. The request loads when you are connected again.',
  retry: 'Try again',
} as const;

type Read =
  | { for: string; status: 'ready'; request: ConsultationRequest }
  | { for: string; status: 'failed' | 'none' };

/**
 * HZ-10 section 6 (SCR-65): the consultation card on a lead: the client's own answers to the request
 * form, and nothing they did not give. Read with the conversation's own request, which a professional
 * may read only for their own conversations. `fallback` is the short line, shown when there is no
 * request to read.
 */
export function LeadRequest({
  conversationId,
  fallback,
}: {
  conversationId: string;
  fallback: string | null;
}) {
  const offline = useOffline();
  const [attempt, setAttempt] = useState(0);
  const [read, setRead] = useState<Read | null>(null);
  const key = `${conversationId}:${attempt}`;
  const now = read?.for === key ? read : null;
  const waits = offline && now?.status !== 'ready';
  useEffect(() => {
    if (waits) return undefined;
    let live = true;
    consultationApi.get(conversationId).then(
      (request) => live && setRead({ for: key, status: 'ready', request }),
      (e: unknown) =>
        live &&
        setRead({
          for: key,
          status: e instanceof ApiError && e.status === 404 ? 'none' : 'failed',
        }),
    );
    return () => {
      live = false;
    };
  }, [conversationId, key, waits]);

  if (now?.status === 'none') return fallback ? <Text variant="small">{fallback}</Text> : null;
  let body;
  if (now?.status === 'ready') {
    body = (
      <>
        <Text variant="small" tone="secondary">
          {statusLine(now.request, true)}
        </Text>
        {requestFacts(now.request).map((f) => (
          <View
            key={f.label}
            style={styles.fact}
            accessible
            accessibilityLabel={`${f.label}: ${f.value.replace(/\n/g, '; ')}`}
          >
            <Text variant="small" tone="secondary" style={styles.label}>
              {f.label}
            </Text>
            <Text variant="small" style={styles.value}>
              {f.value}
            </Text>
          </View>
        ))}
      </>
    );
  } else if (offline || now?.status === 'failed') {
    body = (
      <>
        {fallback ? <Text variant="small">{fallback}</Text> : null}
        <Text variant="small" tone="secondary" accessibilityLiveRegion="polite">
          {offline ? COPY.offline : COPY.failed}
        </Text>
        {offline ? null : (
          <Button
            label={COPY.retry}
            variant="secondary"
            size="sm"
            fullWidth={false}
            onPress={() => setAttempt((a) => a + 1)}
          />
        )}
      </>
    );
  } else {
    body = (
      <View testID="lead-request-loading">
        <Skeleton preset="row" />
      </View>
    );
  }
  return (
    <View style={styles.card} testID="lead-request">
      <Text variant="label" accessibilityRole="header">
        {COPY.title}
      </Text>
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: space[8],
    padding: space[16],
    borderRadius: radius.card,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    backgroundColor: color.surfaceCard,
  },
  fact: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[12] },
  label: { flexBasis: '34%' },
  value: { flex: 1 },
});
