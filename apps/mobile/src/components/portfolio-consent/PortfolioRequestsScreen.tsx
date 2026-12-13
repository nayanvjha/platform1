import { router, type Href } from 'expo-router';
import { View } from 'react-native';
import { ListRow } from '@/components/Display';
import { EmptyState } from '@/components/EmptyState';
import { PushedScreen } from '@/components/PushedScreen';
import { ErrorState, Skeleton } from '@/components/States';
import { Text } from '@/components/Text';
import { ApiError } from '@/lib/api';
import { formatDay } from '@/lib/dates';
import { useLoad } from '@/lib/design';
import { portfolioConsentApi } from '@/lib/portfolio-consent';
import { CONSENT, REQUESTS } from './copy';

/**
 * P2.6: the homeowner's portfolio requests (`GET /me/portfolio-consents`), newest first, from
 * Privacy. Each row opens the request (092), where the homeowner answers or withdraws. With the
 * switch off the server answers 404 and the screen says the page is not available.
 */
export function PortfolioRequestsScreen() {
  const { data, error, reload } = useLoad(() => portfolioConsentApi.list(), 'portfolio-requests');

  if (!data) {
    return (
      <PushedScreen title={REQUESTS.title} center={Boolean(error)}>
        {!error ? (
          <View testID="requests-loading">
            <Skeleton preset="lines" lines={6} />
          </View>
        ) : error instanceof ApiError && error.status === 404 ? (
          <ErrorState
            variant="not-available"
            title={CONSENT.notFoundTitle}
            message={REQUESTS.emptyBody}
          />
        ) : (
          <ErrorState title={CONSENT.failedTitle} message={REQUESTS.failedBody} onRetry={reload} />
        )}
      </PushedScreen>
    );
  }

  return (
    <PushedScreen title={REQUESTS.title}>
      {data.data.length === 0 ? (
        <EmptyState icon="image" title={REQUESTS.empty} body={REQUESTS.emptyBody} />
      ) : (
        <View>
          {data.data.map((r) => (
            <ListRow
              key={r.id}
              title={r.title ?? REQUESTS.untitled}
              supporting={`${r.professional_name}, ${formatDay(r.requested_at)}`}
              trailing={
                <Text variant="small" tone={r.status === 'pending' ? 'primary' : 'secondary'}>
                  {REQUESTS.status[r.status]}
                </Text>
              }
              onPress={() => router.push(`/account/portfolio-requests/${r.id}` as Href)}
              testID={`request-${r.id}`}
            />
          ))}
        </View>
      )}
    </PushedScreen>
  );
}
