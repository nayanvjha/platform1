import {
  REFERENCE_COPY,
  type CanvasAccessList,
  type CanvasShareRole,
  type ProjectMemberRole,
} from '@tatva/contracts';
import { router } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Share, StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { peopleApi, useRemovals } from '@/lib/canvas/people';
import { formatDay } from '@/lib/dates';
import { featureOn, useFeatures } from '@/lib/features';
import { designerOn } from '../ai-workspace/designer-model';
import { publicUrl } from '@/lib/share';
import { color, space } from '@/theme';
import { Button } from '../Button';
import { Avatar, FilterChip, ListRow, Tag } from '../Display';
import { Banner, ErrorState, Skeleton } from '../States';
import { Text } from '../Text';
import { CanvasSheet } from './CanvasSheet';
import { SHEET_GRID } from './PinnedSheet';
import { COMMENT_WORDS, PEOPLE_WORDS as W } from './comments-copy';

const CHOICES: readonly Exclude<ProjectMemberRole, 'professional'>[] = [
  'editor',
  'commenter',
  'viewer',
];
const LINK_ROLES: readonly CanvasShareRole[] = ['viewer', 'commenter'];
const DAYS = [7, 14, 30] as const;

type Part =
  { at: 'list' } | { at: 'family' } | { at: 'pros' } | { at: 'ask'; id: string; name: string };

/**
 * MB-07 FR-3, FR-4: who can open this moodboard. Tatva sends no message for a family link: it goes to
 * the phone's own share menu. A professional from the shortlist is asked only when the owner says yes
 * here, and gets this one moodboard.
 */
export function PeopleSheet({
  docId,
  title,
  offline,
  onClose,
}: {
  docId: string;
  /** The moodboard's name, for the message with the link. */
  title: string;
  offline: boolean;
  onClose: () => void;
}) {
  const features = useFeatures();
  const [data, setData] = useState<CanvasAccessList | 'failed' | null>(null);
  const [part, setPart] = useState<Part>({ at: 'list' });
  const [changing, setChanging] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [role, setRole] = useState<CanvasShareRole>('viewer');
  const [days, setDays] = useState<number>(7);
  const load = useCallback(
    () =>
      peopleApi.list(docId).then(setData, () =>
        // A list already on the screen stays when asking again fails.
        setData((was) => (was && was !== 'failed' ? was : 'failed')),
      ),
    [docId],
  );
  useEffect(() => {
    void load();
  }, [load, offline]);
  const list = data && data !== 'failed' ? data : null;
  const names = new Map<string, string>(
    (list
      ? [
          ...list.members.map((m) => [m.member_id, m.first_name ?? W.someone]),
          ...list.professionals.map((p) => [p.id, p.name]),
          ...list.links.map((l) => [l.id, W.link(W.roles[l.role])]),
        ]
      : []
    ).flatMap(([k, v]) => (k && v ? [[k, v] as const] : [])),
  );
  const say = (words: string) => {
    setNote(words);
    if (words) AccessibilityInfo.announceForAccessibility(words);
  };
  const removals = useRemovals(
    () => void load(),
    (key) => say(W.notRemoved(names.get(key) ?? W.someone)),
  );
  const drop = (key: string, send: () => Promise<unknown>) => {
    setChanging(null);
    setNote('');
    removals.remove(key, send);
    AccessibilityInfo.announceForAccessibility(W.removed(names.get(key) ?? W.someone));
  };
  const change = async (projectId: string, id: string, to: ProjectMemberRole) => {
    setBusy(true);
    say('');
    try {
      await peopleApi.change(projectId, id, to);
      setChanging(null);
      await load();
    } catch {
      say(W.notChanged);
    } finally {
      setBusy(false);
    }
  };
  const share = async () => {
    setBusy(true);
    say('');
    try {
      const made = await peopleApi.link(docId, role, days);
      const url = publicUrl(`/shared/canvas/${encodeURIComponent(made.token)}`);
      if (!url) throw new Error('no web address');
      setPart({ at: 'list' });
      void load();
      await Share.share({ message: W.shareText(title, url) });
    } catch (e) {
      say(e instanceof ApiError && e.status === 429 ? W.tooMany : W.linkFailed);
    } finally {
      setBusy(false);
    }
  };
  const invite = async (id: string, name: string) => {
    setBusy(true);
    say('');
    try {
      await peopleApi.invite(docId, id, role);
      setPart({ at: 'list' });
      say(W.proSent(name));
      await load();
    } catch (e) {
      say(e instanceof ApiError && e.status === 429 ? W.tooMany : W.proFailed);
    } finally {
      setBusy(false);
    }
  };
  const open = (next: Part, first: CanvasShareRole) => {
    setNote('');
    setChanging(null);
    setRole(first);
    setPart(next);
  };
  const can = !!list?.can_manage && !offline;
  const row = (
    key: string,
    name: string,
    roleWords: string,
    under: string | null,
    remove: (() => Promise<unknown>) | null,
    // Reached through the screen's own words: "Remove", or "Turn off" for a link.
    verb: string,
    more?: ReactNode,
  ) =>
    removals.waiting.includes(key) ? (
      <View key={key} style={styles.person} testID={`removed-${key}`}>
        <Text tone="secondary" style={styles.words}>
          {W.removed(name)}
        </Text>
        <Button
          size="sm"
          variant="secondary"
          fullWidth={false}
          label={W.undo}
          accessibilityLabel={W.undoFor(name)}
          onPress={() => removals.undo(key)}
        />
      </View>
    ) : (
      <View key={key} testID={`person-${key}`}>
        <View style={styles.person}>
          {/* The initials are the person's, not of the words "(you)". */}
          <Avatar name={name.replace(/ \([^)]*\)$/, '')} size="md" />
          <View style={styles.words} accessible>
            <Text variant="label" numberOfLines={1}>
              {name}
            </Text>
            {under ? (
              <Text variant="caption" tone="secondary">
                {under}
              </Text>
            ) : null}
          </View>
          <View>
            <Tag label={roleWords} />
          </View>
          {remove && can ? (
            <Button
              size="sm"
              variant="tertiary"
              fullWidth={false}
              label={more ? W.change : verb}
              accessibilityLabel={more ? W.changeFor(name) : W.removeFor(name)}
              onPress={() =>
                more ? setChanging((was) => (was === key ? null : key)) : drop(key, remove)
              }
            />
          ) : null}
        </View>
        {more && changing === key && can && remove ? (
          <View style={styles.menu}>
            {more}
            <Button
              size="sm"
              variant="destructive"
              fullWidth={false}
              label={W.remove}
              accessibilityLabel={W.removeFor(name)}
              onPress={() => drop(key, remove)}
            />
          </View>
        ) : null}
      </View>
    );

  const roleChips = (
    <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={W.proCan}>
      {LINK_ROLES.map((r) => (
        <FilterChip
          key={r}
          single
          label={W.can[r]}
          selected={role === r}
          onPress={() => setRole(r)}
        />
      ))}
    </View>
  );
  return (
    <CanvasSheet
      visible
      onClose={onClose}
      title={
        part.at === 'family' ? W.family : part.at === 'pros' || part.at === 'ask' ? W.pro : W.title
      }
      opensAt={SHEET_GRID}
      head={
        part.at === 'list' ? undefined : (
          <Button
            size="sm"
            variant="tertiary"
            fullWidth={false}
            icon="back"
            label={W.back}
            onPress={() => open({ at: 'list' }, 'viewer')}
          />
        )
      }
      footer={
        part.at === 'family' ? (
          <Button label={W.share} loading={busy} disabled={!can} onPress={() => void share()} />
        ) : part.at === 'ask' ? (
          <Button
            label={W.proYes}
            loading={busy}
            disabled={!can}
            onPress={() => void invite(part.id, part.name)}
          />
        ) : undefined
      }
    >
      {offline ? <Banner tone="neutral" title={W.offline} /> : null}
      {note ? (
        <Text variant="small" accessibilityLiveRegion="polite">
          {note}
        </Text>
      ) : null}
      {data === null ? (
        <View testID="people-loading">
          <Skeleton preset="avatar" />
          <Skeleton preset="avatar" />
        </View>
      ) : data === 'failed' ? (
        <ErrorState
          title={W.failed}
          message={COMMENT_WORDS.failedBody}
          onRetry={() => {
            setData(null);
            void load();
          }}
        />
      ) : part.at === 'family' ? (
        <>
          <Text tone="secondary">{W.familyBody}</Text>
          {roleChips}
          <Text variant="label">{W.howLong}</Text>
          <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={W.howLong}>
            {DAYS.map((d) => (
              <FilterChip
                key={d}
                single
                label={W.days(d)}
                selected={days === d}
                onPress={() => setDays(d)}
              />
            ))}
          </View>
        </>
      ) : part.at === 'pros' ? (
        <>
          <Text tone="secondary">{data.shortlist.length ? W.proBody : W.proNone}</Text>
          {data.shortlist.map((p) => (
            <ListRow
              key={p.professional_id}
              title={p.name}
              icon="account"
              onPress={() => open({ at: 'ask', id: p.professional_id, name: p.name }, 'commenter')}
            />
          ))}
        </>
      ) : part.at === 'ask' ? (
        <>
          <Text variant="title3" accessibilityRole="header">
            {W.proAsk(part.name)}
          </Text>
          <Text tone="secondary">{W.proBody}</Text>
          <Text>{W.proPhotos}</Text>
          {roleChips}
        </>
      ) : (
        <>
          {can ? (
            <View style={styles.chips}>
              <Button
                size="sm"
                variant="secondary"
                fullWidth={false}
                icon="share"
                label={W.family}
                onPress={() => open({ at: 'family' }, 'viewer')}
              />
              {data.project_id ? (
                <Button
                  size="sm"
                  variant="secondary"
                  fullWidth={false}
                  icon="people"
                  label={W.pro}
                  onPress={() => open({ at: 'pros' }, 'commenter')}
                />
              ) : null}
            </View>
          ) : data.can_manage ? null : (
            <Text tone="secondary">{W.ownerOnly}</Text>
          )}
          {list?.can_manage && featureOn(features, 'mvx_ai_references') && designerOn(features) ? (
            <Button
              size="sm"
              variant="secondary"
              fullWidth={false}
              icon="ai"
              label={REFERENCE_COPY.useMoodboard}
              disabled={offline}
              onPress={() => {
                onClose();
                router.push({ pathname: '/ai/designer', params: { moodboard: docId } });
              }}
              testID="moodboard-redesign"
            />
          ) : null}
          <View>
            <Text variant="caption" tone="secondary">
              {data.project_id ? W.whole : W.noProject}
            </Text>
            {data.members.map((m, i) => {
              const name = m.first_name ?? W.someone;
              const id = m.member_id;
              const project = data.project_id;
              return row(
                id ?? `owner-${i}`,
                m.you ? W.you(name) : name,
                W.roles[m.role],
                m.pending ? W.waiting : null,
                id && project && !m.you ? () => peopleApi.removeMember(project, id) : null,
                W.remove,
                id && project ? (
                  <View
                    style={styles.chips}
                    accessibilityRole="radiogroup"
                    accessibilityLabel={W.changeFor(name)}
                  >
                    {CHOICES.map((r) => (
                      <FilterChip
                        key={r}
                        single
                        label={W.roles[r]}
                        selected={m.role === r}
                        disabled={busy}
                        onPress={() => m.role !== r && void change(project, id, r)}
                      />
                    ))}
                  </View>
                ) : undefined,
              );
            })}
          </View>
          {data.professionals.length ? (
            <View>
              <Text variant="caption" tone="secondary">
                {W.only}
              </Text>
              {data.professionals.map((p) =>
                row(
                  p.id,
                  p.name,
                  W.roles[p.role],
                  W.ends(formatDay(p.expires_at)),
                  () => peopleApi.stop(p.id),
                  W.remove,
                ),
              )}
            </View>
          ) : null}
          {data.links.length ? (
            <View>
              <Text variant="caption" tone="secondary">
                {W.links}
              </Text>
              {data.links.map((l) =>
                row(
                  l.id,
                  W.link(W.roles[l.role]),
                  W.roles[l.role],
                  W.ends(formatDay(l.expires_at)),
                  () => peopleApi.stop(l.id),
                  W.stopLink,
                ),
              )}
            </View>
          ) : null}
        </>
      )}
    </CanvasSheet>
  );
}

const styles = StyleSheet.create({
  person: {
    minHeight: space[64],
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: color.borderSubtle,
  },
  words: { flex: 1, minWidth: 0 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  menu: { gap: space[12], paddingVertical: space[12] },
});
