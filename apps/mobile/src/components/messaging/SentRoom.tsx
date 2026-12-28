import { SharedRooms } from '@tatva/contracts';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/lib/api';
import { featureOn, useFeatures } from '@/lib/features';
import { space } from '@/theme';
import { Button } from '../Button';
import { NEXT } from '../room/copy';
import { Text } from '../Text';

/** In the thread, that a room was sent and is still shared. Nothing when none was sent. */
export function SentRoom({ conversationId }: { conversationId: string }) {
  const on = featureOn(useFeatures(), 'lab_send_room');
  const [rooms, setRooms] = useState<SharedRooms['data']>([]);
  useEffect(() => {
    if (!on) return;
    let live = true;
    api
      .request(`/conversations/${encodeURIComponent(conversationId)}/rooms`, {
        schema: SharedRooms,
      })
      .then(
        (r) => live && setRooms(r.data),
        // Unreadable: the thread stands without it.
        () => undefined,
      );
    return () => {
      live = false;
    };
  }, [on, conversationId]);
  if (!on || !rooms.length) return null;
  const version = rooms.find((r) => r.content)?.content?.version;
  return (
    <View style={styles.line}>
      {version === undefined ? (
        <Text variant="small" tone="secondary">
          {NEXT.takenBack}
        </Text>
      ) : (
        <Button
          label={NEXT.openSent(version)}
          variant="tertiary"
          onPress={() => router.push(`/messages/room/${encodeURIComponent(conversationId)}`)}
          testID="sent-room"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({ line: { paddingHorizontal: space[12] } });
