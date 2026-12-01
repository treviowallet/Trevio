import { Image, type ImageSource } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { useEffect, useState } from 'react';
import { Alert, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  AnimatedSvg,
  colors,
  easing,
  GlassSurface,
  PressableScale,
  radius,
  scale,
  screenGutter,
  spacing,
  Text,
  typography,
} from '@/design-system';

type TabConfig = { label: string; icon: ImageSource; iconSize: number };

/** Route name → tab presentation, in Figma menu-bar order. */
const TAB_ORDER = ['index', 'cards', 'transactions', 'spending'] as const;
type TabName = (typeof TAB_ORDER)[number];

const TABS: Record<TabName, TabConfig> = {
  index: { label: 'Início', icon: require('@/assets/icons/home/house.svg'), iconSize: scale(20) },
  cards: {
    label: 'Cartões',
    icon: require('@/assets/icons/home/credit-card.svg'),
    iconSize: scale(24),
  },
  transactions: {
    label: 'Transações',
    icon: require('@/assets/icons/home/receipt.svg'),
    iconSize: scale(24),
  },
  spending: {
    label: 'Gastos',
    icon: require('@/assets/icons/home/chart-donut.svg'),
    iconSize: scale(24),
  },
};

const BAR_HEIGHT = scale(60);
const MAIN_BAR_WIDTH = scale(279);
const BAR_PADDING = spacing.xs;
const INNER_WIDTH = MAIN_BAR_WIDTH - BAR_PADDING * 2;
/** Closed tab width from Figma; shrinks if the tabs wouldn't fit (≥ 44pt hit target). */
const CLOSED_WIDTH_MAX = scale(64);
const CLOSED_WIDTH_MIN = 44;
const TAB_PADDING_X = spacing.sm;
const LABEL_GAP = spacing.xxs;
const ORB = scale(44);

/** One shared curve for the whole bar: calm, decelerating, no overshoot. */
const TAB_MOTION = { duration: 320, easing: easing.out } as const;

/** Total vertical space the tab bar occupies — screens pad their content by this. */
export function useTabBarHeight() {
  const insets = useSafeAreaInsets();
  return BAR_HEIGHT + scale(32) + Math.max(insets.bottom, scale(32));
}

function activeWidth(name: TabName, labelWidth: number) {
  return TAB_PADDING_X * 2 + TABS[name].iconSize + LABEL_GAP + labelWidth;
}

/**
 * Figma "Navigation bar": two floating glass pills over a soft blue glow —
 * the tabs, and the assistant orb on its own.
 *
 * Switching tabs is one continuous motion: the selected tab widens to reveal
 * its label, the others narrow, and the gray pill slides between them. Every
 * width and the pill position derive from the same per-tab progress values,
 * so they always move in lockstep.
 */
export function TabBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();

  const focusedName = state.routes[state.index]?.name as TabName | undefined;

  // Label widths are measured once (hidden row below), so the open width is exact.
  const [labelWidths, setLabelWidths] = useState<Record<TabName, number>>({
    index: scale(34),
    cards: scale(46),
    transactions: scale(70),
    spending: scale(40),
  });

  // Fixed set of tabs → one progress value each (0 inactive … 1 active).
  const p0 = useSharedValue(focusedName === TAB_ORDER[0] ? 1 : 0);
  const p1 = useSharedValue(focusedName === TAB_ORDER[1] ? 1 : 0);
  const p2 = useSharedValue(focusedName === TAB_ORDER[2] ? 1 : 0);
  const p3 = useSharedValue(focusedName === TAB_ORDER[3] ? 1 : 0);
  const progressList = [p0, p1, p2, p3];
  const progress = Object.fromEntries(TAB_ORDER.map((n, i) => [n, progressList[i]!])) as Record<
    TabName,
    SharedValue<number>
  >;

  useEffect(() => {
    const config = reducedMotion ? { duration: 0 } : TAB_MOTION;
    [p0, p1, p2, p3].forEach((p, i) => p.set(withTiming(focusedName === TAB_ORDER[i] ? 1 : 0, config)));
  }, [focusedName, reducedMotion, p0, p1, p2, p3]);

  const openWidths = TAB_ORDER.map((name) => activeWidth(name, labelWidths[name]));
  // Closed tabs share what's left once the widest tab is open.
  const closedWidth = Math.max(
    CLOSED_WIDTH_MIN,
    Math.min(CLOSED_WIDTH_MAX, (INNER_WIDTH - Math.max(...openWidths)) / (TAB_ORDER.length - 1)),
  );

  // The pill: weighted mix of each tab's position/width by its progress.
  const pillStyle = useAnimatedStyle(() => {
    const ps = [p0.get(), p1.get(), p2.get(), p3.get()];
    const widths = ps.map((p, i) => closedWidth + p * (openWidths[i]! - closedWidth));
    const total = widths.reduce((a, b) => a + b, 0);
    const gap = (INNER_WIDTH - total) / (widths.length - 1);
    let cursor = 0;
    let x = 0;
    let w = 0;
    ps.forEach((p, i) => {
      x += p * cursor;
      w += p * widths[i]!;
      cursor += widths[i]! + gap;
    });
    return { transform: [{ translateX: x }], width: w };
  });

  const routesByName = Object.fromEntries(state.routes.map((r) => [r.name, r]));

  return (
    <View
      style={[styles.container, { paddingBottom: Math.max(insets.bottom, scale(32)) }]}
      pointerEvents="box-none"
    >
      <LinearGradient
        colors={['rgba(255,255,255,0)', colors.tabBarGlow]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      <GlassSurface style={styles.mainBar}>
        <View style={styles.track}>
          <Animated.View pointerEvents="none" style={[styles.pill, pillStyle]} />

          {TAB_ORDER.map((name, i) => {
            const route = routesByName[name];
            if (!route) return null;
            const focused = focusedName === name;
            return (
              <TabItem
                key={route.key}
                name={name}
                focused={focused}
                progress={progress[name]}
                closedWidth={closedWidth}
                openWidth={openWidths[i]!}
                labelWidth={labelWidths[name]}
                onPress={() => {
                  if (!focused) navigateToTab(route.key);
                }}
              />
            );
          })}
        </View>

        {/* Hidden measuring row for the labels. */}
        <View style={styles.measure} pointerEvents="none" accessibilityElementsHidden>
          {TAB_ORDER.map((name) => (
            <Text
              key={name}
              variant="caption"
              onLayout={(e: LayoutChangeEvent) => {
                const w = Math.ceil(e.nativeEvent.layout.width);
                setLabelWidths((prev) => (prev[name] === w ? prev : { ...prev, [name]: w }));
              }}
            >
              {TABS[name].label}
            </Text>
          ))}
        </View>
      </GlassSurface>

      <GlassSurface style={styles.orbBar}>
        <PressableScale
          accessibilityLabel="Uno, assistente da Trevio"
          pressedScale={0.9}
          onPress={() => Alert.alert('Em breve', 'O Uno ainda não está disponível.')}
        >
          {/* Uno, the mascot: calm idle loop (looks around, blinks, breathes). */}
          <AnimatedSvg source={require('@/assets/animations/uno-mascot.svg')} style={styles.orb} />
        </PressableScale>
      </GlassSurface>
    </View>
  );
}

type TabItemProps = {
  name: TabName;
  focused: boolean;
  progress: SharedValue<number>;
  closedWidth: number;
  openWidth: number;
  labelWidth: number;
  onPress: () => void;
};

function TabItem({
  name,
  focused,
  progress,
  closedWidth,
  openWidth,
  labelWidth,
  onPress,
}: TabItemProps) {
  const config = TABS[name];

  const itemStyle = useAnimatedStyle(() => ({
    width: closedWidth + progress.get() * (openWidth - closedWidth),
  }));
  // The label slot opens with the tab, keeping the icon centered when closed.
  const labelSlotStyle = useAnimatedStyle(() => ({
    width: progress.get() * (LABEL_GAP + labelWidth),
    opacity: progress.get(),
  }));
  const activeIconStyle = useAnimatedStyle(() => ({ opacity: progress.get() }));

  return (
    <Animated.View style={[styles.item, itemStyle]}>
      <PressableScale
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={config.label}
        haptic={!focused}
        pressedScale={0.94}
        onPress={onPress}
        style={styles.itemPress}
      >
        <View style={{ width: config.iconSize, height: config.iconSize }}>
          <Image
            source={config.icon}
            tintColor={colors.textInactive}
            style={StyleSheet.absoluteFill}
          />
          <Animated.View style={[StyleSheet.absoluteFill, activeIconStyle]}>
            <Image source={config.icon} tintColor={colors.primary} style={StyleSheet.absoluteFill} />
          </Animated.View>
        </View>
        <Animated.View style={[styles.labelSlot, labelSlotStyle]}>
          <Text variant="caption" color="textPrimary" numberOfLines={1} style={styles.label}>
            {config.label}
          </Text>
        </Animated.View>
      </PressableScale>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.xxs,
    paddingHorizontal: screenGutter,
    paddingTop: scale(32),
    borderTopLeftRadius: radius.md,
    borderTopRightRadius: radius.md,
    overflow: 'hidden',
  },
  mainBar: {
    width: MAIN_BAR_WIDTH,
    height: BAR_HEIGHT,
    padding: BAR_PADDING,
    borderRadius: radius.full,
  },
  track: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: colors.surfaceSelected,
    borderRadius: radius.full,
  },
  item: {
    height: '100%',
    overflow: 'hidden',
  },
  itemPress: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Clips the label so it unveils left → right as the tab opens.
  labelSlot: {
    height: typography.caption.lineHeight,
    overflow: 'hidden',
  },
  label: {
    position: 'absolute',
    left: LABEL_GAP,
    top: 0,
  },
  measure: {
    position: 'absolute',
    opacity: 0,
    flexDirection: 'row',
    top: 0,
    left: 0,
  },
  orbBar: {
    height: BAR_HEIGHT,
    padding: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
  },
  orb: {
    width: ORB,
    height: ORB,
  },
});
