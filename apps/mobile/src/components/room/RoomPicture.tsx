import { ROOM_PICTURE_LABEL, type RoomPictureState } from '@tatva/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { PrivateImage } from '@/components/ai/PrivateImage';
import { Banner } from '@/components/States';
import { HonestyLabel } from '@/components/states/StateKit';
import { Text } from '@/components/Text';
import { ApiError, NetworkError } from '@/lib/api';
import { bedroomApi, type RoomVersion } from '@/lib/bedroom';
import { color, radius, space } from '@/theme';
import { PICTURE } from './copy';
import { AgreeToAi } from './LiveLine';

const EVERY_MS = 4_000;
const why = (e: unknown): string =>
  e instanceof NetworkError
    ? PICTURE.why.NETWORK
    : e instanceof ApiError && e.code in PICTURE.why
      ? PICTURE.why[e.code as keyof typeof PICTURE.why]
      : PICTURE.away;

/**
 * One realistic picture of this version of the room, made only when the person asks. It is for the
 * look: what it shows that is in neither the plan nor the price is named under it.
 */
export function RoomPicture({ version, off }: { version: RoomVersion; off: boolean }) {
  const [now, setNow] = useState<RoomPictureState | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [asking, setAsking] = useState(false);
  const here = useRef(true);
  const { scene } = version;
  const { finish } = version.options;
  const ask = useCallback(
    async (make: boolean) => {
      try {
        const r = await bedroomApi.picture(scene, finish, make);
        if (!here.current) return;
        setNow(r);
        setProblem(null);
        setConsent(false);
      } catch (e) {
        if (!here.current) return;
        if (e instanceof ApiError && e.code === 'AI_CONSENT_REQUIRED') setConsent(true);
        else setProblem(why(e));
      }
      setAsking(false);
    },
    [scene, finish],
  );
  useEffect(() => {
    here.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void ask(false);
    return () => {
      here.current = false;
    };
  }, [ask]);
  const make = () => {
    setAsking(true);
    void ask(true);
  };
  const making = now?.state === 'making';
  useEffect(() => {
    if (!making) return;
    const t = setInterval(() => void ask(false), EVERY_MS);
    return () => clearInterval(t);
  }, [making, ask]);

  if (consent)
    return <AgreeToAi sent={PICTURE.sent} onAgreed={make} onNotNow={() => setConsent(false)} />;
  // While one is being made, a question that got no answer is simply asked again.
  if (problem && !making)
    return (
      <Banner
        tone="danger"
        title={problem}
        action={
          <Button
            label={PICTURE.again}
            variant="tertiary"
            size="md"
            fullWidth={false}
            onPress={() => void ask(false)}
          />
        }
      />
    );
  if (!now || now.state === 'closed' || making)
    return (
      <Text accessibilityLiveRegion="polite">
        {!now ? PICTURE.looking : making ? PICTURE.making : PICTURE.closed}
      </Text>
    );
  if (now.state === 'ready' && now.file_id)
    return (
      <View style={styles.stack}>
        <PrivateImage
          fileId={now.file_id}
          style={styles.image}
          label={PICTURE.alt(version.n)}
          states={{ failed: PICTURE.notLoaded, retry: PICTURE.again }}
        />
        <HonestyLabel kind="ai_concept" line={ROOM_PICTURE_LABEL} />
        {now.added.length ? (
          <Text variant="small" tone="secondary" testID="room-picture-added">
            {`${now.note} ${now.added.join(', ')}.`}
          </Text>
        ) : null}
      </View>
    );
  const failed = now.state === 'failed';
  return (
    <View style={styles.stack}>
      {failed ? <Text accessibilityRole="alert">{PICTURE.failed}</Text> : null}
      <Text>{PICTURE.lede}</Text>
      <Button
        label={failed ? PICTURE.again : PICTURE.make}
        variant="secondary"
        loading={asking}
        loadingLabel={PICTURE.asking}
        disabled={off || now.left === 0}
        onPress={make}
        testID="room-picture-make"
      />
      {now.left !== null ? (
        <Text variant="small" tone="secondary">
          {now.left === 0 ? PICTURE.why.AI_LIMIT_REACHED : PICTURE.left(now.left)}
        </Text>
      ) : null}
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
