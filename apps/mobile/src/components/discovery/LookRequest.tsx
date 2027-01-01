import {
  DIRECTORY_BUDGET_LABEL,
  LOOK_REQUEST_COPY as C,
  LOOK_REQUEST_NOTE_MAX,
  lookRequestError,
  type LookResults,
} from '@tatva/contracts';
import { uuidV4 } from '@tatva/core';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { sendLookRequest } from '@/lib/for-look';
import { signInFlow } from '@/lib/sign-in-flow';
import { space } from '@/theme';
import { Button } from '../Button';
import { BottomSheet } from '../Overlays';
import { Banner, useOffline } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';

/**
 * INT-03 FR-8 "Tell us what you need", for a look nobody fits. The member reads what is sent (the
 * looks, budget and city on the page) and may add a note. Staff read it; no professional does.
 */
export function LookRequest({
  applied,
  returnTo,
}: {
  applied: LookResults['applied'];
  /** Where a guest comes back to after signing in. */
  returnTo?: string;
}) {
  const { state } = useAuth();
  const offline = useOffline();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const inFlight = useRef(false);
  /** One key for one set of words: a retry is the same request, a changed note is a new one. */
  const parcel = useRef<{ note: string; key: string } | null>(null);

  const start = () => {
    if (state.kind === 'signed_in') return setOpen(true);
    signInFlow.startGated('Sign in to tell us what you need', returnTo);
    router.push('/sign-in');
  };
  // With a look, budget or city chosen the note is extra; with none it is the whole request.
  const noteOptional = Boolean(applied.styles.length || applied.budget_band || applied.city);
  const send = async () => {
    if (inFlight.current) return;
    const words = note.trim();
    if (!words && !noteOptional) return setError(C.empty);
    if (parcel.current?.note !== words) parcel.current = { note: words, key: uuidV4() };
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await sendLookRequest(
        {
          style_ids: applied.styles.map((s) => s.id),
          trade: applied.trade.slug,
          ...(applied.budget_band ? { budget_band: applied.budget_band } : {}),
          ...(applied.city ? { city: applied.city.slug } : {}),
          ...(words ? { note: words } : {}),
        },
        parcel.current.key,
      );
      setSent(true);
    } catch (e) {
      setError(e instanceof ApiError ? lookRequestError(e.code, e.status) : C.failed);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <>
      {sent ? (
        <Text variant="body">{C.sent}</Text>
      ) : (
        <Button label={C.open} variant="secondary" onPress={start} />
      )}
      <BottomSheet
        visible={open}
        onClose={() => setOpen(false)}
        title={C.open}
        dismissible={!busy}
        footer={
          sent ? (
            <Button label="Done" onPress={() => setOpen(false)} />
          ) : (
            <View style={styles.footer}>
              {error ? <Banner tone="danger" title={error} /> : null}
              <Button
                label={C.send}
                loading={busy}
                loadingLabel={C.busy}
                disabled={offline}
                reason={offline ? C.offline : undefined}
                onPress={() => void send()}
              />
            </View>
          )
        }
      >
        {sent ? (
          <View accessibilityLiveRegion="polite">
            <Text variant="bodyLg">{C.sent}</Text>
          </View>
        ) : (
          <View style={styles.body}>
            <Text variant="body">{C.intro}</Text>
            <View style={styles.lines}>
              <Text variant="label">{C.sending}</Text>
              <Text variant="body">
                {C.trade}: {applied.trade.name}
              </Text>
              <Text variant="body">
                {C.looks}: {applied.styles.map((s) => s.name).join(', ') || C.none}
              </Text>
              <Text variant="body">
                {C.budget}:{' '}
                {applied.budget_band ? DIRECTORY_BUDGET_LABEL[applied.budget_band] : C.none}
              </Text>
              <Text variant="body">
                {C.city}: {applied.city?.name ?? C.none}
              </Text>
            </View>
            <TextField
              label={C.note}
              helper={C.noteHelp}
              optional={noteOptional}
              multiline
              showCounter
              maxLength={LOOK_REQUEST_NOTE_MAX}
              value={note}
              onChangeText={setNote}
            />
          </View>
        )}
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  footer: { gap: space[12] },
  body: { gap: space[16] },
  lines: { gap: space[4] },
});
