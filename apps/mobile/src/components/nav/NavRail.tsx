import type { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { tabPressedAgain } from '@/lib/tab-top';
import { color, radius, size, space } from '@/theme';
import { AccountButton } from '../AccountAvatar';
import { isTabHidden, TabLabel } from '../TabBar';
import { SHELL } from './shell-copy';

type BarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

/** Wide enough for labels beside the icons (an iPad in landscape, 3a.6). */
const WIDE = 1024;
const RAIL = { narrow: 80, wide: 240 } as const;

/**
 * SMC-16 (doc 19 section 3a.6): from 768 wide, navigation V3 draws the same tabs as a left rail:
 * Create on top, then the places, the avatar at the foot. The routes are the phone bar's, so state,
 * links and back are shared.
 */
export function NavRail({
  state,
  descriptors,
  navigation,
  insets,
  account,
}: BarProps & { account: string | null }) {
  const wide = useWindowDimensions().width >= WIDE;
  const routes = state.routes.filter(
    (r) => !isTabHidden(descriptors[r.key]?.options.tabBarItemStyle),
  );
  const ordered = [
    ...routes.filter((r) => r.name === 'create'),
    ...routes.filter((r) => r.name !== 'create'),
  ];
  return (
    <View
      testID="nav-rail"
      style={[
        styles.rail,
        { width: wide ? RAIL.wide : RAIL.narrow },
        { paddingTop: insets.top + space[16], paddingBottom: insets.bottom + space[16] },
      ]}
    >
      <ScrollView contentContainerStyle={styles.items}>
        {ordered.map((route, i) => {
          const { options } = descriptors[route.key]!;
          const focused = state.routes[state.index]?.key === route.key;
          const title = typeof options.title === 'string' ? options.title : route.name;
          return (
            <Pressable
              key={route.key}
              accessibilityRole={route.name === 'create' ? 'button' : 'tab'}
              accessibilityLabel={options.tabBarAccessibilityLabel ?? title}
              accessibilityState={route.name === 'create' ? {} : { selected: focused }}
              accessibilityValue={{ text: SHELL.position(i + 1, ordered.length) }}
              onPress={() => {
                const event = navigation.emit({
                  type: 'tabPress',
                  target: route.key,
                  canPreventDefault: true,
                });
                if (event.defaultPrevented) return;
                if (focused) tabPressedAgain(route.name);
                else navigation.navigate(route.name, route.params);
              }}
              style={({ pressed }) => [
                styles.item,
                wide && styles.itemWide,
                focused && styles.focused,
                pressed && styles.pressed,
              ]}
            >
              {options.tabBarIcon?.({
                focused,
                color: focused ? color.textPrimary : color.textSecondary,
                size: size.iconLg,
              })}
              <TabLabel focused={focused}>{title}</TabLabel>
            </Pressable>
          );
        })}
      </ScrollView>
      {account ? <AccountButton name={account} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  rail: {
    alignItems: 'center',
    gap: space[16],
    paddingHorizontal: space[8],
    backgroundColor: color.surfaceRaised,
    borderRightWidth: size.hairline,
    borderRightColor: color.borderSubtle,
  },
  items: { gap: space[8] },
  item: {
    minHeight: size.bottomNav,
    minWidth: size.target,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[2],
    paddingHorizontal: space[4],
    borderRadius: radius.ctl,
  },
  itemWide: { flexDirection: 'row', justifyContent: 'flex-start', gap: space[12] },
  focused: { backgroundColor: color.surfaceSelected },
  pressed: { opacity: 0.6 },
});
