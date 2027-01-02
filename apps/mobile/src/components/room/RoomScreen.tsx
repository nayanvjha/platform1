import { bedroom } from '@tatva/core';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { FilterChip, ListRow } from '@/components/Display';
import { Dialog } from '@/components/Overlays';
import { PushedScreen } from '@/components/PushedScreen';
import { SegmentTabs } from '@/components/SegmentTabs';
import { Banner, Skeleton } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { useAuth } from '@/lib/auth';
import {
  designsOn,
  furnishOn,
  ideasOn,
  keepRoomsOn,
  looksOn,
  pictureOn,
  quotationOn,
  roomHref,
  sendOn,
  shownVersion,
  useBedroom,
  walkOn,
} from '@/lib/bedroom';
import { useOfflineGate } from '@/lib/connection';
import { useFeatures } from '@/lib/features';
import { projectHref } from '@/lib/project-routes';
import { signInFlow } from '@/lib/sign-in-flow';
import { color, radius, space } from '@/theme';
import { ChangeSheet } from './ChangeSheet';
import { KEEP, NEXT, ROOM, SHUT, WHY } from './copy';
import { LiveLine } from './LiveLine';
import { Looks } from './Looks';
import { RoomDesigns } from './RoomDesigns';
import { RoomPicture } from './RoomPicture';
import { Room3D } from './Room3D';
import { RoomPlan } from './RoomPlan';
import { StartRoom } from './StartRoom';

const signIn = (id?: string) => {
  signInFlow.startGated(KEEP.signInWhy, roomHref(id));
  router.push('/sign-in');
};

/**
 * One bedroom on the phone, from above or in 3D, with one price and one box to ask for a
 * change. A change is shown first and happens only on a yes. The room stays on this phone until the
 * member keeps it in their projects (`lab_room_save`), and from then on every change goes there.
 */
export function RoomScreen({ id }: { id?: string }) {
  const b = useBedroom(id, (kept) => router.setParams({ id: kept ?? undefined }));
  const gate = useOfflineGate();
  const features = useFeatures();
  const account = keepRoomsOn(features);
  const looks = looksOn(features);
  const designs = designsOn(features);
  const walk = walkOn(features);
  const signedIn = useAuth().state.kind === 'signed_in';
  const pictures = pictureOn(features) && signedIn;
  // With designs, a picture is made of the one that was chosen, beside it.
  const pictured = pictures && !designs;
  const [view, setView] = useState<'plan' | '3d' | 'look' | 'picture'>('plan');
  const [text, setText] = useState('');
  const [parts, setParts] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const { room, reply, busy, failed, kept } = b;

  if (room === 'opening')
    return (
      <PushedScreen title={ROOM.title}>
        {b.shut ? (
          <>
            <Text variant="title1" accessibilityRole="header">
              {SHUT[b.shut].title}
            </Text>
            <Text tone="secondary">{SHUT[b.shut].body}</Text>
            {b.shut === 'signed-out' ? (
              <Button label={KEEP.signInAgain} onPress={() => signIn(id)} />
            ) : b.shut === 'gone' ? (
              <Button label={KEEP.projects} onPress={() => router.replace('/projects')} />
            ) : (
              <Button label={ROOM.tryAgain} onPress={b.reopen} />
            )}
          </>
        ) : (
          <View accessible accessibilityLabel={ROOM.opening}>
            <Skeleton preset="image" />
          </View>
        )}
      </PushedScreen>
    );

  const problem = failed ? `${WHY[failed.why]} ${ROOM.nothingChanged}` : null;
  const again =
    failed && problem ? (
      <Banner
        tone="danger"
        title={problem}
        action={
          <Button
            label={ROOM.tryAgain}
            variant="tertiary"
            size="md"
            fullWidth={false}
            onPress={() => void b.run(failed.job)}
          />
        }
      />
    ) : null;
  if (!room?.versions.length)
    return (
      <StartRoom busy={busy} onStart={(words) => void b.run({ do: 'start', words })}>
        {again}
        {reply && !busy ? <Banner tone="info" title={bedroom.said(reply.text)} /> : null}
      </StartRoom>
    );
  const v = shownVersion(room);
  if (!v)
    return (
      <PushedScreen title={ROOM.title}>
        <Banner tone="info" title={ROOM.tooNew} />
      </PushedScreen>
    );

  const total = v.estimate.total_paise;
  const budget = room.facts.findLast((f) => f.field === 'budget')?.value;
  const limit = typeof budget === 'number' ? budget * 100 : null;
  const answers = bedroom.answersOf(reply);
  const chips = answers.length ? answers : bedroom.tries(v.scene);
  const plans = room.concepts.filter(
    (c) => !room.versions.some((x) => x.from === null && x.title === c.name),
  );
  const earlier = room.versions.filter((x) => x.n !== v.n);
  const off = busy || b.keeping || gate.disabled;
  const say = async (words: string) => {
    if (!words || off) return;
    if (await b.run({ do: 'say', words })) setText('');
  };
  const startNew = () =>
    kept.in === 'account' && kept.state === 'saved' ? b.startNew() : setLeaving(true);

  return (
    <PushedScreen
      title={ROOM.title}
      footerEdge
      footer={
        <TextField
          label={ROOM.ask}
          value={text}
          onChangeText={setText}
          maxLength={500}
          showCounter={false}
          returnKeyType="send"
          onSubmitEditing={() => void say(text.trim())}
          helper={busy ? ROOM.working : gate.reason}
          action={{ label: ROOM.askButton, onPress: () => void say(text.trim()) }}
          testID="room-ask"
        />
      }
    >
      <SegmentTabs
        items={[
          { id: 'plan', label: ROOM.plan },
          { id: '3d', label: ROOM.threeD },
          ...(looks || designs ? [{ id: 'look' as const, label: ROOM.look }] : []),
          ...(pictured ? [{ id: 'picture' as const, label: ROOM.picture }] : []),
        ]}
        value={view}
        onChange={setView}
      />
      {view === 'plan' ? (
        <RoomPlan scene={v.scene} label={ROOM.planLabel(v.n)} />
      ) : view === 'look' && (looks || designs) ? (
        <>
          {designs ? (
            <RoomDesigns
              key={v.n}
              room={room}
              version={v}
              off={gate.disabled}
              furnish={furnishOn(features)}
              ideas={ideasOn(features)}
              picture={pictures}
            />
          ) : null}
          {looks ? (
            <Looks version={v} off={off} onChoose={(look) => void b.run({ do: 'look', look })} />
          ) : null}
        </>
      ) : view === 'picture' && pictured ? (
        <RoomPicture key={v.n} version={v} off={gate.disabled} />
      ) : (
        <Room3D scene={v.scene} finish={v.options.finish} of={`${room.id}/${v.n}`} walk={walk} />
      )}
      <Text variant="small" tone="secondary">
        {[ROOM.drawnFrom(v.n), bedroom.assumedLine(room.facts), b.edited ? ROOM.edited : null]
          .filter(Boolean)
          .join(' ')}
      </Text>
      <View style={styles.price}>
        <View style={styles.total}>
          <Text variant="title1" testID="room-total">
            {bedroom.money(total)}
          </Text>
          <Text variant="small" tone="secondary">
            {ROOM.gst}
          </Text>
        </View>
        {limit !== null ? (
          <View style={styles.bar} accessible={false}>
            <View
              style={[
                styles.spent,
                total > limit && styles.over,
                { width: `${Math.min(100, (total / limit) * 100)}%` },
              ]}
            />
          </View>
        ) : null}
        <Text variant="small" tone="secondary">
          {bedroom.budgetLine(total, limit)}
        </Text>
      </View>
      <View>
        <ListRow
          title={ROOM.madeOf}
          expanded={parts}
          onPress={() => setParts(!parts)}
          testID="room-parts"
        />
        {parts ? (
          <View style={styles.parts}>
            {[
              ...v.estimate.by_piece.map((p) => ({ name: p.piece, paise: p.amount_paise })),
              { name: ROOM.gstAt(v.estimate.gst_percent), paise: v.estimate.gst_paise },
            ].map((p) => (
              <View key={p.name} style={styles.part} accessible>
                <Text style={styles.grow}>{p.name}</Text>
                <Text>{bedroom.money(p.paise)}</Text>
              </View>
            ))}
            <Text variant="small" tone="secondary">
              {ROOM.notIn([...v.estimate.not_included, ...v.estimate.gaps])}
            </Text>
          </View>
        ) : null}
      </View>
      {v.checks.map((c) => (
        <Banner key={c.id} tone="warning" title={bedroom.inFeet(c.text)} />
      ))}
      {reply ? (
        <Text accessibilityLiveRegion="polite" testID="room-reply">
          {bedroom.inFeet(reply.text)}
        </Text>
      ) : null}
      <LiveLine live={reply?.live} />
      {room.proposal ? null : again}
      <View style={styles.chips}>
        {chips.map((c) => (
          <FilterChip
            key={c.say}
            label={bedroom.inFeet(c.label)}
            selected={false}
            disabled={off}
            onPress={() => void say(c.say)}
          />
        ))}
      </View>
      {plans.length ? (
        <View>
          <Text variant="title3" accessibilityRole="header">
            {ROOM.otherPlans}
          </Text>
          {room.versions.length > 1 ? (
            <Text variant="small" tone="secondary">
              {bedroom.OTHER_PLANS}
            </Text>
          ) : null}
          {plans.map((c) => (
            <ListRow
              key={c.id}
              title={c.name}
              supporting={bedroom.money(c.estimate.total_paise)}
              disabled={off}
              onPress={() => void b.run({ do: 'choose', id: c.id })}
              testID={`room-plan-${c.id}`}
            />
          ))}
        </View>
      ) : null}
      {earlier.length ? (
        <View>
          <Text variant="title3" accessibilityRole="header">
            {ROOM.earlier}
          </Text>
          {earlier.map((x) => (
            <ListRow
              key={x.n}
              title={ROOM.version(x.n)}
              supporting={bedroom.money(x.estimate.total_paise)}
              disabled={off}
              onPress={() => void b.run({ do: 'open', n: x.n })}
              testID={`room-version-${x.n}`}
            />
          ))}
        </View>
      ) : null}
      <View style={styles.keep}>
        {account && signedIn && kept.in === 'phone' ? (
          <Button
            label={KEEP.keep}
            variant="secondary"
            loading={b.keeping}
            loadingLabel={KEEP.keeping}
            disabled={busy || gate.disabled}
            onPress={() => void b.keep()}
            testID="room-keep"
          />
        ) : null}
        <Text variant="small" tone="secondary" accessibilityLiveRegion="polite" testID="room-kept">
          {kept.in === 'account' ? KEEP.says[kept.state] : b.refused ? KEEP.refused : KEEP.phone}
        </Text>
        {account && !signedIn && kept.in === 'phone' ? (
          <Button label={KEEP.signIn} variant="tertiary" onPress={() => signIn()} />
        ) : null}
        {kept.in === 'account' && kept.state === 'signed-out' ? (
          <Button label={KEEP.signInAgain} variant="tertiary" onPress={() => signIn(room.id)} />
        ) : null}
        {kept.in === 'account' && kept.state === 'not-saved' ? (
          <Button
            label={KEEP.keepNow}
            variant="tertiary"
            disabled={off}
            onPress={() => void b.keep()}
          />
        ) : null}
        {kept.in === 'account' && kept.state === 'elsewhere' ? (
          <Button label={KEEP.openNewer} variant="tertiary" onPress={b.reopen} />
        ) : null}
        {kept.in === 'account' && kept.state === 'saved' ? (
          <Button
            label={KEEP.openProject}
            variant="tertiary"
            onPress={() => router.push(projectHref(kept.project_id))}
          />
        ) : null}
        {kept.in === 'account' && kept.state === 'saved' && sendOn(features) ? (
          <Button
            label={NEXT.send}
            variant="tertiary"
            onPress={() => router.push(`/room/send?id=${encodeURIComponent(room.id)}`)}
          />
        ) : null}
        {kept.in === 'account' && kept.state === 'saved' && quotationOn(features) ? (
          <Button
            label={NEXT.quotation}
            variant="tertiary"
            onPress={() => router.push(`/room/quotation?id=${encodeURIComponent(room.id)}`)}
          />
        ) : null}
        <Button
          label={ROOM.newRoom}
          variant="tertiary"
          disabled={busy || b.keeping}
          onPress={startNew}
          testID="room-new"
        />
      </View>
      <Dialog
        visible={leaving}
        title={`${ROOM.newRoom}?`}
        body={kept.in === 'account' ? ROOM.newAskUnsaved : ROOM.newAskPhone}
        confirmLabel={ROOM.startNew}
        cancelLabel={ROOM.goBack}
        onConfirm={() => {
          setLeaving(false);
          b.startNew();
        }}
        onCancel={() => setLeaving(false)}
      />
      {room.proposal ? (
        <ChangeSheet
          key={room.proposal.id}
          proposal={room.proposal}
          now={v.scene}
          busy={busy}
          problem={problem}
          options={looks ? room.proposal_options : null}
          onAccept={(way) =>
            // A look that was taken is next seen on the measured room itself.
            void b
              .run({ do: 'accept', way })
              .then((done) => done && setView((now) => (now === 'look' ? '3d' : now)))
          }
          onDrop={() => void b.run({ do: 'drop' })}
        />
      ) : null}
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  price: { gap: space[8] },
  total: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: space[8] },
  bar: {
    height: space[4],
    borderRadius: radius.ctl,
    backgroundColor: color.borderSubtle,
    overflow: 'hidden',
  },
  spent: { height: '100%', backgroundColor: color.actionTertiaryText },
  over: { backgroundColor: color.dangerText },
  parts: { gap: space[8], paddingBottom: space[8] },
  part: { flexDirection: 'row', gap: space[12] },
  grow: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  keep: { gap: space[8] },
});
