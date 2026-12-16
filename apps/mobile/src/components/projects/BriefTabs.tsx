import type { Approval, BrainFact } from '@tatva/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLoad } from '@/lib/design';
import { localised, useLocale } from '@/lib/i18n';
import { useReloadOnReturn } from '@/lib/reload-on-return';
import { requirementSentence } from '@/lib/requirement-words';
import { color, size, space } from '@/theme';
import { Button } from '../Button';
import { ListRow, Tabs } from '../Display';
import { Banner, Skeleton, useOffline } from '../States';
import { Text } from '../Text';
import { BriefEditSheet } from './BriefEditSheet';
import { BRAIN_COPY, brainApi, DecisionFact, Fact, RoomFact } from './ProjectBrainSheet';

/**
 * 029, 116: the brief's five parts. The design names the tabs and draws only "Asked", so the other
 * four show records the project already holds: Rooms, Budget and Decisions are the same facts the
 * Project Brain reads, and Board is the boards saved to the project. Nothing here is a new record.
 */
export type BriefTab = 'asked' | 'rooms' | 'budget' | 'decisions' | 'board';

/** A board saved to the project: its id and the name it was given. */
export interface ProjectBoard {
  id: string;
  title: string;
}

/** Hindi is 116's own wording; it needs a native speaker's review before it is switched on. */
export const BRIEF_TABS = localised({
  en: {
    label: 'Parts of the brief',
    tabs: {
      asked: 'Asked',
      rooms: 'Rooms',
      budget: 'Budget',
      decisions: 'Decisions',
      board: 'Board',
    } satisfies Record<BriefTab, string>,
    roomsOn: (title: string, version: number) => `From ${title}, version ${version}`,
    roomsNone: 'No rooms yet. They show here once this project has a plan.',
    roomsOpen: 'Open the rooms',
    budget: 'Budget',
    budgetNone: 'No budget given yet.',
    budgetAdd: 'Add a budget',
    budgetChange: 'Change the budget',
    limits: 'What else the plan works within',
    decisions: 'Decisions',
    decisionsNone: 'Nothing decided yet. What you confirm or approve is listed here.',
    approvals: 'Approvals',
    boards: 'Saved to this project',
    loadFailed: 'This could not be loaded. Try again.',
    offline: 'You are offline. Connect to see this.',
    tryAgain: 'Try again',
  } as const,
  hi: {
    label: 'ज़रूरतों के हिस्से',
    tabs: {
      asked: 'माँगा गया',
      rooms: 'कमरे',
      budget: 'बजट',
      decisions: 'फ़ैसले',
      board: 'बोर्ड',
    },
    roomsOn: (title: string, version: number) => `${title} से, संस्करण ${version}`,
    roomsNone: 'अभी कोई कमरा नहीं है। प्रोजेक्ट का नक्शा बनने पर कमरे यहाँ दिखेंगे।',
    roomsOpen: 'कमरे खोलें',
    budget: 'बजट',
    budgetNone: 'अभी बजट नहीं बताया गया।',
    budgetAdd: 'बजट जोड़ें',
    budgetChange: 'बजट बदलें',
    limits: 'नक्शा और किन बातों में बँधा है',
    decisions: 'फ़ैसले',
    decisionsNone: 'अभी कुछ तय नहीं हुआ। आप जो पक्का या मंज़ूर करेंगे, वह यहाँ दिखेगा।',
    approvals: 'मंज़ूरियाँ',
    boards: 'इस प्रोजेक्ट में सहेजे गए',
    loadFailed: 'यह नहीं खुल सका। फिर कोशिश करें।',
    offline: 'आप ऑफ़लाइन हैं। इसे देखने के लिए इंटरनेट से जुड़ें।',
    tryAgain: 'फिर कोशिश करें',
  },
});

/** The tabs this project has: Board only when a board is saved to it, as the mode bar does. */
export function briefTabs(boards: ProjectBoard[] | null): BriefTab[] {
  const tabs: BriefTab[] = ['asked', 'rooms', 'budget', 'decisions'];
  return boards?.length ? [...tabs, 'board'] : tabs;
}

/** The strip under the bar. It does not scroll away with the page. */
export function BriefTabStrip({
  value,
  boards,
  onChange,
}: {
  value: BriefTab;
  boards: ProjectBoard[] | null;
  onChange: (tab: BriefTab) => void;
}) {
  useLocale();
  return (
    <View style={styles.strip}>
      <Tabs
        label={BRIEF_TABS.label}
        testID="brief-tab"
        tabs={briefTabs(boards).map((key) => ({ key, label: BRIEF_TABS.tabs[key] }))}
        value={value}
        onChange={onChange}
      />
    </View>
  );
}

function Heading({ children }: { children: string }) {
  return (
    <Text variant="title3" accessibilityRole="header">
      {children}
    </Text>
  );
}

function Facts({ facts }: { facts: BrainFact[] }) {
  return facts.map((f) => (
    <Fact
      key={f.key}
      text={requirementSentence(f.text)}
      lines={[f.detail, BRAIN_COPY.evidence[f.evidence]]}
    />
  ));
}

/** Rooms, Budget and Decisions. Read when one of them is first opened, not with the page. */
export function BriefFacts({
  projectId,
  tab,
  owner,
  onOpenRooms,
  onChanged,
  approvalLine,
}: {
  projectId: string;
  tab: 'rooms' | 'budget' | 'decisions';
  owner: boolean;
  onOpenRooms: () => void;
  /** The owner changed the budget: the project as it is now. */
  onChanged: () => void;
  /** The hub's own words for an approval row, so both read the same. */
  approvalLine: (a: Approval) => { title: string; detail: string };
}) {
  useLocale();
  const offline = useOffline();
  const brain = useLoad(() => brainApi.read(projectId), `hp-brain:${projectId}`);
  useReloadOnReturn(brain.reload);
  const [editing, setEditing] = useState(false);
  const b = brain.data;
  const C = BRIEF_TABS;

  if (!b)
    return brain.error ? (
      <View style={styles.block}>
        <Banner tone="neutral" title={offline ? C.offline : C.loadFailed} />
        <Button label={C.tryAgain} variant="secondary" onPress={brain.reload} />
      </View>
    ) : (
      <Skeleton preset="row" />
    );

  if (tab === 'rooms')
    return (
      <View style={styles.block} testID="brief-body-rooms">
        {b.rooms.length === 0 ? (
          <Text variant="body" tone="secondary">
            {C.roomsNone}
          </Text>
        ) : (
          <>
            {b.plan_title && b.plan_version !== null ? (
              <Text variant="caption" tone="tertiary">
                {C.roomsOn(b.plan_title, b.plan_version)}
              </Text>
            ) : null}
            {b.rooms.map((r) => (
              <RoomFact key={r.key} room={r} />
            ))}
            <Button
              label={C.roomsOpen}
              variant="secondary"
              onPress={onOpenRooms}
              testID="brief-open-rooms"
            />
          </>
        )}
      </View>
    );

  if (tab === 'budget') {
    const given = b.constraints.some((f) => f.key === 'budget');
    const isMoney = (f: BrainFact) => f.key === 'budget' || f.key.startsWith('estimate:');
    const money = b.constraints.filter(isMoney);
    const limits = b.constraints.filter((f) => !isMoney(f));
    return (
      <View style={styles.block} testID="brief-body-budget">
        <Heading>{C.budget}</Heading>
        {given ? null : (
          <Text variant="body" tone="secondary">
            {C.budgetNone}
          </Text>
        )}
        <Facts facts={money} />
        {owner ? (
          <>
            <Button
              label={given ? C.budgetChange : C.budgetAdd}
              variant="secondary"
              onPress={() => setEditing(true)}
              testID="brief-budget-edit"
            />
            <BriefEditSheet
              projectId={projectId}
              target={editing ? { field: 'budget' } : null}
              onClose={() => setEditing(false)}
              onSaved={() => {
                brain.reload();
                onChanged();
              }}
            />
          </>
        ) : null}
        {limits.length ? (
          <>
            <Heading>{C.limits}</Heading>
            <Facts facts={limits} />
          </>
        ) : null}
      </View>
    );
  }

  const approvals = b.approvals ?? [];
  return (
    <View style={styles.block} testID="brief-body-decisions">
      {b.decisions.length === 0 && approvals.length === 0 ? (
        <Text variant="body" tone="secondary">
          {C.decisionsNone}
        </Text>
      ) : null}
      {b.decisions.length ? (
        <>
          <Heading>{C.decisions}</Heading>
          {b.decisions.map((d) => (
            <DecisionFact key={d.key} decision={d} />
          ))}
        </>
      ) : null}
      {approvals.length ? (
        <>
          <Heading>{C.approvals}</Heading>
          {approvals.map((a) => {
            const l = approvalLine(a);
            return <Fact key={a.id} text={l.title} lines={[l.detail]} />;
          })}
        </>
      ) : null}
    </View>
  );
}

/** The boards saved to this project, each opening its own page. */
export function BriefBoards({ boards }: { boards: ProjectBoard[] }) {
  useLocale();
  return (
    <View style={styles.block} testID="brief-body-board">
      <Heading>{BRIEF_TABS.boards}</Heading>
      <View>
        {boards.map((b) => (
          <ListRow
            key={b.id}
            icon="dashboard"
            title={b.title}
            onPress={() => router.push({ pathname: '/boards/[id]', params: { id: b.id } })}
            testID={`brief-board-${b.id}`}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: {
    paddingHorizontal: size.gutter,
    backgroundColor: color.surfaceCard,
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
  block: { gap: space[16] },
});
