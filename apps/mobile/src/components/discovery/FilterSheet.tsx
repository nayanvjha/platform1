import {
  DIRECTORY_BUDGET_LABEL,
  DIRECTORY_LANGUAGE_LABEL,
  type CategoryRef,
  type LocalityRef,
  type ProBudgetBand,
  type WorkLanguage,
} from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { color, size, space } from '@/theme';
import { Button } from '../Button';
import { Radio } from '../Choice';
import { FilterChip } from '../Display';
import { BottomSheet } from '../Overlays';
import { SearchField } from '../SearchField';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { ANYWHERE, FILTERS } from './copy';
import { DirectoryFilters, SavedSearches } from './DirectoryFilters';
import { NO_FILTERS, type Experience, type Filters, type LiveCount } from '@/lib/discovery';
import { featureOn, useFeatures } from '@/lib/features';

/** HZ-06: the directory v2 filter groups (shown only while `mvx_directory_v2` is on). */
const BANDS = Object.keys(DIRECTORY_BUDGET_LABEL) as ProBudgetBand[];
const LANGS = Object.keys(DIRECTORY_LANGUAGE_LABEL) as WorkLanguage[];
const REPLIES = [null, 24, 48] as const;

/** A homeowner can pick up to five areas at once (DISCOVERY-003, 08 §2.4 `locality_ids`). */
export const AREA_LIMIT = 5;
/** The areas shown before "Show all areas" (the sheet draws one row of chips). */
export const AREAS_FOLDED = 6;
export const EXPERIENCE = [null, 3, 5, 10] as const;

export { NO_FILTERS };
export type { Experience, Filters };

/** The live count under the filters (H-31 filter sheet), from `useLiveCount`. */
export type FilterCount = LiveCount;

/**
 * The filter sheet (H-31, 08.2): trade (one), area (up to five, "Anywhere in Gurugram" clears
 * the others), experience (Any, 3+, 5+, 10+). Controlled: the screen owns the draft and the count.
 * The button says the live count; it is disabled while counting, at zero and offline, and says
 * "Show results" when the count could not be fetched (applying still works).
 */
export function FilterSheet({
  visible,
  onClose,
  trades,
  areas,
  draft,
  onChange,
  count,
  onApply,
  ratingFilter,
  signedIn = false,
}: {
  visible: boolean;
  onClose: () => void;
  trades: readonly CategoryRef[];
  areas: readonly LocalityRef[];
  draft: Filters;
  onChange: (next: Filters) => void;
  count: FilterCount;
  onApply: () => void;
  ratingFilter?: boolean;
  signedIn?: boolean;
}) {
  const [allAreas, setAllAreas] = useState(false);
  const [query, setQuery] = useState('');
  const atLimit = draft.localityIds.length >= AREA_LIMIT;
  const q = query.trim().toLowerCase();
  const shownAreas = allAreas
    ? areas.filter((a) => !q || a.name.toLowerCase().includes(q))
    : areas.slice(0, AREAS_FOLDED);
  const v2 = featureOn(useFeatures(), 'mvx_directory_v2');
  const [pin, setPin] = useState(draft.pincode ?? '');
  // The sheet opens on the screen's draft; a pincode removed from the chips clears here too.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (visible) setPin(draft.pincode ?? '');
    // Only on opening: typing keeps its own partial value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  const pinProblem = pin && !/^[1-9][0-9]{5}$/.test(pin) ? 'Enter a six-digit pincode.' : null;
  const dirty =
    draft.categoryId !== null ||
    draft.localityIds.length > 0 ||
    draft.minYears !== null ||
    !!draft.budgetBand ||
    (draft.languages?.length ?? 0) > 0 ||
    !!draft.respondsWithin ||
    !!draft.pincode ||
    (draft.styleIds?.length ?? 0) > 0 ||
    !!draft.minRating ||
    !!draft.matchSaved;
  const toggleLanguage = (l: WorkLanguage) => {
    const now = draft.languages ?? [];
    onChange({ ...draft, languages: now.includes(l) ? now.filter((x) => x !== l) : [...now, l] });
  };

  const toggleArea = (id: string) => {
    const on = draft.localityIds.includes(id);
    if (!on && atLimit) return;
    onChange({
      ...draft,
      localityIds: on ? draft.localityIds.filter((x) => x !== id) : [...draft.localityIds, id],
    });
  };

  const button = (() => {
    switch (count.state) {
      case 'counting':
        return <Button label={FILTERS.counting} onPress={onApply} disabled loading />;
      case 'offline':
        return (
          <Button label={FILTERS.counting} onPress={onApply} disabled reason={FILTERS.offline} />
        );
      case 'failed':
        return <Button label={FILTERS.countFailed} onPress={onApply} />;
      case 'ready':
        return count.total === 0 ? (
          <View style={styles.footer}>
            <Text variant="small" tone="secondary" accessibilityLiveRegion="polite">
              {FILTERS.zeroAdvice(draft)}
            </Text>
            <Button label={FILTERS.none} onPress={onApply} disabled />
          </View>
        ) : (
          <Button label={FILTERS.show(count.total)} onPress={onApply} />
        );
    }
  })();

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={FILTERS.title}
      tabletPanel
      footer={button}
    >
      <View style={styles.clear}>
        <Button
          label={FILTERS.clearAll}
          variant="tertiary"
          size="md"
          fullWidth={false}
          disabled={!dirty}
          onPress={() => {
            setPin('');
            onChange(NO_FILTERS);
          }}
        />
      </View>

      <Group title={FILTERS.trade}>
        <View style={styles.chips} accessibilityRole="radiogroup">
          {trades.map((t) => (
            <FilterChip
              key={t.id}
              single
              label={t.name}
              selected={draft.categoryId === t.id}
              onPress={() =>
                onChange({ ...draft, categoryId: draft.categoryId === t.id ? null : t.id })
              }
            />
          ))}
        </View>
      </Group>

      <Group title={FILTERS.area}>
        <View style={styles.limit}>
          {atLimit ? (
            <Icon name="status-warning" size={size.iconSm} color={color.warningText} />
          ) : null}
          <Text
            variant="caption"
            style={{ color: atLimit ? color.warningText : color.textTertiary }}
          >
            {FILTERS.areaLimit}
          </Text>
        </View>
        {allAreas ? (
          <SearchField
            value={query}
            onChangeText={setQuery}
            label="Search areas"
            placeholder="Search areas"
          />
        ) : null}
        <View style={styles.chips}>
          <FilterChip
            label={ANYWHERE}
            selected={draft.localityIds.length === 0}
            onPress={() => onChange({ ...draft, localityIds: [] })}
          />
          {shownAreas.map((a) => (
            <FilterChip
              key={a.id}
              label={a.name}
              selected={draft.localityIds.includes(a.id)}
              onPress={() => toggleArea(a.id)}
            />
          ))}
        </View>
        {!allAreas && areas.length > AREAS_FOLDED ? (
          <Button
            label={FILTERS.showAllAreas}
            variant="tertiary"
            size="md"
            fullWidth={false}
            onPress={() => setAllAreas(true)}
          />
        ) : null}
      </Group>

      {v2 ? (
        <>
          <Group title="Budget">
            <View style={styles.chips} accessibilityRole="radiogroup">
              {BANDS.map((b) => (
                <FilterChip
                  key={b}
                  single
                  label={DIRECTORY_BUDGET_LABEL[b]}
                  selected={draft.budgetBand === b}
                  onPress={() =>
                    onChange({ ...draft, budgetBand: draft.budgetBand === b ? null : b })
                  }
                />
              ))}
            </View>
          </Group>
          <Group title="Language">
            <View style={styles.chips}>
              {LANGS.map((l) => (
                <FilterChip
                  key={l}
                  label={DIRECTORY_LANGUAGE_LABEL[l]}
                  selected={draft.languages?.includes(l) ?? false}
                  onPress={() => toggleLanguage(l)}
                />
              ))}
            </View>
          </Group>
          <Group title="Replies">
            <View accessibilityRole="radiogroup">
              {REPLIES.map((h) => (
                <Radio
                  key={h ?? 'any'}
                  label={h === null ? FILTERS.any : `Usually replies within ${h} hours`}
                  selected={(draft.respondsWithin ?? null) === h}
                  onSelect={() => onChange({ ...draft, respondsWithin: h })}
                />
              ))}
            </View>
            <Text variant="caption" tone="tertiary">
              Measured from 10 or more replies. Professionals without enough replies are left out.
            </Text>
          </Group>
          <Group title="Your pincode">
            <TextField
              label="Pincode"
              placeholder="Six digits, for example 122001"
              keyboardType="number-pad"
              maxLength={6}
              value={pin}
              error={pinProblem ?? undefined}
              onChangeText={(t) => {
                const digits = t.replace(/[^0-9]/g, '');
                setPin(digits);
                onChange({
                  ...draft,
                  pincode: /^[1-9][0-9]{5}$/.test(digits) ? digits : null,
                });
              }}
            />
          </Group>
          <DirectoryFilters
            visible={visible}
            draft={draft}
            onChange={onChange}
            ratingFilter={ratingFilter}
            signedIn={signedIn}
          />
        </>
      ) : null}

      <Group title={FILTERS.experience}>
        <View accessibilityRole="radiogroup">
          {EXPERIENCE.map((n) => (
            <Radio
              key={n ?? 'any'}
              label={n === null ? FILTERS.any : FILTERS.years(n)}
              selected={draft.minYears === n}
              onSelect={() => onChange({ ...draft, minYears: n })}
            />
          ))}
        </View>
      </Group>

      {v2 ? (
        <SavedSearches visible={visible} draft={draft} onChange={onChange} signedIn={signedIn} />
      ) : null}
    </BottomSheet>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.group}>
      <Text variant="title3" accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  clear: { alignItems: 'flex-end' },
  footer: { gap: space[12] },
  group: { gap: space[12], paddingBottom: space[24] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  limit: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
});
