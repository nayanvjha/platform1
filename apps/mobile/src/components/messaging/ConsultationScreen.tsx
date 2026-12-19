import { ProfessionalProfile, type ConsultationWindow } from '@tatva/contracts';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { IdempotencyKeys } from '@tatva/core';
import { useFeatures } from '@/lib/features';
import { discoveryApi, usePublicRead } from '@/lib/discovery';
import {
  BUDGET_OPTIONS,
  CONSULT_COPY as C,
  consultationApi,
  consultationIssues,
  consultationOn,
  consultationProblem,
  dayOptions,
  MODE_OPTIONS,
  PART_OPTIONS,
  ROOM_OPTIONS,
  TIMELINE_OPTIONS,
  windowLabel,
} from '@/lib/consultation';
import { enquiryProblem } from '@/lib/messaging';
import { spineApi } from '@/lib/project-spine';
import { space } from '@/theme';
import { Button } from '../Button';
import { useToast } from '../Overlays';
import { PushedScreen } from '../PushedScreen';
import { Select } from '../Select';
import { Banner, ErrorState, Skeleton, useOffline } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { repliesIn, firstName as firstOf } from '../discovery/copy';

const keys = new IdempotencyKeys();

/**
 * HZ-09 SCR-55: the consultation request. Room, size, budget, timeline, pincode, how to meet, up to
 * three times and a short message, with the project's own values filled in and tagged "From your
 * project". Sends as the first message of the one conversation with the professional, then opens
 * it. Shows the professional's typical reply time first, or "New to Tatva". Nothing from the
 * project is shared unless the member ticks it (the existing share sheet, not repeated here).
 * Behind `mvx_consultation`; the server answers 404 while it is off.
 */
// TODO(UX-03): replace the local states with the shared states kit.
export function ConsultationScreen({ slug, projectId }: { slug: string; projectId?: string }) {
  const on = consultationOn(useFeatures());
  const offline = useOffline();
  const toast = useToast();
  const read = usePublicRead(
    `profile:${slug}`,
    () => discoveryApi.profile(slug, 'SCR-55'),
    ProfessionalProfile,
  );
  const p = read.data;
  const [room, setRoom] = useState<string | null>(null);
  const [area, setArea] = useState('');
  const [budget, setBudget] = useState<string | null>(null);
  const [timeline, setTimeline] = useState<string | null>(null);
  const [pincode, setPincode] = useState('');
  const [mode, setMode] = useState<string>('message_first');
  const [windows, setWindows] = useState<ConsultationWindow[]>([]);
  const [day, setDay] = useState<string | null>(null);
  const [part, setPart] = useState<string | null>('morning');
  const [message, setMessage] = useState('');
  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // The request is linked to the member's own project (the one asked for, else the most recently
  // active one they can edit). The plot area is not a room size, so nothing is prefilled from it.
  const [linked, setLinked] = useState<string | undefined>(projectId);
  useEffect(() => {
    if (!on || projectId) return;
    let live = true;
    spineApi
      .projects()
      .then((mine) => {
        const own = mine.data.find(
          (x) => x.invite_id === null && (x.role === 'owner' || x.role === 'editor'),
        );
        if (live && own) setLinked(own.id);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [on, projectId]);

  const issues = consultationIssues({ room, budget, timeline, area, pincode });
  const name = p?.display_name ?? '';
  const replies = p ? repliesIn(p.first_reply_median_s) : null;
  const days = dayOptions();

  const addWindow = () => {
    if (!day || !part || windows.length >= 3) return;
    const w = { date: day, part: part as ConsultationWindow['part'] };
    if (windows.some((x) => x.date === w.date && x.part === w.part)) return;
    setWindows([...windows, w]);
    setDay(null);
  };

  const send = async () => {
    setTried(true);
    if (!p || issues.length > 0 || sending) return;
    const body = {
      professional_id: p.id,
      ...(linked ? { home_project_id: linked } : {}),
      room_type: room as never,
      ...(area.trim() ? { area_sqft: Number(area) } : {}),
      budget_band: budget as never,
      timeline: timeline as never,
      ...(pincode.trim() ? { pincode: pincode.trim() } : {}),
      mode: mode as never,
      windows,
      ...(message.trim() ? { message: message.trim() } : {}),
    };
    // One key per set of answers, so a second tap or a retry is the same request.
    const action = JSON.stringify([slug, body]);
    setSending(true);
    setProblem(null);
    try {
      const created = await consultationApi.create(
        { ...body, client_msg_id: keys.keyFor(`${action}#msg`) },
        keys.keyFor(action),
      );
      keys.release(action);
      keys.release(`${action}#msg`);
      toast(C.sentToast(replies));
      router.replace({
        pathname: '/messages/[id]',
        params: { id: created.conversation.id, from: 'SCR-55' },
      });
    } catch (err) {
      setProblem(consultationProblem(enquiryProblem(err)));
    } finally {
      setSending(false);
    }
  };

  return (
    <PushedScreen
      title={C.title}
      subtitle={name ? `To ${firstOf(name)}` : undefined}
      banner={offline ? <Banner tone="info" title={C.offline} /> : undefined}
      footer={
        <Button
          label={C.send}
          loading={sending}
          disabled={offline || !p}
          reason={offline ? C.offline : undefined}
          onPress={() => void send()}
          testID="consultation-send"
        />
      }
    >
      {!on ? (
        <ErrorState
          variant="not-available"
          title="Not available yet"
          message="Consultation requests are not switched on for your account."
        />
      ) : !p ? (
        <Skeleton preset="card" />
      ) : (
        <View style={styles.column}>
          <Text variant="small" tone="secondary" testID="consultation-reply">
            {replies ? C.repliesWithin(replies) : C.newToTatva}
          </Text>
          {problem ? <Banner tone="warning" title={problem} /> : null}
          <Select
            label={C.room}
            value={room}
            options={ROOM_OPTIONS}
            onChange={setRoom}
            error={tried && !room ? C.needRoom : null}
          />
          <TextField
            label={C.area}
            value={area}
            onChangeText={(v) => setArea(v.replace(/[^0-9]/g, '').slice(0, 6))}
            keyboardType="number-pad"
            optional
            error={tried && issues.includes(C.badArea) ? C.badArea : null}
          />
          <Select
            label={C.budget}
            value={budget}
            options={BUDGET_OPTIONS}
            onChange={setBudget}
            error={tried && !budget ? C.needBudget : null}
          />
          <Select
            label={C.timeline}
            value={timeline}
            options={TIMELINE_OPTIONS}
            onChange={setTimeline}
            error={tried && !timeline ? C.needTimeline : null}
          />
          <TextField
            label={C.pincode}
            value={pincode}
            onChangeText={(v) => setPincode(v.replace(/[^0-9]/g, '').slice(0, 6))}
            keyboardType="number-pad"
            optional
            error={tried && issues.includes(C.badPincode) ? C.badPincode : null}
          />
          <Select label={C.mode} value={mode} options={MODE_OPTIONS} onChange={setMode} />
          <View style={styles.times}>
            <Text variant="label" accessibilityRole="header">
              {C.times}
            </Text>
            <Text variant="small" tone="secondary">
              {C.timesHelper}
            </Text>
            {windows.map((w) => (
              <View key={`${w.date}-${w.part}`} style={styles.row}>
                <Text variant="body" style={styles.flex}>
                  {windowLabel(w)}
                </Text>
                <Button
                  label={C.remove}
                  variant="tertiary"
                  size="sm"
                  fullWidth={false}
                  accessibilityLabel={`${C.remove} ${windowLabel(w)}`}
                  onPress={() => setWindows(windows.filter((x) => x !== w))}
                />
              </View>
            ))}
            {windows.length < 3 ? (
              <>
                <Select label={C.day} value={day} options={days} onChange={setDay} />
                <Select label={C.part} value={part} options={PART_OPTIONS} onChange={setPart} />
                <Button label={C.addTime} variant="secondary" disabled={!day} onPress={addWindow} />
              </>
            ) : null}
          </View>
          <TextField
            label={C.message}
            helper={C.messageHelper}
            value={message}
            onChangeText={setMessage}
            maxLength={500}
            showCounter
            multiline
            optional
          />
          <Text variant="small" tone="secondary">
            {C.sharedNothing}
          </Text>
        </View>
      )}
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  column: { gap: space[16], paddingVertical: space[16] },
  times: { gap: space[8] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
  flex: { flex: 1 },
});
