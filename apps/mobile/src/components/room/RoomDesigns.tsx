import { ROOM_DESIGN_LINE, ROOM_FURNISH_LINE, type RoomDesigns as Designs } from '@tatva/contracts';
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
import { DesignPictures, useDesignPictures } from './DesignPictures';
import { RoomIdeas, useRoomIdeas } from './RoomIdeas';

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
  full: boolean;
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
  furnish = false,
  picture = false,
  ideas = false,
}: {
  room: RoomProject;
  version: RoomVersion;
  off: boolean;
  /** Furniture, walls and ceiling may be asked for too (`lab_room_furnish`). */
  furnish?: boolean;
  /** One of them can be made into a realistic picture (`lab_room_picture`, signed in). */
  picture?: boolean;
  /** Tatva AI can write ideas for it (`lab_room_ideas`), for whoever may have pictures. */
  ideas?: boolean;
}) {
  const key = `${room.id}/${v.n}`;
  const [now, setNow] = useState<Seen | null>(seen?.key === key ? seen.now : null);
  const [busy, setBusy] = useState(!now);
  const [problem, setProblem] = useState<{
    why: string;
    typed: string;
    round: number;
    full: boolean;
  } | null>(null);
  const [text, setText] = useState(now?.typed ?? '');
  const [open, setOpen] = useState<string | null>(null);
  /** What the next ask is for: the plain look, or furniture and ceiling as well. */
  const [full, setFull] = useState(now?.full ?? false);
  /** Only the newest ask may answer. */
  const turn = useRef(0);
  const { facts } = room;
  const ask = useCallback(
    async (typed: string, round: number, full: boolean) => {
      const mine = ++turn.current;
      try {
        const got = await bedroomApi.designs(bedroom.designsAsk(facts, v, typed, round, full));
        if (mine !== turn.current) return;
        seen = { key, now: { typed, round, full, got } };
        setNow(seen.now);
        setOpen(null);
      } catch (e) {
        if (mine !== turn.current) return;
        setProblem({ why: why(e), typed, round, full });
      }
      setBusy(false);
    },
    [facts, v, key],
  );
  const go = (typed: string, round: number, all = full) => {
    setFull(all);
    setText(typed);
    setProblem(null);
    setBusy(true);
    void ask(typed, round, all);
  };
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (seen?.key !== key) void ask('', 0, false);
    return () => {
      turn.current += 1;
    };
  }, [ask, key]);

  const designs = now?.got.designs ?? [];
  const pictures = useDesignPictures(v, picture);
  const written = useRoomIdeas(key, facts, v);
  const ideasOpen = ideas && pictures.open;
  const [writing, setWriting] = useState(false);
  const own = writing && ideasOpen;
  const working = own ? written.busy : busy;
  const show = (typed: string) => {
    setText(typed);
    if (own) void written.ask(typed);
    else go(typed, 0);
  };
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
            <View key={l.head + l.body} accessible>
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
          {own ? bedroom.IDEAS.title : T.title}
        </Text>
        <Text tone="secondary">{own ? bedroom.IDEAS.lede : full ? T.furnishLede : T.lede}</Text>
      </View>
      {furnish || ideasOpen ? (
        <View style={styles.chips} accessibilityLabel={T.choose}>
          {(furnish ? [false, true] : [false]).map((all) => (
            <FilterChip
              key={String(all)}
              label={all ? T.furnish : T.plain}
              selected={!own && full === all}
              disabled={busy || written.busy || off}
              onPress={() => {
                setWriting(false);
                if (full !== all) go(text, 0, all);
              }}
            />
          ))}
          {ideasOpen ? (
            <FilterChip
              label={bedroom.IDEAS.choose}
              selected={own}
              disabled={busy || off}
              onPress={() => setWriting(true)}
            />
          ) : null}
        </View>
      ) : null}
      <TextField
        label={T.ask}
        value={text}
        onChangeText={setText}
        placeholder={T.example}
        maxLength={500}
        showCounter={false}
        returnKeyType="send"
        onSubmitEditing={() => !working && !off && show(text)}
        testID="room-likes"
      />
      <View style={styles.chips}>
        {bedroom.LIKES.map((x) => (
          <FilterChip
            key={x}
            label={x}
            selected={own ? text === x : now?.typed === x}
            disabled={working || off}
            onPress={() => show(x)}
          />
        ))}
      </View>
      <Button
        label={own ? bedroom.IDEAS.write : T.show}
        variant="secondary"
        size="md"
        loading={working}
        loadingLabel={own ? bedroom.IDEAS.working : full ? T.furnishWorking : T.working}
        disabled={off}
        onPress={() => show(text)}
        testID="room-designs-show"
      />
      {problem && !own ? (
        <Banner
          tone="danger"
          title={problem.why}
          action={
            <Button
              label={T.again}
              variant="tertiary"
              size="md"
              fullWidth={false}
              onPress={() => go(problem.typed, problem.round, problem.full)}
            />
          }
        />
      ) : null}
      <DesignPictures of={pictures} />
      {own ? <RoomIdeas of={written} pictures={pictures} off={off} /> : null}
      {!now && busy && !own ? <Skeleton preset="image" /> : null}
      {now && !designs.length && !busy && !own ? <Text>{T.none}</Text> : null}
      {(own ? [] : designs).map((d, i) => (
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
          {pictures.open && now ? (
            <Button
              label={bedroom.PICTURES.make}
              accessibilityLabel={`${bedroom.PICTURES.make}: ${d.title}`}
              variant="secondary"
              size="md"
              loading={pictures.asking === d.title}
              loadingLabel={bedroom.PICTURES.asking}
              disabled={busy || off || pictures.stopped}
              onPress={() =>
                pictures.make(
                  bedroom.picturedDesign(
                    bedroom.designsAsk(facts, v, now.typed, now.round, now.full),
                    i,
                    d.title,
                  ),
                )
              }
              testID={`room-picture-${i}`}
            />
          ) : null}
          {d.pieces?.length
            ? row(
                `room-pieces-${i}`,
                T.pieces,
                d.pieces.map((p) => ({
                  head: T.size(p.size_mm),
                  body: [p.what, p.why.join(', ')].filter(Boolean).map(bedroom.sentence).join(' '),
                })),
              )
            : null}
          {d.surfaces?.length
            ? row(
                `room-surfaces-${i}`,
                T.surfaces,
                d.surfaces.map((s) => ({ head: s.where, body: bedroom.sentence(s.what) })),
              )
            : null}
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
      {designs.length && !own ? (
        <Text variant="small" tone="secondary">
          {now?.full ? ROOM_FURNISH_LINE : ROOM_DESIGN_LINE}
        </Text>
      ) : null}
      {now && !own && designs.length && now.round < bedroom.LAST_ROUND ? (
        <Button
          label={T.others}
          variant="secondary"
          disabled={busy || off}
          onPress={() => go(now.typed, now.round + 1)}
          testID="room-designs-others"
        />
      ) : null}
      {now?.got.open.length && !own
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
