import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppBar } from '@/components/AppBar';
import { ApprovalFacts } from '@/components/ApprovalFacts';
import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { useLocale } from '@/lib/i18n';
import { color, size, space } from '@/theme';
import { ESTIMATE } from './copy';
import { FixedLine } from './parts';
import { TurnModal } from '@/components/TurnModal';

/**
 * 102 Accept handover (design-parity R-01): the accept step as a whole screen rather than a sheet,
 * because the reference gives it a page of its own. The app bar carries the task and the job it
 * belongs to, `media` holds the work photos, the facts and the fixed no-money line sit under the
 * body, and the confirm is pinned at the foot above a quiet Cancel.
 *
 * It lives apart from `parts.tsx` on purpose: `AppBar` pulls in expo-router, and `parts.tsx` is
 * imported by the chat card, whose test does not load that module.
 */
export function AcceptScreen({
  visible,
  barTitle,
  barSubtitle,
  heading,
  body,
  professional,
  confirm,
  confirmA11y,
  cancel,
  busy,
  busyLabel,
  fixedLine,
  error,
  media,
  children,
  approval,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  barTitle: string;
  barSubtitle: string;
  heading: string;
  body: string;
  professional: string;
  confirm: string;
  confirmA11y?: string;
  cancel: string;
  busy: boolean;
  busyLabel?: string;
  /** The server's fixed no-money line, shown verbatim in place of the local copy. */
  fixedLine?: string;
  error?: string | null;
  /** The work photos, drawn under the heading. */
  media?: ReactNode;
  children?: ReactNode;
  approval?: {
    subject: string;
    version: number;
    pins?: string[];
    scope?: 'commercial' | 'execution';
  };
  onConfirm: () => void;
  onClose: () => void;
}) {
  useLocale();
  return (
    <TurnModal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={() => !busy && onClose()}
    >
      <SafeAreaView style={styles.safe} testID="accept-screen">
        <AppBar
          strip={false}
          variant="back"
          // 102 V1: this bar keeps its divider at rest, not only once the body scrolls, because
          // the screen is a confirmation and the line separates it from what is being accepted.
          scrolled
          onBack={() => !busy && onClose()}
          title={
            <View>
              <Text variant="title3" accessibilityRole="header" numberOfLines={1}>
                {barTitle}
              </Text>
              <Text variant="caption" tone="secondary" numberOfLines={1}>
                {barSubtitle}
              </Text>
            </View>
          }
        />
        <ScrollView contentContainerStyle={styles.body} testID="accept-sheet">
          <Text variant="title1">{heading}</Text>
          {media}
          <Text variant="body">{body}</Text>
          {children}
          {approval ? (
            <ApprovalFacts
              subject={approval.subject}
              version={approval.version}
              scope={approval.scope ?? 'commercial'}
              pins={approval.pins}
            />
          ) : null}
          <View style={styles.rule} />
          <FixedLine professional={professional} text={fixedLine} />
          {error ? (
            <Text variant="small" tone="danger" accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
        </ScrollView>
        <View style={styles.foot}>
          <Button
            label={confirm}
            accessibilityLabel={confirmA11y}
            loading={busy}
            loadingLabel={busyLabel ?? ESTIMATE.accepting}
            onPress={onConfirm}
            testID="accept-confirm"
          />
          <Button
            label={cancel}
            variant="tertiary"
            disabled={busy}
            onPress={onClose}
            testID="accept-cancel"
          />
        </View>
      </SafeAreaView>
    </TurnModal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  flex: { flex: 1, minWidth: 0 },
  body: { padding: size.gutter, gap: space[16], paddingBottom: space[32] },
  rule: { height: size.hairline, backgroundColor: color.borderSubtle },
  foot: {
    gap: space[8],
    paddingHorizontal: size.gutter,
    paddingVertical: space[12],
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
  },
});
