import type {
  Facing,
  GeneratePlanResult,
  HomeKind,
  PlanBrief,
  PlanBriefReadResult,
  PlanExtra,
  PlanVariant,
} from '@tatva/contracts';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Switch } from '@/components/Choice';
import { FilterChip } from '@/components/Display';
import { PushedScreen } from '@/components/PushedScreen';
import { RevealOn } from '@/components/RevealOn';
import { Banner } from '@/components/States';
import { Stepper } from '@/components/Stepper';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { ApiError } from '@/lib/api';
import { useOfflineGate } from '@/lib/connection';
import {
  BLANK_FORM,
  briefOf,
  formFromRead,
  planCreateApi,
  readFeet,
  type PlanForm,
} from '@/lib/plan-create';
import { rememberPlan } from '@/lib/plans';
import { color, size, space } from '@/theme';
import { NEW_PLAN } from './copy';
import { ProjectChip } from '../projects/ProjectChip';
import { unusedName, usePlanlessProjects } from './planless-projects';
import { PlanThumb } from './PlanThumb';

type Step = 'words' | 'details' | 'layouts';

const HOMES: HomeKind[] = ['independent_house', 'row_house', 'villa', 'apartment'];
const FACINGS: (Facing | null)[] = ['north', 'east', 'south', 'west', null];
const EXTRAS: PlanExtra[] = ['pooja', 'study', 'utility', 'store', 'balcony', 'foyer'];

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.group}>
      <Text variant="small" tone="secondary">
        {label}
      </Text>
      <View style={styles.chips}>{children}</View>
    </View>
  );
}

/**
 * "Plan a new house" (Start, Your home plans, and a project with no plan): the person describes the
 * home in their own words or fills in the details, sees the layouts the engine can make, and saves
 * one. Nothing is stored before "Use this layout". The words only fill the form: every value shows
 * for checking, and a side or facing the person did not state is asked for, never guessed (D-PS-12).
 */
export function NewPlanScreen({ projectId }: { projectId: string | null }) {
  const gate = useOfflineGate();
  const [step, setStep] = useState<Step>('words');
  const [words, setWords] = useState('');
  const [form, setForm] = useState<PlanForm>(BLANK_FORM);
  const [name, setName] = useState<string | null>(null);
  const [read, setRead] = useState<PlanBriefReadResult | null>(null);
  const [result, setResult] = useState<GeneratePlanResult | null>(null);
  const [tried, setTried] = useState(false);
  /** Presses of "make" with a side missing: the page goes back up to the sides. */
  const [missed, setMissed] = useState(0);
  /** 'read', 'make', or the key of the layout being saved. */
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const own = usePlanlessProjects(projectId === null);
  /** undefined: not chosen yet, so the home they already have; null: a new project. */
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  const into = projectId ?? (chosen === undefined ? (own.free[0]?.id ?? null) : chosen);

  const setBrief = (patch: Partial<PlanBrief>) =>
    setForm((f) => ({ ...f, brief: { ...f.brief, ...patch } }));
  const go = (next: Step) => {
    setFailed(null);
    setStep(next);
  };
  const back = () => {
    if (busy) return;
    if (step === 'layouts') go('details');
    else if (step === 'details') go('words');
    else if (router.canGoBack()) router.back();
    else router.replace('/plans');
  };

  const readWords = async () => {
    setBusy('read');
    setFailed(null);
    try {
      const r = await planCreateApi.read(words.trim());
      setRead(r);
      setForm(formFromRead(r, words));
      setTried(false);
      go('details');
    } catch {
      setFailed(NEW_PLAN.readFailed);
    } finally {
      setBusy(null);
    }
  };

  const make = async (from: PlanForm = form) => {
    setTried(true);
    const brief = briefOf(from);
    if (!brief) {
      setMissed((n) => n + 1);
      return;
    }
    setBusy('make');
    setFailed(null);
    try {
      setResult(await planCreateApi.generate(brief));
      setStep('layouts');
    } catch {
      setFailed(NEW_PLAN.makeFailed);
    } finally {
      setBusy(null);
    }
  };

  const use = async (v: PlanVariant) => {
    setBusy(v.key);
    setFailed(null);
    const title = name?.trim() || unusedName(NEW_PLAN.defaultName, own.names);
    try {
      const plan = await planCreateApi.save(
        { ...v.scene, name: into ? v.title : title },
        into ? { projectId: into } : { projectName: title },
        briefOf(form) ?? undefined,
      );
      rememberPlan(plan);
      router.replace(`/plans/${plan.id}?from=list`);
    } catch (e) {
      setFailed(
        e instanceof ApiError && e.code === 'DESIGN_LIMIT_REACHED'
          ? NEW_PLAN.limit
          : NEW_PLAN.saveFailed,
      );
      setBusy(null);
    }
  };

  const error = failed ? <Banner tone="danger" title={failed} /> : null;

  if (step === 'words')
    return (
      <PushedScreen
        // A step of its own: a fresh scroll position and no field still focused.
        key={step}
        title={NEW_PLAN.title}
        onBack={back}
        footer={
          <View style={styles.footer}>
            <Button
              label={NEW_PLAN.readWords}
              onPress={() => void readWords()}
              loading={busy === 'read'}
              loadingLabel={NEW_PLAN.reading}
              disabled={words.trim().length < 3 || gate.disabled}
              reason={gate.reason}
              testID="new-plan-read"
            />
            <Button
              label={NEW_PLAN.fillIn}
              variant="tertiary"
              disabled={busy !== null}
              onPress={() => go('details')}
              testID="new-plan-fill"
            />
          </View>
        }
      >
        <ProjectChip projectId={projectId} />
        <Text variant="title1" accessibilityRole="header">
          {NEW_PLAN.wordsTitle}
        </Text>
        <Text variant="body" tone="secondary">
          {NEW_PLAN.wordsLede}
        </Text>
        {error}
        <TextField
          label={NEW_PLAN.wordsLabel}
          value={words}
          onChangeText={setWords}
          multiline
          maxLength={2000}
          helper={NEW_PLAN.wordsExample}
          testID="new-plan-words"
        />
      </PushedScreen>
    );

  if (step === 'details') {
    const b = form.brief;
    const side = (text: string) =>
      (tried || text !== '') && readFeet(text) === null ? NEW_PLAN.sideError : null;
    const floorMin = form.floors;
    return (
      <PushedScreen
        key={step}
        title={NEW_PLAN.title}
        onBack={back}
        footer={
          <Button
            label={NEW_PLAN.make}
            onPress={() => void make()}
            loading={busy === 'make'}
            loadingLabel={NEW_PLAN.making}
            disabled={gate.disabled}
            reason={gate.reason}
            testID="new-plan-make"
          />
        }
      >
        <ProjectChip projectId={projectId} />
        <Text variant="title1" accessibilityRole="header">
          {NEW_PLAN.detailsTitle}
        </Text>
        <Text variant="body" tone="secondary" testID="new-plan-reader">
          {read === null
            ? NEW_PLAN.detailsLede
            : read.reader === 'model'
              ? NEW_PLAN.readByTatvaAi
              : NEW_PLAN.readByRules}
        </Text>
        {error}
        {projectId || own.free.length === 0 ? null : (
          <Group label={NEW_PLAN.into}>
            {own.free.map((p) => (
              <FilterChip
                key={p.id}
                single
                label={p.name}
                selected={into === p.id}
                onPress={() => setChosen(p.id)}
              />
            ))}
            <FilterChip
              single
              label={NEW_PLAN.intoNew}
              selected={into === null}
              onPress={() => setChosen(null)}
            />
          </Group>
        )}
        {into ? null : (
          <TextField
            label={NEW_PLAN.name}
            value={name ?? unusedName(NEW_PLAN.defaultName, own.names)}
            onChangeText={setName}
            maxLength={80}
            testID="new-plan-name"
          />
        )}
        <RevealOn press={missed}>
          <View style={styles.sides}>
            <View style={styles.side}>
              <TextField
                label={NEW_PLAN.width}
                value={form.widthFt}
                onChangeText={(widthFt) => setForm((f) => ({ ...f, widthFt }))}
                keyboardType="decimal-pad"
                error={side(form.widthFt)}
                testID="new-plan-width"
              />
            </View>
            <View style={styles.side}>
              <TextField
                label={NEW_PLAN.depth}
                value={form.depthFt}
                onChangeText={(depthFt) => setForm((f) => ({ ...f, depthFt }))}
                keyboardType="decimal-pad"
                error={side(form.depthFt)}
                testID="new-plan-depth"
              />
            </View>
          </View>
        </RevealOn>
        <Group label={NEW_PLAN.home}>
          {HOMES.map((h) => (
            <FilterChip
              key={h}
              single
              label={NEW_PLAN.homes[h]}
              selected={b.home === h}
              onPress={() => setBrief({ home: h })}
            />
          ))}
        </Group>
        <Group label={NEW_PLAN.facing}>
          {FACINGS.map((f) => (
            <FilterChip
              key={f ?? 'unknown'}
              single
              label={f ? NEW_PLAN.facings[f] : NEW_PLAN.facingUnknown}
              selected={b.facing === f}
              onPress={() => setBrief({ facing: f })}
            />
          ))}
        </Group>
        <Group label={NEW_PLAN.floors}>
          {([1, 2] as const).map((n) => (
            <FilterChip
              key={n}
              single
              label={NEW_PLAN.floorWords[n]}
              selected={form.floors === n}
              onPress={() =>
                setForm((f) => ({
                  ...f,
                  floors: n,
                  brief: {
                    ...f.brief,
                    bedrooms: Math.max(n, f.brief.bedrooms),
                    bathrooms: Math.max(n, f.brief.bathrooms),
                  },
                }))
              }
              testID={`new-plan-floors-${n}`}
            />
          ))}
        </Group>
        <Stepper
          label={NEW_PLAN.bedrooms}
          noun="bedrooms"
          min={floorMin}
          max={4}
          value={b.bedrooms}
          onChange={(v) => setBrief({ bedrooms: v ?? floorMin })}
        />
        <Stepper
          label={NEW_PLAN.bathrooms}
          noun="bathrooms"
          min={floorMin}
          max={4}
          value={b.bathrooms}
          onChange={(v) => setBrief({ bathrooms: v ?? floorMin })}
        />
        <Stepper
          label={NEW_PLAN.cars}
          noun="cars"
          min={0}
          max={2}
          value={b.parking_cars ?? 0}
          onChange={(v) => setBrief({ parking_cars: v ?? 0 })}
        />
        <Group label={NEW_PLAN.kitchen}>
          {(['closed', 'open'] as const).map((k) => (
            <FilterChip
              key={k}
              single
              label={NEW_PLAN.kitchens[k]}
              selected={b.kitchen === k}
              onPress={() => setBrief({ kitchen: k })}
            />
          ))}
        </Group>
        <Group label={NEW_PLAN.extras}>
          {EXTRAS.map((x) => (
            <FilterChip
              key={x}
              label={NEW_PLAN.extraWords[x]}
              selected={b.extras.includes(x)}
              onPress={() =>
                setBrief({
                  extras: b.extras.includes(x) ? b.extras.filter((e) => e !== x) : [...b.extras, x],
                })
              }
            />
          ))}
        </Group>
        <Switch label={NEW_PLAN.vastu} value={b.vastu} onChange={(vastu) => setBrief({ vastu })} />
        {b.vastu && b.facing === null ? (
          <Text variant="small" tone="secondary">
            {NEW_PLAN.vastuNeedsFacing}
          </Text>
        ) : null}
      </PushedScreen>
    );
  }

  const variants = result?.variants ?? [];
  return (
    <PushedScreen key={step} title={NEW_PLAN.title} onBack={back}>
      <Text variant="title1" accessibilityRole="header" testID="new-plan-layouts">
        {variants.length ? NEW_PLAN.layoutsTitle(variants.length) : NEW_PLAN.noneTitle}
      </Text>
      {error}
      {variants.length ? (
        <Text variant="body" tone="secondary">
          {NEW_PLAN.layoutsLede}
        </Text>
      ) : (
        <View style={styles.group}>
          <Text variant="body">{result?.refused ?? NEW_PLAN.noneBody}</Text>
          {(result?.cannot_fit?.relax_suggestions ?? []).map((s) => (
            <Text key={s.label} variant="body" tone="secondary">
              {s.label}
            </Text>
          ))}
          <Button label={NEW_PLAN.change} onPress={() => go('details')} testID="new-plan-change" />
        </View>
      )}
      {variants.map((v) => (
        <Layout
          key={v.key}
          variant={v}
          saving={busy === v.key}
          disabled={(busy !== null && busy !== v.key) || gate.disabled}
          onUse={() => void use(v)}
        />
      ))}
      {variants.length ? (
        <Button label={NEW_PLAN.change} variant="tertiary" onPress={() => go('details')} />
      ) : null}
    </PushedScreen>
  );
}

function Layout({
  variant: v,
  saving,
  disabled,
  onUse,
}: {
  variant: PlanVariant;
  saving: boolean;
  disabled: boolean;
  onUse: () => void;
}) {
  const [width, setWidth] = useState(0);
  return (
    <View
      style={styles.layout}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      testID={`layout-${v.key}`}
    >
      <Text variant="title3" accessibilityRole="header">
        {v.title}
      </Text>
      {v.scene.levels.map((l) => (
        <View key={l.id} style={styles.floor}>
          {v.scene.levels.length > 1 ? (
            <Text variant="small" tone="secondary">
              {l.name}
            </Text>
          ) : null}
          <PlanThumb
            plan={v.scene}
            levelId={l.id}
            width={width}
            label={NEW_PLAN.pictureOf(v.title, l.name)}
          />
        </View>
      ))}
      {v.vastu_summary ? <Text variant="small">{v.vastu_summary}</Text> : null}
      {(v.reasons ?? []).slice(0, 4).map((r) => (
        <Text key={r.text} variant="small" tone="secondary">
          {r.tone === 'bad' ? NEW_PLAN.toImprove(r.text) : r.text}
        </Text>
      ))}
      <Button
        label={NEW_PLAN.use}
        onPress={onUse}
        loading={saving}
        loadingLabel={NEW_PLAN.saving}
        disabled={disabled}
        testID={`use-${v.key}`}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  footer: { gap: space[8] },
  group: { gap: space[8] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  sides: { flexDirection: 'row', gap: space[12] },
  side: { flex: 1 },
  layout: {
    gap: space[12],
    paddingTop: space[16],
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
  },
  floor: { gap: space[4] },
});
