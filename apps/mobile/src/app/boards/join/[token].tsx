import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SHARED } from '@/components/boards/BoardInvitationsScreen';
import { PushedScreen } from '@/components/PushedScreen';
import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { boardsApi } from '@/lib/boards';
import { space } from '@/theme';

/**
 * PT-05: an invite link opened on the phone (`tatva://boards/join/{token}`). The token goes to the
 * server in a request body; an expired, stopped or unknown link says so in one line.
 */
export default function JoinBoardRoute() {
  const { token = '' } = useLocalSearchParams<{ token: string }>();
  const [state, setState] = useState<'joining' | 'joined' | 'gone'>('joining');
  useEffect(() => {
    let active = true;
    boardsApi.joinByLink(token).then(
      () => {
        if (active) setState('joined');
      },
      () => {
        if (active) setState('gone');
      },
    );
    return () => {
      active = false;
    };
  }, [token]);
  return (
    <PushedScreen title={SHARED.title}>
      <View style={styles.body}>
        <Text variant="body" accessibilityRole="alert">
          {state === 'joining'
            ? SHARED.joining
            : state === 'joined'
              ? SHARED.joined
              : SHARED.linkGone}
        </Text>
        {state === 'joined' ? (
          <Button
            label={SHARED.sharedWithYou}
            onPress={() => router.replace('/boards/invitations')}
          />
        ) : null}
      </View>
    </PushedScreen>
  );
}

const styles = StyleSheet.create({ body: { gap: space[16] } });
