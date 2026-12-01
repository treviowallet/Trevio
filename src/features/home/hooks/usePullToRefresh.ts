import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import {
  runOnJS,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { duration, easing, scale } from '@/design-system';
import { playUiSound } from '@/lib/sound/uiSounds';

/** Pull distance (pt) that arms the refresh. */
const THRESHOLD = scale(72);
/** Space held open at the top for the orb while refreshing. */
export const LOADER_SPACE = scale(56);
/** Keep the loader up at least this long, so a fast refresh doesn't flicker. */
const MIN_VISIBLE_MS = 900;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Custom pull-to-refresh for iOS (uses the rubber-band overscroll):
 * - light haptic when the pull crosses the threshold,
 * - releasing past it holds the content open and runs `onRefresh`,
 * - when it finishes: "refresh done" sound + success haptic, then it eases closed.
 *
 * `start` is also exposed so Android can drive it from a RefreshControl.
 */
export function usePullToRefresh(onRefresh: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = useState(false);
  const scrollY = useSharedValue(0);
  const armed = useSharedValue(false);
  const busy = useSharedValue(false);
  const hold = useSharedValue(0);

  const start = async () => {
    if (refreshing) return;
    setRefreshing(true);
    busy.set(true);
    hold.set(withTiming(1, { duration: duration.base, easing: easing.out }));

    const startedAt = Date.now();
    try {
      await onRefresh();
    } catch {
      // Errors surface through the queries themselves.
    }
    const remaining = MIN_VISIBLE_MS - (Date.now() - startedAt);
    if (remaining > 0) await sleep(remaining);

    playUiSound('refreshDone');
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    hold.set(withTiming(0, { duration: duration.slow, easing: easing.out }));
    armed.set(false);
    busy.set(false);
    setRefreshing(false);
  };

  const onArmed = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (e) => {
      scrollY.set(e.contentOffset.y);
      if (busy.get()) return;
      const crossed = -e.contentOffset.y >= THRESHOLD;
      if (crossed !== armed.get()) {
        armed.set(crossed);
        if (crossed) runOnJS(onArmed)();
      }
    },
    onEndDrag: () => {
      if (armed.get() && !busy.get()) {
        busy.set(true);
        runOnJS(start)();
      }
    },
  });

  /** 0 … 1 for the indicator: pull progress, or 1 while refreshing. */
  const pull = useDerivedValue(() =>
    Math.max(Math.min(Math.max(-scrollY.get(), 0) / THRESHOLD, 1), hold.get()),
  );

  const spacerStyle = useAnimatedStyle(() => ({ height: hold.get() * LOADER_SPACE }));

  return { scrollHandler, pull, refreshing, spacerStyle, start };
}
