import {
  RegistrationState,
  type ProBudgetBand,
  type Style,
  type WorkLanguage,
} from '@tatva/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Divider } from '@/components/Display';
import { Stack } from '@/components/Layout';
import { useToast } from '@/components/Overlays';
import { Bone, Bones, CheckRow } from '@/components/pro/parts';
import { ProScreen, StepAction } from '@/components/pro/ProScreen';
import { Banner, ErrorState, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ideasApi } from '@/lib/ideas';
import { OFFLINE_SAVE, saveProblem, useRateLimit } from '@/lib/pro-onboarding';
import {
  BUDGET_BANDS,
  LANGUAGES,
  MAX_STYLE_TAGS,
  fetchRegistration,
  toggled,
} from '@/lib/pro-registration';
import { saveStep } from '@/lib/professional';
import { color, radius, size, space } from '@/theme';

/**
 * HZ-01 step "Your work" (after Reach, behind `mvx_pro_registration_v2`): the project budgets taken
 * (at least one), the languages worked in (at least one) and up to five styles. Saves with
 * `PUT /professionals/me/preferences`, then continues to P-04 services. `?from=` is edit mode.
 */
export default function PreferencesStep() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  const edit = !!from;
  const toast = useToast();
  const offline = useOffline();
  const { forget } = useAuth();
  const rate = useRateLimit();
  const [loaded, setLoaded] = useState(false);
  const [styles, setStyles] = useState<Style[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [bands, setBands] = useState<ProBudgetBand[]>([]);
  const [langs, setLangs] = useState<WorkLanguage[]>([]);
  const [styleIds, setStyleIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([fetchRegistration(), ideasApi.styles()])
      .then(([s, list]) => {
        if (!active) return;
        setBands(s.budget_bands);
        setLangs(s.languages);
        setStyleIds(s.style_ids);
        setStyles(list.data);
        setLoaded(true);
      })
      .catch(() => active && setLoadError(true));
    return () => {
      active = false;
    };
  }, [attempt]);

  async function save() {
    setSaving(true);
    setFailed(false);
    try {
      await api.request('/professionals/me/preferences', {
        method: 'PUT',
        body: { budget_bands: bands, languages: langs, style_ids: styleIds },
        schema: RegistrationState,
      });
      if (edit) {
        toast('Saved');
        router.back();
        return;
      }
      await saveStep('P-04');
      router.push('/onboarding/pro/services');
    } catch (err) {
      const problem = saveProblem(err);
      if (problem.kind === 'rate') rate.start(problem.minutes);
      else if (problem.kind === 'session') {
        await forget();
        router.replace('/sign-in');
      } else setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  const frame = {
    progress: edit ? undefined : { step: 3, label: 'Your projects' },
    appBarTitle: edit ? 'Your work' : undefined,
  };
  const head = (
    <Stack gap={8}>
      <Text variant="title1" accessibilityRole="header">
        What work do you take?
      </Text>
      <Text variant="small" tone="secondary">
        Homeowners filter by budget, language and style. Everything here is self-declared.
      </Text>
    </Stack>
  );

  if (loadError) {
    return (
      <ProScreen {...frame}>
        {head}
        <ErrorState
          title="We couldn't load this step"
          message="Try again."
          onRetry={() => {
            setLoadError(false);
            setAttempt((a) => a + 1);
          }}
        />
      </ProScreen>
    );
  }

  const reason = !loaded
    ? 'Loading'
    : offline
      ? OFFLINE_SAVE
      : rate.limited
        ? `You can save again in ${rate.minutes} ${rate.minutes === 1 ? 'minute' : 'minutes'}.`
        : bands.length === 0
          ? 'Choose at least one budget.'
          : langs.length === 0
            ? 'Choose at least one language.'
            : null;

  return (
    <ProScreen
      {...frame}
      footer={
        <StepAction
          label={edit ? 'Save' : 'Save and continue'}
          loading={saving}
          disabled={!!reason}
          reason={reason}
          onPress={() => void save()}
        />
      }
    >
      <Stack gap={24}>
        {failed ? (
          <Banner
            tone="danger"
            urgent
            title="We couldn't save. Your choices are still selected. Try again."
            action={
              <Button
                label="Try again"
                variant="secondary"
                size="sm"
                fullWidth={false}
                onPress={() => void save()}
              />
            }
          />
        ) : null}
        {rate.limited ? (
          <Banner
            tone="warning"
            title={`You've made a lot of changes in a short time. Try again in ${rate.minutes} ${rate.minutes === 1 ? 'minute' : 'minutes'}.`}
          />
        ) : null}
        {head}
        {!loaded ? (
          <Bones label="Loading">
            {[62, 48, 70, 40, 56].map((w) => (
              <Bone key={w} width={`${w}%`} height={space[12] + space[2]} />
            ))}
          </Bones>
        ) : (
          <Stack gap={24}>
            <Group title="Project budgets you take" hint="Choose one or more.">
              {BUDGET_BANDS.map((b, i) => (
                <Item key={b.id} first={i === 0}>
                  <CheckRow
                    label={b.label}
                    checked={bands.includes(b.id)}
                    disabled={saving}
                    onPress={() => setBands(toggled(bands, b.id))}
                  />
                </Item>
              ))}
            </Group>
            <Group title="Languages you work in" hint="Choose one or more.">
              {LANGUAGES.map((l, i) => (
                <Item key={l.id} first={i === 0}>
                  <CheckRow
                    label={l.label}
                    checked={langs.includes(l.id)}
                    disabled={saving}
                    onPress={() => setLangs(toggled(langs, l.id))}
                  />
                </Item>
              ))}
            </Group>
            {styles.length > 0 ? (
              <Group
                title="Styles you work in"
                hint={`Optional. Up to ${MAX_STYLE_TAGS}; ${styleIds.length} chosen.`}
              >
                {styles.map((s, i) => {
                  const on = styleIds.includes(s.id);
                  return (
                    <Item key={s.id} first={i === 0}>
                      <CheckRow
                        label={s.name}
                        checked={on}
                        disabled={saving || (!on && styleIds.length >= MAX_STYLE_TAGS)}
                        onPress={() => setStyleIds(toggled(styleIds, s.id, MAX_STYLE_TAGS))}
                      />
                    </Item>
                  );
                })}
              </Group>
            ) : null}
          </Stack>
        )}
      </Stack>
    </ProScreen>
  );
}

function Group({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <Stack gap={8}>
      <Text variant="title3" accessibilityRole="header">
        {title}
      </Text>
      <Text variant="small" tone="secondary" accessibilityLiveRegion="polite">
        {hint}
      </Text>
      <View style={s.box} accessibilityRole="list" accessibilityLabel={title}>
        {children}
      </View>
    </Stack>
  );
}

function Item({ first, children }: { first: boolean; children: React.ReactNode }) {
  return (
    <View>
      {first ? null : <Divider />}
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  box: {
    borderWidth: size.hairline,
    borderColor: color.borderDefault,
    borderRadius: radius.tile,
    backgroundColor: color.surfaceRaised,
    paddingHorizontal: space[16],
  },
});
