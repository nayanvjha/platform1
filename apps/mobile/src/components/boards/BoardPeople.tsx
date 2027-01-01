import { BOARD_MEMBERS_MAX, type BoardMemberRole, type BoardMembers } from '@tatva/contracts';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { keepBoardPeople, keptBoardPeople } from '@/lib/board-people';
import { boardsApi } from '@/lib/boards';
import { publicUrl, shareLink } from '@/lib/share';
import { space } from '@/theme';
import { Button } from '../Button';
import { Avatar, FilterChip, ListRow } from '../Display';
import { Dialog, useToast } from '../Overlays';
import { Banner, Skeleton } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { BoardPrivacyControl } from './BoardPrivacyControl';

/** PT-05 copy (PROPOSED). Roles are said in words, never as icons alone. */
export const PEOPLE = {
  title: 'People on this board',
  intro: 'Invite family to plan together. Only people you invite can see this board.',
  role: {
    owner: 'Owner',
    editor: 'Can edit',
    commenter: 'Can comment',
    viewer: 'Can view',
  } as Record<BoardMemberRole | 'owner', string>,
  invited: 'Invited',
  professional: 'Professional',
  inviteFamily: 'Invite family',
  phone: 'Their phone number',
  invite: 'Send invitation',
  sent: 'Invitation sent. They will see it when they open Tatva.',
  badPhone: 'Check the phone number.',
  full: `A board can have ${BOARD_MEMBERS_MAX} people, including you.`,
  failed: "Couldn't load the people on this board.",
  retry: 'Try again',
  remove: (name: string) => `Remove ${name}`,
  removeTitle: (name: string) => `Remove ${name} from this board?`,
  removeBody: 'They can no longer open it. What they added stays. You can invite them again.',
  removing: 'Removing',
  removed: (name: string) => `${name} was removed from this board.`,
  offline: 'Connect to invite or change who can see this board.',
  addDesigner: 'Add your designer',
  addDesignerHint: 'Pick a professional you already talk to. They see only this board.',
  noDesigners: 'Start a conversation with a professional first, then add them here.',
  addAs: 'Add as collaborator',
  designerAdded: (name: string) => `${name} was invited to this board.`,
  copyLink: 'Share a view-only link',
  linkHint:
    'Anyone with the link can view this board for 7 days. Making a new link stops the old one.',
  linkTitle: 'A board',
  seeAdded: 'See what the family added',
  seeAddedHint: 'The board with who added each item, and what happened lately.',
} as const;

/** A professional is asked for their view, so theirs starts at `commenter` (the server's rule). */
const FAMILY_ROLES: readonly BoardMemberRole[] = ['viewer', 'commenter', 'editor'];
const PRO_ROLES = ['commenter', 'editor'] as const;

/** A professional from the owner's conversations, for "Add your designer" (FR-3). */
export interface DesignerChoice {
  professionalId: string;
  name: string;
}

/**
 * PT-05 (`mvx_board_collab`): the board's people on its Share screen. The owner sees everyone with
 * their role in words, invites family by phone number with a role, changes a role and removes a
 * person; a collaborator sees the active members only. The invitation always answers "sent", so the
 * screen never says whether a number has an account. TODO(UX-03): states kit.
 */
export function BoardPeople({
  boardId,
  offline,
  designers = [],
  boardName = PEOPLE.linkTitle,
}: {
  boardId: string;
  offline: boolean;
  /** Professionals from the owner's conversations (FR-3: never a search of everyone). */
  designers?: readonly DesignerChoice[];
  boardName?: string;
}) {
  const toast = useToast();
  // At large text the remove button goes under the choices, so the person's role is not squeezed.
  const under = useWindowDimensions().fontScale >= 1.2;
  const [data, setData] = useState<BoardMembers | null>(
    () => keptBoardPeople(boardId)?.people ?? null,
  );
  const [failed, setFailed] = useState(false);
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<BoardMemberRole>('editor');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [designer, setDesigner] = useState<string | null>(null);
  const [designerRole, setDesignerRole] = useState<'commenter' | 'editor'>('commenter');
  const [linking, setLinking] = useState(false);
  const [leaving, setLeaving] = useState<{ userId: string; name: string } | null>(null);
  const [removing, setRemoving] = useState(false);
  const [privacyTick, setPrivacyTick] = useState(0);

  // Each read is asked for by bumping `tick`; the effect only sets state once the read answers.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let active = true;
    // Opened without its board page: who can see it is asked for at the same time, and both are
    // drawn together, so the choices do not push the invitation form down when they arrive.
    const privacy = keptBoardPeople(boardId)?.privacy
      ? null
      : boardsApi.privacy(boardId).then(
          (p) => {
            if (active) keepBoardPeople(boardId, { privacy: p });
          },
          () => undefined,
        );
    boardsApi.members(boardId).then(
      async (value) => {
        if (value.viewer_role === 'owner') await privacy;
        if (!active) return;
        keepBoardPeople(boardId, { people: value });
        setData(value);
        setFailed(false);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [boardId, tick]);
  const load = () => setTick((t) => t + 1);

  const owner = data?.viewer_role === 'owner';

  async function invite() {
    setSending(true);
    setError(null);
    try {
      await boardsApi.inviteMember(boardId, { phone: phone.trim(), role });
      setPhone('');
      toast(PEOPLE.sent);
      load();
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 409
          ? PEOPLE.full
          : err instanceof ApiError && err.status === 400
            ? PEOPLE.badPhone
            : PEOPLE.failed,
      );
    } finally {
      setSending(false);
    }
  }

  async function addDesigner() {
    const pick = designers.find((d) => d.professionalId === designer);
    if (!pick) return;
    setSending(true);
    try {
      await boardsApi.inviteMember(boardId, {
        professional_id: pick.professionalId,
        role: designerRole,
      });
      toast(PEOPLE.designerAdded(pick.name));
      setDesigner(null);
      load();
    } catch (err) {
      toast(err instanceof ApiError && err.status === 409 ? PEOPLE.full : PEOPLE.failed);
    } finally {
      setSending(false);
    }
  }

  async function shareViewLink() {
    setLinking(true);
    try {
      const link = await boardsApi.createInviteLink(boardId);
      // A web address can be tapped in any chat app; its page opens the board in this app.
      const url = publicUrl(`/shared/board/${link.token}`) ?? `tatva://boards/join/${link.token}`;
      await shareLink(boardName, url).catch(() => false);
      setPrivacyTick((t) => t + 1);
    } catch {
      toast(PEOPLE.failed);
    } finally {
      setLinking(false);
    }
  }

  async function changeRole(userId: string, next: BoardMemberRole) {
    try {
      setData(await boardsApi.changeMemberRole(boardId, userId, next));
    } catch {
      toast(PEOPLE.failed);
    }
  }

  async function remove(userId: string, name: string) {
    setRemoving(true);
    try {
      await boardsApi.removeMember(boardId, userId);
      toast(PEOPLE.removed(name));
      load();
    } catch {
      toast(PEOPLE.failed);
    } finally {
      setRemoving(false);
      setLeaving(null);
    }
  }

  if (failed) {
    return (
      <Banner
        tone="danger"
        title={PEOPLE.failed}
        action={
          <Button
            label={PEOPLE.retry}
            variant="tertiary"
            size="sm"
            fullWidth={false}
            onPress={load}
          />
        }
      />
    );
  }
  if (!data) {
    // Its place is held, so the page is whole at once and nothing below it moves.
    return (
      <View style={styles.wrap} testID="board-people-loading">
        <Text variant="eyebrow" tone="tertiary" accessibilityRole="header">
          {PEOPLE.title}
        </Text>
        <Skeleton preset="row" />
        <Skeleton preset="row" />
      </View>
    );
  }

  return (
    <View style={styles.wrap} testID="board-people">
      <Text variant="eyebrow" tone="tertiary" accessibilityRole="header">
        {PEOPLE.title}
      </Text>
      {owner ? (
        <Text variant="small" tone="secondary">
          {PEOPLE.intro}
        </Text>
      ) : null}
      {data.members.map((m) => {
        const words = [
          PEOPLE.role[m.role],
          ...(m.status === 'invited' ? [PEOPLE.invited] : []),
          ...(m.is_professional ? [PEOPLE.professional] : []),
        ].join(', ');
        const editable = owner && m.role !== 'owner';
        const removeButton = (
          <Button
            label={PEOPLE.remove(m.name)}
            variant="tertiary"
            size="sm"
            fullWidth={false}
            disabled={offline}
            onPress={() => setLeaving({ userId: m.user_id, name: m.name })}
          />
        );
        return (
          <View key={m.user_id} style={styles.person}>
            <ListRow
              title={m.name}
              supporting={words}
              leading={<Avatar name={m.name} size="sm" />}
              accessibilityLabel={`${m.name}, ${words}`}
              trailing={editable && !under ? removeButton : undefined}
              testID={`board-person-${m.user_id}`}
            />
            {editable ? (
              <View style={styles.chips} accessibilityRole="radiogroup">
                {(m.is_professional ? PRO_ROLES : FAMILY_ROLES).map((r) => {
                  const now = m.role === r;
                  return (
                    <FilterChip
                      key={r}
                      label={PEOPLE.role[r]}
                      selected={now}
                      disabled={offline}
                      onPress={() => (now ? undefined : void changeRole(m.user_id, r))}
                    />
                  );
                })}
              </View>
            ) : null}
            {editable && under ? removeButton : null}
          </View>
        );
      })}
      <Dialog
        visible={leaving !== null}
        title={leaving ? PEOPLE.removeTitle(leaving.name) : ''}
        body={PEOPLE.removeBody}
        confirmLabel={leaving ? PEOPLE.remove(leaving.name) : ''}
        submittingLabel={PEOPLE.removing}
        submitting={removing}
        destructive
        onCancel={() => setLeaving(null)}
        onConfirm={() => {
          if (leaving) void remove(leaving.userId, leaving.name);
        }}
      />
      {owner && data.members.length > 1 ? (
        <ListRow
          title={PEOPLE.seeAdded}
          supporting={PEOPLE.seeAddedHint}
          onPress={() => router.push({ pathname: '/boards/member/[id]', params: { id: boardId } })}
          testID="board-people-see-added"
        />
      ) : null}
      {owner ? (
        <View style={styles.invite}>
          <BoardPrivacyControl
            boardId={boardId}
            offline={offline}
            onShareLink={shareViewLink}
            refreshKey={privacyTick + tick}
          />
          <Text variant="label">{PEOPLE.inviteFamily}</Text>
          {offline ? <Banner tone="warning" title={PEOPLE.offline} /> : null}
          <TextField
            label={PEOPLE.phone}
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            error={error}
            editable={!sending}
            testID="board-people-phone"
          />
          <View style={styles.chips} accessibilityRole="radiogroup">
            {FAMILY_ROLES.map((r) => (
              <FilterChip
                key={r}
                label={PEOPLE.role[r]}
                selected={role === r}
                disabled={offline}
                onPress={() => setRole(r)}
                testID={`board-people-role-${r}`}
              />
            ))}
          </View>
          <Button
            label={PEOPLE.invite}
            loading={sending}
            disabled={offline || phone.trim().length < 6}
            reason={offline ? PEOPLE.offline : undefined}
            onPress={() => void invite()}
            testID="board-people-invite"
          />
          <Text variant="label">{PEOPLE.addDesigner}</Text>
          <Text variant="small" tone="secondary">
            {designers.length > 0 ? PEOPLE.addDesignerHint : PEOPLE.noDesigners}
          </Text>
          {designers.length > 0 ? (
            <>
              <View style={styles.chips} accessibilityRole="radiogroup">
                {designers.map((d) => (
                  <FilterChip
                    key={d.professionalId}
                    label={d.name}
                    selected={designer === d.professionalId}
                    disabled={offline}
                    onPress={() => setDesigner(d.professionalId)}
                    testID={`board-people-designer-${d.professionalId}`}
                  />
                ))}
              </View>
              <View style={styles.chips} accessibilityRole="radiogroup">
                {PRO_ROLES.map((r) => (
                  <FilterChip
                    key={r}
                    label={PEOPLE.role[r]}
                    selected={designerRole === r}
                    disabled={offline}
                    onPress={() => setDesignerRole(r)}
                    testID={`board-people-designer-role-${r}`}
                  />
                ))}
              </View>
              <Button
                label={PEOPLE.addAs}
                variant="secondary"
                loading={sending}
                disabled={offline || !designer}
                onPress={() => void addDesigner()}
                testID="board-people-add-designer"
              />
            </>
          ) : null}
          <Text variant="small" tone="secondary">
            {PEOPLE.linkHint}
          </Text>
          <Button
            label={PEOPLE.copyLink}
            variant="tertiary"
            loading={linking}
            disabled={offline}
            onPress={() => void shareViewLink()}
            testID="board-people-link"
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space[8] },
  person: { gap: space[4] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  invite: { gap: space[8], paddingTop: space[8] },
});
