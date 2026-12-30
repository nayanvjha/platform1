import { Icon } from '@tatva/icons/native';
import type { BudgetBand, HomeProjectDetail, ProBudgetBand } from '@tatva/contracts';
import { budgetChoiceOf } from '@tatva/design';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { localised, useLocale } from '@/lib/i18n';
import { activeWhen } from '@/lib/me-home';
import { color, size, space } from '@/theme';
import { Text } from '../Text';

/** English uses the Brief's own budget words (`BUDGET_CHOICE_LABEL`), so the two pages agree. */
export const HUB = localised({
  en: {
    rooms: 'Rooms',
    budget: 'Budget',
    professional: 'Professional',
    jobs: (n: number) => `Jobs with professionals: ${n}`,
    budgets: {
      budget_friendly: 'Budget-friendly',
      balanced: 'Balanced',
      premium: 'Premium',
      not_chosen: 'Not chosen yet',
    },
    checking: 'Checking',
    bands: {
      under_5l: 'Up to 5 lakh rupees',
      '5_to_15l': '5 to 15 lakh rupees',
      '15_to_40l': '15 to 40 lakh rupees',
      '40l_plus': 'Above 40 lakh rupees',
    } satisfies Record<ProBudgetBand, string>,
    place: (city: string) => `Place: ${city}`,
    sep: '. ',
    copied: 'A copy of this project is in your projects.',
    archived: 'This project is archived. Restore it to change it.',
  },
  hi: {
    rooms: 'कमरे',
    budget: 'बजट',
    professional: 'प्रोफ़ेशनल',
    jobs: (n: number) => `प्रोफ़ेशनल के साथ काम: ${n}`,
    budgets: {
      budget_friendly: 'किफ़ायती',
      balanced: 'संतुलित',
      premium: 'प्रीमियम',
      not_chosen: 'अभी नहीं चुना',
    },
    checking: 'देख रहे हैं',
    bands: {
      under_5l: '5 लाख रुपये तक',
      '5_to_15l': '5 से 15 लाख रुपये',
      '15_to_40l': '15 से 40 लाख रुपये',
      '40l_plus': '40 लाख रुपये से ऊपर',
    } satisfies Record<ProBudgetBand, string>,
    place: (city: string) => `जगह: ${city}`,
    sep: '। ',
    copied: 'इस प्रोजेक्ट की एक कॉपी आपके प्रोजेक्ट में है।',
    archived: 'यह प्रोजेक्ट संग्रह में है। बदलने के लिए इसे वापस लाएँ।',
  },
});

/** The budget the project holds, read as the Project Brain reads it: the answers, then the brief. */
export function projectBudget(d: Pick<HomeProjectDetail, 'requirements' | 'brief'>): BudgetBand {
  return d.requirements?.budget ?? d.brief?.budget ?? 'unknown';
}

/**
 * 004: the place, and three facts in one strip. A fact the project does not hold is left out, not
 * drawn empty; the budget alone says it was not chosen, because its cell is where to choose it.
 */
export function HubSummary({
  detail,
  rooms,
  professional,
  jobs = 0,
  keptBudget = null,
  keptLoading = false,
  role,
  activeAt,
  cover,
  name,
  stages,
  next,
  facts = true,
  onRooms,
  onBudget,
  onProfessional,
}: {
  /** Null while it is read: only the picture and the name show, and nothing is called missing. */
  detail: HomeProjectDetail | null;
  /** Rooms on the current plan; null while unknown. */
  rooms: number | null;
  professional: string | null;
  /** UX-07 section 6: the Jobs in this project that were not cancelled; none says nothing. */
  jobs?: number;
  /** The budget given with a request (`request_brief`), said when the Brief has none of its own. */
  keptBudget?: ProBudgetBand | null;
  /** That budget is still being read, so nothing is said to be missing yet. */
  keptLoading?: boolean;
  /** 023: what this person is here, in words. */
  role: string | null;
  /** When something last happened on the project. */
  activeAt: string;
  /** The project's cover picture; null while the project has none. */
  cover: ReactNode;
  name: string;
  /** The stages with something in them, and the one next step; null where there is none to show. */
  stages: ReactNode;
  next: ReactNode;
  /** False while what stands above the three facts is still on its way: they would move. */
  facts?: boolean;
  onRooms: () => void;
  onBudget: () => void;
  /** Only where the job opens for this person. */
  onProfessional?: () => void;
}) {
  useLocale();
  // At larger text three cells would break a word in two, so they stand one under another.
  const stacked = useWindowDimensions().fontScale > 1.2;
  const chosen = detail ? budgetChoiceOf(projectBudget(detail)) : 'not_chosen';
  const city = detail?.requirements?.city ?? null;
  const active = activeWhen(activeAt);
  const status = [active.charAt(0).toUpperCase() + active.slice(1), role]
    .filter(Boolean)
    .join(HUB.sep);
  const cells = [
    ...(rooms === null
      ? []
      : [{ key: 'rooms', label: HUB.rooms, value: String(rooms), onPress: onRooms }]),
    {
      key: 'budget',
      label: HUB.budget,
      value:
        chosen !== 'not_chosen'
          ? HUB.budgets[chosen]
          : keptBudget
            ? HUB.bands[keptBudget]
            : keptLoading
              ? HUB.checking
              : HUB.budgets.not_chosen,
      onPress: onBudget,
    },
    ...(professional
      ? [
          {
            key: 'professional',
            label: HUB.professional,
            value: professional,
            onPress: onProfessional,
          },
        ]
      : []),
  ];
  return (
    <View style={styles.wrap} testID="hub-summary">
      {/* Prototype 10 (05c): the project's own photograph leads, full width. */}
      {cover}
      <Text variant="title1" accessibilityRole="header" testID="hub-name">
        {name}
      </Text>
      {detail ? (
        <View style={styles.header}>
          <View
            style={styles.headerWords}
            accessible
            accessibilityLabel={[
              city ? HUB.place(city) : null,
              status,
              jobs > 0 ? HUB.jobs(jobs) : null,
            ]
              .filter(Boolean)
              .join(HUB.sep)}
            testID="hub-header"
          >
            {city ? (
              <View style={styles.place}>
                <Icon name="location" size={size.iconSm} color={color.textTertiary} />
                <Text variant="small" tone="secondary">
                  {city}
                </Text>
              </View>
            ) : null}
            <Text variant="small" tone="tertiary">
              {status}
            </Text>
            {jobs > 0 ? (
              <Text variant="small" tone="tertiary" testID="hub-job-count">
                {HUB.jobs(jobs)}
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}
      {stages}
      {next}
      {facts ? (
        <View style={[styles.strip, stacked && styles.stacked]}>
          {cells.map((c, i) => {
            const cell = [
              styles.cell,
              stacked ? styles.cellStacked : null,
              i > 0 && (stacked ? styles.ruleTop : styles.ruleLeft),
            ];
            const words = (
              <>
                <Text variant="caption" tone="tertiary">
                  {c.label}
                </Text>
                <Text variant="label" numberOfLines={2}>
                  {c.value}
                </Text>
              </>
            );
            return c.onPress ? (
              <Pressable
                key={c.key}
                accessibilityRole="button"
                accessibilityLabel={`${c.label}: ${c.value}`}
                onPress={c.onPress}
                style={({ pressed }) => [cell, pressed && styles.pressed]}
                testID={`hub-${c.key}`}
              >
                {words}
              </Pressable>
            ) : (
              <View
                key={c.key}
                accessible
                accessibilityLabel={`${c.label}: ${c.value}`}
                style={cell}
                testID={`hub-${c.key}`}
              >
                {words}
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space[12] },
  header: { flexDirection: 'row', alignItems: 'center', gap: space[12] },
  headerWords: { flex: 1, gap: space[2] },
  place: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  strip: {
    flexDirection: 'row',
    borderTopWidth: size.hairline,
    borderBottomWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
  stacked: { flexDirection: 'column' },
  cell: {
    flex: 1,
    minHeight: size.target,
    justifyContent: 'center',
    gap: space[2],
    paddingVertical: space[12],
    paddingHorizontal: space[8],
  },
  cellStacked: { flex: 0 },
  ruleLeft: { borderLeftWidth: size.hairline, borderLeftColor: color.borderSubtle },
  ruleTop: { borderTopWidth: size.hairline, borderTopColor: color.borderSubtle },
  pressed: { opacity: 0.6 },
});
