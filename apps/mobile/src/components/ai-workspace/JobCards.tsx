/*
 * AI-04 part 1 (TATVA-MVP-EXPERIENCE, `mvx_ai_modes`): the job step of "Redesign my room". Plain
 * cards, no images, so a low-end phone draws them at once. The choice is held by the host and saved
 * as existing settings (`applyJob`); nothing here runs or charges.
 */

import { useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { JOB_COPY } from '@tatva/contracts';
import { radius, space } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import {
  DESIGNER_COPY as COPY,
  FURNISH_LEVELS,
  MAIN_JOBS,
  MORE_JOBS,
  type DesignerJob,
  type FurnishLevel,
} from './designer-model';
import { WsButton, WsChips, WsNote, WsText } from './ws-kit';

/**
 * AI-04 (`mvx_ai_modes`): the job step as two large cards (radio items), the reading's suggestion
 * as a question, a warning when Furnish is chosen for a furnished room, the furnishing choice for
 * Furnish, and "More ways" (the photo tools jobs) only while the photo tools are on.
 */
export function JobCards({
  job,
  onJob,
  more,
  suggestion,
  furnishing,
  onFurnishing,
  keep,
}: {
  job: DesignerJob;
  onJob: (j: DesignerJob) => void;
  more: boolean;
  suggestion: 'furnish' | 'redesign' | null;
  furnishing: FurnishLevel;
  onFurnishing: (f: FurnishLevel) => void;
  /** "Keep my furniture" and the "What stays" row (only while the photo tools are on). */
  keep?: { on: boolean; set: (on: boolean) => void } | undefined;
}) {
  const [showMore, setShowMore] = useState((MORE_JOBS as readonly DesignerJob[]).includes(job));
  const [answered, setAnswered] = useState(false);
  const cards: readonly DesignerJob[] = more && showMore ? [...MAIN_JOBS, ...MORE_JOBS] : MAIN_JOBS;
  return (
    <View style={s.stack} accessibilityRole="radiogroup" testID="designer-job-cards">
      {suggestion === 'furnish' && !answered ? (
        <WsNote
          title={COPY.emptyQuestion}
          testID="designer-empty-question"
          action={
            <View style={s.row}>
              <WsButton
                label={COPY.emptyYes}
                small
                testID="designer-empty-yes"
                onPress={() => {
                  setAnswered(true);
                  onJob('furnish');
                }}
              />
              <WsButton
                label={COPY.emptyNo}
                small
                variant="secondary"
                testID="designer-empty-no"
                onPress={() => {
                  setAnswered(true);
                  onJob('redesign');
                }}
              />
            </View>
          }
        />
      ) : null}
      {suggestion === 'redesign' && job === 'furnish' ? (
        <WsNote
          title={COPY.furnishedWarning}
          testID="designer-furnished-warning"
          action={
            <WsButton
              label={COPY.switchToRedesign}
              small
              variant="secondary"
              testID="designer-switch-redesign"
              onPress={() => onJob('redesign')}
            />
          }
        />
      ) : null}
      {cards.map((j) => {
        const selected = j === job;
        return (
          <Pressable
            key={j}
            testID={`designer-job-${j}`}
            accessibilityRole="radio"
            accessibilityState={{ selected, checked: selected }}
            accessibilityLabel={`${COPY.jobs[j].name}. ${COPY.jobs[j].body}`}
            onPress={() => onJob(j)}
            style={[s.card, selected ? s.cardSelected : null]}
          >
            <WsText variant="title3">{COPY.jobs[j].name}</WsText>
            <WsText variant="small" tone="secondary">
              {COPY.jobs[j].body}
            </WsText>
          </Pressable>
        );
      })}
      {more ? (
        <WsButton
          label={showMore ? COPY.fewerWays : COPY.moreWays}
          variant="tertiary"
          expanded={showMore}
          testID="designer-more-ways"
          onPress={() => setShowMore((v) => !v)}
        />
      ) : null}
      {job === 'furnish' ? (
        <WsChips
          testID="designer-furnishing"
          label={COPY.furnishTitle}
          options={FURNISH_LEVELS.map((f) => ({ value: f, label: COPY.furnishLevels[f].name }))}
          value={furnishing}
          onChange={onFurnishing}
        />
      ) : null}
      {job === 'furnish' ? (
        <WsText variant="small" tone="secondary" testID="designer-furnishing-body">
          {COPY.furnishLevels[furnishing].body}
        </WsText>
      ) : null}
      {job === 'redesign' && keep ? (
        <View style={s.stack} testID="designer-keep">
          <View style={s.keepRow}>
            <View style={s.keepWords}>
              <WsText variant="label">{JOB_COPY.keepFurniture}</WsText>
              <WsText variant="small" tone="secondary">
                {keep.on ? JOB_COPY.keepFurnitureOn : JOB_COPY.keepFurnitureOff}
              </WsText>
            </View>
            <Switch
              testID="designer-keep-furniture"
              accessibilityLabel={JOB_COPY.keepFurniture}
              value={keep.on}
              onValueChange={keep.set}
            />
          </View>
          <View
            testID="designer-what-stays"
            accessible
            accessibilityLabel={`${JOB_COPY.whatStaysTitle}: ${JOB_COPY.whatStays.join(', ')}`}
          >
            <WsText variant="label">{JOB_COPY.whatStaysTitle}</WsText>
            <View style={s.stays}>
              {JOB_COPY.whatStays.map((w) => (
                <WsText key={w} variant="small" tone="secondary">
                  {`\u2713 ${w}`}
                </WsText>
              ))}
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  stack: { gap: space[8] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
  card: {
    gap: space[4],
    minHeight: space[96],
    justifyContent: 'center',
    padding: space[16],
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: c.borderSubtle,
    borderRadius: radius.card,
    backgroundColor: c.surfaceCard,
  },
  keepRow: { flexDirection: 'row', alignItems: 'center', gap: space[12], minHeight: space[48] },
  keepWords: { flex: 1, gap: space[2] },
  stays: { flexDirection: 'row', flexWrap: 'wrap', gap: space[12] },
  cardSelected: { borderWidth: 2, borderColor: c.borderSelected },
});
