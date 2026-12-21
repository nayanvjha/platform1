import {
  PROFESSIONAL_EXTRAS_LIMITS as LIMIT,
  ProfessionalExtrasSelf,
  type ProfessionalRate,
} from '@tatva/contracts';
import { router, useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { ScrollView } from 'react-native';
import { Button } from '@/components/Button';
import { ListRow } from '@/components/Display';
import { Stack } from '@/components/Layout';
import { Dialog, useToast } from '@/components/Overlays';
import { EXTRAS, priceLine, qualificationLine } from '@/components/pro/extras/copy';
import { LogoField } from '@/components/pro/extras/LogoField';
import { PriceSheet } from '@/components/pro/extras/PriceSheet';
import {
  QualificationSheet,
  type DraftQualification,
} from '@/components/pro/extras/QualificationSheet';
import { useExtras } from '@/components/pro/extras/useExtras';
import { Bone, Bones, RoleCard } from '@/components/pro/parts';
import { ProScreen, StepAction } from '@/components/pro/ProScreen';
import { FieldMessage } from '@/components/FieldMessage';
import { Banner, ErrorState, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { OFFLINE_SAVE, saveProblem, useProfessionalRole, useRateLimit } from '@/lib/pro-onboarding';
import { usePhotoChecks } from '@/lib/photo-checks';
import type { UploadPhase } from '@/lib/upload';
import { size, space } from '@/theme';

/** The entry open in a sheet; `index` null adds a new one. */
type Editing = { what: 'qualification' | 'price'; index: number | null } | null;

/** The entries a 400 names: `items.2.basis` with its rule (D-PM-08, D-PM-09). */
function refusedItems(err: unknown, rule: string): number[] {
  if (!(err instanceof ApiError) || err.code !== 'VALIDATION_FAILED') return [];
  const fields = (err.details.fields ?? []) as { path?: string; rule?: string }[];
  return fields.flatMap((f) => {
    const at = f.rule === rule ? /^items\.(\d+)\./.exec(f.path ?? '') : null;
    return at ? [Number(at[1])] : [];
  });
}

const replaced = <T,>(list: readonly T[], index: number | null, item: T): T[] =>
  index === null ? [...list, item] : list.map((x, i) => (i === index ? item : x));

/**
 * Logo, qualifications and typical prices (TATVA-DOCS/51 spec 08, part 7). Every part is optional.
 * In sign-up it follows Services and is still step 4 of 7: "Skip for now" and Continue both go to the
 * first project, and a resume opens that one, since the saved step is already P-05. `?from=edit` (P-12)
 * and `?from=preview` (P-07) are edit mode. The logo saves itself once it is checked; the two lists
 * are saved together by the one action, and stay as typed when that fails.
 */
export default function ExtrasStep() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  const edit = !!from;
  const toast = useToast();
  const offline = useOffline();
  const navigation = useNavigation();
  const { forget } = useAuth();
  const role = useProfessionalRole();
  const rate = useRateLimit();
  const scroll = useRef<ScrollView>(null);
  const { extras, setExtras, failed, refresh, reload } = useExtras();
  // The logo's link lasts 5 minutes: read it again on the way back to this screen.
  useFocusEffect(useCallback(() => refresh(), [refresh]));
  const checks = usePhotoChecks();
  /** The lists as changed here and not saved yet; null while a list is as Tatva has it. */
  const [newQualifications, setNewQualifications] = useState<DraftQualification[] | null>(null);
  const [newPrices, setNewPrices] = useState<ProfessionalRate[] | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<'failed' | 'changed' | null>(null);
  const [wrongPrices, setWrongPrices] = useState<number[]>([]);
  const [logoPhase, setLogoPhase] = useState<UploadPhase>('idle');
  /** Asking before the changes are dropped: to skip ahead, or to close this screen. */
  const [leave, setLeave] = useState<'skip' | 'close' | null>(null);
  const pending = useRef<(() => void) | null>(null);

  const qualifications: DraftQualification[] = newQualifications ?? extras?.qualifications ?? [];
  const prices: ProfessionalRate[] = newPrices ?? extras?.rates ?? [];
  const bases = extras?.rate_bases ?? [];
  const changed = newQualifications !== null || newPrices !== null;
  const logoBusy =
    logoPhase === 'preparing' || logoPhase === 'uploading' || logoPhase === 'checking';

  // Back (AppBar, Android, gesture) with changes opens "Discard your changes?", as on P-12.
  const held = useRef(false);
  useEffect(() => {
    held.current = changed || logoBusy;
  });
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (e) => {
        // Only from this screen: later steps are opened on top of it, and finishing the sign-up there
        // must not be stopped by a question nobody can see.
        if (!held.current || !navigation.isFocused()) return;
        e.preventDefault();
        pending.current = () => navigation.dispatch(e.data.action);
        setLeave('close');
      }),
    [navigation],
  );

  // In sign-up this screen stays open underneath, so a logo still being checked is not lost.
  const next = () => router.push('/onboarding/pro/portfolio');

  function skip() {
    if (!changed) {
      next();
      return;
    }
    pending.current = next;
    setLeave('skip');
  }

  async function save() {
    setSaving(true);
    setProblem(null);
    setWrongPrices([]);
    try {
      if (newQualifications) {
        const saved = await api.request('/professionals/me/qualifications', {
          method: 'PUT',
          body: {
            items: newQualifications.map((q) => ({
              ...(q.id ? { id: q.id } : {}),
              kind: q.kind,
              title: q.title,
              institution: q.institution,
              year: q.year,
            })),
          },
          schema: ProfessionalExtrasSelf,
        });
        setExtras((x) => (x ? { ...x, qualifications: saved.qualifications } : saved));
        setNewQualifications(null);
      }
      if (newPrices) {
        const saved = await api.request('/professionals/me/rates', {
          method: 'PUT',
          body: { items: newPrices },
          schema: ProfessionalExtrasSelf,
        });
        setExtras((x) => (x ? { ...x, rates: saved.rates, rate_bases: saved.rate_bases } : saved));
        setNewPrices(null);
      }
      if (!edit) {
        next();
        return;
      }
      if (logoBusy) {
        // Leaving now would stop the logo: the lists are saved and the screen says what it waits for.
        toast(changed ? `Saved. ${EXTRAS.logoBusySaved}` : EXTRAS.logoBusySaved);
        return;
      }
      if (changed) toast('Saved');
      held.current = false;
      router.back();
    } catch (err) {
      await refused(err);
    } finally {
      setSaving(false);
    }
  }

  async function refused(err: unknown) {
    const gone = refusedItems(err, 'unknown_qualification');
    if (gone.length) {
      // Removed on another device: what is typed here stays, and is added again as a new entry.
      setNewQualifications(
        (list) =>
          list?.map((q, i) => (gone.includes(i) ? { ...q, id: undefined, checked: false } : q)) ??
          null,
      );
      showProblem('changed');
      return;
    }
    const wrong = refusedItems(err, 'basis_not_for_trade');
    if (wrong.length) {
      setWrongPrices(wrong);
      refresh();
      return;
    }
    const p = saveProblem(err);
    if (p.kind === 'rate') rate.start(p.minutes);
    else if (p.kind === 'role') role.markRefused();
    else if (p.kind === 'session') {
      await forget();
      router.replace('/sign-in');
    } else showProblem('failed');
  }

  function showProblem(kind: 'failed' | 'changed') {
    setProblem(kind);
    scroll.current?.scrollTo({ y: 0, animated: true });
  }

  const frame = {
    progress: edit ? undefined : { step: 4, label: 'Qualifications and prices' },
    appBarTitle: edit ? EXTRAS.barTitle : undefined,
  };
  const title = (
    <Text variant="title1" accessibilityRole="header">
      {EXTRAS.title}
    </Text>
  );

  if (role.mismatch || failed?.code === 'ROLE_REQUIRED') {
    return (
      <ProScreen {...frame}>
        <RoleCard
          switching={role.switching}
          error={role.error}
          onSwitch={() => void role.switchToProfessional().then((ok) => ok && reload())}
        />
      </ProScreen>
    );
  }
  const skipAction = edit ? null : (
    <Button label={EXTRAS.skip} variant="tertiary" size="md" disabled={saving} onPress={skip} />
  );
  if (failed && !extras) {
    return (
      // Optional, so a failed read never stops the sign-up.
      <ProScreen {...frame} footer={skipAction}>
        {title}
        <ErrorState
          title={EXTRAS.loadFailed}
          message={offline ? 'Connect to the internet and try again.' : 'Try again.'}
          onRetry={reload}
        />
      </ProScreen>
    );
  }

  const reason = !extras
    ? 'Loading your details'
    : changed && offline
      ? OFFLINE_SAVE
      : changed && rate.limited
        ? `You can save again in ${rate.minutes} ${rate.minutes === 1 ? 'minute' : 'minutes'}.`
        : null;
  const close = () => setEditing(null);
  const open = editing?.index ?? null;

  return (
    <ProScreen
      {...frame}
      scrollRef={scroll}
      footer={
        <StepAction
          label={edit ? 'Save' : 'Continue'}
          loading={saving}
          disabled={!!reason}
          reason={reason}
          onPress={() => void save()}
        >
          {skipAction}
        </StepAction>
      }
    >
      {problem === 'failed' ? (
        <Banner
          tone="danger"
          urgent
          title={EXTRAS.saveFailed}
          action={
            <Button
              label="Try again"
              variant="secondary"
              size="sm"
              fullWidth={false}
              disabled={saving || offline}
              onPress={() => void save()}
            />
          }
        />
      ) : problem === 'changed' ? (
        <Banner tone="warning" urgent title={EXTRAS.changedElsewhere} />
      ) : null}
      {rate.limited ? (
        <Banner
          tone="warning"
          title={`You've made a lot of changes in a short time. Try again in ${rate.minutes} ${rate.minutes === 1 ? 'minute' : 'minutes'}.`}
        />
      ) : null}
      <Stack gap={8}>
        {title}
        <Text variant="small" tone="secondary">
          {EXTRAS.intro}
        </Text>
      </Stack>
      {!extras ? (
        <Bones label="Loading your logo, qualifications and prices">
          <Bone width={size.avatar.xl} height={size.avatar.xl} />
          {[0, 1].map((i) => (
            <Stack key={i} gap={12}>
              <Bone width={136} height={space[20]} />
              <Bone height={space[48]} />
            </Stack>
          ))}
        </Bones>
      ) : (
        <>
          <Part title={EXTRAS.logo}>
            <LogoField
              logo={extras.logo}
              sentBefore={!!checks?.logo}
              offline={offline}
              onPhase={setLogoPhase}
              onChanged={(logo) => setExtras((x) => (x ? { ...x, logo } : x))}
            />
          </Part>
          <Part title={EXTRAS.qualifications} note={EXTRAS.qualificationsNote}>
            {qualifications.length ? (
              <Stack gap={4}>
                {qualifications.map((q, i) => (
                  <ListRow
                    key={q.id ?? `new-${i}`}
                    title={q.title}
                    supporting={qualificationLine(q)}
                    accessibilityLabel={`Edit ${q.title}, ${qualificationLine(q)}`}
                    disabled={saving}
                    onPress={() => setEditing({ what: 'qualification', index: i })}
                  />
                ))}
              </Stack>
            ) : (
              <Text variant="small" tone="tertiary">
                {EXTRAS.noQualifications}
              </Text>
            )}
            <AddButton
              label={EXTRAS.addQualification}
              full={qualifications.length >= LIMIT.qualifications_max}
              limit={LIMIT.qualifications_max}
              saving={saving}
              onPress={() => setEditing({ what: 'qualification', index: null })}
            />
          </Part>
          <Part title={EXTRAS.prices} note={EXTRAS.pricesNote}>
            {prices.length ? (
              <Stack gap={4}>
                {prices.map((r, i) => (
                  <Stack key={i} gap={4}>
                    <ListRow
                      title={priceLine(r)}
                      supporting={r.note ?? undefined}
                      accessibilityLabel={`Edit ${priceLine(r)}${r.note ? `, ${r.note}` : ''}`}
                      disabled={saving}
                      onPress={() => setEditing({ what: 'price', index: i })}
                    />
                    {wrongPrices.includes(i) ? (
                      <FieldMessage message={EXTRAS.basisNotForTrade} />
                    ) : null}
                  </Stack>
                ))}
              </Stack>
            ) : (
              <Text variant="small" tone="tertiary">
                {bases.length ? EXTRAS.noPrices : EXTRAS.noBases}
              </Text>
            )}
            {bases.length ? (
              <AddButton
                label={EXTRAS.addPrice}
                full={prices.length >= LIMIT.rates_max}
                limit={LIMIT.rates_max}
                saving={saving}
                onPress={() => setEditing({ what: 'price', index: null })}
              />
            ) : null}
          </Part>
        </>
      )}
      {editing?.what === 'qualification' ? (
        <QualificationSheet
          initial={open === null ? null : (qualifications[open] ?? null)}
          onClose={close}
          onSave={(q) => {
            setNewQualifications(replaced(qualifications, open, q));
            close();
          }}
          onRemove={
            open === null
              ? undefined
              : () => {
                  setNewQualifications(qualifications.filter((_, i) => i !== open));
                  close();
                }
          }
        />
      ) : null}
      {editing?.what === 'price' ? (
        <PriceSheet
          initial={open === null ? null : (prices[open] ?? null)}
          bases={bases}
          onClose={close}
          onSave={(r) => {
            setNewPrices(replaced(prices, open, r));
            setWrongPrices((w) => w.filter((i) => i !== open));
            close();
          }}
          onRemove={
            open === null
              ? undefined
              : () => {
                  setNewPrices(prices.filter((_, i) => i !== open));
                  setWrongPrices([]);
                  close();
                }
          }
        />
      ) : null}
      <Dialog
        visible={leave !== null}
        title={changed ? 'Discard your changes?' : 'Leave this screen?'}
        body={[
          changed ? "What you changed here hasn't been saved." : '',
          // Skipping keeps this screen open underneath, so only leaving it stops the logo.
          logoBusy && leave === 'close' ? EXTRAS.logoBusyLeave : '',
        ]
          .filter(Boolean)
          .join(' ')}
        confirmLabel={changed ? 'Keep editing' : 'Stay'}
        cancelLabel={changed ? 'Discard' : 'Leave'}
        onConfirm={() => {
          pending.current = null;
          setLeave(null);
        }}
        onCancel={() => {
          setLeave(null);
          setNewQualifications(null);
          setNewPrices(null);
          setProblem(null);
          setWrongPrices([]);
          held.current = false;
          const go = pending.current;
          pending.current = null;
          go?.();
        }}
      />
    </ProScreen>
  );
}

function Part({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <Stack gap={12}>
      <Stack gap={4}>
        <Text variant="title3" accessibilityRole="header">
          {title}
        </Text>
        {note ? (
          <Text variant="small" tone="secondary">
            {note}
          </Text>
        ) : null}
      </Stack>
      {children}
    </Stack>
  );
}

function AddButton({
  label,
  full,
  limit,
  saving,
  onPress,
}: {
  label: string;
  full: boolean;
  limit: number;
  saving: boolean;
  onPress: () => void;
}) {
  return (
    <Button
      label={label}
      variant="secondary"
      size="sm"
      icon="add"
      fullWidth={false}
      disabled={full || saving}
      reason={full ? EXTRAS.limit(limit) : undefined}
      onPress={onPress}
    />
  );
}
