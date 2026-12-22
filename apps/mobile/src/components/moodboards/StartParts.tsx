import type { MoodboardFromBoardResult } from '@tatva/contracts';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { messageFor } from '@/lib/errors';
import { spineApi } from '@/lib/project-spine';
import { space } from '@/theme';
import { Button } from '../Button';
import { Disclosure } from '../Display';
import { Banner } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { MOODBOARD } from './copy';

type Skipped = MoodboardFromBoardResult['skipped'];

/** MB-01 FR-1: what a board, a moodboard and a template are, in one sentence each. Closed at first. */
export function KindsHelp() {
  return (
    <Disclosure title={MOODBOARD.kindsTitle}>
      <View style={styles.list} testID="moodboard-kinds">
        {MOODBOARD.kinds.map((k) => (
          <Text key={k.name} variant="small" tone="secondary">
            <Text variant="small">{k.name}</Text>
            {`: ${k.line}`}
          </Text>
        ))}
      </View>
    </Disclosure>
  );
}

/** MB-01 FR-4: how many items of the board were left behind, and which when asked. */
export function LeftBehind({ skipped }: { skipped: Skipped }) {
  const [open, setOpen] = useState(false);
  if (skipped.length === 0) return null;
  return (
    <View style={styles.list}>
      <Banner
        tone="neutral"
        title={MOODBOARD.skipped(skipped.length)}
        action={
          <Button
            label={open ? MOODBOARD.hideWhich : MOODBOARD.seeWhich}
            variant="tertiary"
            onPress={() => setOpen((o) => !o)}
          />
        }
      />
      {open ? (
        <View style={styles.list} testID="moodboard-left-behind">
          {skipped.map((s) => (
            <Text key={s.placement_id} variant="small" tone="secondary">
              {`${s.title ?? MOODBOARD.noName}: ${MOODBOARD.why[s.reason]}`}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * MB-01 FR-8: a moodboard is always kept with a home project (W0.03), so a member who has none names
 * the home here and carries on, without leaving the sheet.
 */
export function FirstHome({
  offline,
  onMade,
}: {
  offline: boolean;
  onMade: (project: { id: string; name: string }) => void;
}) {
  const [name, setName] = useState<string>(MOODBOARD.homeDefault);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // The route takes no idempotency key, so a second tap is stopped here before the first answers.
  const sending = useRef(false);
  const make = async () => {
    const said = name.trim();
    if (!said || sending.current) return;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    try {
      const p = await spineApi.create(said);
      onMade({ id: p.id, name: p.name });
    } catch (e) {
      setProblem(messageFor(e));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  return (
    <View style={styles.list} testID="moodboard-first-home">
      <Text variant="body" tone="secondary">
        {MOODBOARD.noProject}
      </Text>
      <TextField
        label={MOODBOARD.homeName}
        value={name}
        onChangeText={setName}
        maxLength={120}
        error={problem}
        onSubmitEditing={() => void make()}
      />
      <Button
        label={MOODBOARD.homeContinue}
        loading={busy}
        loadingLabel={MOODBOARD.homeMaking}
        disabled={offline || !name.trim()}
        reason={offline ? MOODBOARD.offlineCreate : undefined}
        onPress={() => void make()}
      />
    </View>
  );
}

const styles = StyleSheet.create({ list: { gap: space[8] } });
