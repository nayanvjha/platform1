import { ROOM_DESIGN_LINE, type RoomDesigns as Designs } from '@tatva/contracts';
import { bedroom } from '@tatva/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { FilterChip, ListRow } from '@/components/Display';
import { Banner, Skeleton } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { ApiError, NetworkError } from '@/lib/api';
import { bedroomApi, type RoomProject, type RoomVersion } from '@/lib/bedroom';
import { color, radius, space } from '@/theme';

const T = bedroom.DESIGNS;
const why = (e: unknown): string =>
  e instanceof NetworkError
    ? T.offline
    : e instanceof ApiError && e.status === 429
      ? T.busy
      : T.away;
interface Seen {
  typed: string;
  round: number;
  got: Designs;
}
/** The last designs shown, so that another tab and back does not work them out again. */
let seen: { key: string; now: Seen } | null = null;

/**
 * Three designs of the look of this version of the room, with their reasons. They are ideas: they
 * change nothing, and the drawings are made by code from the person's own plan.
 */
export function RoomDesigns({
  room,
  version: v,
  off,
}: {
  room: RoomProject;
  version: RoomVersion;
  off: boolean;
}) {
  const key = `${room.id}/${v.n}`;
  const [now, setNow] = useState<Seen | null>(seen?.key === key ? seen.now : null);
  const [busy, setBusy] = useState(!now);
  const [problem, setProblem] = useState<{ why: string; typed: string; round: number } | null>(
    null,
  );
  const [text, setText] = useState(now?.typed ?? '');
  const [open, setOpen] = useState<string | null>(null);
  /** Only the newest ask may answer. */
  const turn = useRef(0);
  const { facts } = room;
  const ask = useCallback(
    async (typed: string, round: number) => {
      const mine = ++turn.current;
      try {
        const got = await bedroomApi.designs(bedroom.designsAsk(facts, v, typed, round));
        if (mine !== turn.current) return;
        seen = { key, now: { typed, round, got } };
        setNow(seen.now);
        setOpen(null);
      } catch (e) {
        if (mine !== turn.current) return;
        setProblem({ why: why(e), typed, round });
      }
      setBusy(false);
    },
    [facts, v, key],
  );
  const go = (typed: string, round: number) => {
    setText(typed);
    setProblem(null);
    setBusy(true);
    void ask(typed, round);
  };
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (seen?.key !== key) void ask('', 0);
    return () => {
      turn.current += 1;
    };
  }, [ask, key]);

  const designs = now?.got.designs ?? [];
  const row = (id: string, title: string, lines: { head: string; body: string }[]) => (
    <View>
      <ListRow
        title={title}
        expanded={open === id}
        onPress={() => setOpen(open === id ? null : id)}
        testID={id}
      />
      {open === id ? (
        <View style={styles.lines}>
          {lines.map((l) => (
            <View key={l.head} accessible>
              <Text variant="small" tone="secondary">
                {l.head}
              </Text>
              <Text>{l.body}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
  return (
    <View style={styles.stack} testID="room-designs">
      <View>
        <Text variant="title3" accessibilityRole="header">
          {T.title}
        </Text>
        <Text tone="secondary">{T.lede}</Text>
      </View>
      <TextField
        label={T.ask}
        value={text}
        onChangeText={setText}
        placeholder={T.example}
        maxLength={500}
        showCounter={false}
        returnKeyType="send"
        onSubmitEditing={() => !busy && !off && go(text, 0)}
        testID="room-likes"
      />
      <View style={styles.chips}>
        {bedroom.LIKES.map((x) => (
          <FilterChip
            key={x}
            label={x}
            selected={now?.typed === x}
            disabled={busy || off}
            onPress={() => go(x, 0)}
          />
        ))}
      </View>
      <Button
        label={T.show}
        variant="secondary"
        size="md"
        loading={busy}
        loadingLabel={T.working}
        disabled={off}
        onPress={() => go(text, 0)}
        testID="room-designs-show"
      />
      {problem ? (
        <Banner
          tone="danger"
          title={problem.why}
          action={
            <Button
              label={T.again}
              variant="tertiary"
              size="md"
              fullWidth={false}
              onPress={() => go(problem.typed, problem.round)}
            />
          }
        />
      ) : null}
      {!now && busy ? <Skeleton preset="image" /> : null}
      {now && !designs.length && !busy ? <Text>{T.none}</Text> : null}
      {designs.map((d, i) => (
        <View key={d.title} style={[styles.card, busy && styles.old]}>
          {d.drawing ? (
            <Image
              source={{ uri: `data:image/png;base64,${d.drawing}` }}
              style={styles.image}
              accessible
              accessibilityRole="image"
              accessibilityLabel={T.alt(d.title)}
            />
          ) : null}
          <Text variant="title3" accessibilityRole="header">
            {d.title}
          </Text>
          <Text>{d.idea}</Text>
          <View style={styles.colours}>
            {d.colours.map((c) => (
              <View key={c.where} style={styles.colour} accessible>
                <View style={[styles.swatch, { backgroundColor: c.hex }]} />
                <Text variant="small" style={styles.grow}>{`${c.where}: ${c.name}`}</Text>
              </View>
            ))}
          </View>
          {row(`room-why-${i}`, T.why, [
            ...d.reasons.map((r) => ({
              head: r.topic,
              body: `${bedroom.sentence(r.what)} ${r.why}`,
            })),
            ...(d.weak.length ? [{ head: T.weak, body: d.weak.join(' ') }] : []),
          ])}
          {row(`room-made-${i}`, T.made, [
            ...d.materials.map((m) => ({ head: m.where, body: bedroom.sentence(m.what) })),
            ...(d.light.length
              ? [
                  {
                    head: T.light,
                    body: `${d.light.map((l) => `${l.what}, ${T.lumens(l.lumens)}.`).join(' ')} ${T.lightNote}`,
                  },
                ]
              : []),
          ])}
        </View>
      ))}
      {designs.length ? (
        <Text variant="small" tone="secondary">
          {ROOM_DESIGN_LINE}
        </Text>
      ) : null}
      {now && designs.length && now.round < bedroom.LAST_ROUND ? (
        <Button
          label={T.others}
          variant="secondary"
          disabled={busy || off}
          onPress={() => go(now.typed, now.round + 1)}
          testID="room-designs-others"
        />
      ) : null}
      {now?.got.open.length
        ? row(
            'room-designs-open',
            T.open,
            now.got.open.map((x, i) => ({ head: `${i + 1}`, body: x })),
          )
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space[16] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  card: { gap: space[8] },
  old: { opacity: 0.5 },
  image: {
    width: '100%',
    height: undefined,
    aspectRatio: 3 / 2,
    borderRadius: radius.tile,
    backgroundColor: color.bgSubtle,
  },
  colours: { gap: space[4] },
  colour: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
  swatch: {
    width: space[24],
    height: space[24],
    borderRadius: space[12],
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.borderStrong,
  },
  grow: { flex: 1 },
  lines: { gap: space[12], paddingBottom: space[8] },
});
