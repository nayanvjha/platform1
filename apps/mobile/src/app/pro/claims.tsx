import type { ClaimKind, ProfessionalClaim, ProfessionalClaimList } from '@tatva/contracts';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { StatusPill } from '@/components/Display';
import { BottomSheet, useToast } from '@/components/Overlays';
import { Bone, Bones } from '@/components/pro/parts';
import { professionalOnly } from '@/components/pro/professionalOnly';
import { ProScreen } from '@/components/pro/ProScreen';
import { Banner, ErrorState, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { ApiError } from '@/lib/api';
import { failureMessage, pickImage, uploadFile } from '@/lib/upload';
import { useFeatures } from '@/lib/features';
import {
  claimsOn,
  fetchClaims,
  KIND,
  ORDER,
  putClaim,
  stateOf,
  valueProblem,
} from '@/lib/pro-claims';
import { OwnsOfflineNotice } from '@/lib/screen-offline';
import { color, radius, space } from '@/theme';

type Editing = { kind: ClaimKind; current: ProfessionalClaim | null };

const ICON = {
  success: 'status-success',
  info: 'status-pending',
  warning: 'status-attention',
  danger: 'status-danger',
  neutral: 'status-not-started',
} as const;

/**
 * HZ-03 SCR-62: the professional's claims, each with its evidence state in words ("Verified by
 * Tatva on 12 Dec 2026", "Submitted, waiting for Tatva", "Self-declared", "Not provided", "Not
 * accepted" with the reason in plain words) and its next step. Only Tatva staff verify; here a
 * professional declares a claim or submits it for checking. Offline the list is read only.
 * Behind `mvx_pro_claims`.
 */
// TODO(UX-03): replace the local states with the shared states kit once it lands.
function ClaimsScreen() {
  const on = claimsOn(useFeatures());
  const offline = useOffline();
  const toast = useToast();
  const [data, setData] = useState<ProfessionalClaimList | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [gone, setGone] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // HZ-03 evidence: a photo of the document, kept on the claim for the staff check (never public).
  const [evidence, setEvidence] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const reading = useRef(false);

  const load = useCallback(() => {
    if (!on || reading.current) return;
    reading.current = true;
    fetchClaims()
      .then((d) => {
        setData(d);
        setFailed(null);
      })
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 404) setGone(true);
        else setFailed(e);
      })
      .finally(() => {
        reading.current = false;
      });
  }, [on]);
  useFocusEffect(load);

  const open = (kind: ClaimKind, current: ProfessionalClaim | null) => {
    setEditing({ kind, current });
    setValue(current?.value ?? '');
    setError(null);
    setEvidence(null);
  };

  async function attach(source: 'library' | 'camera') {
    if (uploading) return;
    setError(null);
    try {
      const picked = await pickImage(source);
      if (picked === 'denied') {
        setError('Allow the camera in Settings to take a photo.');
        return;
      }
      if (!picked) return;
      setUploading(true);
      const up = await uploadFile(picked, 'verification');
      setEvidence(up.fileId);
      toast('Photo attached');
    } catch (e) {
      setError(failureMessage(e));
    } finally {
      setUploading(false);
    }
  }

  async function save(submit: boolean) {
    if (!editing) return;
    const v =
      editing.kind === 'gstin' || editing.kind === 'coa'
        ? value.trim().toUpperCase()
        : value.trim();
    const problem = valueProblem(editing.kind, v);
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    try {
      setData(
        await putClaim({
          ...(editing.current ? { id: editing.current.id } : {}),
          kind: editing.kind,
          value: v,
          submit,
          ...(evidence ? { evidence_file_id: evidence } : {}),
        }),
      );
      setEditing(null);
      toast(submit ? 'Sent to Tatva for checking' : 'Saved as self-declared');
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === 'VALIDATION_FAILED'
          ? 'Check this value.'
          : e instanceof ApiError && e.code === 'RATE_LIMITED'
            ? 'You have sent this claim back 3 times in 30 days. Try again later.'
            : "Couldn't save. Try again in a moment.",
      );
    } finally {
      setSaving(false);
    }
  }

  const required = new Set(data?.required ?? []);
  const kinds = [...ORDER].sort((a, b) => Number(required.has(b)) - Number(required.has(a)));

  const row = (kind: ClaimKind, c: ProfessionalClaim | null) => {
    const s = stateOf(c);
    const meta = KIND[kind];
    const editable = c?.state !== 'verified' || !meta.multi;
    return (
      <View key={c?.id ?? `${kind}-empty`} style={styles.row} accessible={false}>
        <View>
          <Text variant="body">
            {meta.title}
            {required.has(kind) ? ' (required for your trade)' : ''}
          </Text>
          {c ? (
            <Text variant="small" tone="secondary">
              {c.value}
            </Text>
          ) : null}
        </View>
        {/* Under the title, never beside it: "Verified by Tatva on ..." is wide enough to leave the title no room. */}
        <View style={styles.status} testID={`claim-status-${kind}`}>
          <StatusPill tone={s.tone} icon={ICON[s.tone]} label={s.word} />
        </View>
        {c?.evidence_file_id ? (
          <Text variant="small" tone="secondary">
            Document photo attached
          </Text>
        ) : null}
        {s.reason ? (
          <Text variant="small" accessibilityLiveRegion="polite">
            {s.reason}
          </Text>
        ) : null}
        {editable && (s.next || c?.state === 'verified' || c?.state === 'submitted') ? (
          <View style={styles.actions}>
            <Button
              label={s.next ?? 'Change'}
              variant={s.next ? 'secondary' : 'tertiary'}
              size="sm"
              fullWidth={false}
              disabled={offline}
              reason={offline ? 'You are offline. Changes open once you reconnect.' : undefined}
              onPress={() => open(kind, c)}
            />
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <ProScreen appBarTitle="Your claims">
      {!on || gone ? (
        <ErrorState
          variant="page"
          title="Not available yet"
          message="Claims are not switched on for your account."
        />
      ) : failed && !data ? (
        <ErrorState
          variant="page"
          title="Couldn't load your claims"
          message={offline ? 'You are offline. Connect and try again.' : 'Try again in a moment.'}
          error={failed}
          onRetry={load}
          // The app's strip would say saved work is showing, and here nothing was saved.
          action={offline ? <OwnsOfflineNotice /> : undefined}
        />
      ) : !data ? (
        <Bones label="Loading your claims">
          {ORDER.map((k) => (
            <Bone key={k} height={space[48] + space[16]} />
          ))}
        </Bones>
      ) : (
        <View style={styles.column}>
          <Text variant="body" tone="secondary">
            Only Tatva staff can verify a claim. Clients see verified claims as checked by Tatva
            staff, and the rest as self-declared by you. A claim Tatva did not accept is not shown
            until staff have checked it again.
          </Text>
          {offline ? (
            <>
              <OwnsOfflineNotice />
              <Banner tone="info" title="You are offline. Your claims are read only for now." />
            </>
          ) : null}
          {kinds.map((kind) => {
            const mine = data.claims.filter((c) => c.kind === kind);
            const meta = KIND[kind];
            return (
              <View key={kind} style={styles.group}>
                {mine.length === 0 ? row(kind, null) : mine.map((c) => row(kind, c))}
                {meta.multi && mine.length > 0 ? (
                  <Button
                    label={`Add another ${meta.title.toLowerCase()}`}
                    variant="tertiary"
                    size="sm"
                    fullWidth={false}
                    disabled={offline}
                    onPress={() => open(kind, null)}
                  />
                ) : null}
              </View>
            );
          })}
        </View>
      )}
      <BottomSheet
        visible={editing !== null}
        onClose={() => setEditing(null)}
        title={editing ? KIND[editing.kind].title : ''}
        footer={
          <View style={styles.sheetActions}>
            <Button
              label="Submit for checking"
              loading={saving}
              disabled={saving || uploading || offline}
              onPress={() => void save(true)}
            />
            <Button
              label="Save as self-declared"
              variant="secondary"
              disabled={saving || offline}
              onPress={() => void save(false)}
            />
          </View>
        }
      >
        {editing ? (
          <View style={styles.sheet}>
            <TextField
              label={KIND[editing.kind].field}
              placeholder={KIND[editing.kind].placeholder}
              value={value}
              onChangeText={(t) => {
                setValue(t);
                setError(null);
              }}
              keyboardType={KIND[editing.kind].keyboard}
              autoCapitalize={
                editing.kind === 'gstin' || editing.kind === 'coa' ? 'characters' : 'sentences'
              }
              error={error ?? undefined}
              autoFocus
            />
            <View style={styles.evidence}>
              <Text variant="label">Photo of the document (optional)</Text>
              <Text variant="small" tone="secondary" accessibilityLiveRegion="polite">
                {uploading
                  ? 'Uploading and checking the photo...'
                  : evidence || editing.current?.evidence_file_id
                    ? 'A photo is attached. Only Tatva staff can open it.'
                    : 'Add a clear photo of the certificate or letter. Only Tatva staff can open it.'}
              </Text>
              <View style={styles.evidenceRow}>
                <Button
                  label="Choose a photo"
                  variant="secondary"
                  size="sm"
                  fullWidth={false}
                  loading={uploading}
                  disabled={offline}
                  reason={offline ? 'You are offline. Connect to add a photo.' : undefined}
                  onPress={() => void attach('library')}
                />
                <Button
                  label="Take a photo"
                  variant="secondary"
                  size="sm"
                  fullWidth={false}
                  disabled={offline || uploading}
                  onPress={() => void attach('camera')}
                />
              </View>
            </View>
            <Text variant="small" tone="secondary">
              {editing.current?.state === 'verified'
                ? 'Changing a verified value hides its badge until Tatva staff check it again.'
                : 'Tatva staff check a submitted claim against the documents in your verification. Your documents are never shown to clients.'}
            </Text>
          </View>
        ) : null}
      </BottomSheet>
    </ProScreen>
  );
}

const styles = StyleSheet.create({
  evidence: { gap: space[8] },
  evidenceRow: { flexDirection: 'row', gap: space[8] },
  column: { gap: space[16], paddingVertical: space[16] },
  group: { gap: space[8] },
  row: {
    gap: space[8],
    padding: space[16],
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.borderSubtle,
    backgroundColor: color.surfaceCard,
  },
  actions: { flexDirection: 'row' },
  status: { alignItems: 'flex-start' },
  sheet: { gap: space[12] },
  sheetActions: { gap: space[8] },
});

export default professionalOnly('Your claims', claimsOn, ClaimsScreen);
