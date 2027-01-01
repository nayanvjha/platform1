import { offlineLine } from '@tatva/contracts';
import { Icon, type IconName } from '@tatva/icons/native';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View, type DimensionValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { recheckConnection, useConnection, useRetryOnReturn } from '@/lib/connection';
import { trackErrorShown } from '@/lib/error-events';
import { activeLocale } from '@/lib/i18n';
import { useLastSync } from '@/lib/last-sync';
import { setOfflineStripHeight } from '@/lib/offline-strip';
import { useRevealInSheet } from '@/lib/sheet-reveal';
import { t } from '@/lib/t';
import { color, elevation, motion, radius, size, space, toneColor, type Tone } from '@/theme';
import { Button } from './Button';
import { IconButton } from './IconButton';
import { StatusScreen } from './StatusScreen';
import { Text } from './Text';

const elevationLift = elevation.lift;

/** Banner icons per tone (kit K.banner). */
const TONE_ICON: Record<Tone, IconName> = {
  success: 'status-success',
  warning: 'status-attention',
  danger: 'status-danger',
  info: 'status-info',
  neutral: 'status-not-started',
};

/**
 * Banner (06 §12.31, kit 40.36): status-tone panel, padding 12 × 16, radius 12, with icon 20,
 * title 15/20 500, message, an optional action and, for non-critical banners, a 44 "Dismiss".
 * `role` is status for information that appears on its own; alert only for the user's own action.
 * Global banners run full width under the app bar, with no radius or edge.
 */
export function Banner({
  tone,
  title,
  message,
  action,
  icon,
  global = false,
  urgent = false,
  onDismiss,
}: {
  tone: Tone;
  title: string;
  message?: string;
  action?: ReactNode;
  icon?: IconName;
  global?: boolean;
  urgent?: boolean;
  onDismiss?: () => void;
}) {
  const c = toneColor[tone];
  const glyph = icon ?? TONE_ICON[tone];
  const reveal = useRevealInSheet<View>(tone === 'danger');
  return (
    <View
      {...reveal}
      accessibilityRole={urgent ? 'alert' : 'summary'}
      accessibilityLiveRegion={urgent ? 'assertive' : 'polite'}
      style={[styles.banner, { backgroundColor: c.bg }, global && styles.bannerGlobal]}
    >
      <View style={styles.bannerIcon}>
        <Icon
          name={glyph}
          size={size.iconMd}
          color={tone === 'neutral' ? color.textSecondary : c.text}
        />
      </View>
      <View style={styles.bannerText}>
        <Text variant="label">{title}</Text>
        {message ? (
          <Text variant="small" tone="secondary">
            {message}
          </Text>
        ) : null}
        {action}
      </View>
      {onDismiss ? (
        <View style={styles.dismiss}>
          <IconButton icon="close" label="Dismiss" iconSize={size.iconMd} onPress={onDismiss} />
        </View>
      ) : null}
    </View>
  );
}

export type SkeletonPreset = 'lines' | 'card' | 'image' | 'row' | 'avatar';

/**
 * Skeleton (06 §12.35, kit 40.33): static blocks in the sunken ground shaped like the content,
 * shown only if loading takes longer than 300 ms so fast loads never flash. No shimmer. The
 * container is busy and labelled "Loading"; blocks are hidden from readers. Presets: `lines`
 * (text, last line 60%), `card` (4:3 image and three lines, ProfessionalCard), `image` (4:3,
 * radius 16), `row` (a 56 list row) and `avatar` (circle beside lines).
 */
export function Skeleton({
  lines = 3,
  avatar = false,
  block,
  preset,
  now = false,
}: {
  lines?: number;
  avatar?: boolean;
  block?: number;
  preset?: SkeletonPreset;
  /** Drawn at once: the page has been loading already, so there is no quick load to spare. */
  now?: boolean;
}) {
  const [shown, setShown] = useState(now);
  useEffect(() => {
    const t = setTimeout(() => setShown(true), 300);
    return () => clearTimeout(t);
  }, []);
  const kind: SkeletonPreset = preset ?? (avatar ? 'avatar' : 'lines');
  const textLines = (n: number, widths?: DimensionValue[]) =>
    Array.from({ length: n }, (_, i) => (
      <View
        key={i}
        style={[
          styles.bone,
          styles.line,
          { width: widths?.[i] ?? ((i === n - 1 ? '60%' : '100%') as DimensionValue) },
        ]}
      />
    ));
  let shape: ReactNode;
  if (kind === 'card') {
    shape = (
      <View style={styles.skeletonCard} testID="skeleton-card">
        <View style={[styles.bone, styles.image]} />
        <View style={styles.skeletonCardBody}>
          <View style={[styles.bone, styles.titleLine]} />
          {textLines(2, ['50%', '40%'])}
        </View>
      </View>
    );
  } else if (kind === 'image') {
    shape = <View testID="skeleton-image" style={[styles.bone, styles.image]} />;
  } else if (kind === 'row') {
    shape = (
      <View style={styles.skeletonRowItem} testID="skeleton-row">
        <View style={[styles.bone, styles.rowIcon]} />
        <View style={styles.flex}>{textLines(1, ['60%'])}</View>
      </View>
    );
  } else {
    shape = (
      <>
        {block ? <View style={[styles.bone, { height: block, borderRadius: radius.img }]} /> : null}
        <View style={styles.skeletonRow}>
          {kind === 'avatar' ? (
            <View
              style={[
                styles.bone,
                { width: size.avatar.md, height: size.avatar.md, borderRadius: radius.round },
              ]}
            />
          ) : null}
          <View style={styles.flex}>{textLines(lines)}</View>
        </View>
      </>
    );
  }
  return (
    <View accessibilityLabel="Loading" accessibilityState={{ busy: true }} style={styles.skeleton}>
      {shown ? (
        <View
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          style={styles.skeleton}
        >
          {shape}
        </View>
      ) : null}
    </View>
  );
}

/**
 * ErrorState (06 §12.37, kit 40.35): what failed, what to do, Try again, and the API code for
 * support, aligned to the leading edge. Variants: region (inside a list or card), page,
 * not-available (404 and hidden objects). A region sits inside a view that already has its one
 * primary action, so its retry is secondary md (QA-05); a page keeps the filled lg button.
 * `retrying` shows the retry loading as "Trying again".
 */
export function ErrorState({
  title,
  message,
  code,
  onRetry,
  autoRetry = true,
  retrying = false,
  variant = 'region',
  action,
  error,
}: {
  title: string;
  message: string;
  code?: string;
  /** The caught error, so `error_shown` carries its API code and status (D-P15-20). */
  error?: unknown;
  onRetry?: () => void;
  /** Off where Try again does more than read: then only the member's own press repeats it. */
  autoRetry?: boolean;
  retrying?: boolean;
  variant?: 'region' | 'page' | 'not-available';
  action?: ReactNode;
}) {
  const region = variant === 'region';
  const offline = useOffline();
  // Offline the button stays (OX-7): it asks the phone for its connection again, then reads.
  const retry = () => {
    if (offline) recheckConnection();
    onRetry?.();
  };
  const retryable = Boolean(onRetry) && variant !== 'not-available';
  // Opened offline, the page reads again by itself when the connection returns (QA-06).
  useRetryOnReturn(retryable && autoRetry && !retrying, `${title}|${message}`, () => onRetry?.());
  // One `error_shown` each time this state appears (ANALYTICS-009): codes only.
  useEffect(() => {
    trackErrorShown(region ? 'inline' : 'full_screen', retryable, error, code);
    // Once per appearance: a re-render with the same failure is not a new error.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <View accessibilityRole="alert" style={[styles.error, variant === 'page' && styles.errorPage]}>
      <View style={styles.errorIcon}>
        <Icon name="status-attention" size={size.iconLg} color={color.dangerText} />
      </View>
      <Text variant="title2" accessibilityRole="header">
        {title}
      </Text>
      <Text variant="body" tone="secondary">
        {message}
      </Text>
      {onRetry && variant !== 'not-available' ? (
        <Button
          label={t('states.error.again')}
          loadingLabel={t('states.error.again_busy')}
          loading={retrying}
          onPress={retry}
          variant={region ? 'secondary' : 'primary'}
          size={region ? 'md' : 'lg'}
          fullWidth={!region}
        />
      ) : null}
      {action}
      {code ? (
        <Text variant="caption" tone="tertiary">
          {t('states.error.code', { code })}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * True when the device has no usable internet (captive portals count as offline) or a connection
 * is still being checked. One shared NetInfo subscription (`@/lib/connection`).
 */
export function useOffline(): boolean {
  return useConnection() !== 'online';
}

/**
 * Screens whose sheet draws their own offline banner (the sign-in screens) hide the global one
 * while they are in front: call the returned function to give the global banner back.
 */
const ownOffline = { count: 0, listeners: new Set<() => void>() };
export function claimOfflineBanner(): () => void {
  ownOffline.count += 1;
  ownOffline.listeners.forEach((l) => l());
  return () => {
    ownOffline.count -= 1;
    ownOffline.listeners.forEach((l) => l());
  };
}
function useOfflineBannerClaimed(): boolean {
  const [claimed, setClaimed] = useState(ownOffline.count > 0);
  useEffect(() => {
    const l = () => setClaimed(ownOffline.count > 0);
    ownOffline.listeners.add(l);
    l();
    return () => {
      ownOffline.listeners.delete(l);
    };
  }, []);
  return claimed;
}

/**
 * A-15 offline strip (global-states, prompt 54.1): under the app bar on the neutral ground with the
 * lift shadow. The app bar leaves room for it (`offline-strip`), so it pushes the page down instead
 * of covering its first lines, as the offline screens are drawn (011 to 105). "You're offline" while
 * there is no connection, "Reconnecting" while a returning connection is checked, then "Back
 * online" once for the toast duration before it leaves. Writes are off and nothing is queued
 * (MVP-D-053); `useOfflineGate` gives screens the reason line.
 */
export function OfflineBanner() {
  const connection = useConnection();
  const claimed = useOfflineBannerClaimed();
  // UX-03: the kit's one offline line on every screen, with the time the server last answered.
  const lastSync = useLastSync();
  const insets = useSafeAreaInsets();
  const [previous, setPrevious] = useState(connection);
  const [backOnline, setBackOnline] = useState(false);
  if (connection !== previous) {
    setPrevious(connection);
    setBackOnline(connection === 'online');
  }
  useEffect(() => {
    if (!backOnline) return;
    const t = setTimeout(() => setBackOnline(false), motion.toast);
    return () => clearTimeout(t);
  }, [backOnline]);
  // Screens that draw their own offline banner (the sign-in screens) hide this one.
  const hidden = (connection === 'online' && !backOnline) || claimed;
  useEffect(() => {
    if (hidden) setOfflineStripHeight(0);
    return () => setOfflineStripHeight(0);
  }, [hidden]);
  if (hidden) return null;
  return (
    <View
      pointerEvents="box-none"
      style={[styles.overlay, { top: insets.top + size.appBar }]}
      testID="offline-strip"
      onLayout={(e) => setOfflineStripHeight(e.nativeEvent.layout.height)}
    >
      {connection === 'offline' ? (
        <Banner
          global
          tone="neutral"
          icon="offline"
          title={offlineLine(lastSync, 'phone', activeLocale())}
        />
      ) : connection === 'reconnecting' ? (
        <Banner global tone="neutral" icon="refresh" title="Reconnecting" />
      ) : (
        <Banner global tone="neutral" icon="online" title="Back online" />
      )}
    </View>
  );
}

/** Restricted account notice for suspended and deletion-pending states (A-17, A-20). */
export function RestrictedNotice({
  kind,
  detail,
}: {
  kind: 'suspended' | 'deletion_pending';
  detail?: string;
}) {
  return kind === 'suspended' ? (
    <Banner
      tone="danger"
      title="Your account is on hold"
      message={
        detail ?? 'You can read your messages. New activity is paused while we review the account.'
      }
    />
  ) : (
    <Banner
      tone="warning"
      title="Deletion scheduled"
      message={
        detail ??
        'Your account will be deleted at the end of the grace period. You can cancel until then.'
      }
    />
  );
}

const A16_BODY =
  'This version of Tatva can no longer connect safely. Update from the store; everything will be where you left it.';

/**
 * A-16 Force update (global-states, prompt 54.2): the installed version is below the minimum
 * (MVP-D-118). One action that leaves the app for the store, named "Update Tatva, opens the
 * store". With no store link on this device the button is absent and the paragraph ends with
 * the instruction. At 200 percent text the column scrolls and the button stays pinned.
 */
export function ForceUpdateScreen({
  onUpdate,
  onBack,
}: {
  onUpdate?: () => void;
  /** UX-02 FR-8: a notice-opened update screen is not a forced one, so it offers a way out. */
  onBack?: () => void;
}) {
  const update = onUpdate ? (
    <Button
      label="Update Tatva"
      accessibilityLabel="Update Tatva, opens the store"
      trailingIcon="external-link"
      onPress={onUpdate}
    />
  ) : null;
  const back = onBack ? <Button label="Not now" variant="tertiary" onPress={onBack} /> : null;
  return (
    <StatusScreen
      title="Time for an update."
      body={onUpdate ? A16_BODY : `${A16_BODY} Open the Play Store or App Store and update Tatva.`}
      action={
        update || back ? (
          <>
            {update}
            {back}
          </>
        ) : undefined
      }
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[12],
    paddingVertical: space[12],
    paddingHorizontal: space[16],
    borderRadius: radius.tile,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
  bannerGlobal: { borderRadius: 0, borderWidth: 0, paddingHorizontal: space[20] },
  bannerIcon: { paddingTop: space[2] },
  dismiss: { marginVertical: -space[12], marginRight: -space[8] },
  overlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    backgroundColor: color.neutralBg,
    ...elevationLift,
  },
  bannerText: { flex: 1, gap: space[4] },
  skeleton: { gap: space[12] },
  skeletonRow: { flexDirection: 'row', gap: space[12] },
  bone: { backgroundColor: color.bgSunken },
  line: { height: space[12], borderRadius: radius.xs, marginBottom: space[8] },
  titleLine: {
    height: space[20],
    width: '70%',
    borderRadius: radius.xs,
    marginBottom: space[8],
  },
  image: { width: '100%', aspectRatio: 4 / 3, borderRadius: radius.img },
  skeletonCard: {
    borderRadius: radius.card,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    backgroundColor: color.surfaceCard,
    padding: space[16],
    gap: space[12],
  },
  skeletonCardBody: { gap: space[4] },
  skeletonRowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    minHeight: size.row,
  },
  rowIcon: {
    width: size.iconMd,
    height: size.iconMd,
    borderRadius: radius.xs,
    marginHorizontal: space[8] + space[2],
  },
  error: { gap: space[12], paddingVertical: space[24] },
  errorPage: { flex: 1, justifyContent: 'center' },
  errorIcon: {
    width: size.emptyIconCircle,
    height: size.emptyIconCircle,
    borderRadius: radius.round,
    backgroundColor: color.surfaceRaised,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
