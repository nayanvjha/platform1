import type { ShortlistCompareColumn, ShortlistEntry, ShortlistList } from '@tatva/contracts';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { BottomSheet, useToast } from '@/components/Overlays';
import { Button } from '@/components/Button';
import { Checkbox } from '@/components/Choice';
import { Disclosure, ListRow } from '@/components/Display';
import { EmptyState } from '@/components/EmptyState';
import { PushedScreen } from '@/components/PushedScreen';
import { Banner, ErrorState, Skeleton, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { ApiError } from '@/lib/api';
import { consultationOn } from '@/lib/consultation';
import { useFeatures } from '@/lib/features';
import { useLocale } from '@/lib/i18n';
import { OwnsOfflineNotice } from '@/lib/screen-offline';
import {
  canCompare,
  compareRows,
  MAX_TICKED,
  SHORTLIST_COPY as C,
  shortlistApi,
  shortlistOn,
} from '@/lib/shortlist';
import { t } from '@/lib/t';
import { color, radius, space } from '@/theme';
import { ProjectShortlists } from './ProjectShortlists';
import { SavedProfessionals } from './SavedProfessionals';
import { ratingWords, sampleWord, ShortlistPhoto, useShortlistFaces } from './ShortlistFace';

/**
 * HZ-08 SCR-54: a project's shortlist. Cards with the name, trade and the member's note, a
 * "Compare" tick on each, and a bottom bar with "Compare N" once two or three are ticked. A
 * professional who is no longer available shows "No longer available" and keeps the note. A viewer
 * reads but does not edit. Behind `mvx_shortlist`; the server answers 404 while it is off.
 */
/** HZ-09: the request to one professional on the list, with the list's project behind it. */
const requestConsultation = (slug: string, project: string) =>
  router.push({ pathname: '/messages/consultation/[slug]', params: { slug, project } });

// TODO(UX-03): replace the local loading, empty and error states with the shared states kit.
export function ShortlistScreen({ projectId }: { projectId: string }) {
  const features = useFeatures();
  const on = shortlistOn(features);
  const consult = consultationOn(features);
  const offline = useOffline();
  const toast = useToast();
  const [data, setData] = useState<ShortlistList | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [gone, setGone] = useState(false);
  const [ticked, setTicked] = useState<string[]>([]);
  const [editing, setEditing] = useState<ShortlistEntry | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const reading = useRef(false);

  const load = useCallback(() => {
    if (!on || !projectId || reading.current) return;
    reading.current = true;
    shortlistApi
      .list(projectId)
      .then((l) => {
        setData(l);
        setFailed(null);
        setGone(false);
        // A professional who left the list since the last read can no longer be ticked.
        setTicked((t) =>
          t.filter((id) => l.entries.some((e) => e.professional_id === id && e.available)),
        );
      })
      .catch((e: unknown) => {
        if (e instanceof ApiError && (e.status === 404 || e.status === 403)) setGone(true);
        else setFailed(e);
      })
      .finally(() => {
        reading.current = false;
      });
  }, [on, projectId]);
  useFocusEffect(load);

  const faces = useShortlistFaces(projectId, data?.entries ?? null);

  const canEdit = !!data?.can_edit && !offline;
  const toggle = (id: string, next: boolean) =>
    setTicked((t) => (next ? (t.length < MAX_TICKED ? [...t, id] : t) : t.filter((x) => x !== id)));

  const saveNote = async () => {
    if (!editing || busy) return;
    setBusy(true);
    try {
      const text = draft.trim();
      setData(
        await shortlistApi.put(projectId, editing.professional_id, text.length > 0 ? text : null),
      );
      setEditing(null);
    } catch (e) {
      toast(
        e instanceof ApiError && e.status === 404
          ? C.unavailable
          : 'Could not save the note. Try again.',
      );
    } finally {
      setBusy(false);
    }
  };
  const remove = async (e: ShortlistEntry) => {
    try {
      await shortlistApi.remove(projectId, e.professional_id);
      toast(C.removed, {
        label: C.undo,
        onPress: () =>
          void shortlistApi
            .put(projectId, e.professional_id, e.note)
            .then(setData)
            .catch(() => toast('Could not put it back. Try again.')),
      });
      setTicked((t) => t.filter((x) => x !== e.professional_id));
      load();
    } catch {
      toast('Could not remove. Try again.');
    }
  };

  return (
    <PushedScreen
      title={C.title}
      banner={
        offline ? (
          <>
            <OwnsOfflineNotice />
            {data ? <Banner tone="info" title={C.offline} /> : null}
          </>
        ) : undefined
      }
      footer={
        data && canCompare(ticked.length) ? (
          <Button
            label={C.compare(ticked.length)}
            testID="shortlist-compare"
            onPress={() =>
              router.push({
                pathname: '/home-projects/compare',
                params: { project: projectId, ids: ticked.join(',') },
              })
            }
          />
        ) : undefined
      }
    >
      {on && !projectId ? (
        <>
          <ProjectShortlists />
          <SavedProfessionals showEmpty />
        </>
      ) : !on || gone ? (
        <ErrorState
          variant="not-available"
          title="Not available yet"
          message="The shortlist is not switched on for your account."
        />
      ) : failed && !data ? (
        <ErrorState
          variant="page"
          title="Couldn't load your shortlist"
          message={offline ? 'You are offline. Connect and try again.' : 'Try again in a moment.'}
          error={failed}
          onRetry={load}
        />
      ) : !data ? (
        <Skeleton preset="row" />
      ) : data.entries.length === 0 ? (
        <EmptyState icon="people" title={C.title} body={C.empty} />
      ) : (
        <View style={styles.column}>
          {!data.can_edit ? <Banner tone="info" title={C.viewOnly} /> : null}
          <Text variant="small" tone="secondary">
            {data.entries.length} of {data.limit}. {C.pickToCompare}.
          </Text>
          {data.entries.map((e) => (
            <View
              key={e.professional_id}
              style={styles.card}
              testID={`shortlist-${e.professional_id}`}
            >
              <ListRow
                title={e.available ? (e.business_name ?? e.display_name ?? '') : C.unavailable}
                leading={
                  <ShortlistPhoto
                    name={e.business_name ?? e.display_name ?? ''}
                    face={faces.get(e.professional_id)}
                  />
                }
                supporting={
                  e.available
                    ? [
                        sampleWord(faces.get(e.professional_id)),
                        [e.trade, e.display_name].filter(Boolean).join(', '),
                        ratingWords(faces.get(e.professional_id)),
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : undefined
                }
                onPress={
                  e.available && e.slug
                    ? () =>
                        router.push({
                          pathname: '/professionals/[slug]',
                          params: { slug: e.slug! },
                        })
                    : undefined
                }
              />
              {e.note ? (
                <Text variant="body" style={styles.note}>
                  {e.note}
                </Text>
              ) : null}
              {/* A sample answers nobody, so nothing is asked of one here. */}
              {consult && e.available && e.slug && !faces.get(e.professional_id)?.is_sample ? (
                <View style={styles.row}>
                  <Button
                    label={C.consult}
                    variant="secondary"
                    size="sm"
                    fullWidth={false}
                    accessibilityLabel={`${C.consult} with ${e.business_name ?? e.display_name ?? 'this professional'}`}
                    onPress={() => requestConsultation(e.slug!, projectId)}
                  />
                </View>
              ) : null}
              <View style={styles.actions}>
                {e.available ? (
                  <Checkbox
                    label="Compare"
                    checked={ticked.includes(e.professional_id)}
                    disabled={!ticked.includes(e.professional_id) && ticked.length >= MAX_TICKED}
                    reason={`You can compare up to ${MAX_TICKED}`}
                    onChange={(next) => toggle(e.professional_id, next)}
                  />
                ) : null}
                {canEdit ? (
                  <View style={styles.row}>
                    <Button
                      label={e.note ? 'Edit note' : C.addNote}
                      variant="tertiary"
                      size="sm"
                      fullWidth={false}
                      onPress={() => {
                        setDraft(e.note ?? '');
                        setEditing(e);
                      }}
                    />
                    <Button
                      label={C.remove}
                      variant="tertiary"
                      size="sm"
                      fullWidth={false}
                      accessibilityLabel={`${C.remove} ${e.display_name ?? 'this professional'} from the shortlist`}
                      onPress={() => void remove(e)}
                    />
                  </View>
                ) : null}
              </View>
            </View>
          ))}
        </View>
      )}
      {on && projectId && data?.can_edit ? (
        <SavedProfessionals projectId={projectId} onAdded={load} />
      ) : null}
      <BottomSheet
        visible={!!editing}
        onClose={() => setEditing(null)}
        title={C.note}
        footer={<Button label={C.saveNote} loading={busy} onPress={() => void saveNote()} />}
      >
        <TextField
          label={C.note}
          helper={C.noteHint}
          value={draft}
          onChangeText={setDraft}
          maxLength={200}
          showCounter
          multiline
        />
      </BottomSheet>
    </PushedScreen>
  );
}

const COL_W = 168;

/**
 * HZ-08 compare: two or three columns of stored facts side by side, in words (a difference is never
 * only a colour). The label column stays put while the columns scroll sideways. Rows where every
 * column says the same fold under "Same for all". There is no score and no winner (P3, P8).
 */
export function CompareScreen({ projectId, ids }: { projectId: string; ids: string[] }) {
  useLocale();
  const features = useFeatures();
  const on = shortlistOn(features);
  const consult = consultationOn(features);
  const offline = useOffline();
  const [columns, setColumns] = useState<ShortlistCompareColumn[] | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [canEdit, setCanEdit] = useState(false);
  const toast = useToast();
  const reading = useRef(false);
  const valid = on && !!projectId && canCompare(ids.length);
  // One comparison is keyed on its ids, not on the array's identity (the route passes a new array).
  const idsKey = ids.join(',');

  const load = useCallback(() => {
    if (!valid || reading.current) return;
    reading.current = true;
    shortlistApi
      .compare(projectId, idsKey.split(','))
      .then((r) => {
        setColumns(r.columns);
        setCanEdit(r.can_edit);
        setFailed(null);
      })
      .catch((e: unknown) => setFailed(e))
      .finally(() => {
        reading.current = false;
      });
  }, [valid, projectId, idsKey]);
  useFocusEffect(load);

  const remove = async (id: string) => {
    try {
      await shortlistApi.remove(projectId, id);
      toast(C.removed);
      router.back();
    } catch {
      toast(t('journey.compare.remove_failed'));
    }
  };

  const rows = columns ? compareRows(columns) : [];
  const differing = rows.filter((r) => !r.same);
  const same = rows.filter((r) => r.same);
  const wide = (columns?.length ?? 0) > 2;
  const col = wide ? styles.colWide : styles.col;
  // Every fact is one row across all the columns, so a label or value that wraps moves them all.
  const table = columns ? (
    <View testID="compare-table">
      <View style={styles.row2}>
        {columns.map((c) => (
          <View key={c.professional_id} style={[col, styles.head]}>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={t('journey.compare.open_named', {
                name: c.display_name ?? C.unavailable,
              })}
              disabled={!c.available || !c.slug}
              onPress={() =>
                router.push({ pathname: '/professionals/[slug]', params: { slug: c.slug! } })
              }
              style={styles.headLink}
            >
              <Text variant="label">
                {c.available ? (c.business_name ?? c.display_name) : C.unavailable}
              </Text>
            </Pressable>
          </View>
        ))}
      </View>
      {differing.map((r) => (
        <View key={r.key} style={styles.fact} testID={`compare-${r.key}`}>
          {wide ? null : (
            <Text variant="caption" tone="secondary" style={styles.factLabel}>
              {r.label}
            </Text>
          )}
          <View style={styles.row2}>
            {columns.map((c, i) => (
              <View
                key={c.professional_id}
                style={[col, styles.cell]}
                accessible
                accessibilityLabel={`${r.label}: ${r.values[i]}`}
              >
                {wide ? (
                  <Text variant="caption" tone="secondary">
                    {r.label}
                  </Text>
                ) : null}
                <Text variant="body">{r.values[i]}</Text>
              </View>
            ))}
          </View>
        </View>
      ))}
      <View style={styles.row2}>
        {columns.map((c) => (
          <View key={c.professional_id} style={[col, styles.foot]}>
            {c.available && c.slug ? (
              <Button
                label={consult ? C.consult : C.openProfile}
                size="sm"
                variant="secondary"
                onPress={() =>
                  consult
                    ? requestConsultation(c.slug!, projectId)
                    : router.push({ pathname: '/professionals/[slug]', params: { slug: c.slug! } })
                }
              />
            ) : null}
            {canEdit && !offline ? (
              <Button
                label={C.remove}
                size="sm"
                variant="tertiary"
                accessibilityLabel={t('journey.compare.remove_named', {
                  name: c.display_name ?? t('journey.compare.this_professional'),
                })}
                onPress={() => void remove(c.professional_id)}
              />
            ) : null}
          </View>
        ))}
      </View>
    </View>
  ) : null;

  return (
    <PushedScreen
      title={t('journey.compare.title')}
      banner={
        offline ? (
          <>
            <OwnsOfflineNotice />
            {columns ? <Banner tone="info" title={C.offline} /> : null}
          </>
        ) : undefined
      }
    >
      {!valid ? (
        <ErrorState
          variant="not-available"
          title={t('journey.compare.nothing_title')}
          message={t('journey.compare.nothing_body')}
        />
      ) : failed && !columns ? (
        <ErrorState
          variant="page"
          title={t('journey.compare.failed_title')}
          message={t(offline ? 'journey.compare.failed_offline' : 'journey.compare.failed_body')}
          error={failed}
          onRetry={load}
        />
      ) : !columns ? (
        <Skeleton preset="card" />
      ) : (
        <View style={styles.column}>
          <Text variant="small" tone="secondary">
            {C.noWinner}
          </Text>
          {/* Two people always fit the width; three scroll sideways, so each value then carries its label. */}
          {columns.length > 2 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {table}
            </ScrollView>
          ) : (
            table
          )}
          {same.length > 0 ? (
            <Disclosure title={C.same}>
              {same.map((r) => (
                <ListRow key={r.key} title={r.label} supporting={r.values[0]} dense />
              ))}
            </Disclosure>
          ) : null}
        </View>
      )}
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  column: { gap: space[12], paddingVertical: space[16] },
  card: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.borderSubtle,
    backgroundColor: color.surfaceCard,
    paddingHorizontal: space[16],
    paddingBottom: space[8],
  },
  note: { paddingBottom: space[8] },
  actions: { gap: space[4] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  row2: { flexDirection: 'row' },
  col: { flex: 1, minWidth: 0 },
  colWide: { width: COL_W },
  head: { paddingRight: space[12] },
  headLink: { minHeight: space[48], justifyContent: 'center' },
  fact: {
    paddingVertical: space[8],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.borderSubtle,
  },
  factLabel: { paddingBottom: space[4] },
  cell: { paddingRight: space[12] },
  foot: { paddingRight: space[12], paddingVertical: space[8] },
});
