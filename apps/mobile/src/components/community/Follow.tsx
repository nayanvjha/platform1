import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { useToast } from '@/components/Overlays';
import { Text } from '@/components/Text';
import { useOffline } from '@/components/States';
import { useAuth } from '@/lib/auth';
import { communityFollowsApi, communityProblem, followsChanged } from '@/lib/community-follows';
import { signInFlow } from '@/lib/sign-in-flow';
import { space } from '@/theme';
import { HOMES, problemWords } from './homes-copy';

/**
 * PT-09 FR-4: follow a professional in one tap. The button changes at once and goes back, with the
 * reason, when the server refuses. A guest signs in first and comes back to `returnTo`. Nobody is
 * told, and no number of followers is ever shown.
 */
export function FollowButton({
  professional,
  following,
  returnTo,
  onChange,
}: {
  professional: { id: string; display_name: string };
  /** What the server last said. */
  following: boolean;
  returnTo: string;
  onChange?: (following: boolean) => void;
}) {
  const { state } = useAuth();
  const offline = useOffline();
  const toast = useToast();
  /** The member's own tap, until the server's answer is read again. */
  const [tapped, setTapped] = useState<{ over: boolean; to: boolean } | null>(null);
  const busy = useRef(false);
  const on = tapped && tapped.over === following ? tapped.to : following;

  const press = async () => {
    if (state.kind !== 'signed_in') {
      signInFlow.startGated(HOMES.signInFollow, returnTo);
      router.push('/sign-in');
      return;
    }
    if (busy.current) return;
    busy.current = true;
    const to = !on;
    setTapped({ over: following, to });
    try {
      await (to
        ? communityFollowsApi.follow('professional', professional.id)
        : communityFollowsApi.unfollow('professional', professional.id));
      onChange?.(to);
      followsChanged();
    } catch (e) {
      setTapped({ over: following, to: !to });
      const p = communityProblem(e);
      toast(
        p.kind === 'failed' ? (to ? HOMES.followFailed : HOMES.unfollowFailed) : problemWords(p),
      );
    } finally {
      busy.current = false;
    }
  };
  return (
    <View style={styles.button}>
      {/* Holds the width of the longer word, so nothing beside it moves under a second tap. */}
      <View
        style={styles.widest}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
      >
        <Button
          label={HOMES.followingState}
          size="md"
          fullWidth={false}
          icon="check"
          onPress={() => undefined}
        />
      </View>
      <Button
        label={on ? HOMES.followingState : HOMES.follow}
        accessibilityLabel={(on ? HOMES.unfollowName : HOMES.followName)(professional.display_name)}
        variant={on ? 'secondary' : 'primary'}
        size="md"
        icon={on ? 'check' : undefined}
        disabled={offline}
        onPress={() => void press()}
        testID="follow-button"
      />
    </View>
  );
}

/** A professional's name, which opens their profile, beside Follow. */
export function FollowRow({
  professional,
  detail,
  following,
}: {
  professional: { id: string; slug: string; display_name: string };
  detail?: string;
  following: boolean;
}) {
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={[professional.display_name, detail].filter(Boolean).join(', ')}
        onPress={() =>
          router.push({
            pathname: '/professionals/[slug]',
            params: { slug: professional.slug },
          })
        }
        style={styles.name}
      >
        <Text variant="label">{professional.display_name}</Text>
        {detail ? (
          <Text variant="small" tone="secondary">
            {detail}
          </Text>
        ) : null}
      </Pressable>
      <FollowButton
        professional={professional}
        following={following}
        returnTo={`/professionals/${professional.slug}`}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  button: { alignSelf: 'flex-start' },
  widest: { height: 0, overflow: 'hidden' },
  // Wraps, so with large text the button goes under the name instead of squeezing it.
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[8] },
  name: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '55%',
    minHeight: space[48],
    justifyContent: 'center',
  },
});
