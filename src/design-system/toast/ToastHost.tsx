import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FullWindowOverlay } from 'react-native-screens';
import Svg, { Circle, Path } from 'react-native-svg';

import { Text } from '../components/Text';
import { colors, duration, easing, radius, scale, spacing } from '../tokens';
import { useToastStore, type ToastItem } from './store';

const ICON = scale(20);
const ENTER_OFFSET = -scale(16);

/**
 * Renders the current toast as a floating pill under the status bar
 * (reference: iOS "Passkey created"). Mount once at the app root.
 *
 * On iOS it lives in a FullWindowOverlay, so it shows above native modals
 * (our sheets) too. `inModal` mounts an extra host inside a modal on Android,
 * where modals are separate windows.
 */
export function ToastHost({ inModal = false }: { inModal?: boolean }) {
  if (inModal) return Platform.OS === 'android' ? <ToastView /> : null;
  if (Platform.OS === 'ios') {
    return (
      <FullWindowOverlay>
        <ToastView />
      </FullWindowOverlay>
    );
  }
  return <ToastView />;
}

function ToastView() {
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const current = useToastStore((s) => s.current);
  const hide = useToastStore((s) => s.hide);

  // Keep the last toast mounted while it animates out.
  const [shown, setShown] = useState<ToastItem | null>(current);
  if (current && current !== shown) setShown(current);

  const progress = useSharedValue(0);

  useEffect(() => {
    if (current) {
      progress.set(0);
      progress.set(
        withTiming(1, { duration: reducedMotion ? 0 : duration.base, easing: easing.out }),
      );
      AccessibilityInfo.announceForAccessibility(current.message);
      void Haptics.notificationAsync(
        current.variant === 'success'
          ? Haptics.NotificationFeedbackType.Success
          : Haptics.NotificationFeedbackType.Error,
      );
      const timer = setTimeout(() => hide(current.id), current.duration);
      return () => clearTimeout(timer);
    }
    progress.set(
      withTiming(
        0,
        { duration: reducedMotion ? 0 : duration.base, easing: easing.out },
        (finished) => {
          if (finished) runOnJS(setShown)(null);
        },
      ),
    );
  }, [current, hide, progress, reducedMotion]);

  const style = useAnimatedStyle(() => {
    const p = progress.get();
    return {
      opacity: p,
      transform: reducedMotion
        ? []
        : [{ translateY: (1 - p) * ENTER_OFFSET }, { scale: 0.96 + 0.04 * p }],
    };
  });

  if (!shown) return null;

  return (
    <View style={[styles.layer, { top: insets.top + spacing.xs }]} pointerEvents="box-none">
      <Animated.View style={style}>
        <Pressable
          onPress={() => hide(shown.id)}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          accessibilityLabel={shown.message}
          accessibilityHint="Toque para dispensar"
          style={styles.pill}
        >
          <ToastIcon variant={shown.variant} />
          <Text variant="label" color="textPrimary" numberOfLines={2} style={styles.message}>
            {shown.message}
          </Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

function ToastIcon({ variant }: { variant: ToastItem['variant'] }) {
  const success = variant === 'success';
  return (
    <Svg width={ICON} height={ICON} viewBox="0 0 20 20">
      <Circle cx="10" cy="10" r="10" fill={success ? colors.incoming : colors.danger} />
      {success ? (
        <Path
          d="M5.8 10.3 L8.6 13 L14.2 7.4"
          stroke={colors.onPrimary}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      ) : (
        <Path
          d="M7 7 L13 13 M13 7 L7 13"
          stroke={colors.onPrimary}
          strokeWidth={2}
          strokeLinecap="round"
          fill="none"
        />
      )}
    </Svg>
  );
}

const styles = StyleSheet.create({
  layer: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: scale(44),
    paddingLeft: spacing.sm,
    paddingRight: spacing.md,
    paddingVertical: spacing.xs,
    backgroundColor: colors.background,
    borderRadius: radius.full,
    borderCurve: 'continuous',
    // Soft lift so the white pill reads on white screens.
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  message: {
    flexShrink: 1,
  },
});
