import {
  REDESIGN_PERSON_NOTE_MAX,
  SEND_TO_PEOPLE_COPY as C,
  type RedesignPeople,
} from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { redesignShareApi } from '@/lib/redesign';
import { space } from '@/theme';
import { Button } from '../Button';
import { Radio } from '../Choice';
import { Banner, Skeleton } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { SHARE, underReviewLine } from './redesign-copy';

type Person = RedesignPeople['data'][number];
const nameOf = (p: Person) => p.first_name ?? C.someone;

/**
 * AI-12 FR-5 in the share sheet: the people on the home project this design is on, family and
 * professionals, each sent this one version with an optional note. A live send can be stopped here.
 */
export function SendToPeople({
  versionId,
  tick,
  onOpen,
}: {
  versionId: string;
  /** Goes up when the sheet stopped every share, so the list is read again. */
  tick: number;
  /** Says how many live sends there are, for the sheet's one button that stops them all. */
  onOpen: (count: number) => void;
}) {
  const [people, setPeople] = useState<RedesignPeople | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [target, setTarget] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'neutral' | 'danger'; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    redesignShareApi.people(versionId).then(
      (r) => {
        if (!live) return;
        setPeople(r);
        setFailed(false);
        onOpen(r.data.filter((p) => p.share).length);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [versionId, tick, attempt, onOpen]);

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setNotice(null);
    try {
      setNotice({ tone: 'neutral', text: await fn() });
    } catch (err) {
      const code = err instanceof ApiError ? err.code : null;
      setNotice({
        tone: 'danger',
        text:
          code === 'AI_OUTPUT_UNDER_REVIEW' && err instanceof ApiError
            ? underReviewLine(err.details)
            : code === 'BLOCKED_TEXT'
              ? SHARE.sendBlocked
              : code === 'REDESIGN_SEND_TARGET_INVALID'
                ? C.notOn
                : SHARE.failed,
      });
      if (code === 'REDESIGN_SEND_TARGET_INVALID') setAttempt((n) => n + 1);
    } finally {
      setBusy(false);
    }
  };

  const send = (p: Person) =>
    run(async () => {
      const next = await redesignShareApi.sendToPerson(
        versionId,
        p.user_id,
        note.trim() || undefined,
      );
      setPeople(next);
      onOpen(next.data.filter((x) => x.share).length);
      setTarget(null);
      setNote('');
      return C.sent(nameOf(p));
    });

  const stop = (shareId: string) =>
    run(async () => {
      await redesignShareApi.revoke(versionId, shareId);
      setAttempt((n) => n + 1);
      return SHARE.stoppedSend;
    });

  const chosen = people?.data.find((p) => p.user_id === target && !p.share) ?? null;
  return (
    <View style={s.section} testID="send-to-people">
      <Text variant="label">{C.heading}</Text>
      {notice ? <Banner tone={notice.tone} title={notice.text} /> : null}
      {failed ? (
        <>
          <Banner tone="danger" title={SHARE.loadFailed} />
          <Button
            label={SHARE.retry}
            variant="secondary"
            onPress={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          />
        </>
      ) : !people ? (
        <Skeleton lines={2} />
      ) : (
        <>
          <Text variant="caption" tone="secondary">
            {!people.project
              ? C.noProject
              : people.data.length === 0
                ? C.nobody
                : C.help(people.project.name)}
          </Text>
          {people.data.map((p) =>
            p.share ? (
              <View key={p.user_id} style={s.row}>
                <Text variant="caption">{C.sentTo(nameOf(p))}</Text>
                <Button
                  label={SHARE.stop}
                  variant="tertiary"
                  size="sm"
                  fullWidth={false}
                  disabled={busy}
                  accessibilityLabel={`${SHARE.stop}, ${nameOf(p)}`}
                  onPress={() => void stop(p.share!.id)}
                />
              </View>
            ) : (
              // The note and Send open right under the person chosen, never below a long list.
              <View key={p.user_id} style={s.section}>
                <Radio
                  label={C.person(nameOf(p), C.role[p.role])}
                  selected={target === p.user_id}
                  onSelect={() => setTarget(p.user_id)}
                />
                {chosen?.user_id === p.user_id ? (
                  <>
                    <TextField
                      label={C.note}
                      value={note}
                      onChangeText={setNote}
                      maxLength={REDESIGN_PERSON_NOTE_MAX}
                      multiline
                    />
                    <Button
                      label={busy ? C.sending : C.send}
                      accessibilityLabel={`${C.send}, ${nameOf(chosen)}`}
                      disabled={busy}
                      onPress={() => void send(chosen)}
                      testID="send-to-person"
                    />
                  </>
                ) : null}
              </View>
            ),
          )}
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  section: { gap: space[8] },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[8],
  },
});
