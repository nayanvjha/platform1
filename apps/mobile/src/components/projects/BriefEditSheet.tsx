import type {
  BudgetBand,
  HomeProjectDetail,
  HomeRequirements,
  PlanExtra,
  RequirementPatch,
} from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  answersFromForm,
  BRIEF,
  BRIEF_FIELDS,
  briefApi,
  BriefClash,
  EXTRA_LABEL,
  type BriefField,
} from '@/lib/project-brief';
import { useOfflineGate } from '@/lib/connection';
import { space } from '@/theme';
import { Button } from '../Button';
import { FilterChip, ListRow } from '../Display';
import { BottomSheet } from '../Overlays';
import { Banner, Skeleton } from '../States';
import { Stepper } from '../Stepper';
import { Text } from '../Text';
import { TextField } from '../TextField';

type Answer = number | string | boolean | PlanExtra[] | null;
const KITCHENS = ['open', 'closed'] as const;
const BUDGETS: BudgetBand[] = ['essential', 'comfort', 'premium', 'luxury', 'unknown'];
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The answer the brief holds now, as the sheet shows it. */
function answerOf(field: BriefField, req: HomeRequirements | null): Answer {
  if (field === 'wishes') return '';
  if (field === 'city') return req?.city ?? '';
  if (!req) return field === 'extras' ? [] : null;
  if (field === 'floors') return req.floors?.count ?? null;
  if (field === 'extras') return [...req.extras];
  return req[field];
}

/** One answer as the engine's patch and the words it is remembered by. Null: nothing to save. */
export function patchOf(
  field: BriefField,
  a: Answer,
  req: HomeRequirements | null,
): { value: Omit<RequirementPatch, 'quotes'>; quote: string } | null {
  switch (field) {
    case 'bedrooms':
      return {
        value: { bedrooms: a as number | null },
        quote: a ? many(a as number, 'bedroom') : BRIEF.off,
      };
    case 'bathrooms':
      return {
        value: { bathrooms: a as number | null },
        quote: a ? many(a as number, 'bathroom') : BRIEF.off,
      };
    case 'kitchen':
      return {
        value: { kitchen: a as 'open' | 'closed' | null },
        quote: a ? `${BRIEF.kitchens[a as 'open' | 'closed']} kitchen` : BRIEF.off,
      };
    case 'extras': {
      const extras = a as PlanExtra[];
      return {
        value: { extras },
        quote:
          extras
            .map((x) => EXTRA_LABEL[x])
            .join(', ')
            .slice(0, 120) || BRIEF.off,
      };
    }
    case 'parking_cars':
      return {
        value: { parking_cars: a as 0 | 1 | 2 | null },
        quote: a ? many(a as number, 'car') : 'No parking',
      };
    case 'floors':
      return {
        value: {
          floors: a ? { count: a as 1 | 2 | 3, layout: null } : null,
        },
        quote: a ? many(a as number, 'floor') : BRIEF.off,
      };
    case 'elder_bedroom_ground':
      return {
        value: { elder_bedroom_ground: a as boolean | null },
        quote: a ? BRIEF.yes : BRIEF.no,
      };
    case 'budget':
      return {
        value: { budget: (a as BudgetBand | null) ?? 'unknown' },
        quote: BRIEF.budgets[(a as BudgetBand | null) ?? 'unknown'],
      };
    case 'city': {
      const city = String(a ?? '').trim();
      if (a === null) return { value: { city: null }, quote: BRIEF.off };
      return city ? { value: { city }, quote: city } : null;
    }
    case 'wishes': {
      const wish = String(a ?? '').trim();
      return wish
        ? { value: { wishes: [...(req?.wishes ?? []), wish] }, quote: wish.slice(0, 120) }
        : null;
    }
  }
}

/**
 * 030: one answer of the brief, in a sheet. With no field it first asks what the person needs. A
 * wish row opens on that wish, to take it off. Only the owner opens it (the server refuses others).
 *
 * Different from the design on purpose: 030 draws a typed number box. Bedrooms here can only be 1 to
 * 4, so plus and minus cannot hold a number the plan engine refuses, and no keyboard covers Save.
 */
export function BriefEditSheet({
  projectId,
  target,
  onClose,
  onSaved,
}: {
  projectId: string;
  /** `pick` lists the answers; a field edits it; `wish` is the wish row's own words. */
  target: { field: BriefField | 'pick'; wish?: string } | null;
  onClose: () => void;
  onSaved: (d: HomeProjectDetail) => void;
}) {
  const gate = useOfflineGate();
  const [picked, setPicked] = useState<BriefField | null>(null);
  const [req, setReq] = useState<HomeRequirements | null | undefined>(undefined);
  const [answer, setAnswer] = useState<Answer>(null);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const field = target && target.field !== 'pick' ? target.field : picked;
  const wish = target?.wish;

  // Each opening reads the brief again, so the sheet starts from what is saved.
  const open = target !== null;
  const [was, setWas] = useState(false);
  if (open !== was) {
    setWas(open);
    setPicked(null);
    setReq(undefined);
    setTried(false);
    setFailed(null);
  }
  const first = target && target.field !== 'pick' ? target.field : null;
  useEffect(() => {
    if (!open) return;
    let live = true;
    briefApi.get(projectId).then(
      (d) => {
        if (!live) return;
        const now = d.requirements ?? (d.brief ? answersFromForm(d.brief) : null);
        setReq(now);
        if (first) setAnswer(answerOf(first, now));
      },
      () => {
        if (!live) return;
        setReq(null);
        setFailed(BRIEF.failed);
      },
    );
    return () => {
      live = false;
    };
  }, [open, first, projectId]);

  const send = async (next: ReturnType<typeof patchOf>) => {
    setTried(true);
    if (!field || !next) return;
    setSaving(true);
    setFailed(null);
    try {
      onSaved(await briefApi.answer(projectId, field, next.value, next.quote));
      onClose();
    } catch (e) {
      setFailed(e instanceof BriefClash ? BRIEF.clash : BRIEF.failed);
    } finally {
      setSaving(false);
    }
  };
  const save = () => (field ? send(patchOf(field, answer, req ?? null)) : undefined);
  const takeOff = () => {
    if (!field) return;
    if (field === 'wishes')
      return send({
        value: { wishes: (req?.wishes ?? []).filter((w) => w !== wish) },
        quote: BRIEF.off,
      });
    return send(patchOf(field, field === 'extras' ? [] : null, req ?? null));
  };

  const words = field ? BRIEF.fields[field] : null;
  const saved = field ? answerOf(field, req ?? null) : null;
  const isSet = wish
    ? true
    : Array.isArray(saved)
      ? saved.length > 0
      : saved !== null && saved !== '' && saved !== 'unknown';
  const full = field === 'wishes' && !wish && (req?.wishes.length ?? 0) >= 10;

  return (
    <BottomSheet
      visible={open}
      onClose={onClose}
      title={words?.title ?? BRIEF.pick}
      footer={
        field && req !== undefined ? (
          <View style={styles.footer}>
            {wish || full ? null : (
              <Button
                label={BRIEF.save}
                loading={saving}
                loadingLabel={BRIEF.saving}
                disabled={gate.disabled || (answer === null && field !== 'wishes')}
                reason={gate.reason}
                onPress={() => void save()}
                testID="brief-save"
              />
            )}
            {isSet ? (
              <Button
                label={BRIEF.off}
                variant={wish ? 'secondary' : 'tertiary'}
                disabled={gate.disabled || saving}
                reason={wish ? gate.reason : undefined}
                onPress={() => void takeOff()}
                testID="brief-off"
              />
            ) : null}
          </View>
        ) : undefined
      }
    >
      <View style={styles.body}>
        {failed ? <Banner tone="danger" title={failed} /> : null}
        {!field
          ? BRIEF_FIELDS.map((f) => (
              <ListRow
                key={f}
                title={BRIEF.fields[f].title}
                supporting={BRIEF.fields[f].label}
                onPress={() => {
                  setPicked(f);
                  setAnswer(answerOf(f, req ?? null));
                }}
                testID={`brief-pick-${f}`}
              />
            ))
          : null}
        {field && req === undefined ? <Skeleton preset="row" /> : null}
        {field && req !== undefined ? (
          <>
            {wish ? <Text variant="body">{wish}</Text> : null}
            {full ? <Text variant="body">{BRIEF.wishFull}</Text> : null}
            {field === 'bedrooms' || field === 'bathrooms' ? (
              <Stepper
                label={words!.label}
                value={answer as number | null}
                min={1}
                max={4}
                noun={field}
                onChange={setAnswer}
              />
            ) : null}
            {field === 'parking_cars' ? (
              <Stepper
                label={words!.label}
                value={answer as number | null}
                max={2}
                noun="cars"
                onChange={setAnswer}
              />
            ) : null}
            {field === 'floors' ? (
              <Stepper
                label={words!.label}
                value={answer as number | null}
                min={1}
                max={3}
                noun="floors"
                onChange={setAnswer}
              />
            ) : null}
            {field === 'kitchen' ||
            field === 'extras' ||
            field === 'budget' ||
            field === 'elder_bedroom_ground' ? (
              <>
                <Text variant="small" tone="secondary">
                  {words!.label}
                </Text>
                <View style={styles.chips}>
                  {field === 'kitchen'
                    ? KITCHENS.map((k) => (
                        <FilterChip
                          key={k}
                          single
                          label={BRIEF.kitchens[k]}
                          selected={answer === k}
                          onPress={() => setAnswer(k)}
                        />
                      ))
                    : null}
                  {field === 'budget'
                    ? BUDGETS.map((b) => (
                        <FilterChip
                          key={b}
                          single
                          label={BRIEF.budgets[b]}
                          selected={answer === b}
                          onPress={() => setAnswer(b)}
                        />
                      ))
                    : null}
                  {field === 'elder_bedroom_ground'
                    ? [true, false].map((v) => (
                        <FilterChip
                          key={String(v)}
                          single
                          label={v ? BRIEF.yes : BRIEF.no}
                          selected={answer === v}
                          onPress={() => setAnswer(v)}
                        />
                      ))
                    : null}
                  {field === 'extras'
                    ? (Object.keys(EXTRA_LABEL) as PlanExtra[]).map((x) => {
                        const now = (answer as PlanExtra[] | null) ?? [];
                        return (
                          <FilterChip
                            key={x}
                            label={EXTRA_LABEL[x]}
                            selected={now.includes(x)}
                            onPress={() =>
                              setAnswer(now.includes(x) ? now.filter((e) => e !== x) : [...now, x])
                            }
                          />
                        );
                      })
                    : null}
                </View>
              </>
            ) : null}
            {field === 'wishes' && !wish && !full ? (
              <TextField
                label={words!.label}
                value={String(answer ?? '')}
                onChangeText={setAnswer}
                placeholder={BRIEF.wishExample}
                multiline
                maxLength={200}
                showCounter
                error={tried && !String(answer ?? '').trim() ? BRIEF.wishEmpty : undefined}
                testID="brief-wish"
              />
            ) : null}
            {field === 'city' ? (
              <TextField
                label={words!.label}
                value={String(answer ?? '')}
                onChangeText={setAnswer}
                placeholder={BRIEF.cityExample}
                maxLength={60}
                autoCapitalize="words"
                error={tried && !String(answer ?? '').trim() ? BRIEF.cityEmpty : undefined}
                testID="brief-city"
              />
            ) : null}
            {field === 'budget' ? null : (
              <Text variant="caption" tone="tertiary">
                {field === 'wishes'
                  ? BRIEF.person
                  : field === 'city'
                    ? BRIEF.cityWhy
                    : BRIEF.checks}
              </Text>
            )}
          </>
        ) : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[12], paddingBottom: space[8] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  footer: { gap: space[8] },
});
