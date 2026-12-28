/*
 * AI-11 FR-1: thumbs up and thumbs down on a Tatva AI picture, beside its label, in sight without
 * scrolling. Up is saved at once; down opens the reasons (`AiFeedbackSheet`). Both write the same
 * `feedback` on the picture, and what was chosen is marked again on the next visit.
 */
import type { AiRunOutput } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AiFeedbackSheet } from '@/components/ai/AiFeedbackSheet';
import { FEEDBACK } from '@/components/ai/copy';
import { IconButton } from '@/components/IconButton';
import { useToast } from '@/components/Overlays';
import { aiApi } from '@/lib/ai';
import { size } from '@/theme';
import { t } from './workspace-copy';

type Said = Pick<AiRunOutput, 'feedback' | 'feedback_text'>;

export function ResultThumbs({
  runId,
  outputId: given,
  fileId = null,
  disabled,
}: {
  runId: string;
  /** Null for an edited look: its picture is found in the run that made it, by `fileId`. */
  outputId: string | null;
  fileId?: string | null;
  disabled: boolean;
}) {
  const toast = useToast();
  const [said, setSaid] = useState<Record<string, Said>>({});
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [found, setFound] = useState<{ runId: string; fileId: string; id: string } | null>(null);
  const outputId =
    given ?? (found && found.runId === runId && found.fileId === fileId ? found.id : null);

  // What was said on an earlier visit. Unread, nothing is marked; anything said since stands.
  useEffect(() => {
    let here = true;
    aiApi.run(runId).then(
      (run) => {
        if (!here) return;
        const mineNow = fileId ? run.outputs.find((o) => o.file_id === fileId) : undefined;
        if (mineNow && fileId) setFound({ runId, fileId, id: mineNow.id });
        const before = Object.fromEntries(
          run.outputs.filter((o) => o.feedback).map((o) => [o.id, o]),
        );
        setSaid((now) => ({ ...before, ...now }));
      },
      () => undefined,
    );
    return () => {
      here = false;
    };
  }, [runId, fileId]);

  const mine = outputId ? (said[outputId] ?? null) : null;
  const good = mine?.feedback === 'liked';
  const wrong = !!mine?.feedback && !good;
  const keep = (out: AiRunOutput) => {
    setSaid((now) => ({ ...now, [out.id]: out }));
    toast(t('ws.result.feedback_sent'));
  };

  async function like() {
    if (good || !outputId) return;
    setBusy(true);
    try {
      keep(await aiApi.updateOutput(runId, outputId, { feedback: 'liked', feedback_text: null }));
    } catch {
      toast(FEEDBACK.failed);
    } finally {
      setBusy(false);
    }
  }

  if (!outputId) return null;
  return (
    <View style={s.row} testID="ws-thumbs">
      <IconButton
        icon="thumbs-up"
        label={t('ws.result.good')}
        touch={size.touch}
        selected={good}
        disabled={disabled || busy}
        onPress={() => void like()}
      />
      <IconButton
        icon="thumbs-down"
        label={t('ws.result.wrong')}
        touch={size.touch}
        selected={wrong}
        disabled={disabled || busy}
        onPress={() => setAsking(true)}
      />
      {asking ? (
        <AiFeedbackSheet
          visible
          onClose={() => setAsking(false)}
          runId={runId}
          outputId={outputId}
          mode="problem"
          initial={wrong ? mine : null}
          onSent={keep}
        />
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({ row: { flexDirection: 'row' } });
