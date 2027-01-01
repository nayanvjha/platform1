import {
  SAVED_SEARCH_LIMIT,
  SAVED_SEARCH_NAME_MAX,
  SavedSearch,
  SavedSearchList,
  type DirectoryMinRating,
  type SpineProject,
  type Style,
} from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { space } from '@/theme';
import { api, ApiError } from '@/lib/api';
import { NoContent } from '@/lib/auth';
import { directoryBody, fromSavedQuery, NO_FILTERS, type Filters } from '@/lib/discovery';
import { featureOn, useFeatures } from '@/lib/features';
import { ideasApi } from '@/lib/ideas';
import { spineApi } from '@/lib/project-spine';
import { Button } from '../Button';
import { Checkbox, Radio } from '../Choice';
import { FilterChip } from '../Display';
import { Text } from '../Text';
import { TextField } from '../TextField';

/** At most three styles in one search (the server's limit). */
export const STYLE_LIMIT = 3;
const RATINGS: (DirectoryMinRating | null)[] = [null, 3, 4, 4.5];

/**
 * HZ-06 directory v2: style, rating, "Match my saved ideas" and saved searches, inside the filter
 * sheet. Rating shows only while reviews are on and somebody has enough of them; the last two only
 * to a signed-in member.
 */
export function DirectoryFilters({
  visible,
  draft,
  onChange,
  ratingFilter,
  signedIn,
}: {
  visible: boolean;
  draft: Filters;
  onChange: (next: Filters) => void;
  /** The server's word on whether a rating filter would find anyone; unknown offers it. */
  ratingFilter?: boolean;
  signedIn: boolean;
}) {
  const features = useFeatures();
  const rating = featureOn(features, 'mvx_reviews') && ratingFilter !== false;
  const [styles_, setStyles] = useState<Style[]>([]);
  useEffect(() => {
    if (!visible) return;
    let live = true;
    void (async () => {
      try {
        const r = await ideasApi.styles();
        if (live) setStyles(r.data);
      } catch {
        // No style list: the group is left out; the other filters still work.
      }
    })();
    return () => {
      live = false;
    };
  }, [visible]);
  const picked = draft.styleIds ?? [];
  return (
    <>
      {styles_.length > 0 ? (
        <Group title="Style">
          <View style={css.chips}>
            {styles_.map((s) => (
              <FilterChip
                key={s.id}
                label={s.name}
                selected={picked.includes(s.id)}
                onPress={() =>
                  onChange({
                    ...draft,
                    styleIds: picked.includes(s.id)
                      ? picked.filter((x) => x !== s.id)
                      : picked.length < STYLE_LIMIT
                        ? [...picked, s.id]
                        : picked,
                  })
                }
              />
            ))}
          </View>
        </Group>
      ) : null}
      {rating ? (
        <Group title="Rating">
          <View accessibilityRole="radiogroup">
            {RATINGS.map((n) => (
              <Radio
                key={n ?? 'any'}
                label={n === null ? 'Any rating' : `Rated ${n} or more`}
                selected={(draft.minRating ?? null) === n}
                onSelect={() => onChange({ ...draft, minRating: n })}
              />
            ))}
          </View>
          {draft.minRating ? (
            <Checkbox
              label="Include new professionals"
              description="Those with fewer than 3 reviews"
              checked={!!draft.includeNew}
              onChange={(includeNew) => onChange({ ...draft, includeNew })}
            />
          ) : null}
        </Group>
      ) : null}
      {signedIn ? (
        <Checkbox
          label="Match my saved ideas"
          description="Professionals closer to what you saved come first within the same trade match."
          checked={!!draft.matchSaved}
          onChange={(matchSaved) => onChange({ ...draft, matchSaved })}
        />
      ) : null}
    </>
  );
}

/** Kept searches: the last group of the sheet, after every filter. A member's only, by its switch. */
export function SavedSearches({
  signedIn,
  ...rest
}: {
  visible: boolean;
  draft: Filters;
  onChange: (next: Filters) => void;
  signedIn: boolean;
}) {
  const on = featureOn(useFeatures(), 'mvx_saved_searches');
  return signedIn && on ? <KeptSearches {...rest} /> : null;
}

function KeptSearches({
  visible,
  draft,
  onChange,
}: {
  visible: boolean;
  draft: Filters;
  onChange: (next: Filters) => void;
}) {
  const [saved, setSaved] = useState<SavedSearch[] | null>(null);
  const [name, setName] = useState('');
  /** The member's own projects; empty while projects are off or cannot be read. */
  const [projects, setProjects] = useState<SpineProject[]>([]);
  const [project, setProject] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!visible) return;
    let live = true;
    api
      .request('/me/saved-searches?include=project', { schema: SavedSearchList })
      .then((r) => live && setSaved(r.searches))
      .catch(() => live && setProblem('Could not load your saved searches.'));
    void (async () => {
      try {
        const r = await spineApi.projects();
        if (live) setProjects(r.data.filter((p) => p.role === 'owner' && p.invite_id === null));
      } catch {
        // No project list: a search is saved without one.
      }
    })();
    return () => {
      live = false;
    };
  }, [visible]);
  const save = async () => {
    if (busy || !name.trim()) return;
    setBusy(true);
    setProblem(null);
    try {
      const made = await api.request('/me/saved-searches', {
        method: 'POST',
        body: {
          name: name.trim(),
          // The city belongs to the project, not to a kept search.
          query: directoryBody(null, { ...draft, city: null }),
          ...(project ? { home_project_id: project } : {}),
        },
        schema: SavedSearch,
      });
      setSaved((s) => [made, ...(s ?? [])]);
      setName('');
      setProject(null);
    } catch (e) {
      setProblem(
        e instanceof ApiError && e.status === 409
          ? `You can keep ${SAVED_SEARCH_LIMIT} searches. Delete one first.`
          : 'Could not save this search. Try again.',
      );
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id: string) => {
    try {
      await api.request(`/me/saved-searches/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        schema: NoContent,
      });
      setSaved((s) => (s ?? []).filter((x) => x.id !== id));
    } catch {
      setProblem('Could not delete that search. Try again.');
    }
  };
  return (
    <Group title="Saved searches">
      {(saved ?? []).map((s) => (
        <View key={s.id} style={css.row}>
          <View style={css.kept}>
            <Button
              label={s.name}
              variant="tertiary"
              size="sm"
              fullWidth={false}
              accessibilityLabel={`Use saved search ${s.name}${s.home_project ? `, for ${s.home_project.name}` : ''}`}
              onPress={() => onChange({ ...NO_FILTERS, ...fromSavedQuery(s.query) })}
            />
            {s.home_project ? (
              <Text variant="caption" tone="secondary" numberOfLines={1}>
                {`For ${s.home_project.name}`}
              </Text>
            ) : null}
          </View>
          <Button
            label="Delete"
            variant="tertiary"
            size="sm"
            fullWidth={false}
            accessibilityLabel={`Delete saved search ${s.name}`}
            onPress={() => void remove(s.id)}
          />
        </View>
      ))}
      <TextField
        label="Name this search"
        value={name}
        onChangeText={setName}
        maxLength={SAVED_SEARCH_NAME_MAX}
      />
      {projects.length > 0 ? (
        <>
          <Text variant="caption" tone="secondary">
            For a project (optional)
          </Text>
          <View style={css.chips} accessibilityRole="radiogroup">
            {projects.map((p) => (
              <FilterChip
                key={p.id}
                single
                label={p.name}
                selected={project === p.id}
                onPress={() => setProject(project === p.id ? null : p.id)}
              />
            ))}
          </View>
        </>
      ) : null}
      {problem ? (
        <Text variant="caption" tone="secondary" accessibilityLiveRegion="polite">
          {problem}
        </Text>
      ) : null}
      <Button
        label="Save this search"
        variant="secondary"
        size="sm"
        loading={busy}
        disabled={!name.trim()}
        onPress={() => void save()}
      />
    </Group>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={css.group}>
      <Text variant="label" accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

const css = StyleSheet.create({
  group: { gap: space[8] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  kept: { flexShrink: 1, alignItems: 'flex-start' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
