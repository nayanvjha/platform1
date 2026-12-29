import {
  type PortfolioConsentDetail,
  type PortfolioConsentImage,
  portfolioJobFactsLine,
} from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { router } from 'expo-router';
import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { Row, Stack } from '@/components/Layout';
import { Dialog } from '@/components/Overlays';
import { PushedScreen } from '@/components/PushedScreen';
import { Banner, ErrorState, Skeleton } from '@/components/States';
import { Text } from '@/components/Text';
import { OwnsOfflineNotice } from '@/lib/screen-offline';
import { ApiError, NetworkError } from '@/lib/api';
import { useIsOffline } from '@/lib/connection';
import { formatDay, formatTime } from '@/lib/dates';
import { useLoad } from '@/lib/design';
import { messageFor } from '@/lib/errors';
import { ROOM_LABEL } from '@/lib/portfolio';
import {
  loadConsent,
  portfolioConsentApi,
  refusalRule,
  rememberConsent,
} from '@/lib/portfolio-consent';
import { color, radius, size, space } from '@/theme';
import { CONSENT } from './copy';

type Decision = 'grant' | 'decline' | 'withdraw';

/**
 * Design parity P2.6, screens 092 (Portfolio consent, asked) and 093 (offline). The homeowner of a
 * job reads what a professional wants to show (the ready photos, title, room, year and words, from
 * `GET /me/portfolio-consents/{id}`) and the agreement, whose text and version come from the
 * server; "Agree and allow" and "Don't allow" post `POST /me/portfolio-consents/{id}/decision` with
 * that version. After agreeing, "Withdraw permission" hides the project at once. Offline, the last
 * loaded copy stays readable and both answers are disabled: a decision is never queued.
 * Behind `portfolio_consent` (a legal gate): with the switch off the server answers 404.
 */
export function PortfolioConsentScreen({ id }: { id: string }) {
  const offline = useIsOffline();
  const { data, error, reload, setData } = useLoad(
    () => loadConsent(id),
    `${id}:${offline ? 'off' : 'on'}`,
  );
  const [busy, setBusy] = useState<Decision | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const back = () =>
    router.canGoBack() ? router.back() : router.replace('/account/portfolio-requests');

  if (!data) {
    const gone = error instanceof ApiError && error.status === 404;
    const off = error instanceof NetworkError;
    return (
      <PushedScreen title={CONSENT.title} onBack={back} center={Boolean(error)}>
        {!error ? (
          <View testID="consent-loading">
            <Skeleton preset="lines" lines={8} />
          </View>
        ) : gone ? (
          <ErrorState
            variant="not-available"
            title={CONSENT.notFoundTitle}
            message={CONSENT.notFoundBody}
          />
        ) : off ? (
          <View testID="consent-offline-empty">
            <EmptyState
              icon="offline"
              title={CONSENT.nothingLoaded}
              body={CONSENT.nothingLoadedBody}
            />
          </View>
        ) : (
          <ErrorState title={CONSENT.failedTitle} message={CONSENT.failedBody} onRetry={reload} />
        )}
      </PushedScreen>
    );
  }

  const c = data.value;
  const stale = offline || data.fromCache;
  const staleFoot = offline ? CONSENT.offlineFoot : CONSENT.cachedFoot;
  const staleBody = offline ? CONSENT.offlineBody : CONSENT.cachedBody;

  async function decide(decision: Decision) {
    setBusy(decision);
    setFailure(null);
    try {
      const next = await portfolioConsentApi.decide(c.id, {
        decision,
        wording_version: c.agreement.version,
      });
      rememberConsent(next);
      setData({ value: next, loadedAt: new Date().toISOString(), fromCache: false });
      setConfirming(false);
    } catch (err) {
      const rule = refusalRule(err);
      setFailure((rule && CONSENT.refused[rule]) || messageFor(err));
      // New words or a changed project: read the request again so the screen shows what is current.
      if (rule === 'wording_changed' || rule === 'content_changed' || rule === 'not_pending') {
        reload();
      }
    } finally {
      setBusy(null);
    }
  }

  const footer =
    c.can.grant || c.can.decline ? (
      <Stack gap={8}>
        <Row gap={12}>
          <View style={styles.flex}>
            <Button
              label={CONSENT.deny}
              variant="secondary"
              disabled={stale || busy !== null}
              loading={busy === 'decline'}
              onPress={() => void decide('decline')}
              testID="consent-deny"
            />
          </View>
          {c.can.grant ? (
            <View style={styles.flex}>
              <Button
                label={CONSENT.allow}
                loadingLabel={CONSENT.allowing}
                disabled={stale || busy !== null}
                loading={busy === 'grant'}
                onPress={() => void decide('grant')}
                testID="consent-allow"
              />
            </View>
          ) : null}
        </Row>
        {stale ? (
          <Text variant="small" tone="secondary" style={styles.centerText}>
            {staleFoot}
          </Text>
        ) : null}
      </Stack>
    ) : c.can.withdraw ? (
      <Button
        label={CONSENT.withdraw}
        variant="destructive"
        disabled={stale || busy !== null}
        reason={stale ? staleFoot : undefined}
        onPress={() => {
          setFailure(null);
          setConfirming(true);
        }}
        testID="consent-withdraw"
      />
    ) : undefined;

  return (
    <PushedScreen title={CONSENT.title} onBack={back} footer={footer} footerEdge>
      <Text variant="small" tone="secondary" testID="consent-from">
        {CONSENT.from(c.professional_name)}
      </Text>
      {stale ? (
        <View testID="consent-offline">
          <OwnsOfflineNotice />
          <Banner
            tone="warning"
            icon="offline"
            title={offline ? CONSENT.offlineTitle : CONSENT.cachedTitle}
            message={
              data.fromCache
                ? `${staleBody} ${CONSENT.lastUpdated(formatTime(data.loadedAt))}.`
                : staleBody
            }
            action={
              offline ? undefined : (
                <Button
                  label={CONSENT.tryAgain}
                  variant="secondary"
                  size="sm"
                  fullWidth={false}
                  onPress={reload}
                  testID="consent-retry"
                />
              )
            }
          />
        </View>
      ) : null}
      {failure ? <Banner tone="danger" title={CONSENT.failedTitle} message={failure} /> : null}
      <Text variant="title1" accessibilityRole="header">
        {CONSENT.heading(c.professional_name)}
      </Text>
      <Content consent={c} />
      <View style={styles.agreement} testID="consent-agreement">
        <Text variant="eyebrow" tone="secondary">
          {CONSENT.agreeingTo.toUpperCase()}
        </Text>
        <Text variant="bodyLg">{c.agreement.text}</Text>
      </View>
      <StatusLine consent={c} />
      <Dialog
        visible={confirming}
        title={CONSENT.withdrawTitle}
        body={CONSENT.withdrawBody(c.professional_name)}
        confirmLabel={CONSENT.withdrawConfirm}
        cancelLabel={CONSENT.withdrawCancel}
        destructive
        submitting={busy === 'withdraw'}
        error={failure}
        onConfirm={() => void decide('withdraw')}
        onCancel={() => setConfirming(false)}
      />
    </PushedScreen>
  );
}

/** The photos and words, or why they are not shown (changed after asking, or no longer there). */
function Content({ consent: c }: { consent: PortfolioConsentDetail }) {
  if (!c.content) {
    return (
      <Banner
        tone="info"
        title={c.status === 'pending' ? CONSENT.changed(c.professional_name) : CONSENT.gone}
      />
    );
  }
  const p = c.content;
  const [first, ...rest] = p.images;
  const meta = [p.room_type ? ROOM_LABEL[p.room_type] : null, p.locality, p.year]
    .filter((x) => x !== null && x !== undefined)
    .join(', ');
  const of = p.images.length;
  return (
    <Stack gap={12}>
      {first ? <Photo image={first} label={first.caption || CONSENT.photo(1, of)} large /> : null}
      {rest.length ? (
        <View style={styles.grid}>
          {rest.map((img, n) => (
            <View key={img.id} style={styles.cell}>
              <Photo image={img} label={img.caption || CONSENT.photo(n + 2, of)} />
            </View>
          ))}
        </View>
      ) : null}
      {p.ai_edited ? (
        <Row gap={8} align="flex-start">
          <Icon name="status-info" size={size.iconSm} color={color.infoText} />
          <Text variant="small" tone="secondary" style={styles.flex}>
            {CONSENT.digital}
          </Text>
        </Row>
      ) : null}
      <Stack gap={4}>
        <Text variant="title3">{p.title}</Text>
        {meta ? (
          <Text variant="body" tone="tertiary">
            {meta}
          </Text>
        ) : null}
        {portfolioJobFactsLine(p) ? <Text variant="body">{portfolioJobFactsLine(p)}</Text> : null}
        {p.description ? <Text variant="body">{p.description}</Text> : null}
      </Stack>
    </Stack>
  );
}

function Photo({
  image,
  label,
  large = false,
}: {
  image: PortfolioConsentImage;
  label: string;
  large?: boolean;
}) {
  const uri = large
    ? (image.display_url ?? image.thumb_url)
    : (image.thumb_url ?? image.display_url);
  return (
    <View style={[styles.photo, large ? styles.photoLarge : styles.photoSmall]}>
      {uri ? (
        <Image
          source={{ uri }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          accessibilityLabel={label}
        />
      ) : null}
    </View>
  );
}

/** What has happened to the request, for every state but an unanswered one. */
function StatusLine({ consent: c }: { consent: PortfolioConsentDetail }) {
  let line: string | null = null;
  if (c.status === 'granted' && c.granted_at) line = CONSENT.granted(formatDay(c.granted_at));
  if (c.status === 'declined' && c.declined_at) line = CONSENT.declined(formatDay(c.declined_at));
  if (c.status === 'revoked' && c.revoked_at) line = CONSENT.revoked(formatDay(c.revoked_at));
  if (c.status === 'cancelled') line = CONSENT.cancelled(c.professional_name);
  if (!line) return null;
  return (
    <Text variant="body" tone="secondary" testID="consent-status">
      {line}
    </Text>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  centerText: { textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[12] },
  cell: { width: '47%', flexGrow: 1 },
  photo: { overflow: 'hidden', borderRadius: radius.img, backgroundColor: color.bgSunken },
  photoLarge: { width: '100%', aspectRatio: 4 / 3 },
  photoSmall: { width: '100%', aspectRatio: 1 },
  agreement: {
    gap: space[12],
    padding: space[16],
    backgroundColor: color.surfaceCard,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    borderLeftWidth: size.indicator,
    borderLeftColor: color.actionPrimary,
  },
});
