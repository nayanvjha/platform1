import { RegistrationState, type TravelLimitKm } from '@tatva/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Divider } from '@/components/Display';
import { Row, Stack } from '@/components/Layout';
import { useToast } from '@/components/Overlays';
import { Bone, Bones, CheckRow, SelectedChip } from '@/components/pro/parts';
import { ProScreen, StepAction } from '@/components/pro/ProScreen';
import { Banner, ErrorState, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { OFFLINE_SAVE, saveProblem, useRateLimit } from '@/lib/pro-onboarding';
import {
  MAX_SERVICE_AREAS,
  TRAVEL_LIMITS,
  fetchRegistration,
  pincodeProblem,
} from '@/lib/pro-registration';
import { color, radius, size, space } from '@/theme';

/**
 * HZ-01 step "Reach" (after P-03, behind `mvx_pro_registration_v2`): pincodes beyond the listed
 * localities (up to 30 areas in all), an optional travel limit and remote consultation. Saves with
 * `PUT /professionals/me/areas`, keeping the localities chosen on P-03. `?from=` is edit mode.
 */
export default function ReachStep() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  const edit = !!from;
  const toast = useToast();
  const offline = useOffline();
  const { forget } = useAuth();
  const rate = useRateLimit();
  const [state, setState] = useState<RegistrationState | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [pincodes, setPincodes] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [draftError, setDraftError] = useState<string | null>(null);
  const [travel, setTravel] = useState<TravelLimitKm | null>(null);
  const [remote, setRemote] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    fetchRegistration()
      .then((s) => {
        if (!active) return;
        setState(s);
        setPincodes(s.pincodes);
        setTravel(s.travel_limit_km);
        setRemote(s.remote_ok);
      })
      .catch(() => active && setLoadError(true));
    return () => {
      active = false;
    };
  }, [attempt]);

  const localityCount = state?.locality_ids.length ?? 0;

  function addPincode() {
    const problem = pincodeProblem(draft, pincodes, localityCount);
    setDraftError(problem);
    if (problem) return;
    setPincodes([...pincodes, draft.trim()]);
    setDraft('');
  }

  async function save() {
    if (!state) return;
    setSaving(true);
    setFailed(false);
    try {
      await api.request('/professionals/me/areas', {
        method: 'PUT',
        body: {
          locality_ids: state.locality_ids,
          pincodes,
          travel_limit_km: travel,
          remote_ok: remote,
        },
        schema: RegistrationState,
      });
      if (edit) {
        toast('Saved');
        router.back();
        return;
      }
      router.push('/onboarding/pro/preferences');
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
    progress: edit ? undefined : { step: 3, label: 'How far you go' },
    appBarTitle: edit ? 'How far you go' : undefined,
  };
  const head = (
    <Stack gap={8}>
      <Text variant="title1" accessibilityRole="header">
        How far do you go?
      </Text>
      <Text variant="small" tone="secondary">
        Homeowners filter by pincode and distance. Add pincodes outside the listed localities.
      </Text>
    </Stack>
  );

  if (loadError) {
    return (
      <ProScreen {...frame}>
        {head}
        <ErrorState
          title="We couldn't load your areas"
          message="Try again."
          onRetry={() => {
            setLoadError(false);
            setAttempt((a) => a + 1);
          }}
        />
      </ProScreen>
    );
  }

  const loading = state === null;
  const areas = localityCount + pincodes.length;
  const reason = loading
    ? 'Loading your areas'
    : offline
      ? OFFLINE_SAVE
      : rate.limited
        ? `You can save again in ${rate.minutes} ${rate.minutes === 1 ? 'minute' : 'minutes'}.`
        : areas === 0
          ? 'No areas yet. Add at least one pincode, or go back and choose a locality.'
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
            title="We couldn't save. What you entered is still here. Try again."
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
        {loading ? (
          <Bones label="Loading your areas">
            {[70, 50, 60].map((w) => (
              <Bone key={w} width={`${w}%`} height={space[12] + space[2]} />
            ))}
          </Bones>
        ) : (
          <Stack gap={24}>
            <Stack gap={12}>
              <Text variant="title3" accessibilityRole="header">
                Pincodes
              </Text>
              <Row gap={8} align="flex-end">
                <View style={styles.flex}>
                  <TextField
                    label="Add a pincode"
                    value={draft}
                    keyboardType="number-pad"
                    maxLength={6}
                    error={draftError}
                    disabled={saving}
                    onChangeText={(t: string) => {
                      setDraft(t.replace(/\D/g, ''));
                      setDraftError(null);
                    }}
                    onSubmitEditing={addPincode}
                  />
                </View>
                <Button
                  label="Add"
                  variant="secondary"
                  size="md"
                  fullWidth={false}
                  disabled={saving || draft.length === 0}
                  onPress={addPincode}
                />
              </Row>
              {pincodes.length > 0 ? (
                <Row gap={8} wrap>
                  {pincodes.map((p) => (
                    <SelectedChip
                      key={p}
                      label={p}
                      disabled={saving}
                      onRemove={() => setPincodes(pincodes.filter((x) => x !== p))}
                    />
                  ))}
                </Row>
              ) : null}
              <Text variant="caption" tone="tertiary" accessibilityLiveRegion="polite">
                {`${areas} of ${MAX_SERVICE_AREAS} areas (${localityCount} ${localityCount === 1 ? 'locality' : 'localities'}, ${pincodes.length} ${pincodes.length === 1 ? 'pincode' : 'pincodes'})`}
              </Text>
            </Stack>

            <Stack gap={8}>
              <Text variant="title3" accessibilityRole="header">
                Travel limit
              </Text>
              <Text variant="small" tone="secondary">
                Optional. How far you travel from your areas for a site visit.
              </Text>
              <View style={styles.box} accessibilityRole="radiogroup">
                {[null, ...TRAVEL_LIMITS].map((km, i) => (
                  <View key={String(km)}>
                    {i > 0 ? <Divider /> : null}
                    <CheckRow
                      label={km === null ? 'No limit set' : `Up to ${km} km`}
                      checked={travel === km}
                      disabled={saving}
                      onPress={() => setTravel(km)}
                    />
                  </View>
                ))}
              </View>
            </Stack>

            <View style={styles.box}>
              <CheckRow
                label="I also consult remotely (video call)"
                checked={remote}
                disabled={saving}
                onPress={() => setRemote(!remote)}
              />
            </View>
          </Stack>
        )}
      </Stack>
    </ProScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  box: {
    borderWidth: size.hairline,
    borderColor: color.borderDefault,
    borderRadius: radius.tile,
    backgroundColor: color.surfaceRaised,
    paddingHorizontal: space[16],
  },
});
