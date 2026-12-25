import type { Tabs } from 'expo-router';
import { Icon, isFillable, type IconName } from '@tatva/icons/native';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type ViewStyle,
} from 'react-native';
import type { EdgeInsets } from 'react-native-safe-area-context';
import { tabPressedAgain } from '@/lib/tab-top';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { color, FONT, motion, radius, size, space, TAB_LABEL_MAX_SCALE, typography } from '@/theme';
import { Badge } from './Display';
import { SHELL } from './nav/shell-copy';

type BarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

/**
 * Tab icon. The bronze mark over the item shows the active tab, the icon darkens and, for a name with a filled drawing, fills (G-02, icon spec
 * section 6: never colour alone).
 */
export function TabIcon({
  icon,
  focused,
  badge = 0,
}: {
  icon: IconName;
  focused: boolean;
  /** Messages: conversations with unread for the active role, "9+" above nine (51.12). */
  badge?: number;
}) {
  return (
    <View style={styles.iconWrap}>
      {isFillable(icon) ? (
        <Icon
          name={icon}
          filled={focused}
          size={size.iconLg}
          color={focused ? color.textPrimary : color.textSecondary}
        />
      ) : (
        <Icon
          name={icon}
          size={size.iconLg}
          color={focused ? color.textPrimary : color.textSecondary}
        />
      )}
      {badge > 0 ? (
        <View style={styles.badge} testID="tab-badge">
          <Badge count={badge} cap={9} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * SMC-16 (3a.4): the centre Create. Outlined (Atelier Refined): the filled button belongs to the
 * screen above the bar, one per view.
 */
export function CreateTabIcon() {
  return (
    <View style={styles.create} testID="create-disc">
      <Icon name="add" size={size.iconMd} color={color.textPrimary} />
    </View>
  );
}

/**
 * Tab label: caption 500, one line. It scales with the system text size up to 115 percent (13
 * becomes 15) and stops (mobile foundations, QA Q33 default); on the narrowest phones it shrinks
 * a little to fit its slot rather than truncate. The full label is still the accessible name.
 */
export function TabLabel({ children, focused }: { children: string; focused: boolean }) {
  return (
    <Text
      maxFontSizeMultiplier={TAB_LABEL_MAX_SCALE}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.85}
      style={[styles.label, { color: focused ? color.textPrimary : color.textSecondary }]}
    >
      {children}
    </Text>
  );
}

/** expo-router marks a tab hidden with `href: null` as `display: 'none'` (TabsClient). */
export function isTabHidden(style: unknown): boolean {
  return (StyleSheet.flatten(style as ViewStyle) as ViewStyle | undefined)?.display === 'none';
}

/**
 * Bottom bar (05c, approved prototypes; replaces the floating pill of D-TB-01): on the page ground
 * under one hairline, edge to edge, with a short bronze mark that slides to the selected tab. The
 * bar takes its own space at the bottom of the layout, so no screen content sits behind it.
 * Routes, badges and hidden tabs come from the Tabs screens; this only draws them.
 */
export function FloatingTabBar({
  state,
  descriptors,
  navigation,
  insets,
  onCreateTouch,
}: BarProps & { onCreateTouch?: (down: boolean) => void }) {
  const reduce = useReducedMotion();
  const routes = state.routes.filter(
    (r) => !isTabHidden(descriptors[r.key]?.options.tabBarItemStyle),
  );
  const active = routes.findIndex((r) => r.key === state.routes[state.index]?.key);
  const [width, setWidth] = useState(0);
  const slot = routes.length > 0 ? width / routes.length : 0;
  const [x] = useState(() => new Animated.Value(0));
  const placed = useRef(false);

  useEffect(() => {
    if (slot === 0 || active < 0) return;
    const to = active * slot;
    // The first placement and reduced motion jump; a tab change slides (motion.page).
    if (!placed.current || reduce) {
      x.setValue(to);
      placed.current = true;
      return;
    }
    Animated.timing(x, {
      toValue: to,
      duration: motion.page,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [active, slot, reduce, x]);

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

  return (
    <View style={[styles.host, { paddingBottom: barInset(insets) }]}>
      <View style={styles.row} onLayout={onLayout}>
        {slot > 0 && active >= 0 ? (
          <Animated.View
            pointerEvents="none"
            testID="tab-mark"
            style={[styles.markSlot, { width: slot, transform: [{ translateX: x }] }]}
          >
            <View style={styles.mark} />
          </Animated.View>
        ) : null}
        {routes.map((route, i) => {
          const { options } = descriptors[route.key]!;
          // UX-02 FR-6: Create opens a sheet, so it is a button, never a selected tab. Every item
          // says where it sits ("1 of 5") without changing its name.
          const create = route.name === 'create';
          const focused = state.routes[state.index]?.key === route.key;
          const title = typeof options.title === 'string' ? options.title : route.name;
          const onPress = () => {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (event.defaultPrevented) return;
            if (focused) tabPressedAgain(route.name);
            else navigation.navigate(route.name, route.params);
          };
          const onLongPress = () => navigation.emit({ type: 'tabLongPress', target: route.key });
          return (
            <Pressable
              key={route.key}
              accessibilityRole={create ? 'button' : 'tab'}
              accessibilityLabel={options.tabBarAccessibilityLabel ?? title}
              accessibilityState={create ? {} : { selected: focused }}
              accessibilityValue={{ text: SHELL.position(i + 1, routes.length) }}
              testID={options.tabBarButtonTestID}
              onPress={onPress}
              onPressIn={create ? () => onCreateTouch?.(true) : undefined}
              onPressOut={create ? () => onCreateTouch?.(false) : undefined}
              onLongPress={onLongPress}
              style={({ pressed }) => [styles.item, pressed && styles.pressed]}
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
      </View>
    </View>
  );
}

export function tabBarOptions() {
  return {
    headerShown: false,
    sceneStyle: { backgroundColor: color.bgPage },
  } as const;
}

/** Under the items: the phone's own inset, with a floor on phones without one. */
function barInset(insets: EdgeInsets): number {
  return Math.max(insets.bottom, space[8]);
}

/** For callers that place things above the bar: the bar's full height at these insets. */
export function tabBarHeight(insets: EdgeInsets): number {
  return size.bottomNav + barInset(insets);
}

const styles = StyleSheet.create({
  host: {
    backgroundColor: color.bgPage,
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
    paddingHorizontal: space[8],
  },
  row: { height: size.bottomNav, flexDirection: 'row' },
  // The mark sits on the hairline itself, centred over the selected item.
  markSlot: { position: 'absolute', top: -size.hairline, left: 0, alignItems: 'center' },
  mark: { width: space[24], height: size.indicator, backgroundColor: color.borderSelected },
  item: {
    flex: 1,
    minHeight: size.target,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[2],
    paddingHorizontal: space[2],
  },
  pressed: { opacity: 0.6 },
  label: { ...typography.caption, fontFamily: FONT.textMedium },
  iconWrap: { alignItems: 'center' },
  create: {
    width: size.target,
    height: space[32],
    // Taller than the other icons: the overhang keeps "Create" on the same line as its neighbours.
    marginVertical: (size.iconLg - space[32]) / 2,
    borderRadius: radius.ctl,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: size.hairline,
    borderColor: color.textPrimary,
  },
  badge: { position: 'absolute', top: -space[4], left: '50%', marginLeft: space[8] },
});
