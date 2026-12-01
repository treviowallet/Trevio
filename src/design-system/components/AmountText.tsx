import { useEffect, useEffectEvent, useState } from 'react';
import { type LayoutChangeEvent, type StyleProp, StyleSheet, type TextStyle, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { colors, duration, easing, fontFamily } from '../tokens';
import { Text } from './Text';

/** A typed digit. The id keeps it the same element while it moves left. */
export type AmountDigit = { id: number; digit: string };

export type AmountTextProps = {
  /** Digits as typed, cents included ("5", "0", "0", "0" → 50,00). */
  digits: AmountDigit[];
  /** "US$ ", "R$ ", "€ " — stays still. */
  prefix: string;
  fontSize: number;
  lineHeight: number;
  accessibilityLabel?: string;
};

const DECIMALS = 2;
/** Glide of the digits already there when one is added or removed. */
const MOVE_MS = duration.base;
const ENTER_MS = duration.base;
const EXIT_MS = 160;
/** A new digit starts this small, a little below, and grows into place. */
const FROM_SCALE = 0.6;
const FROM_DROP = 0.14; // × font size

type Token = { key: string; char: string };
type Placed = Token & { x: number };
type Widths = { prefix: number; digit: number; comma: number; dot: number };

/**
 * Amount being typed on the number pad. A new digit doesn't pop in: it fades
 * up from a smaller size near the baseline while the others glide over to
 * make room, and a removed digit fades away the same way. When the number
 * outgrows the width it shrinks smoothly instead of jumping a size.
 *
 * Each glyph is placed by hand (measured widths + animated x) rather than with
 * layout animations, so it behaves the same on iOS and web.
 */
export function AmountText({
  digits,
  prefix,
  fontSize,
  lineHeight,
  accessibilityLabel,
}: AmountTextProps) {
  const [widths, setWidths] = useState<Widths | null>(null);
  const [available, setAvailable] = useState(0);

  const glyphStyle = [
    styles.glyph,
    { fontSize, lineHeight, color: digits.length ? colors.textBalance : colors.textFaint },
  ];

  const placed = widths ? place(buildTokens(digits), widths) : [];
  const total = widths
    ? widths.prefix + (placed.length ? placed[placed.length - 1].x + widthOf(placed[placed.length - 1].char, widths) : 0)
    : 0;

  // Glyphs on screen at first layout appear still (coming back from review).
  const [initialKeys, setInitialKeys] = useState<Set<string> | null>(null);
  if (widths && initialKeys === null) setInitialKeys(new Set(placed.map((t) => t.key)));

  // Removed digits linger briefly where they were, fading out.
  const [previous, setPrevious] = useState<Placed[]>(placed);
  const [ghosts, setGhosts] = useState<Placed[]>([]);
  if (previous !== placed && !samePlacement(previous, placed)) {
    const keys = new Set(placed.map((t) => t.key));
    const gone = previous.filter((t) => !keys.has(t.key) && t.key.startsWith('d'));
    setPrevious(placed);
    if (gone.length) setGhosts((g) => [...g.filter((x) => !keys.has(x.key)), ...gone]);
  }

  const fit = useSharedValue(1);
  const target = available > 0 && total > available ? available / total : 1;
  useEffect(() => {
    fit.set(withTiming(target, { duration: MOVE_MS, easing: easing.out }));
  }, [fit, target]);
  const fitStyle = useAnimatedStyle(() => ({ transform: [{ scale: fit.get() }] }));

  return (
    <View
      style={{ height: lineHeight }}
      onLayout={(e: LayoutChangeEvent) => setAvailable(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="text"
      accessibilityLabel={accessibilityLabel}
    >
      {/* Off-screen ruler: the widths every glyph is placed with. */}
      <Ruler prefix={prefix} style={glyphStyle} onMeasure={setWidths} />

      {widths && (
        <Animated.View style={[styles.line, fitStyle]}>
          <Text style={glyphStyle}>{prefix}</Text>
          {placed.map((t) => (
            <Glyph
              key={t.key}
              char={t.char}
              x={widths.prefix + t.x}
              fontSize={fontSize}
              animateIn={initialKeys !== null && !initialKeys.has(t.key)}
              style={glyphStyle}
            />
          ))}
          {ghosts.map((t) => (
            <Ghost
              key={`ghost-${t.key}`}
              char={t.char}
              x={widths.prefix + t.x}
              fontSize={fontSize}
              style={glyphStyle}
              onDone={() => setGhosts((g) => g.filter((x) => x.key !== t.key))}
            />
          ))}
        </Animated.View>
      )}
    </View>
  );
}

type GlyphProps = {
  char: string;
  x: number;
  fontSize: number;
  animateIn: boolean;
  style: StyleProp<TextStyle>;
};

function Glyph({ char, x, fontSize, animateIn, style }: GlyphProps) {
  const reducedMotion = useReducedMotion();
  const tx = useSharedValue(x);
  const shown = useSharedValue(animateIn && !reducedMotion ? 0 : 1);

  useEffect(() => {
    tx.set(reducedMotion ? x : withTiming(x, { duration: MOVE_MS, easing: easing.out }));
  }, [tx, x, reducedMotion]);
  useEffect(() => {
    shown.set(withTiming(1, { duration: ENTER_MS, easing: easing.out }));
  }, [shown]);

  const animated = useAnimatedStyle(() => {
    const p = shown.get();
    return {
      opacity: p,
      transform: [
        { translateX: tx.get() },
        { translateY: (1 - p) * fontSize * FROM_DROP },
        { scale: FROM_SCALE + (1 - FROM_SCALE) * p },
      ],
    };
  });

  return (
    <Animated.View style={[styles.slot, animated]}>
      <Text style={style}>{char}</Text>
    </Animated.View>
  );
}

function Ghost({
  char,
  x,
  fontSize,
  style,
  onDone,
}: Omit<GlyphProps, 'animateIn'> & { onDone: () => void }) {
  const shown = useSharedValue(1);
  const finish = useEffectEvent(onDone);
  useEffect(() => {
    shown.set(withTiming(0, { duration: EXIT_MS, easing: easing.out }));
    const timer = setTimeout(() => finish(), EXIT_MS + 20);
    return () => clearTimeout(timer);
  }, [shown]);

  const animated = useAnimatedStyle(() => {
    const p = shown.get();
    return {
      opacity: p,
      transform: [
        { translateX: x },
        { translateY: (1 - p) * fontSize * FROM_DROP },
        { scale: FROM_SCALE + (1 - FROM_SCALE) * p },
      ],
    };
  });

  return (
    <Animated.View style={[styles.slot, animated]} pointerEvents="none">
      <Text style={style}>{char}</Text>
    </Animated.View>
  );
}

/** Measures the prefix, a digit and both separators in the current style. */
function Ruler({
  prefix,
  style,
  onMeasure,
}: {
  prefix: string;
  style: StyleProp<TextStyle>;
  onMeasure: (w: Widths) => void;
}) {
  // Layout events arrive one by one; collect them until all four are in.
  const [found, setFound] = useState<Partial<Widths>>({});
  const report = useEffectEvent(onMeasure);
  useEffect(() => {
    const { prefix: p, digit, comma, dot } = found;
    if (p != null && digit != null && comma != null && dot != null) {
      report({ prefix: p, digit, comma, dot });
    }
  }, [found]);
  const record = (key: keyof Widths, e: LayoutChangeEvent) => {
    const width = e.nativeEvent.layout.width;
    setFound((f) => (f[key] === width ? f : { ...f, [key]: width }));
  };
  return (
    <View style={styles.ruler} pointerEvents="none" aria-hidden>
      <Text style={style} onLayout={(e) => record('prefix', e)}>
        {prefix}
      </Text>
      <Text style={style} onLayout={(e) => record('digit', e)}>
        0
      </Text>
      <Text style={style} onLayout={(e) => record('comma', e)}>
        ,
      </Text>
      <Text style={style} onLayout={(e) => record('dot', e)}>
        .
      </Text>
    </View>
  );
}

/**
 * "5","0","0","0" → 5 0 , 0 0. Padding zeros ("0,05") and separators are keyed
 * by position, so they stay put; typed digits are keyed by id, so they move.
 */
function buildTokens(digits: AmountDigit[]): Token[] {
  const padCount = Math.max(0, DECIMALS + 1 - digits.length);
  const all: Token[] = [
    ...Array.from({ length: padCount }, (_, i) => ({ key: `pad${i}`, char: '0' })),
    ...digits.map((d) => ({ key: `d${d.id}`, char: d.digit })),
  ];
  const out: Token[] = [];
  all.forEach((token, i) => {
    const fromRight = all.length - i; // this digit and the ones after it
    out.push(token);
    if (fromRight === DECIMALS + 1) out.push({ key: 'comma', char: ',' });
    const intAfter = fromRight - DECIMALS - 1; // integer digits after this one
    if (intAfter > 0 && intAfter % 3 === 0) out.push({ key: `sep${intAfter / 3}`, char: '.' });
  });
  return out;
}

function widthOf(char: string, w: Widths) {
  return char === ',' ? w.comma : char === '.' ? w.dot : w.digit;
}

function place(tokens: Token[], w: Widths): Placed[] {
  let x = 0;
  return tokens.map((t) => {
    const p = { ...t, x };
    x += widthOf(t.char, w);
    return p;
  });
}

function samePlacement(a: Placed[], b: Placed[]) {
  return a.length === b.length && a.every((t, i) => t.key === b[i].key && t.x === b[i].x);
}

const styles = StyleSheet.create({
  line: {
    flex: 1,
    transformOrigin: 'left center',
  },
  slot: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
  ruler: {
    position: 'absolute',
    flexDirection: 'row',
    opacity: 0,
  },
  glyph: {
    fontFamily: fontFamily.medium,
    // Equal-width digits, so every digit slot is the same size.
    fontVariant: ['tabular-nums'],
  },
});
