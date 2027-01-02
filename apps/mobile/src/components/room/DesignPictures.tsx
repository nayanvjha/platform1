import {
  ROOM_PICTURE_LABEL,
  type RoomPicturedDesign,
  type RoomPictureState,
} from '@tatva/contracts';
import { bedroom } from '@tatva/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { PrivateImage } from '@/components/ai/PrivateImage';
import { Banner } from '@/components/States';
import { HonestyLabel } from '@/components/states/StateKit';
import { Text } from '@/components/Text';
import { ApiError, NetworkError } from '@/lib/api';
import { bedroomApi, type RoomVersion } from '@/lib/bedroom';
import { color, radius, space } from '@/theme';
import { PICTURE } from './copy';
import { AgreeToAi } from './LiveLine';

const P = bedroom.PICTURES;
const EVERY_MS = 4_000;
const WHY: Record<string, string> = { NETWORK: P.offline, AI_RUN_IN_PROGRESS: P.waiting };

/**
 * The realistic pictures of this version of the room, each of one design the person chose. One is
 * made only on a press, and the server keeps the limits.
 */
export function useDesignPictures({ scene, options: { finish } }: RoomVersion, on: boolean) {
  const [now, setNow] = useState<RoomPictureState | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  /** What was asked for last, for when it waited for a yes to Tatva AI. */
  const [wanted, setWanted] = useState<RoomPicturedDesign | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const here = useRef(true);
  const ask = useCallback(
    async (design?: RoomPicturedDesign) => {
      let code: string | null = null;
      try {
        const r = await bedroomApi.picture(scene, finish, Boolean(design), design);
        if (here.current) setNow(r);
      } catch (e) {
        code = e instanceof NetworkError ? 'NETWORK' : e instanceof ApiError ? e.code : 'AWAY';
      }
      // A look at how far it is that got no answer is simply repeated.
      if (!here.current || !design) return null;
      setAsking(null);
      setWhy(code);
      return code;
    },
    [scene, finish],
  );
  useEffect(() => {
    here.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (on) void ask();
    return () => {
      here.current = false;
    };
  }, [on, ask]);
  const making = now?.designs.some((d) => d.state === 'making') ?? false;
  useEffect(() => {
    if (!making) return;
    const t = setInterval(() => void ask(), EVERY_MS);
    return () => clearInterval(t);
  }, [making, ask]);
  const make = (design: RoomPicturedDesign) => {
    setWanted(design);
    setWhy(null);
    setAsking(design.title);
    // Somebody took the last place meanwhile: the screen then says so from what is left.
    void ask(design).then((code) => (code === 'AI_LIMIT_REACHED' ? ask() : null));
  };
  return {
    now,
    why,
    asking,
    make,
    open: now !== null && now.state !== 'closed',
    stopped: making || asking !== null || now?.left === 0 || (now?.full ?? false),
    agreed: () => wanted && make(wanted),
    notNow: () => setWhy(null),
  };
}

/** The pictures made so far, the one being made, and what stands in the way of another. */
export function DesignPictures({
  of: { now, why, open, agreed, notNow },
}: {
  of: ReturnType<typeof useDesignPictures>;
}) {
  if (!now || !open) return null;
  const making = now.designs.find((d) => d.state === 'making')?.title;
  const limit = now.full ? P.full : now.left === 0 ? P.none : now.left && P.left(now.left);
  return (
    <View style={styles.stack} testID="room-design-pictures">
      {why === 'AI_CONSENT_REQUIRED' ? (
        <AgreeToAi
          sent={`What is sent: ${P.sent}`}
          onAgreed={() => void agreed()}
          onNotNow={notNow}
        />
      ) : why && why !== 'AI_LIMIT_REACHED' ? (
        <Banner tone="danger" title={WHY[why] ?? P.away} />
      ) : null}
      {now.designs.length ? (
        <Text variant="title3" accessibilityRole="header">
          {P.title}
        </Text>
      ) : null}
      {making ? <Text accessibilityLiveRegion="polite">{P.making(making)}</Text> : null}
      {now.designs.map((d, i) =>
        d.state === 'ready' && d.file_id ? (
          <View key={d.file_id} style={styles.stack}>
            <PrivateImage
              fileId={d.file_id}
              style={styles.image}
              label={P.alt(d.title)}
              states={{ failed: PICTURE.notLoaded, retry: PICTURE.again }}
            />
            <Text>{d.title}</Text>
            <HonestyLabel kind="ai_concept" line={ROOM_PICTURE_LABEL} />
            {d.added.length ? (
              <Text variant="small" tone="secondary">
                {`${d.note} ${d.added.join(', ')}.`}
              </Text>
            ) : null}
          </View>
        ) : d.state === 'failed' ? (
          <Text key={`${d.title}-${i}`}>{P.failed(d.title)}</Text>
        ) : null,
      )}
      <Text variant="small" tone="secondary">
        {[P.about, limit].filter(Boolean).join(' ')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space[12] },
  image: {
    width: '100%',
    height: undefined,
    aspectRatio: 3 / 2,
    overflow: 'hidden',
    borderRadius: radius.tile,
    backgroundColor: color.bgSubtle,
  },
});
