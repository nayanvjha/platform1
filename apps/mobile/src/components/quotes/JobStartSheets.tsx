import { JOB_START_WORDS as J, type Milestone, type StartChecklist } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { requestComposerText } from '@/components/messaging/Composer';
import { ApiError } from '@/lib/api';
import { formatDay } from '@/lib/dates';
import { useLoad } from '@/lib/design';
import { inr, projectRecordApi } from '@/lib/project-record';
import { SPINE_COPY, spineApi } from '@/lib/project-spine';
import { quoteApi } from '@/lib/quotes';
import { color, size, space } from '@/theme';
import { Button } from '../Button';
import { ListRow } from '../Display';
import { BottomSheet } from '../Overlays';
import { dateInWords } from '../project-record/milestone-copy';
import { Text } from '../Text';
import { TextField } from '../TextField';

/** `HomeProjectName`: the longest name a project takes. */
const NAME_MAX = 80;

function Said({ error }: { error: string | null }) {
  return error ? (
    <Text variant="small" tone="danger" accessibilityLiveRegion="polite">
      {error}
    </Text>
  ) : null;
}

/**
 * INT-06 (fault 28): a job on no project goes on one the homeowner picks, or on a new one. Nothing is
 * picked for them, and what the professional will see is said before the choice.
 */
export function LinkProjectSheet({
  jobId,
  offline,
  onClose,
  onLinked,
}: {
  jobId: string;
  offline: boolean;
  onClose: () => void;
  onLinked: (next: StartChecklist) => void;
}) {
  const mine = useLoad(() => quoteApi.projects(), `js-homes:${jobId}`);
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const put = async (homeId: string) => {
    try {
      onLinked(await quoteApi.linkProject(jobId, homeId));
    } catch {
      setBusy(false);
      setError(J.linkFailed);
    }
  };
  const save = async () => {
    if (busy || !chosen) return;
    setBusy(true);
    setError(null);
    await put(chosen);
  };
  const create = async () => {
    if (busy || !name?.trim()) return;
    setBusy(true);
    setError(null);
    let home: { id: string };
    try {
      home = await spineApi.create(name.trim());
    } catch (e) {
      setBusy(false);
      setError(
        e instanceof ApiError && e.code === 'DESIGN_LIMIT_REACHED'
          ? SPINE_COPY.createLimitReached(Number(e.details.limit ?? 20))
          : J.linkCreateFailed,
      );
      return;
    }
    // If only the link fails, the new project is in the list, chosen, so it is never made twice.
    setName(null);
    setChosen(home.id);
    mine.reload();
    await put(home.id);
  };
  const items = mine.data?.items;
  return (
    <BottomSheet visible onClose={onClose} title={J.linkTitle} dismissible={!busy}>
      <View style={styles.sheet} testID="link-project">
        <Text variant="body">{J.linkBody}</Text>
        <Text variant="small" tone="secondary">
          {J.linkShows}
        </Text>
        <Text variant="small" tone="secondary">
          {J.linkPeople}
        </Text>
        <Said error={error} />
        {items ? (
          items.length > 0 ? (
            <View>
              {items.map((p) => (
                <ListRow
                  key={p.id}
                  icon="project"
                  title={p.name}
                  supporting={J.linkOption(p.plan_count, formatDay(p.updated_at))}
                  trailing={
                    p.id === chosen ? (
                      <Icon name="check" size={size.iconMd} color={color.textPrimary} />
                    ) : undefined
                  }
                  accessibilityLabel={`${p.name}, ${J.linkOption(p.plan_count, formatDay(p.updated_at))}${p.id === chosen ? ', chosen' : ''}`}
                  onPress={
                    busy
                      ? undefined
                      : () => {
                          setName(null);
                          setChosen(p.id);
                        }
                  }
                  testID={`link-${p.id}`}
                />
              ))}
            </View>
          ) : (
            <Text variant="body">{J.linkNone}</Text>
          )
        ) : mine.error ? (
          <Button label="Try again" variant="secondary" onPress={mine.reload} />
        ) : (
          <Text variant="small" tone="secondary">
            {J.linkLoading}
          </Text>
        )}
        {chosen && name === null ? (
          <>
            <Text variant="small">{J.linkOnce}</Text>
            <Button
              label={J.linkSave}
              loading={busy}
              loadingLabel={J.linkSaving}
              disabled={offline}
              reason={offline ? J.offline : undefined}
              onPress={() => void save()}
              testID="link-save"
            />
          </>
        ) : null}
        {name === null ? (
          <Button
            label={J.linkNew}
            variant="secondary"
            disabled={busy || offline}
            onPress={() => {
              setChosen(null);
              setName('');
            }}
            testID="link-new"
          />
        ) : (
          <>
            <TextField
              label={J.linkNewName}
              value={name}
              onChangeText={setName}
              maxLength={NAME_MAX}
              testID="link-name"
            />
            <Button
              label={J.linkCreate}
              loading={busy}
              loadingLabel={J.linkSaving}
              disabled={offline || !name.trim()}
              reason={offline ? J.offline : undefined}
              onPress={() => void create()}
              testID="link-create"
            />
          </>
        )}
      </View>
    </BottomSheet>
  );
}

/**
 * INT-06 (fault 31): the homeowner's own word on the agreed milestone dates. It changes no date; a
 * date that does not suit them is asked about in the chat, where the professional moves it.
 */
export function DatesSheet({
  jobId,
  stages,
  offline,
  onClose,
  onConfirmed,
  onStale,
}: {
  jobId: string;
  stages: readonly Milestone[];
  offline: boolean;
  onClose: () => void;
  onConfirmed: (next: StartChecklist) => void;
  /** A date moved while this was open: read them again. */
  onStale: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setBusy(false);
      const moved = e instanceof ApiError && e.details.reason === 'dates_changed';
      setError(moved ? J.datesChanged : J.datesFailed);
      if (moved) onStale();
    }
  };
  const ask = () =>
    run(async () => {
      const chat = (await projectRecordApi.get(jobId)).conversation_id;
      requestComposerText(chat, J.datesPrefill);
      onClose();
      router.push(`/messages/${chat}` as Href);
    });
  const some = stages.length > 0;
  const seen = stages.map((m) => ({ id: m.id, due_date: m.due_date }));
  return (
    <BottomSheet visible onClose={onClose} title={J.dates} dismissible={!busy}>
      <View style={styles.sheet} testID="job-dates">
        <Text variant="body">{some ? J.datesBody : J.datesNone}</Text>
        {stages.map((m) => (
          <View key={m.id} accessible style={styles.stage}>
            <Text variant="label">{m.title}</Text>
            <Text variant="small" tone="secondary">
              {[
                dateInWords(m.due_date),
                m.agreed_amount_paise === null ? null : inr(m.agreed_amount_paise),
              ]
                .filter(Boolean)
                .join(', ')}
            </Text>
          </View>
        ))}
        <Said error={error} />
        {some ? (
          <Button
            label={J.datesConfirm}
            loading={busy}
            loadingLabel={J.datesSaving}
            disabled={offline}
            reason={offline ? J.offline : undefined}
            onPress={() =>
              void run(async () => onConfirmed(await quoteApi.confirmDates(jobId, seen)))
            }
            testID="dates-confirm"
          />
        ) : null}
        <Button
          label={some ? J.datesAsk : J.datesAskNone}
          variant={some ? 'secondary' : 'primary'}
          disabled={busy || offline}
          onPress={() => void ask()}
          testID="dates-ask"
        />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  sheet: { gap: space[16] },
  stage: { gap: space[4] },
});
