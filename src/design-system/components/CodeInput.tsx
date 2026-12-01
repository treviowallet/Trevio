import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  AccessibilityInfo,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  interpolateColor,
  Keyframe,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { colors, duration, easing, radius, scale, sizes, spacing, typography } from '../tokens';
import { Text } from './Text';

export type CodeInputStatus = 'idle' | 'verifying' | 'error' | 'success';

export type CodeInputProps = {
  value: string;
  onChangeText: (value: string) => void;
  length?: number;
  autoFocus?: boolean;
  /**
   * - verifying: digits turn gray, a light band sweeps across, input locks
   * - error: calm shake, red tint, then the code fades out and clears
   * - success: boxes slide together and morph into a "Verificado" chip
   */
  status?: CodeInputStatus;
  /** Clear the boxes shortly after the error shake. */
  clearOnError?: boolean;
  successLabel?: string;
  /** Called once when the user fills the last box. */
  onComplete?: (code: string) => void;
};

const CELL = sizes.control;
const BORDER = 2;
const CARET_HEIGHT = scale(18);
const BAND_WIDTH = scale(64);
const CHIP_WIDTH = scale(136);
const CHECK_SIZE = scale(16);
const CHECK_LENGTH = 14;
/** Stagger between boxes when a whole code arrives at once (paste/autofill). */
const FILL_STAGGER = 45;
const ERROR_CLEAR_DELAY = 650;

const AnimatedPath = Animated.createAnimatedComponent(Path);

/**
 * One-time-code input. A single hidden TextInput drives the visual boxes, so
 * paste and iOS code autofill (`oneTimeCode`) work natively. Motion follows
 * the product rule: smooth ease-out timing only, no springs.
 */
export function CodeInput({
  value,
  onChangeText,
  length = 6,
  autoFocus,
  status = 'idle',
  clearOnError = true,
  successLabel = 'Verificado',
  onComplete,
}: CodeInputProps) {
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [focused, setFocused] = useState(false);
  const [rowWidth, setRowWidth] = useState(0);
  const reducedMotion = useReducedMotion();
  const ms = (value: number) => (reducedMotion ? 0 : value);

  // Index the latest multi-digit insertion started from (paste/autofill),
  // derived from the previous value during render (React's documented pattern).
  const [prevValue, setPrevValue] = useState(value);
  const [fillFrom, setFillFrom] = useState(-1);
  if (prevValue !== value) {
    setPrevValue(value);
    setFillFrom(value.length - prevValue.length > 1 ? prevValue.length : -1);
  }

  const gap = rowWidth > 0 ? (rowWidth - length * CELL) / (length - 1) : 0;
  const step = CELL + gap;
  const activeIndex = Math.min(value.length, length - 1);
  const editable = status === 'idle' || status === 'error';
  const showRing = focused && editable && value.length < length;

  // ── Shared animation drivers ────────────────────────────────────────────
  const ringX = useSharedValue(0);
  const ringOpacity = useSharedValue(0);
  const shakeX = useSharedValue(0);
  const errorP = useSharedValue(0);
  const verifyP = useSharedValue(0);
  const shimmerT = useSharedValue(0);
  const successP = useSharedValue(status === 'success' ? 1 : 0);
  const checkP = useSharedValue(status === 'success' ? 1 : 0);
  const digitsOpacity = useSharedValue(1);

  // Focus ring glides between boxes; jumps (no animation) on first layout.
  const lastStep = useRef(0);
  useEffect(() => {
    const x = activeIndex * step;
    if (lastStep.current !== step) {
      lastStep.current = step;
      ringX.set(x);
    } else {
      ringX.set(withTiming(x, { duration: ms(duration.base), easing: easing.out }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, step]);

  useEffect(() => {
    ringOpacity.set(withTiming(showRing ? 1 : 0, { duration: ms(duration.fast) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showRing]);

  // Status transitions.
  useEffect(() => {
    errorP.set(withTiming(status === 'error' ? 1 : 0, { duration: ms(180), easing: easing.out }));
    verifyP.set(withTiming(status === 'verifying' ? 1 : 0, { duration: ms(duration.base) }));
    successP.set(
      withTiming(status === 'success' ? 1 : 0, { duration: ms(520), easing: easing.out }),
    );
    checkP.set(
      status === 'success'
        ? withDelay(ms(320), withTiming(1, { duration: ms(340), easing: easing.out }))
        : withTiming(0, { duration: 0 }),
    );

    if (status === 'verifying' && !reducedMotion) {
      shimmerT.set(0);
      shimmerT.set(
        withRepeat(withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.quad) }), -1, false),
      );
    } else {
      cancelAnimation(shimmerT);
      shimmerT.set(0);
    }

    if (status === 'error') {
      const t = { duration: ms(70), easing: easing.inOut };
      shakeX.set(
        withSequence(
          withTiming(-6, t),
          withTiming(6, t),
          withTiming(-4, t),
          withTiming(4, t),
          withTiming(0, t),
        ),
      );
      AccessibilityInfo.announceForAccessibility('Código inválido');
    }
    if (status === 'success') AccessibilityInfo.announceForAccessibility(successLabel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  // After an error, fade the code out and clear it for the next try.
  useEffect(() => {
    if (status !== 'error' || !clearOnError || value.length === 0) return;
    const fade = setTimeout(() => {
      digitsOpacity.set(withTiming(0, { duration: ms(duration.base) }));
    }, ms(ERROR_CLEAR_DELAY));
    const clear = setTimeout(() => {
      onChangeText('');
      digitsOpacity.set(1);
    }, ms(ERROR_CLEAR_DELAY + duration.base));
    return () => {
      clearTimeout(fade);
      clearTimeout(clear);
    };
    // Only when the error first appears — not on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const handleChange = (text: string) => {
    if (!editable) return;
    const digits = text.replace(/\D/g, '').slice(0, length);
    if (digits === value) return;
    digitsOpacity.set(1);
    onChangeText(digits);
    if (digits.length === length) onComplete?.(digits);
  };

  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shakeX.get() }] }));
  const ringStyle = useAnimatedStyle(() => ({
    opacity: ringOpacity.get(),
    transform: [{ translateX: ringX.get() }],
  }));

  const chipStyle = useAnimatedStyle(() => {
    const s = successP.get();
    return {
      width: interpolate(s, [0, 1], [CELL, CHIP_WIDTH]),
      opacity: interpolate(s, [0.15, 0.55], [0, 1], 'clamp'),
    };
  });
  const chipContentStyle = useAnimatedStyle(() => ({
    opacity: interpolate(successP.get(), [0.55, 1], [0, 1], 'clamp'),
  }));
  const checkProps = useAnimatedProps(() => ({
    strokeDashoffset: CHECK_LENGTH * (1 - checkP.get()),
  }));

  const centerX = rowWidth / 2;

  return (
    <Pressable
      onPress={() => inputRef.current?.focus()}
      disabled={!editable}
      accessible
      accessibilityLabel={`Código de verificação, ${length} dígitos`}
      accessibilityValue={{ text: value.split('').join(' ') || 'vazio' }}
      accessibilityState={{ busy: status === 'verifying', disabled: !editable }}
    >
      <Animated.View
        style={[styles.row, rowStyle]}
        onLayout={(e: LayoutChangeEvent) => setRowWidth(e.nativeEvent.layout.width)}
      >
        {Array.from({ length }, (_, i) => (
          <Cell
            key={i}
            index={i}
            digit={value[i]}
            showCaret={showRing && i === value.length}
            enterDelay={fillFrom >= 0 && i >= fillFrom ? (i - fillFrom) * FILL_STAGGER : 0}
            offsetToCenter={centerX - (i * step + CELL / 2)}
            cellLeft={i * step}
            rowWidth={rowWidth}
            reducedMotion={reducedMotion}
            errorP={errorP}
            verifyP={verifyP}
            shimmerT={shimmerT}
            successP={successP}
            digitsOpacity={digitsOpacity}
          />
        ))}

        {/* The single focus ring that glides from box to box. */}
        <Animated.View pointerEvents="none" style={[styles.ring, ringStyle]} />

        {/* "Verificado" chip the boxes morph into on success. */}
        <View pointerEvents="none" style={styles.chipSlot}>
          <Animated.View style={[styles.chip, chipStyle]}>
            <Animated.View style={[styles.chipContent, chipContentStyle]}>
              <Svg width={CHECK_SIZE} height={CHECK_SIZE} viewBox="0 0 16 16" fill="none">
                <AnimatedPath
                  d="M3.5 8.5 L6.75 11.5 L12.5 5"
                  stroke={colors.success}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={CHECK_LENGTH}
                  animatedProps={checkProps}
                />
              </Svg>
              <Text variant="label" color="success" numberOfLines={1}>
                {successLabel}
              </Text>
            </Animated.View>
          </Animated.View>
        </View>
      </Animated.View>

      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={handleChange}
        maxLength={length}
        editable={editable}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        autoFocus={autoFocus}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        caretHidden
        style={styles.hiddenInput}
      />
    </Pressable>
  );
}

type CellProps = {
  index: number;
  digit: string | undefined;
  showCaret: boolean;
  enterDelay: number;
  offsetToCenter: number;
  cellLeft: number;
  rowWidth: number;
  reducedMotion: boolean;
  errorP: SharedValue<number>;
  verifyP: SharedValue<number>;
  shimmerT: SharedValue<number>;
  successP: SharedValue<number>;
  digitsOpacity: SharedValue<number>;
};

function Cell({
  digit,
  showCaret,
  enterDelay,
  offsetToCenter,
  cellLeft,
  rowWidth,
  reducedMotion,
  errorP,
  verifyP,
  shimmerT,
  successP,
  digitsOpacity,
}: CellProps) {
  const filled = digit !== undefined;

  const cellStyle = useAnimatedStyle(() => {
    const e = errorP.get();
    const s = successP.get();
    return {
      backgroundColor: interpolateColor(e, [0, 1], [colors.surface, colors.dangerSurface]),
      borderColor: filled
        ? interpolateColor(e, [0, 1], [colors.borderFocus, colors.danger])
        : 'transparent',
      opacity: interpolate(s, [0, 0.6], [1, 0], 'clamp'),
      transform: [{ translateX: offsetToCenter * s }, { scale: 1 - 0.15 * s }],
    };
  });

  const digitStyle = useAnimatedStyle(() => {
    const e = errorP.get();
    const v = verifyP.get();
    const base = interpolateColor(e, [0, 1], [colors.textInput, colors.danger]);
    return {
      color: interpolateColor(v, [0, 1], [base, colors.textDisabled]),
      opacity: digitsOpacity.get(),
    };
  });

  const bandStyle = useAnimatedStyle(() => ({
    opacity: verifyP.get(),
    transform: [
      { translateX: shimmerT.get() * (rowWidth + BAND_WIDTH) - BAND_WIDTH - cellLeft },
    ],
  }));

  return (
    <Animated.View style={[styles.cell, cellStyle]}>
      <Animated.View pointerEvents="none" style={[styles.band, bandStyle]}>
        <LinearGradient
          colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.95)', 'rgba(255,255,255,0)']}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      {filled ? (
        <Animated.Text
          // Remount per digit so each new digit gets its entrance.
          key={digit}
          entering={reducedMotion ? undefined : digitEntering.delay(enterDelay)}
          maxFontSizeMultiplier={1.4}
          style={[typography.label, digitStyle]}
        >
          {digit}
        </Animated.Text>
      ) : showCaret ? (
        <Caret reducedMotion={reducedMotion} />
      ) : (
        <Text variant="label" color="textPlaceholder">
          0
        </Text>
      )}
    </Animated.View>
  );
}

/** Thin caret with a soft (eased, not hard on/off) blink. */
function Caret({ reducedMotion }: { reducedMotion: boolean }) {
  const opacity = useSharedValue(1);

  useEffect(() => {
    if (reducedMotion) return;
    opacity.set(
      withRepeat(withTiming(0.15, { duration: 560, easing: Easing.inOut(Easing.quad) }), -1, true),
    );
    return () => cancelAnimation(opacity);
  }, [opacity, reducedMotion]);

  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return <Animated.View style={[styles.caret, style]} />;
}

/** Digits rise into place out of a slight shrink + fade (RN has no text blur). */
const digitEntering = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.6 }, { translateY: 4 }] },
  100: {
    opacity: 1,
    transform: [{ scale: 1 }, { translateY: 0 }],
    easing: Easing.out(Easing.cubic),
  },
}).duration(duration.base);

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    height: CELL,
  },
  cell: {
    width: CELL,
    height: CELL,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: radius.md,
    borderCurve: 'continuous',
    borderWidth: BORDER,
  },
  band: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: BAND_WIDTH,
  },
  ring: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: CELL,
    height: CELL,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    borderWidth: BORDER,
    borderColor: colors.borderFocus,
  },
  caret: {
    width: 1.5,
    height: CARET_HEIGHT,
    borderRadius: 1,
    backgroundColor: colors.primary,
  },
  chipSlot: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: {
    height: CELL,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: colors.successSurface,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    borderWidth: BORDER,
    borderColor: colors.success,
  },
  chipContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs + 2,
  },
  hiddenInput: {
    ...StyleSheet.absoluteFill,
    opacity: 0,
  },
});
