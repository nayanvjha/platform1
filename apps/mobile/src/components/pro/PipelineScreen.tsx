import {
  PIPELINE_STAGES,
  type Pipeline,
  type PipelineLead,
  type PipelineStage,
  proNextStep,
  type ProMetrics,
} from '@tatva/contracts';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { ListRow } from '@/components/Display';
import { BottomSheet, useToast } from '@/components/Overlays';
import { ProQuestionsEntry } from '@/components/community/ProQuestionsEntry';
import { LeadRequest } from '@/components/pro/LeadRequest';
import { PushedScreen } from '@/components/PushedScreen';
import { Radio } from '@/components/Choice';
import { Banner, ErrorState, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFeatures } from '@/lib/features';
import { completenessOn } from '@/lib/pro-completeness';
import { jobHref } from '@/lib/project-routes';
import {
  consultationWords,
  fetchMetrics,
  fetchPipeline,
  metricLines,
  moveLead,
  pipelineOn,
  requestLine,
  saveNote,
  stageLabel,
} from '@/lib/pro-pipeline';
import { OwnsOfflineNotice } from '@/lib/screen-offline';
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
  const features = useFeatures();
  const on = pipelineOn(features);
  const { state: auth } = useAuth();
  const me = auth.kind === 'signed_in' ? auth.me : null;
  // A suspended professional reads their leads; the server refuses changes.
  const suspended = me !== null && (me.status === 'suspended' || me.suspension !== null);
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
          {suspended ? (
            <Banner tone="warning" title="Your account is suspended. Leads are read only." />
          ) : null}
          {offline ? (
            <>
              <OwnsOfflineNotice />
              <Banner tone="info" title="You are offline. This list may be out of date." />
            </>
          ) : null}
          <ProQuestionsEntry />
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
          {data.leads.length === 0 ? (
            <View style={styles.group}>
              <Text variant="body" tone="secondary">
                No requests yet. Complete your profile to be found.
              </Text>
              <Button
                label="Complete your profile"
                variant="secondary"
                onPress={() =>
                  router.push(completenessOn(features) ? '/pro/completeness' : '/pro/profile')
                }
              />
            </View>
          ) : shown.length === 0 ? (
            <Text variant="body" tone="secondary">
              Nothing in this stage.
            </Text>
          ) : (
            shown.map((l) => (
              <ListRow
                key={l.conversation_id}
                title={l.homeowner_first_name ?? 'A client'}
                supporting={[
                  stageLabel(l.stage) + (l.manual ? ' (marked by you)' : ''),
                  requestLine(l),
                  l.consultation ? `Consultation ${consultationWords(l.consultation)}` : null,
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
          <View style={styles.group} accessible accessibilityLabel="Your response numbers">
            <Text variant="label">How you are doing</Text>
            {metricLines(metrics).map((line) => (
              <Text key={line} variant="small">
                {line}
              </Text>
            ))}
            <Text variant="caption" tone="secondary">
              {metrics.note}
            </Text>
          </View>
        </View>
      )}
      <BottomSheet
        visible={open !== null}
        onClose={() => setOpen(null)}
        title={open?.homeowner_first_name ?? 'Lead'}
        footer={
          <View style={styles.group}>
            {offline || suspended ? (
              <Text variant="small" tone="secondary" accessibilityLiveRegion="polite">
                {offline
                  ? 'Connect to change the stage or save your note.'
                  : 'Your account is suspended. Leads are read only.'}
              </Text>
            ) : null}
            {problem ? (
              <Text
                variant="small"
                accessibilityLiveRegion="polite"
                style={{ color: color.dangerText }}
              >
                {problem}
              </Text>
            ) : null}
            <Button
              label="Save note"
              variant="secondary"
              loading={busy}
              disabled={offline || suspended}
              onPress={() => void keepNote()}
            />
            <Button
              label="Open conversation"
              variant="secondary"
              onPress={() => {
                const id = open?.conversation_id;
                setOpen(null);
                if (id) router.push(`/messages/${id}`);
              }}
            />
          </View>
        }
      >
        {open ? (
          <View style={styles.column}>
            {open.request ? (
              <LeadRequest
                key={open.conversation_id}
                conversationId={open.conversation_id}
                fallback={requestLine(open)}
              />
            ) : null}
            <View style={styles.group}>
              {[
                open.consultation ? `Consultation: ${consultationWords(open.consultation)}` : null,
                open.lost_reason,
                open.reply_due ? 'Reply due' : null,
                proNextStep(open),
              ]
                .filter((line): line is string => line !== null)
                .map((line) => (
                  <Text key={line} variant="small">
                    {line}
                  </Text>
                ))}
            </View>
            {open.project_id ? (
              <Button
                label="Open the job"
                variant="secondary"
                onPress={() => {
                  const job = open.project_id!;
                  setOpen(null);
                  router.push(jobHref(job));
                }}
              />
            ) : null}
            <View accessibilityRole="radiogroup" accessibilityLabel="Stage">
              {PIPELINE_STAGES.map((s) => (
                <Radio
                  key={s}
                  label={stageLabel(s)}
                  selected={open.stage === s}
                  disabled={busy || offline || suspended}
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
