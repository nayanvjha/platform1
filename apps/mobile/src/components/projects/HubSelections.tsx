import {
  AI_CONCEPT_LABEL,
  AI_SELECTION_COPY as C,
  AI_SELECTION_NOTE_MAX,
  AiSelectionList,
  aiSelectionName,
  type AiSelection,
  type AiSelectionSource,
  type AiSelectionWrite,
} from '@tatva/contracts';
import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ApiError, NetworkError } from '@/lib/api';
import { aiRecordsOn, aiSelectionsApi } from '@/lib/ai-selections';
import { useFeatures } from '@/lib/features';
import { dropCache, readCache, writeCache } from '@/lib/offline-cache';
import { color, radius, space } from '@/theme';
import { PrivateImage } from '../ai/PrivateImage';
import { Button } from '../Button';
import { BottomSheet, Dialog, useToast } from '../Overlays';
import { HonestyLabel } from '../states/StateKit';
import { Skeleton, useOffline } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { SelectionFacts } from './SelectionFacts';
import { RoomSheet } from './UseInProject';
import { t } from '@/lib/t';
import { useLocale } from '@/lib/i18n';

const fileKey = (id: string) => `ai-selections-${id}`;
/** FR-4: Undo stays this long. The server keeps it for 30 days. */
export const UNDO_MS = 8_000;

const roleWord = (s: AiSelection, canEdit: boolean) =>
  s.role === 'selected'
    ? canEdit
      ? t('journey.chosen.mine')
      : t('journey.chosen.other')
    : s.role === 'product'
      ? C.product
      : C.concept;

/** FR-4: where the picture was made. Only its maker is given this, so the page always opens. */
export const sourceHref = (s: AiSelectionSource): Href =>
  s.kind === 'design'
    ? { pathname: '/ai/workspace/[projectId]', params: { projectId: s.id } }
    : s.kind === 'idea'
      ? { pathname: '/ai/workspace/idea/[runId]', params: { runId: s.id } }
      : { pathname: '/ai/redesign/[id]', params: { id: s.id } };

/**
 * INT-02 FR-5: "From Tatva AI" on the project page: what the household chose, by room, with the
 * label every Tatva AI concept carries. Self-contained: it reads its own list, keeps a copy for
 * offline, and draws nothing while `mvx_ai_project_records` is off or for someone who may not see it
 * (a professional on the project).
 */
export function HubSelections({
  projectId,
  pulls = 0,
  onSettled,
}: {
  projectId: string;
  /** Goes up each time the page is pulled down, so the list is read again. */
  pulls?: number;
  /** Called once it is known whether there is something to show. */
  onSettled?: (shows: boolean) => void;
}) {
  useLocale();
  const on = aiRecordsOn(useFeatures());
  const offline = useOffline();
  const toast = useToast();
  const [list, setList] = useState<AiSelectionList | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed' | 'hidden'>('loading');
  const [open, setOpen] = useState<string | null>(null);
  const [rooming, setRooming] = useState(false);
  const [factsOf, setFactsOf] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<{ room: string; yes: () => void } | null>(null);

  const keep = useCallback(
    (l: AiSelectionList) => {
      setList(l);
      setState('ready');
      writeCache(fileKey(projectId), l);
    },
    [projectId],
  );
  const load = useCallback(() => {
    if (!on) return;
    aiSelectionsApi.list(projectId).then(keep, async (e: unknown) => {
      if (e instanceof ApiError && (e.status === 404 || e.status === 403)) {
        dropCache(fileKey(projectId));
        return setState('hidden');
      }
      const saved =
        e instanceof NetworkError ? await readCache(fileKey(projectId), AiSelectionList) : null;
      if (saved) setList(saved.value);
      setState((s) => (saved || s === 'ready' ? 'ready' : 'failed'));
    });
  }, [on, projectId, keep]);
  useFocusEffect(load);
  useEffect(() => {
    if (pulls > 0) load();
  }, [pulls, load]);

  const settled = !on || state === 'hidden' ? 'none' : state === 'loading' ? null : 'some';
  useEffect(() => {
    if (settled) onSettled?.(settled === 'some');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when what is known changes
  }, [settled]);

  if (!on || state === 'hidden') return null;
  const canEdit = !!list?.can_edit;
  const current = list?.selections.find((s) => s.id === open) ?? null;

  const write = async (send: (replace: boolean) => Promise<AiSelectionWrite>, replace = false) => {
    if (busy) return;
    setBusy(true);
    try {
      const w = await send(replace);
      keep(w.list);
      setOpen((o) => (o === null ? null : w.selection_id));
      setAsk(null);
    } catch (e) {
      const taken = e instanceof ApiError && e.code === 'AI_SELECTION_ROOM_TAKEN' && !replace;
      if (taken) {
        const room = e.details.room_name;
        setAsk({
          room: typeof room === 'string' ? room : '',
          yes: () => void write(send, true),
        });
      } else {
        setAsk(null);
        toast(C.failed);
      }
    } finally {
      setBusy(false);
    }
  };
  const remove = async (s: AiSelection) => {
    if (busy) return;
    setBusy(true);
    try {
      await aiSelectionsApi.remove(projectId, s.id);
      setOpen(null);
      if (list) keep({ ...list, selections: list.selections.filter((x) => x.id !== s.id) });
      toast(
        C.removed,
        {
          label: C.undo,
          onPress: () =>
            void aiSelectionsApi.undo(projectId, s.id).then(
              (w) => keep(w.list),
              () => toast(C.failed),
            ),
        },
        UNDO_MS,
      );
    } catch {
      toast(C.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.section} testID="project-ai-selections">
      <Text variant="title2" accessibilityRole="header">
        {t('journey.chosen.title')}
      </Text>
      {state === 'loading' ? <Skeleton preset="row" /> : null}
      {state === 'failed' ? (
        <>
          <Text tone="secondary">{t('journey.chosen.failed')}</Text>
          <Button
            label={t('journey.chosen.retry')}
            variant="secondary"
            onPress={load}
            testID="selections-retry"
          />
        </>
      ) : null}
      {list && list.selections.length === 0 ? (
        <>
          <Text tone="secondary">{t('journey.chosen.empty')}</Text>
          {canEdit ? (
            <Button
              label={t('journey.chosen.create')}
              variant="secondary"
              onPress={() => router.push('/ai/workspace')}
              testID="selections-create"
            />
          ) : null}
        </>
      ) : null}
      {list && list.selections.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.cards}
        >
          {list.selections.map((s) => (
            <View key={s.id} style={styles.card} testID={`selection-${s.id}`}>
              <View
                accessible
                accessibilityLabel={[
                  aiSelectionName(s, AI_CONCEPT_LABEL),
                  roleWord(s, canEdit),
                  s.note,
                ]
                  .filter(Boolean)
                  .join('. ')}
                style={styles.words}
              >
                <View style={styles.photo}>
                  {s.file_id ? (
                    <PrivateImage
                      fileId={s.file_id}
                      variant="thumb"
                      via={`/home-projects/${projectId}/assets/${s.asset_id}/link`}
                      style={StyleSheet.absoluteFill}
                      resizeMode="cover"
                      label={s.title}
                      spokenByParent
                    />
                  ) : null}
                  {s.role === 'product' ? (
                    <Text variant="small" style={styles.product}>
                      {s.title}
                    </Text>
                  ) : null}
                </View>
                {s.available ? null : (
                  <Text variant="caption" tone="secondary">
                    {C.gone}
                  </Text>
                )}
                <Text variant="label">{s.room_name}</Text>
                <Text variant="caption" tone="secondary">
                  {[roleWord(s, canEdit), s.version_number ? `v${s.version_number}` : null]
                    .filter(Boolean)
                    .join(', ')}
                </Text>
                {s.label_key ? <HonestyLabel kind="ai_concept" /> : null}
                {s.note ? <Text variant="small">{s.note}</Text> : null}
              </View>
              {s.facts ? (
                <Button
                  label={C.details}
                  accessibilityLabel={`${C.details}, ${aiSelectionName(s, AI_CONCEPT_LABEL)}`}
                  variant="tertiary"
                  fullWidth={false}
                  onPress={() => setFactsOf(s.id)}
                  testID={`selection-facts-${s.id}`}
                />
              ) : null}
              {s.source ? (
                <Button
                  label={C.openSource}
                  accessibilityLabel={`${C.openSource}, ${aiSelectionName(s, AI_CONCEPT_LABEL)}`}
                  variant="tertiary"
                  fullWidth={false}
                  onPress={() => router.push(sourceHref(s.source!))}
                  testID={`selection-source-${s.id}`}
                />
              ) : null}
              {canEdit ? (
                <Button
                  label="Change"
                  accessibilityLabel={`Change ${aiSelectionName(s, AI_CONCEPT_LABEL)}`}
                  variant="tertiary"
                  fullWidth={false}
                  disabled={offline}
                  onPress={() => {
                    setNote(s.note ?? '');
                    setOpen(s.id);
                  }}
                  testID={`selection-change-${s.id}`}
                />
              ) : null}
            </View>
          ))}
        </ScrollView>
      ) : null}
      {offline && canEdit && list && list.selections.length > 0 ? (
        <Text variant="caption" tone="secondary">
          {C.offline}
        </Text>
      ) : null}
      <BottomSheet
        visible={current !== null && !rooming && ask === null}
        onClose={() => setOpen(null)}
        title={current ? current.room_name : t('journey.chosen.title')}
      >
        {current ? (
          <View style={styles.sheet}>
            {current.role === 'concept' ? (
              <Button
                label={C.choose}
                disabled={busy || !current.available}
                onPress={() =>
                  void write((replace) =>
                    aiSelectionsApi.change(projectId, current.id, { role: 'selected', replace }),
                  )
                }
                testID="selection-choose"
              />
            ) : null}
            <TextField
              label={C.note}
              placeholder={C.notePlaceholder}
              value={note}
              onChangeText={setNote}
              maxLength={AI_SELECTION_NOTE_MAX}
              multiline
              testID="selection-note"
            />
            <Button
              label={C.noteSave}
              variant="secondary"
              disabled={busy || note.trim() === (current.note ?? '')}
              onPress={() =>
                void write(() =>
                  aiSelectionsApi.change(projectId, current.id, { note: note.trim() || null }),
                )
              }
              testID="selection-note-save"
            />
            <Button
              label={C.changeRoom}
              variant="secondary"
              disabled={busy}
              onPress={() => setRooming(true)}
              testID="selection-change-room"
            />
            <Button
              label={C.remove}
              variant="tertiary"
              disabled={busy}
              onPress={() => void remove(current)}
              testID="selection-remove"
            />
          </View>
        ) : null}
      </BottomSheet>
      <SelectionFacts
        projectId={projectId}
        selection={list?.selections.find((s) => s.id === factsOf) ?? null}
        onClose={() => setFactsOf(null)}
      />
      {current ? (
        <RoomSheet
          visible={rooming}
          rooms={list?.rooms ?? []}
          chosen={current.room_key}
          onClose={() => setRooming(false)}
          onPick={(key) => {
            setRooming(false);
            if (key !== current.room_key)
              void write((replace) =>
                aiSelectionsApi.change(projectId, current.id, { room_key: key, replace }),
              );
          }}
        />
      ) : null}
      <Dialog
        visible={ask !== null}
        title={C.replaceTitle(ask?.room ?? '')}
        body={C.replaceBody}
        confirmLabel={C.replaceConfirm}
        cancelLabel={C.cancel}
        submitting={busy}
        onConfirm={() => ask?.yes()}
        onCancel={() => setAsk(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: space[12] },
  cards: { gap: space[12], paddingRight: space[16] },
  card: { width: 160, gap: space[4] },
  words: { gap: space[4] },
  photo: {
    width: 160,
    aspectRatio: 1,
    borderRadius: radius.img,
    backgroundColor: color.bgSunken,
    overflow: 'hidden',
  },
  product: { padding: space[12] },
  sheet: { gap: space[12] },
});
