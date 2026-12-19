import {
  PIPELINE_STAGES,
  type Pipeline,
  type PipelineLead,
  type PipelineStage,
  type ProMetrics,
} from '@tatva/contracts';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { ListRow } from '@/components/Display';
import { BottomSheet, useToast } from '@/components/Overlays';
import { PushedScreen } from '@/components/PushedScreen';
import { Radio } from '@/components/Choice';
import { Banner, ErrorState, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { ApiError } from '@/lib/api';
import { useFeatures } from '@/lib/features';
import {
  fetchMetrics,
  fetchPipeline,
  moveLead,
  pipelineOn,
  replyWords,
  requestLine,
  saveNote,
  stageLabel,
} from '@/lib/pro-pipeline';
import { color, space } from '@/theme';

/**
 * HZ-10 SCR-66: the professional's leads in seven stages (New, Contacted, Site visit, Quote sent,
 * Negotiating, Won, Lost), "Reply due" on a lead waiting over 24 hours, a private note per lead and
 * the professional's own response numbers. A stage follows what happened unless moved by hand
 * ("Marked by you"); an accepted job is always Won. Notes are never shown to clients. Behind
 * `mvx_pro_pipeline`.
 */
// TODO(UX-03): replace the local states with the shared states kit once it lands.
export function PipelineScreen() {
  const on = pipelineOn(useFeatures());
  const offline = useOffline();
  const toast = useToast();
  const [data, setData] = useState<Pipeline | null>(null);
  const [metrics, setMetrics] = useState<ProMetrics | null>(null);
  const [failed, setFailed] = useState(false);
  const [gone, setGone] = useState(false);
  const [filter, setFilter] = useState<PipelineStage | null>(null);
  const [open, setOpen] = useState<PipelineLead | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const reading = useRef(false);

  const load = useCallback(() => {
    if (!on || reading.current) return;
    reading.current = true;
    Promise.all([fetchPipeline(), fetchMetrics()])
      .then(([p, m]) => {
        setData(p);
        setMetrics(m);
        setFailed(false);
      })
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 404) setGone(true);
        else setFailed(true);
      })
      .finally(() => {
        reading.current = false;
      });
  }, [on]);
  useFocusEffect(load);

  const replace = (l: PipelineLead) => {
    setOpen(l);
    load();
  };

  async function move(stage: PipelineStage) {
    if (!open || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      replace(await moveLead(open.conversation_id, stage));
      toast(`Moved to ${stageLabel(stage)}`);
    } catch (e) {
      setProblem(
        e instanceof ApiError && e.code === 'INVALID_STATE'
          ? 'This job is accepted, so it stays Won.'
          : "Couldn't move it. Try again in a moment.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function keepNote() {
    if (!open || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      replace(await saveNote(open.conversation_id, note.trim() === '' ? null : note.trim()));
      toast('Note saved. Only you can see it.');
    } catch {
      setProblem("Couldn't save the note. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  const shown = (data?.leads ?? []).filter((l) => (filter ? l.stage === filter : true));

  return (
    <PushedScreen title="Leads" backLabel="Back" onBack={() => router.back()}>
      {!on || gone ? (
        <ErrorState title="Not available yet" message="Your leads will appear here soon." />
      ) : failed && !data ? (
        <ErrorState
          title="We couldn't load your leads"
          message="Check your connection and try again."
          onRetry={load}
        />
      ) : !data || !metrics ? (
        <Text variant="body" tone="secondary" accessibilityLiveRegion="polite">
          Loading your leads...
        </Text>
      ) : (
        <View style={styles.column}>
          {offline ? (
            <Banner tone="info" title="You are offline. This list may be out of date." />
          ) : null}
          <View style={styles.group} accessible accessibilityLabel="Your response numbers">
            <Text variant="label">Your response numbers</Text>
            <Text variant="small">
              {`Typical first reply: ${replyWords(metrics.median_first_reply_s)}`}
            </Text>
            <Text variant="small">
              {metrics.reply_rate_percent === null
                ? `Replied within 48 hours: not enough requests yet (needs ${metrics.min_sample})`
                : `Replied within 48 hours: ${metrics.reply_rate_percent}% of requests in the last 30 days`}
            </Text>
            <Text variant="small">{`Requests in 30 days: ${metrics.requests_received_30d}. Jobs won in 90 days: ${metrics.jobs_won_90d}.`}</Text>
            <Text variant="caption" tone="secondary">
              {metrics.note}
            </Text>
          </View>
          {data.reply_due > 0 ? (
            <Banner
              tone="warning"
              title={`${data.reply_due} ${data.reply_due === 1 ? 'lead is' : 'leads are'} waiting for a reply`}
            />
          ) : null}
          <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Stage">
            <Button
              label={`All ${data.leads.length}`}
              variant={filter === null ? 'primary' : 'secondary'}
              size="sm"
              fullWidth={false}
              onPress={() => setFilter(null)}
            />
            {PIPELINE_STAGES.map((s) => (
              <Button
                key={s}
                label={`${stageLabel(s)} ${data.counts[s]}`}
                variant={filter === s ? 'primary' : 'secondary'}
                size="sm"
                fullWidth={false}
                onPress={() => setFilter(filter === s ? null : s)}
              />
            ))}
          </View>
          {shown.length === 0 ? (
            <Text variant="body" tone="secondary">
              {data.leads.length === 0
                ? 'No requests yet. When a client writes to you, it appears here.'
                : 'Nothing in this stage.'}
            </Text>
          ) : (
            shown.map((l) => (
              <ListRow
                key={l.conversation_id}
                title={l.homeowner_first_name ?? 'A client'}
                supporting={[
                  stageLabel(l.stage) + (l.manual ? ' (marked by you)' : ''),
                  requestLine(l),
                  l.reply_due ? 'Reply due' : null,
                ]
                  .filter(Boolean)
                  .join('. ')}
                onPress={() => {
                  setOpen(l);
                  setNote(l.note ?? '');
                  setProblem(null);
                }}
              />
            ))
          )}
        </View>
      )}
      <BottomSheet
        visible={open !== null}
        onClose={() => setOpen(null)}
        title={open?.homeowner_first_name ?? 'Lead'}
        footer={
          <Button
            label="Open conversation"
            variant="secondary"
            onPress={() => {
              const id = open?.conversation_id;
              setOpen(null);
              if (id) router.push(`/messages/${id}`);
            }}
          />
        }
      >
        {open ? (
          <View style={styles.column}>
            <View accessibilityRole="radiogroup" accessibilityLabel="Stage">
              {PIPELINE_STAGES.map((s) => (
                <Radio
                  key={s}
                  label={stageLabel(s)}
                  selected={open.stage === s}
                  disabled={busy || offline}
                  onSelect={() => void move(s)}
                />
              ))}
            </View>
            <TextField
              label="Your private note"
              value={note}
              onChangeText={setNote}
              maxLength={500}
              multiline
              helper="Only you can see this. Clients never do."
            />
            <Button
              label="Save note"
              variant="secondary"
              loading={busy}
              disabled={offline}
              onPress={() => void keepNote()}
            />
            {problem ? (
              <Text
                variant="small"
                accessibilityLiveRegion="polite"
                style={{ color: color.dangerText }}
              >
                {problem}
              </Text>
            ) : null}
          </View>
        ) : null}
      </BottomSheet>
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  column: { gap: space[12] },
  group: { gap: space[4] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});
