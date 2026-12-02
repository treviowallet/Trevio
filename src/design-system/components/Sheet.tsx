import { Image } from 'expo-image';
import { useEffect, useState, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, duration, easing, scale, screenGutter, spacing } from '../tokens';
import { ToastHost } from '../toast/ToastHost';
import { GlassSurface } from './GlassSurface';
import { PressableScale } from './PressableScale';
import { SheetGrabber } from './SheetGrabber';

export type SheetProps = {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
  /** Shows the round close (X) button in the top-right corner. */
  showClose?: boolean;
  /**
   * Shows a grabber bar and lets the user drag the sheet down to dismiss it
   * (Figma QR code sheet).
   */
  showHandle?: boolean;
};

const RADIUS = scale(32);
const CLOSE_SIZE = scale(32);
/** Drag distance (pt) or flick speed (pt/s) that dismisses on release. */
const DISMISS_DISTANCE = 120;
const DISMISS_VELOCITY = 900;
/** Downward travel before the pan activates — keeps taps on buttons working. */
const ACTIVATE_AFTER = 10;

/**
 * Floating bottom card over a dimmed backdrop. Slides up and fades in with
 * ease-out timing — no springs. Closes on the X, a backdrop tap, the Android
 * back button, the iOS accessibility escape gesture and — with `showHandle` —
 * by dragging it down (it follows the finger; released short of the threshold
 * it eases back into place).
 */
export function Sheet({ visible, onClose, children, showClose = true, showHandle }: SheetProps) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const [mounted, setMounted] = useState(visible);
  const progress = useSharedValue(0);
  const dragY = useSharedValue(0);

  // Mount immediately on open; unmount only after the exit animation.
  if (visible && !mounted) setMounted(true);

  useEffect(() => {
    if (!mounted) return;
    if (visible) dragY.set(0);
    const config = {
      duration: reducedMotion ? 0 : visible ? duration.slow : duration.base,
      easing: easing.out,
    };
    progress.set(
      withTiming(visible ? 1 : 0, config, (finished) => {
        if (finished && !visible) runOnJS(setMounted)(false);
      }),
    );
  }, [visible, mounted, progress, dragY, reducedMotion]);

  const pan = usePanGesture({
    enabled: !!showHandle,
    activeOffsetY: ACTIVATE_AFTER,
    onUpdate: (e) => {
      'worklet';
      // Only downward; the sheet never lifts past its resting position.
      dragY.set(Math.max(0, e.translationY));
    },
    onDeactivate: (e) => {
      'worklet';
      if (e.translationY > DISMISS_DISTANCE || e.velocityY > DISMISS_VELOCITY) {
        runOnJS(onClose)();
      } else {
        dragY.set(withTiming(0, { duration: duration.base, easing: easing.out }));
      }
    },
  });

  const backdropStyle = useAnimatedStyle(() => ({
    // Fades as the sheet is dragged away, then with the close animation.
    opacity: progress.get() * (1 - Math.min(dragY.get() / (DISMISS_DISTANCE * 3), 0.6)),
  }));
  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.get()) * height * 0.6 + dragY.get() }],
  }));

  if (!mounted) return null;

  return (
    <Modal transparent visible statusBarTranslucent animationType="none" onRequestClose={onClose}>
      {/* Gestures inside a Modal need their own root. */}
      <GestureHandlerRootView style={styles.root}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Fechar"
          />
        </Animated.View>

        <View
          style={[styles.positioner, { paddingBottom: Math.max(insets.bottom - 18, spacing.md) }]}
          pointerEvents="box-none"
        >
          <GestureDetector gesture={pan}>
            <Animated.View
              style={[styles.card, showHandle && styles.cardWithHandle, cardStyle]}
              accessibilityViewIsModal
              onAccessibilityEscape={onClose}
            >
              {showHandle && (
                // Visual grabber; for VoiceOver (which can't drag) it's a close button.
                <Pressable
                  onPress={onClose}
                  hitSlop={{ top: 12, bottom: 12, left: 24, right: 24 }}
                  accessibilityRole="button"
                  accessibilityLabel="Fechar"
                  accessibilityHint="Arraste para baixo ou toque duas vezes para fechar"
                >
                  <SheetGrabber />
                </Pressable>
              )}
              {children}

              {showClose && (
                <PressableScale
                  accessibilityLabel="Fechar"
                  haptic={false}
                  pressedScale={0.9}
                  hitSlop={6}
                  onPress={onClose}
                  style={styles.closeHit}
                >
                  <GlassSurface interactive tone="light" style={styles.close}>
                    <Image source={require('@/assets/icons/home/x.svg')} style={styles.closeIcon} />
                  </GlassSurface>
                </PressableScale>
              )}
            </Animated.View>
          </GestureDetector>
        </View>

        {/* Android modals are separate windows: toasts need a host in here. */}
        <ToastHost inModal />
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  backdrop: {
    backgroundColor: colors.overlay,
  },
  positioner: {
    flex: 1,
    justifyContent: 'flex-end',
    paddingHorizontal: screenGutter,
  },
  card: {
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: scale(20),
    paddingVertical: spacing.lg,
    backgroundColor: colors.canvas,
    borderRadius: RADIUS,
    borderCurve: 'continuous',
  },
  cardWithHandle: {
    paddingTop: spacing.md,
  },
  closeHit: {
    position: 'absolute',
    top: spacing.md,
    right: spacing.md,
  },
  close: {
    width: CLOSE_SIZE,
    height: CLOSE_SIZE,
    borderRadius: CLOSE_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeIcon: {
    width: scale(16),
    height: scale(16),
  },
});
