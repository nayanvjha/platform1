import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CONSULT_COPY } from '@/lib/consultation';
import { color, size, space } from '@/theme';
import { Button } from '../Button';
import { Text } from '../Text';
import { CONTACT_P9 } from '../messaging/copy';
import { AFTER } from '../safety/copy';
import { CONTACT } from './copy';

export type ContactState =
  | 'ready'
  | 'loading'
  | 'offline'
  | 'restricted'
  | 'own'
  /** A new or active conversation exists: the button opens it (P9, prompt 14.3). */
  | 'open'
  /** Declined, inside the re-enquiry wait: off with the server's date (MVP-D-044). */
  | 'waiting'
  /** A block either way (MVP-D-041, P10): off, the same words for both people (D-P10-21). */
  | 'blocked';

/**
 * The sticky contact bar (H-32): one caption that Tatva never shares phone numbers and one
 * primary "Message {first}" (MVP-D-084). Offline and restricted keep the button visible but
 * disabled with the reason; on the professional's own profile the bar is not drawn. Guests press
 * it too: the screen sends them to sign-in and back (AUTH-014). Since P9 an open conversation
 * turns the action into "Open conversation", and a declined pair waits with the date.
 *
 * HZ-07 FR-3: with "Request a consultation" (HZ-09) it becomes the primary action, and Message and
 * "Add to shortlist" (HZ-08) share the row under it, one above the other when they do not fit. The
 * caption then stands in the page (`ProfileBody` `promise`), so the bar stays low.
 */
export function ContactBar({
  firstName,
  state = 'ready',
  onMessage,
  loadingReason,
  waitDate,
  onConsult,
  shortlist,
}: {
  firstName: string;
  state?: ContactState;
  onMessage: () => void;
  /** Why the button waits while the screen loads ("Loading the profile"). */
  loadingReason?: string;
  /** "Sun 1 Nov 2026" for `waiting`. */
  waitDate?: string;
  /** Opens the consultation request; absent when it is not offered. */
  onConsult?: () => void;
  /** The "Add to shortlist" button; absent when it is not offered. */
  shortlist?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  if (state === 'own') return null;
  const reason =
    state === 'offline'
      ? CONTACT.offline(firstName)
      : state === 'restricted'
        ? CONTACT.restricted
        : state === 'loading'
          ? loadingReason
          : state === 'waiting' && waitDate
            ? CONTACT_P9.waiting(firstName, waitDate)
            : state === 'blocked'
              ? AFTER.cantContact
              : undefined;
  const message = (
    <Button
      label={state === 'open' ? CONTACT_P9.openConversation : CONTACT.message(firstName)}
      variant={onConsult ? 'secondary' : 'primary'}
      onPress={onMessage}
      disabled={state !== 'ready' && state !== 'open'}
      reason={reason}
    />
  );
  return (
    <View
      testID="contact-bar"
      style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space[12]) }]}
    >
      {onConsult || shortlist ? null : (
        <Text variant="caption" tone="secondary">
          {CONTACT.never(firstName)}
        </Text>
      )}
      {onConsult ? (
        <Button label={CONSULT_COPY.action} onPress={onConsult} testID="request-consultation" />
      ) : null}
      {onConsult && shortlist ? (
        <View style={styles.pair}>
          <View style={styles.half}>{message}</View>
          <View style={styles.half}>{shortlist}</View>
        </View>
      ) : (
        <>
          {message}
          {shortlist}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    gap: space[8],
    paddingTop: space[12],
    paddingHorizontal: space[16],
    backgroundColor: color.surfaceRaised,
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
  },
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  half: { flexGrow: 1 },
});
