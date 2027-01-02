import { ROOM_IDEAS_LINE, type RoomIdeas as Ideas } from '@tatva/contracts';
import { bedroom } from '@tatva/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Banner } from '@/components/States';
import { HonestyLabel } from '@/components/states/StateKit';
import { Text } from '@/components/Text';
import { ApiError, NetworkError } from '@/lib/api';
import { bedroomApi, type RoomProject, type RoomVersion } from '@/lib/bedroom';
import { space } from '@/theme';
import type { useDesignPictures } from './DesignPictures';
import { AgreeToAi } from './LiveLine';

const I = bedroom.IDEAS;
interface Seen {
  asked: ReturnType<typeof bedroom.ideasAsk<RoomVersion['scene']>>;
  got: Ideas;
}
/** The last ideas written, so that another tab and back does not pay for them again. */
let seen: { key: string; now: Seen } | null = null;

/** The ideas of this version of the room. They are written only on a press. */
export function useRoomIdeas(key: string, facts: RoomProject['facts'], v: RoomVersion) {
  const [now, setNow] = useState<Seen | null>(seen?.key === key ? seen.now : null);
  const [busy, setBusy] = useState(false);
  /** The words of an ask that got no ideas, and why. */
  const [problem, setProblem] = useState<{ typed: string; why: string } | null>(null);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const ask = useCallback(
    async (typed: string) => {
      setBusy(true);
      setProblem(null);
      const asked = bedroom.ideasAsk(facts, v, typed);
      let why: string;
      try {
        const got = await bedroomApi.ideas(asked);
        why = got.state;
        if (why === 'ready') seen = { key, now: { asked, got } };
      } catch (e) {
        why =
          e instanceof NetworkError
            ? 'offline'
            : e instanceof ApiError && e.status === 429
              ? 'busy'
              : 'away';
      }
      if (!here.current) return;
      setBusy(false);
      if (why !== 'ready') setProblem({ typed, why });
      else if (seen?.key === key) setNow(seen.now);
    },
    [key, facts, v],
  );
  return { now, busy, problem, ask, notNow: () => setProblem(null) };
}

const WHY: Record<string, string> = {
  limit: I.limit,
  closed: I.closed,
  offline: bedroom.DESIGNS.offline,
  busy: bedroom.DESIGNS.busy,
};
const PARTS = ['why', 'colours', 'things', 'care'] as const;

/** Three ideas that Tatva AI wrote, each with a way to a realistic picture of it. */
export function RoomIdeas({
  of: { now, busy, problem, ask, notNow },
  pictures,
  off,
}: {
  of: ReturnType<typeof useRoomIdeas>;
  pictures: ReturnType<typeof useDesignPictures>;
  off: boolean;
}) {
  const id = now?.got.id;
  const part = (head: string, body: string) => (
    <View key={head} accessible>
      <Text variant="small" tone="secondary">
        {head}
      </Text>
      <Text>{body}</Text>
    </View>
  );
  return (
    <View style={styles.stack} testID="room-ideas">
      {problem?.why === 'consent' ? (
        <AgreeToAi sent={I.sent} onAgreed={() => void ask(problem.typed)} onNotNow={notNow} />
      ) : problem ? (
        <Banner
          tone="danger"
          title={WHY[problem.why] ?? I.away}
          action={
            problem.why === 'closed' ? undefined : (
              <Button
                label={bedroom.DESIGNS.again}
                variant="tertiary"
                size="md"
                fullWidth={false}
                onPress={() => void ask(problem.typed)}
              />
            )
          }
        />
      ) : null}
      {now && id ? (
        <>
          <HonestyLabel kind="ai_concept" line={ROOM_IDEAS_LINE} />
          {now.got.ideas.map((d) => (
            <View key={d.title} style={styles.idea}>
              <Text variant="title3" accessibilityRole="header">
                {d.title}
              </Text>
              {part(I.leads, bedroom.sentence(d.leads))}
              {PARTS.map((p) =>
                d[p].length ? part(I[p], d[p].map(bedroom.sentence).join(' ')) : null,
              )}
              <Button
                label={bedroom.PICTURES.make}
                accessibilityLabel={`${bedroom.PICTURES.make}: ${d.title}`}
                variant="secondary"
                size="md"
                loading={pictures.asking === d.title}
                loadingLabel={bedroom.PICTURES.asking}
                disabled={busy || off || pictures.stopped}
                onPress={() => pictures.make(bedroom.picturedIdea(now.asked, id, d))}
                testID={`room-idea-picture-${d.pick}`}
              />
            </View>
          ))}
        </>
      ) : busy || problem ? null : (
        <Text tone="secondary">{I.start}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space[16] },
  idea: { gap: space[8] },
});
