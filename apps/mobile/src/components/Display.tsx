import { Icon, type IconName } from '@tatva/icons/native';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View, type ViewProps } from 'react-native';
import { useFailedPhoto } from '@/lib/failed-photo';
import { useScreenReader } from '@/lib/use-screen-reader';
import {
  color,
  elevation,
  FONT,
  radius,
  size,
  space,
  toneColor,
  typography,
  type Tone,
} from '@/theme';
import { chipFit, Text } from './Text';

/** Card: surface with a hairline and soft shadow; never cards inside cards. */
export function Card({ children, style, ...rest }: ViewProps & { children: ReactNode }) {
  return (
    <View {...rest} style={[styles.card, style]}>
      {children}
    </View>
  );
}

/** Divider (06 §12.46), decorative by default. Inset starts at the text column (52). */
export function Divider({ inset = false }: { inset?: boolean }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={[styles.divider, inset && styles.dividerInset]}
    />
  );
}

/**
 * ListRow (06 §12.47, kit 40.32): the whole row is one control. Trailing slot holds a chevron
 * (navigation), a `value` (no chevron: it does not navigate), a Badge, or a Switch. Destructive
 * rows use the danger colour. A disabled row says why in the supporting line. `expanded` makes it
 * a disclosure row (A-18 notice sections): chevron down or up and the expanded state.
 */
export function ListRow({
  title,
  supporting,
  icon,
  leading,
  onPress,
  trailing,
  value,
  badge,
  destructive = false,
  dense = false,
  disabled = false,
  disabledReason,
  expanded,
  accessibilityLabel,
  testID,
}: {
  title: string;
  supporting?: string;
  icon?: IconName;
  /** A small picture in the icon's place. Decoration: the row's name says what it is. */
  leading?: ReactNode;
  onPress?: () => void;
  trailing?: ReactNode;
  value?: string;
  badge?: number;
  destructive?: boolean;
  dense?: boolean;
  disabled?: boolean;
  /** Why the row cannot be used, shown in the supporting line. */
  disabledReason?: string;
  expanded?: boolean;
  /** When the name says more than the text: "Help and support, opens the Tatva website". */
  accessibilityLabel?: string;
  testID?: string;
}) {
  const disclosure = expanded !== undefined;
  const ink = disabled
    ? color.textDisabled
    : destructive
      ? color.destructiveText
      : color.textPrimary;
  const sub = disabled && disabledReason ? disabledReason : supporting;
  const Chevron = disclosure ? (expanded ? 'chevron-up' : 'chevron-down') : 'chevron-right';
  const body = (
    <>
      {leading}
      {icon ? (
        <View style={styles.rowIcon}>
          <Icon
            name={icon}
            size={size.iconMd}
            color={disabled ? color.textDisabled : destructive ? ink : color.textSecondary}
          />
        </View>
      ) : null}
      <View style={styles.rowText}>
        <Text variant={dense ? 'small' : 'body'} style={{ color: ink }}>
          {title}
        </Text>
        {sub ? (
          <Text variant="small" tone="tertiary">
            {sub}
          </Text>
        ) : null}
      </View>
      {trailing ?? (
        <>
          {value ? (
            <Text variant="small" tone="tertiary">
              {value}
            </Text>
          ) : null}
          {badge ? <Badge count={badge} /> : null}
          {onPress && (!value || disclosure) ? (
            <Icon
              name={Chevron}
              size={dense ? size.iconSm : size.iconMd}
              color={disabled ? color.textDisabled : color.textTertiary}
            />
          ) : null}
        </>
      )}
    </>
  );
  const rowStyle = [styles.row, dense && styles.rowDense];
  const name = accessibilityLabel ?? [title, supporting, value].filter(Boolean).join(', ');
  if (!onPress)
    return (
      <View
        style={rowStyle}
        testID={testID}
        accessible={!!accessibilityLabel}
        accessibilityLabel={accessibilityLabel}
        accessibilityState={disabled ? { disabled } : undefined}
      >
        {body}
      </View>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityHint={disabled ? disabledReason : undefined}
      accessibilityState={{ disabled, ...(disclosure ? { expanded } : {}) }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [...rowStyle, pressed && styles.rowPressed]}
    >
      {body}
    </Pressable>
  );
}

/** A disclosure section: a ListRow that shows or hides its content (A-18 notice sections). */
export function Disclosure({
  title,
  children,
  defaultExpanded = false,
}: {
  title: string;
  children: ReactNode;
  defaultExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  return (
    <View>
      <ListRow title={title} expanded={expanded} onPress={() => setExpanded((e) => !e)} />
      {expanded ? <View style={styles.disclosureBody}>{children}</View> : null}
    </View>
  );
}

/**
 * Count badge (06 §12.20, kit Badge): 20 high, padding 8, caption 500, tabular. Bronze for
 * unread, neutral for queues. Hidden from assistive tech because the parent label carries it.
 */
export function Badge({
  count,
  tone = 'primary',
  cap = 99,
  onIcon = false,
}: {
  count: number;
  tone?: 'primary' | 'neutral';
  /** Above this the badge reads "{cap}+": 99 on rows, 9 on the tab bar (51.12). */
  cap?: number;
  /**
   * On an icon button: the number keeps its size, or at large text it hides the icon. A limit on
   * the growth is not enough: Android limits the digits and still grows the line around them.
   */
  onIcon?: boolean;
}) {
  if (count <= 0) return null;
  const primary = tone === 'primary';
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.badge, { backgroundColor: primary ? color.actionPrimary : color.neutralBg }]}
    >
      <Text
        variant="caption"
        allowFontScaling={!onIcon}
        style={[styles.badgeText, { color: primary ? color.textOnAction : color.neutralText }]}
      >
        {count > cap ? `${cap}+` : String(count)}
      </Text>
    </View>
  );
}

/**
 * VerifiedBadge (06 §12.21, kit): shield-check 16 in bronze and "Verified" small 500 in ink,
 * gap 8. Full: a 28 pill on the soft bronze fill (profile header). Compact: no pill (cards, rows).
 * Rendered only for verified professionals; never a score. `onPress` opens the facts (H-33).
 */
export function VerifiedBadge({
  compact = false,
  since,
  onPress,
}: {
  compact?: boolean;
  /** QA-04 FR-6: the month Tatva verified them, "Aug 2026", where no line beside it says so. */
  since?: string | null;
  onPress?: () => void;
}) {
  const content = (
    <View style={[styles.verified, !compact && styles.verifiedPill]}>
      <Icon name="verified" size={size.iconSm} color={color.verifiedIcon} />
      <Text variant="small" style={styles.verifiedText}>
        {since ? `Verified, ${since}` : 'Verified'}
      </Text>
    </View>
  );
  if (!onPress) return content;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Verified by Tatva. See what was checked"
      onPress={onPress}
      hitSlop={space[8]}
    >
      {content}
    </Pressable>
  );
}

/**
 * Status map (06 §3.6 as drawn on the content sheet, consultation removed). Labels are what the
 * owner or member sees; drafts for the content owner. Report states are seen by staff and the
 * reporting member only.
 */
export const STATUS: Record<string, { tone: Tone; icon: IconName; label: string }> = {
  'verification.not_started': { tone: 'neutral', icon: 'status-not-started', label: 'Not started' },
  'verification.pending': { tone: 'info', icon: 'status-pending', label: 'In review' },
  'verification.needs_more': {
    tone: 'warning',
    icon: 'status-attention',
    label: 'Needs more from you',
  },
  'verification.verified': { tone: 'success', icon: 'verified', label: 'Verified' },
  'verification.rejected': { tone: 'danger', icon: 'status-danger', label: 'Not approved' },
  'verification.suspended': { tone: 'danger', icon: 'status-blocked', label: 'Suspended' },
  'document.pending': { tone: 'info', icon: 'status-pending', label: 'In review' },
  'document.accepted': { tone: 'success', icon: 'status-success', label: 'Accepted' },
  'document.needs_new_copy': {
    tone: 'warning',
    icon: 'status-attention',
    label: 'Needs a new copy',
  },
  'document.rejected': { tone: 'danger', icon: 'status-danger', label: 'Not accepted' },
  'file.pending': { tone: 'info', icon: 'loading', label: 'Checking' },
  'file.clean': { tone: 'success', icon: 'status-success', label: 'Ready' },
  'file.blocked': { tone: 'danger', icon: 'status-scan-blocked', label: 'Blocked' },
  'portfolio.draft': { tone: 'neutral', icon: 'edit', label: 'Draft' },
  /** A draft whose client has the request (HZ-04 section 6, P-13 cards only). */
  'portfolio.waiting': { tone: 'info', icon: 'status-pending', label: 'Waiting for client' },
  'portfolio.published': { tone: 'success', icon: 'status-success', label: 'Published' },
  /** Published by an owner who is not public yet (pro-portfolio PILL.pubnp, P-13 cards only). */
  'portfolio.published_not_public': {
    tone: 'success',
    icon: 'status-success',
    label: 'Published (not public yet)',
  },
  'portfolio.hidden': { tone: 'neutral', icon: 'hide', label: 'Hidden' },
  'portfolio.held_for_review': {
    tone: 'warning',
    icon: 'status-pending',
    label: 'Held for review',
  },
  'portfolio.removed': { tone: 'danger', icon: 'status-danger', label: 'Removed' },
  'conversation.declined': { tone: 'neutral', icon: 'conversation-closed', label: 'Declined' },
  'conversation.closed': { tone: 'neutral', icon: 'archive', label: 'Closed' },
  'conversation.blocked': { tone: 'danger', icon: 'status-blocked', label: 'Blocked' },
  'report.open': { tone: 'warning', icon: 'report', label: 'Open' },
  'report.in_review': { tone: 'info', icon: 'show', label: 'In review' },
  'report.actioned': { tone: 'success', icon: 'status-success', label: 'Actioned' },
  'report.dismissed': { tone: 'neutral', icon: 'status-cancelled', label: 'Dismissed' },
  'account.suspended': { tone: 'danger', icon: 'status-blocked', label: 'Suspended' },
  'account.deletion_pending': {
    tone: 'warning',
    icon: 'status-pending',
    label: 'Deletion scheduled',
  },
  'data_request.cancelled': { tone: 'neutral', icon: 'status-cancelled', label: 'Cancelled' },
};

/**
 * StatusPill (06 §12.22, kit): tone fill, icon 16, gap 8, caption 500 label; non-interactive.
 * `iconOnly` is the 28 round form the header chip collapses to on narrow phones
 * (x-chipbtn--icon); the label then lives in the host's accessible name.
 */
export function StatusPill({
  tone,
  icon,
  label,
  iconOnly = false,
}: {
  tone: Tone;
  icon: IconName;
  label: string;
  iconOnly?: boolean;
}) {
  // The Verified mark is bronze wherever it is drawn, as on the public profile; never the success green.
  const mark = icon === 'verified';
  const c = mark ? { bg: color.verifiedBg, text: color.verifiedText } : toneColor[tone];
  return (
    <View style={[styles.pill, iconOnly && styles.pillIcon, { backgroundColor: c.bg }]}>
      <Icon name={icon} size={size.iconSm} color={mark ? color.verifiedIcon : c.text} />
      {iconOnly ? null : (
        <Text variant="caption" style={[styles.pillText, { color: c.text }]}>
          {label}
        </Text>
      )}
    </View>
  );
}

type AvatarSize = keyof typeof size.avatar;

/** Initials size per avatar size (kit k-avatar: 32 at 13, 40 at 14, 56 at 18, 96 at 30). */
const INITIALS: Record<AvatarSize, number> = {
  xs: 0,
  sm: typography.caption.fontSize,
  md: typography.small.fontSize,
  lg: typography.title3.fontSize,
  xl: space[24] + space[4] + space[2],
};

/** A photo's address without the signature that changes on every read. */
const samePhoto = (uri?: string | null) => uri?.split('?')[0] ?? null;

/**
 * Avatar (06 §12.23, kit): photo, or up to two initials on the neutral fill; falls back to
 * initials if the image fails. Avatar 24 (xs) never prints initials, which would fall below
 * caption 13 (QA-10): it is the photo or a neutral disc. `loading` shows a sunken circle.
 */
export function Avatar({
  name,
  uri,
  size: sz = 'md',
  loading = false,
}: {
  name: string;
  uri?: string | null;
  size?: AvatarSize;
  loading?: boolean;
}) {
  const [failed, setFailed] = useFailedPhoto<boolean>(false);
  // Every read signs a photo's address again. The photo on screen stays, instead of loading once more
  // under the initials, until it is another photo or the address it came from fails.
  const [shown, setShown] = useState(uri);
  if (uri !== shown && (failed || samePhoto(uri) !== samePhoto(shown))) {
    setShown(uri);
    if (failed) setFailed(false);
  }
  const d = size.avatar[sz];
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');
  const frame = { width: d, height: d, borderRadius: radius.round };
  if (loading) {
    return (
      <View
        accessibilityLabel="Loading"
        accessibilityState={{ busy: true }}
        style={[frame, styles.avatarLoading]}
      />
    );
  }
  const letters =
    sz === 'xs' ? null : (
      <Text
        // Initials are a picture of the name, which the label reads out; they keep their size so
        // they stay inside the circle at the largest text sizes (TC14.5).
        allowFontScaling={false}
        style={[
          typography.label,
          styles.avatarText,
          { fontSize: INITIALS[sz], lineHeight: INITIALS[sz] + space[4] },
        ]}
      >
        {initials}
      </Text>
    );
  if (uri && !failed) {
    // The initials wait under the photo, so the circle is never blank while it loads.
    return (
      <View style={frame}>
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[frame, styles.avatarInitials]}
        >
          {letters}
        </View>
        <Image
          source={{ uri: shown ?? uri }}
          accessibilityLabel={name}
          onError={() => setFailed(true)}
          style={[frame, StyleSheet.absoluteFill]}
        />
      </View>
    );
  }
  return (
    <View
      accessibilityLabel={name}
      accessibilityRole="image"
      style={[frame, styles.avatarInitials]}
    >
      {letters}
    </View>
  );
}

/** Tag (06 §12.17): static, neutral, never coloured. */
export function Tag({ label, lines = 1 }: { label: string; lines?: 1 | 2 }) {
  return (
    <View style={styles.tag}>
      <Text variant="caption" tone="secondary" numberOfLines={lines}>
        {label}
      </Text>
    </View>
  );
}

/**
 * SampleTag (first-open release, D-FO): marks a staging sample professional, their projects and
 * ideas, so nobody mistakes sample content for a real person. Never shown for real records.
 */
export function SampleTag() {
  return <Tag label="Sample" />;
}

/** Removable chip for applied filters. */
export function RemovableChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <View style={styles.chip}>
      <Text variant="label" tone="secondary">
        {label}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Remove filter: ${label}`}
        onPress={onRemove}
        hitSlop={(space[48] - size.iconSm) / 2}
      >
        <Icon name="close" size={size.iconSm} color={color.textSecondary} />
      </Pressable>
    </View>
  );
}

/** FilterChip (06 §12.18): selected chips are bronze-filled. */
export function FilterChip({
  label,
  selected,
  onPress,
  single = false,
  disabled = false,
  spoken,
  testID,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  /** Read out in place of the label, where two rows hold the same words. */
  spoken?: string;
  single?: boolean;
  /** The page says why (061: offline). */
  disabled?: boolean;
  testID?: string;
}) {
  const fit = chipFit(label);
  return (
    <Pressable
      testID={testID}
      accessibilityRole={single ? 'radio' : 'button'}
      accessibilityState={{
        ...(single ? { checked: selected } : { selected }),
        ...(disabled ? { disabled } : {}),
      }}
      // Only when it is: React Native widens the spoken state as soon as the prop is given.
      {...(disabled ? { disabled } : {})}
      accessibilityLabel={spoken ?? label}
      onPress={onPress}
      // Drawn at 44; the gap between chips leaves room for a 48 touch area.
      hitSlop={space[2]}
      style={({ pressed }) => [
        styles.chip,
        selected && styles.chipOn,
        pressed && !selected && styles.chipPressed,
      ]}
    >
      <Text
        variant="label"
        style={{
          color: disabled
            ? color.textDisabled
            : selected
              ? color.selectedText
              : color.textSecondary,
        }}
        {...(fit ? { textBreakStrategy: 'simple' as const } : {})}
      >
        {fit ?? label}
      </Text>
    </Pressable>
  );
}

/** Tabs (06 §12.45): 44 pt labels with a 2 pt bronze underline; not for app navigation. */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  testID,
}: {
  tabs: { key: T; label: string }[];
  value: T;
  onChange: (key: T) => void;
  /** What the tabs are of, for a screen reader, where a page has more than one row of them. */
  label?: string;
  /** The row's id; each tab's is this and its key. */
  testID?: string;
}) {
  // Tabs that do not fit scroll sideways, and the chosen one is brought into view.
  const row = useRef<ScrollView>(null);
  const at = useRef<Partial<Record<T, number>>>({});
  useEffect(() => {
    const x = at.current[value];
    if (x !== undefined) row.current?.scrollTo({ x: Math.max(0, x - space[48]), animated: true });
  }, [value]);
  // TalkBack stops on a tab that is partly off the row without scrolling it in (27 Dec), so with a
  // screen reader on the tabs that do not fit go to a second line instead.
  const reader = useScreenReader();
  const each = tabs.map((t) => {
    const active = t.key === value;
    return (
      <Pressable
        key={t.key}
        accessibilityRole="tab"
        accessibilityState={{ selected: active }}
        onPress={() => onChange(t.key)}
        hitSlop={{ left: space[8], right: space[8] }}
        testID={testID ? `${testID}-${t.key}` : undefined}
        onLayout={(e) => {
          at.current[t.key] = e.nativeEvent.layout.x;
        }}
        style={styles.tab}
      >
        {({ pressed }) => (
          <>
            <Text variant="label" tone={active || pressed ? 'primary' : 'secondary'}>
              {t.label}
            </Text>
            {/* Under the finger at once: what the tab opens can take a moment to draw. */}
            <View style={[styles.tabLine, (active || pressed) && styles.tabLineOn]} />
          </>
        )}
      </Pressable>
    );
  });
  if (reader)
    return (
      <View
        accessibilityRole="tablist"
        accessibilityLabel={label}
        testID={testID}
        style={[styles.tabsRow, styles.tabs, tabs.length > 4 && styles.tabsMany, styles.tabsWrap]}
      >
        {each}
      </View>
    );
  return (
    <ScrollView
      ref={row}
      horizontal
      showsHorizontalScrollIndicator={false}
      // Under a search box the keyboard is up: without this the first press only closes it.
      keyboardShouldPersistTaps="handled"
      accessibilityRole="tablist"
      accessibilityLabel={label}
      testID={testID}
      style={styles.tabsRow}
      contentContainerStyle={[styles.tabs, tabs.length > 4 && styles.tabsMany]}
    >
      {each}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: space[16],
    gap: space[8],
    borderRadius: radius.card,
    backgroundColor: color.surfaceCard,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    ...elevation.soft,
  },
  divider: { height: size.hairline, backgroundColor: color.borderSubtle },
  dividerInset: { marginLeft: size.dividerInset },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    paddingVertical: space[8],
    minHeight: size.row,
  },
  rowDense: { minHeight: size.rowDense, paddingVertical: space[4] },
  rowPressed: { backgroundColor: color.bgSubtle },
  rowIcon: { width: space[40], alignItems: 'center' },
  rowText: { flex: 1, gap: space[2] },
  disclosureBody: { paddingBottom: space[12], gap: space[8] },
  badge: {
    minWidth: size.badge,
    minHeight: size.badge,
    borderRadius: radius.round,
    paddingHorizontal: space[8],
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  badgeText: { fontFamily: FONT.textMedium, fontVariant: ['tabular-nums'] },
  verified: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
  verifiedPill: {
    minHeight: size.pill,
    paddingHorizontal: space[12],
    borderRadius: radius.ctl,
    backgroundColor: color.verifiedBg,
    alignSelf: 'flex-start',
  },
  verifiedText: { color: color.verifiedText, fontFamily: FONT.textMedium },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[8],
    minHeight: size.pill,
    paddingHorizontal: space[12],
    paddingVertical: space[4],
    borderRadius: radius.ctl,
    alignSelf: 'flex-start',
  },
  pillIcon: {
    width: size.pill,
    paddingHorizontal: 0,
    justifyContent: 'center',
  },
  pillText: { fontFamily: FONT.textMedium, fontVariant: ['tabular-nums'], flexShrink: 1 },
  avatarLoading: { backgroundColor: color.bgSunken },
  avatarInitials: {
    backgroundColor: color.neutralBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: color.textSecondary },
  tag: {
    minHeight: size.tag,
    paddingHorizontal: size.tagPadX,
    paddingVertical: space[4],
    borderRadius: radius.ctl,
    backgroundColor: color.neutralBg,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[8],
    minHeight: size.chip,
    // A11Y-36: short labels never make a target under 44 wide.
    minWidth: size.target,
    paddingHorizontal: size.chipPadX,
    borderRadius: radius.ctl,
    backgroundColor: color.surfaceRaised,
    borderWidth: size.hairline,
    borderColor: color.borderDefault,
  },
  chipOn: { backgroundColor: color.selectedBg, borderColor: color.selectedBg },
  chipPressed: { borderColor: color.borderStrong },
  // Never squeezed by the page: a scrolling row cannot pass touches on from outside itself.
  tabsRow: {
    flexGrow: 0,
    flexShrink: 0,
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
  tabs: { flexDirection: 'row', gap: space[24] },
  tabsWrap: { flexWrap: 'wrap', rowGap: 0 },
  // Five or six tabs sit closer, so they fit a phone before they have to scroll.
  tabsMany: { gap: space[16] },
  // With half of the smallest gap on each side, even "3D" is touched over 48.
  tab: { minHeight: space[48], minWidth: space[32], justifyContent: 'center', gap: space[8] },
  tabLine: { height: size.indicator, backgroundColor: 'transparent' },
  tabLineOn: { backgroundColor: color.actionPrimary },
});
