import { StyleSheet, View } from 'react-native';
import { useAuth } from '@/lib/auth';
import { useFeatures } from '@/lib/features';
import { openSearchPlace, searchPlaces, searchV2On, type SearchPlace } from '@/lib/search-scope';
import { size } from '@/theme';
import { Tabs } from '../Display';
import { SEARCH_SCOPE as C } from './search-scope-copy';

/**
 * PT-06 FR-1: All, Ideas, Professionals, My boards, under the search box of all three search
 * screens. Choosing a scope that lives on this screen (`here`) stays; any other opens its own screen
 * in place of this one with the words typed. Nothing is drawn while `mvx_search_v2` is off.
 */
export function ScopeSwitch(props: {
  value: SearchPlace;
  text: string;
  /** Takes a scope this screen answers itself, and says so. */
  here?: (place: SearchPlace) => boolean;
  /** Off where the screen already has the page gutter. */
  inset?: boolean;
}) {
  return searchV2On(useFeatures()) ? <Switch {...props} /> : null;
}

function Switch({ value, text, here, inset = true }: Parameters<typeof ScopeSwitch>[0]) {
  const signedIn = useAuth().state.kind === 'signed_in';
  const places = searchPlaces(useFeatures(), signedIn);
  // This screen's own scope is not offered (the directory is off), so there is nothing to switch.
  if (!places.includes(value)) return null;
  return (
    <View style={inset ? s.inset : undefined}>
      <Tabs
        label={C.label}
        testID="search-scope"
        tabs={places.map((p) => ({ key: p, label: C.place[p] }))}
        value={value}
        onChange={(p) => {
          if (p !== value && !here?.(p)) openSearchPlace(p, text);
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({ inset: { paddingHorizontal: size.gutter } });
