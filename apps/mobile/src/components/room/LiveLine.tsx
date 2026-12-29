import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { aiApi, setAiConsent } from '@/lib/ai';
import { useAuth } from '@/lib/auth';
import type { RoomReply } from '@/lib/bedroom';
import { space } from '@/theme';
import { CONSENT } from '../ai/copy';
import { LIVE } from './copy';

/** Asks once for a person's yes to Tatva AI, with what would be sent. */
export function AgreeToAi({
  sent,
  onAgreed,
  onNotNow,
}: {
  sent: string;
  onAgreed: () => void;
  onNotNow: () => void;
}) {
  const { setMe } = useAuth();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const agree = async () => {
    setSaving(true);
    setFailed(false);
    try {
      const notice = (await aiApi.status()).consent.notice_id;
      if (!notice) throw new Error('No notice to agree to');
      setMe((await setAiConsent('given', notice)).me);
      onAgreed();
    } catch {
      setFailed(true);
      setSaving(false);
    }
  };
  return (
    <View style={styles.ask}>
      <Text variant="title3" accessibilityRole="header">
        {CONSENT.title}
      </Text>
      <Text>{sent}</Text>
      <Text>{`${CONSENT.whoProvider} ${LIVE.where}`}</Text>
      <Text>{LIVE.off}</Text>
      {failed ? (
        <Text accessibilityRole="alert" tone="danger">
          {CONSENT.failed}
        </Text>
      ) : null}
      <Button
        label={CONSENT.agree}
        variant="secondary"
        loading={saving}
        loadingLabel={CONSENT.agreeing}
        onPress={() => void agree()}
        testID="room-live-agree"
      />
      <Button label={CONSENT.notNow} variant="tertiary" disabled={saving} onPress={onNotNow} />
    </View>
  );
}

/**
 * Who answered, when it was not Tatva AI. A person who has not agreed to Tatva AI is told what would
 * be sent, and asked once; without it the room works as it does with the built-in reader.
 */
export function LiveLine({ live }: { live: RoomReply['live'] }) {
  const [ask, setAsk] = useState<'no' | 'open' | 'agreed' | 'not-now'>('no');
  const quiet = (words: string) => (
    <Text variant="small" tone="secondary" accessibilityLiveRegion="polite">
      {words}
    </Text>
  );
  if (ask === 'agreed' && live !== 'used') return quiet(LIVE.thanks);
  if (live === 'limit' || live === 'away') return quiet(LIVE[live]);
  if (live !== 'consent' || ask === 'not-now') return null;
  if (ask === 'no')
    return (
      <View>
        {quiet(LIVE.builtIn)}
        <Button
          label={LIVE.let}
          variant="tertiary"
          onPress={() => setAsk('open')}
          testID="room-live"
        />
      </View>
    );
  return (
    <AgreeToAi
      sent={LIVE.sent}
      onAgreed={() => setAsk('agreed')}
      onNotNow={() => setAsk('not-now')}
    />
  );
}

const styles = StyleSheet.create({ ask: { gap: space[8] } });
