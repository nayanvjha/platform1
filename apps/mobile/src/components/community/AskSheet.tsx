import { CommunityLimitsSetting } from '@tatva/contracts';
import { IdempotencyKeys } from '@tatva/core';
import { router } from 'expo-router';
import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { BottomSheet, useToast } from '@/components/Overlays';
import { useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import {
  answersPublic,
  communityFollowsApi,
  communityProblem,
  type CommunityProblem,
} from '@/lib/community-follows';
import { consultationOn } from '@/lib/consultation';
import { useFeatures } from '@/lib/features';
import { color, radius, space } from '@/theme';
import { HOMES, problemWords } from './homes-copy';

/** The proposed working lengths; the server's own refusal wins when they were changed there. */
const LIMITS = CommunityLimitsSetting.parse({});

export interface AskPhoto {
  id: string;
  url: string;
  alt: string;
}

export const openConsultation = (slug: string) =>
  router.push({ pathname: '/messages/consultation/[slug]', params: { slug } });

/**
 * PT-09 FR-6: a private question about one photo. The note under the title says who can answer, and
 * speaks of published answers only while the public switch (legal gate) is on. A refusal keeps the
 * words. One idempotency key per text, so a retry is never a second question.
 */
export function AskSheet({
  photo,
  professional,
  onClose,
  onClosed,
}: {
  /** The photo asked about; null while the sheet is shut. */
  photo: AskPhoto | null;
  professional: { slug: string; display_name: string };
  onClose: () => void;
  /** The server says this professional takes no questions: the page offers a consultation. */
  onClosed: () => void;
}) {
  const features = useFeatures();
  const offline = useOffline();
  const toast = useToast();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<CommunityProblem | null>(null);
  const [keys] = useState(() => new IdempotencyKeys());
  const [shown, setShown] = useState<string | null>(null);
  if (photo && photo.id !== shown) {
    // Another photo is another question.
    setShown(photo.id);
    setText('');
    setProblem(null);
  }
  const consult = consultationOn(features);

  const send = async () => {
    const words = text.trim();
    if (!photo || busy) return;
    if (words.length < LIMITS.question_min_chars) {
      setProblem({ kind: 'too_short', min: LIMITS.question_min_chars });
      return;
    }
    const action = `${photo.id}:${words}`;
    setBusy(true);
    setProblem(null);
    try {
      await communityFollowsApi.ask(photo.id, words, keys.keyFor(action));
      keys.release(action);
      setText('');
      toast(HOMES.sent);
      onClose();
    } catch (e) {
      const p = communityProblem(e);
      setProblem(p);
      if (p.kind === 'closed') onClosed();
    } finally {
      setBusy(false);
    }
  };
  // About the words themselves: said at the field. Anything else is said above Send.
  const atField =
    problem !== null && ['blocked_text', 'too_short', 'too_long'].includes(problem.kind);
  const closed = problem?.kind === 'closed';
  return (
    <BottomSheet
      visible={photo !== null}
      onClose={onClose}
      title={HOMES.askTitle}
      footer={
        <View style={styles.footer}>
          {problem && !atField ? (
            <Text variant="small" accessibilityLiveRegion="polite" style={styles.problem}>
              {problemWords(problem, consult)}
            </Text>
          ) : null}
          {closed && consult ? (
            <Button
              label={HOMES.consult}
              onPress={() => {
                onClose();
                openConsultation(professional.slug);
              }}
            />
          ) : (
            <Button
              label={HOMES.send}
              loading={busy}
              loadingLabel={HOMES.sending}
              disabled={offline || closed || text.trim() === ''}
              reason={offline ? HOMES.offlineSend : undefined}
              onPress={() => void send()}
              testID="ask-send"
            />
          )}
        </View>
      }
    >
      {photo ? (
        <View style={styles.body}>
          <View style={styles.about}>
            <Image
              source={{ uri: photo.url }}
              style={styles.thumb}
              accessibilityLabel={photo.alt}
              accessibilityIgnoresInvertColors
            />
            <View style={styles.note} testID="ask-note">
              <Text variant="small" tone="secondary">
                {`${HOMES.onlyThey(professional.display_name)} ${
                  answersPublic(features) ? HOMES.answersShown : HOMES.answerPrivate
                }`}
              </Text>
            </View>
          </View>
          <TextField
            label={HOMES.question}
            helper={HOMES.questionHelper}
            error={problem && atField ? problemWords(problem) : null}
            value={text}
            onChangeText={(v) => {
              setText(v);
              if (atField) setProblem(null);
            }}
            maxLength={LIMITS.question_max_chars}
            showCounter
            counterStyle="of"
            multiline
          />
        </View>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[16] },
  about: { flexDirection: 'row', alignItems: 'center', gap: space[12] },
  thumb: {
    width: space[80],
    height: space[80],
    borderRadius: radius.img,
    backgroundColor: color.bgSunken,
  },
  note: { flex: 1 },
  footer: { gap: space[8] },
  problem: { color: color.dangerText },
});
