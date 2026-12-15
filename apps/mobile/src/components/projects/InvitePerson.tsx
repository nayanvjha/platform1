import type { ProjectMemberRole } from '@tatva/contracts';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { ROLE_LABEL, SPINE_COPY, spineApi } from '@/lib/project-spine';
import { space } from '@/theme';
import { Button } from '../Button';
import { PhoneField } from '../PhoneField';
import { ChoiceChips } from '../project-record/IssueParts';
import { Text } from '../Text';

const ROLES: ProjectMemberRole[] = ['viewer', 'commenter', 'editor', 'professional'];

/** The server's reasons, by code; anything else is the plain "could not". */
const REFUSED: Record<string, string> = {
  PLAN_INVITE_OWN_NUMBER: SPINE_COPY.inviteOwn,
  PLAN_MEMBER_EXISTS: SPINE_COPY.inviteAlready,
  MEMBER_LIMIT_REACHED: SPINE_COPY.inviteFull,
};

export function inviteError(e: unknown): string {
  return (e instanceof ApiError && REFUSED[e.code]) || SPINE_COPY.inviteFailed;
}

/**
 * The owner invites someone to a home project by mobile number, as the web project page does. The
 * person sees the invitation in their own projects when they sign in with that number; nothing is
 * sent to the phone, so the words never say a message went out.
 */
export function InvitePerson({
  projectId,
  onInvited,
}: {
  projectId: string;
  onInvited: () => void;
}) {
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<ProjectMemberRole>('viewer');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const send = async () => {
    setBusy(true);
    setError(null);
    setDone(false);
    try {
      await spineApi.invite(projectId, { phone, role });
      setPhone('');
      setDone(true);
      onInvited();
    } catch (e) {
      setError(inviteError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.box} testID="invite-person">
      <Text variant="label">{SPINE_COPY.invitePerson}</Text>
      <PhoneField
        value={phone}
        onChangeText={(v) => {
          setPhone(v);
          setError(null);
        }}
        error={error}
        testID="invite-phone"
      />
      <ChoiceChips
        label={SPINE_COPY.inviteRole}
        value={role}
        onChange={setRole}
        options={ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))}
        testID="invite-role"
      />
      <Button
        label={SPINE_COPY.invite}
        variant="secondary"
        loading={busy}
        loadingLabel={SPINE_COPY.inviting}
        disabled={phone.length !== 10}
        onPress={() => void send()}
      />
      {done ? (
        <Text variant="small" tone="secondary" accessibilityLiveRegion="polite">
          {SPINE_COPY.inviteDone}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ box: { gap: space[12], paddingTop: space[16] } });
