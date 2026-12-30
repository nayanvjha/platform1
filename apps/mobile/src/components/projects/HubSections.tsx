import type {
  HomeProjectActivity,
  BrainEvidence,
  ProjectAssetList,
  ProjectBrain,
} from '@tatva/contracts';
import type { IconName } from '@tatva/icons/native';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { formatDay } from '@/lib/dates';
import { localised, useLocale } from '@/lib/i18n';
import { assetMeta, assetRoute, KIND_ICON } from '@/lib/project-spine';
import { color, size, space } from '@/theme';
import { Button } from '../Button';
import { ListRow, StatusPill } from '../Display';
import { Text } from '../Text';
import { ActivityRow } from './HomeActivityScreen';
import { ACTIVITY_COPY, activityActor } from './home-activity-copy';
import { isPicture, ProjectPictures } from './ProjectPictures';
import { BRAIN_COPY, DecisionFact, RoomFact } from './ProjectBrainSheet';
import { projectActivityHref, projectHref } from '@/lib/project-routes';
import { factWords } from '@/lib/journey-words';

/** 023: the overview's own words for the parts it shows a little of. */
export const SECTIONS = localised({
  en: {
    count: (title: string, n: number) => `${title}, ${n}`,
    openBrain: 'Open the Project Brain',
    allDecisions: 'See all decisions',
    issued: 'Issued drawings',
    issuedBy: (who: string, day: string) => `Issued by ${who}, ${day}`,
    revision: (title: string, letter: string) => `${title}, revision ${letter}`,
    plan: 'Plan',
    items: 'Saved to this project',
    allItems: (n: number) => `See all ${n}`,
    allRooms: 'See all rooms',
  },
  hi: {
    openBrain: 'Project Brain खोलें',
    allDecisions: 'सब फ़ैसले देखें',
    issued: 'जारी ड्रॉइंग',
    issuedBy: (who: string, day: string) => `${who} की ओर से जारी, ${day}`,
    revision: (title: string, letter: string) => `${title}, संशोधन ${letter}`,
    plan: 'नक्शा',
    items: 'इस प्रोजेक्ट में सहेजा गया',
    allItems: (n: number) => `सभी ${n} देखें`,
    allRooms: 'सब कमरे देखें',
  },
});

/** Where a fact came from, by shape as well as by word, so it never rests on colour. */
const EVIDENCE_ICON: Record<BrainEvidence, IconName> = {
  verified_source: 'status-success',
  project_provided: 'project',
  calculated: 'estimate',
  inferred: 'help',
  generated: 'ai',
};
const SHOWN = 3;
/** Two rows of pictures. The page asks for as many (`HUB_ITEMS`). */
export const HUB_ITEMS = 4;

function Section({
  title,
  count,
  testID,
  more,
  children,
}: {
  title: string;
  count: number;
  testID: string;
  more?: { label: string; spoken?: string; onPress: () => void };
  children: ReactNode;
}) {
  return (
    <View style={styles.section} testID={testID}>
      <View style={styles.head}>
        <Text
          variant="title2"
          accessibilityRole="header"
          accessibilityLabel={SECTIONS.count(title, count)}
        >
          {title}
        </Text>
        <Text variant="small" tone="tertiary" importantForAccessibility="no">
          {String(count)}
        </Text>
      </View>
      {children}
      {more ? (
        <Button
          label={more.label}
          accessibilityLabel={more.spoken}
          variant="tertiary"
          onPress={more.onPress}
          testID={`${testID}-more`}
        />
      ) : null}
    </View>
  );
}

/** 023: what the project knows, each with where it came from. The sheet holds the rest. */
export function HubBrain({ brain, onOpen }: { brain: ProjectBrain; onOpen: () => void }) {
  useLocale();
  const facts = [...brain.constraints, ...brain.finishes, ...brain.rooms];
  if (facts.length === 0) return null;
  return (
    <Section
      title={BRAIN_COPY.title}
      count={facts.length}
      testID="project-brain-facts"
      more={{ label: SECTIONS.openBrain, onPress: onOpen }}
    >
      {facts.slice(0, SHOWN).map((f) => (
        <View
          key={f.key}
          style={styles.fact}
          accessible
          accessibilityLabel={[factWords(f.text), f.detail, BRAIN_COPY.evidence[f.evidence]]
            .filter(Boolean)
            .join(BRAIN_COPY.sep)}
        >
          <View style={styles.factWords}>
            <Text variant="body">{factWords(f.text)}</Text>
            {f.detail ? (
              <Text variant="caption" tone="tertiary">
                {f.detail}
              </Text>
            ) : null}
          </View>
          <StatusPill
            tone="neutral"
            icon={EVIDENCE_ICON[f.evidence]}
            label={BRAIN_COPY.evidence[f.evidence]}
          />
        </View>
      ))}
    </Section>
  );
}

/** 023: what a person settled. All of them are in the Brief's Decisions part. */
export function HubDecisions({ brain, onOpen }: { brain: ProjectBrain; onOpen: () => void }) {
  useLocale();
  const all = brain.decisions;
  if (all.length === 0) return null;
  return (
    <Section
      title={BRAIN_COPY.sections.decisions}
      count={all.length}
      testID="project-decisions"
      more={all.length > 2 ? { label: SECTIONS.allDecisions, onPress: onOpen } : undefined}
    >
      {all.slice(0, 2).map((d) => (
        <DecisionFact key={d.key} decision={d} />
      ))}
    </Section>
  );
}

/** 014: the rooms first, for someone the project was shared with to look at. */
export function HubRooms({ brain, onOpen }: { brain: ProjectBrain; onOpen: () => void }) {
  useLocale();
  if (brain.rooms.length === 0) return null;
  return (
    <Section
      title={BRAIN_COPY.sections.rooms}
      count={brain.rooms.length}
      testID="project-rooms"
      more={{ label: SECTIONS.allRooms, onPress: onOpen }}
    >
      {brain.rooms.slice(0, SHOWN + 1).map((r) => (
        <RoomFact key={r.key} room={r} />
      ))}
    </Section>
  );
}

/** 023: the last things that happened. The count is left out: the read brings a page, not a total. */
export function HubActivity({
  feed,
  projectId,
  name,
}: {
  feed: HomeProjectActivity;
  projectId: string;
  name?: string;
}) {
  useLocale();
  if (feed.data.length === 0) return null;
  return (
    <View style={styles.section} testID="project-activity">
      <Text variant="title2" accessibilityRole="header">
        {ACTIVITY_COPY.title}
      </Text>
      {feed.data.slice(0, SHOWN).map((item, i) => (
        <ActivityRow key={item.id} item={item} first={i === 0} when={formatDay(item.at)} />
      ))}
      <Button
        label={ACTIVITY_COPY.seeAll}
        accessibilityLabel={ACTIVITY_COPY.seeAllLabel}
        variant="tertiary"
        onPress={() => router.push(projectActivityHref(projectId, { name: name || undefined }))}
        testID="project-activity-more"
      />
    </View>
  );
}

/** 023: the drawing sets issued from this project's plans, newest first. */
export function HubDrawings({
  feed,
  canOpen,
}: {
  feed: HomeProjectActivity;
  /** The phone's drawings page is on for this person. */
  canOpen: boolean;
}) {
  useLocale();
  const rows = feed.data;
  if (rows.length === 0) return null;
  return (
    <View style={styles.section} testID="project-drawings">
      <Text variant="title2" accessibilityRole="header">
        {SECTIONS.issued}
      </Text>
      {rows.map((d) => {
        const title = d.title ?? SECTIONS.plan;
        const planId = d.plan_id;
        return (
          <ListRow
            key={d.id}
            icon="plan-view"
            title={d.revision ? SECTIONS.revision(title, d.revision) : title}
            supporting={SECTIONS.issuedBy(activityActor(d), formatDay(d.at))}
            onPress={
              canOpen && planId
                ? () => router.push({ pathname: '/plans/drawings/[id]', params: { id: planId } })
                : undefined
            }
            testID={`project-drawing-${d.revision ?? 'set'}`}
          />
        );
      })}
    </View>
  );
}

/** 023: the first things saved to the project, and the way to all of them. */
export function HubItems({ items, projectId }: { items: ProjectAssetList; projectId: string }) {
  useLocale();
  const total = Object.values(items.counts).reduce((a, n) => a + (n ?? 0), 0);
  if (items.data.length === 0) return null;
  const shown = items.data.slice(0, HUB_ITEMS);
  const pictures = shown.filter(isPicture);
  return (
    <Section
      title={SECTIONS.items}
      count={total}
      testID="project-items"
      more={
        total > HUB_ITEMS
          ? {
              label: SECTIONS.allItems(total),
              onPress: () => router.push(projectHref(projectId, { view: 'files' })),
            }
          : undefined
      }
    >
      {pictures.length ? <ProjectPictures assets={pictures} idPrefix="project-item-" /> : null}
      {shown
        .filter((a) => !isPicture(a))
        .map((a) => {
          const to = assetRoute(a);
          return (
            <ListRow
              key={a.id}
              icon={KIND_ICON[a.kind]}
              title={a.title}
              supporting={assetMeta(a)}
              onPress={to ? () => router.push(to) : undefined}
              testID={`project-item-${a.id}`}
            />
          );
        })}
    </Section>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: space[8],
    paddingTop: space[16],
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
  },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: space[8] },
  fact: { gap: space[4], paddingVertical: space[4] },
  factWords: { gap: space[2] },
});
