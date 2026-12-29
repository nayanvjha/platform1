import {
  type ConsultationRequest,
  type ConsultationWindow,
  consultationPartFor,
} from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  answerProblem,
  CONSULT_ANSWER as C,
  consultationApi,
  consultationOn,
  partOptions,
  statusLine,
  windowLabel,
  windowOpen,
} from '@/lib/consultation';
import { useFeatures } from '@/lib/features';
import { color, size, space } from '@/theme';
import { Button } from '../Button';
import { BottomSheet, useToast } from '../Overlays';
import { Select } from '../Select';
import { Banner } from '../States';
import { Text } from '../Text';
import { DayChoice } from './DayChoice';

/**
 * HZ-09 FR-7 (SCR-56): the consultation request on its conversation, above the messages. Both sides
 * see where it stands. The professional answers from here: accept one of the times asked for, or
 * suggest another. The answer is also an ordinary message, so an older app reads it. Declining stays
 * the enquiry's own Decline. Nothing is drawn when the conversation holds no request or the switch
 * is off. `version` changes when the thread does, and the request is read again.
 */
export function ConsultationCard({
  conversationId,
  pro,
  sample = false,
  canAnswer,
  offline,
  version,
  onAnswered,
}: {
  conversationId: string;
  pro: boolean;
  /** The professional is a made-up profile, for trying the app. */
  sample?: boolean;
  /** The professional may write here (not blocked, closed or suspended). */
  canAnswer: boolean;
  offline: boolean;
  version: string;
  onAnswered: () => void;
}) {
  const on = consultationOn(useFeatures());
  const toast = useToast();
  const [request, setRequest] = useState<ConsultationRequest | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [pickedPart, setPart] = useState<ConsultationWindow['part']>('morning');
  // A part of today that is over gives way to the next one.
  const part = day ? consultationPartFor(day, pickedPart) : pickedPart;

  useEffect(() => {
    if (!on) return undefined;
    let live = true;
    consultationApi.get(conversationId).then(
      (r) => live && setRequest(r),
      // No request here, or it could not be read: what was already shown stays.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [on, conversationId, version]);

  if (!on || !request) return null;
  const waiting = request.status === 'requested' || request.status === 'proposed';
  const answerable = pro && canAnswer && waiting;

  const answer = async (
    key: string,
    body: Parameters<typeof consultationApi.respond>[1],
    said: string,
  ) => {
    if (busy) return;
    setBusy(key);
    setFailed(null);
    try {
      setRequest(await consultationApi.respond(conversationId, body));
      setOpen(false);
      setDay(null);
      toast(said);
      onAnswered();
    } catch (err) {
      setFailed(answerProblem(err));
      // It may have been answered on another device, or be an older request: show what the server holds now.
      consultationApi.get(conversationId).then(setRequest, () => undefined);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.card} testID="consultation-card">
      <View style={styles.text}>
        <Text variant="label">{C.title}</Text>
        <Text variant="small" tone="secondary" testID="consultation-status">
          {statusLine(request, pro, sample)}
        </Text>
      </View>
      {answerable ? (
        <Button
          label={C.answer}
          variant="secondary"
          size="sm"
          fullWidth={false}
          disabled={offline}
          onPress={() => {
            setFailed(null);
            setOpen(true);
          }}
          testID="consultation-answer"
        />
      ) : null}
      <BottomSheet visible={open && answerable} onClose={() => setOpen(false)} title={C.sheetTitle}>
        <View style={styles.sheet}>
          {failed ? <Banner tone="danger" title={failed} /> : null}
          {request.windows.length > 0 ? (
            <Text variant="label" accessibilityRole="header">
              {C.asked}
            </Text>
          ) : null}
          {request.windows.map((w, i) => (
            <Button
              key={`${w.date}-${w.part}`}
              label={C.accept(windowLabel(w))}
              loading={busy === `a${i}`}
              disabled={offline || busy !== null || !windowOpen(w)}
              reason={windowOpen(w) ? undefined : C.passed}
              variant="secondary"
              onPress={() =>
                void answer(
                  `a${i}`,
                  { action: 'accept', request_id: request.id, window_index: i },
                  C.acceptedToast,
                )
              }
              testID={`consultation-accept-${i}`}
            />
          ))}
          <Text variant="label" accessibilityRole="header">
            {request.windows.length > 0 ? C.another : C.suggest}
          </Text>
          <DayChoice value={day} onChange={setDay} />
          <Select
            label={C.part}
            value={part}
            options={partOptions(day)}
            onChange={(v) => setPart(v as ConsultationWindow['part'])}
          />
          <Button
            label={C.propose}
            loading={busy === 'p'}
            disabled={offline || busy !== null || !day}
            onPress={() =>
              void answer(
                'p',
                {
                  action: 'propose',
                  request_id: request.id,
                  window: { date: day!, part },
                },
                C.proposedToast,
              )
            }
            testID="consultation-propose"
          />
          <Text variant="small" tone="secondary">
            {C.note}
          </Text>
        </View>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    paddingHorizontal: space[16],
    paddingVertical: space[8],
    minHeight: size.target,
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
    backgroundColor: color.surfaceRaised,
  },
  text: { flex: 1, gap: space[4] },
  sheet: { gap: space[12] },
});
