import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';
import { Platform, Pressable, StyleSheet, Text as RNText, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { colors, duration, easing, scale } from '../tokens';

export type NumberPadProps = {
  onDigit: (digit: string) => void;
  onBackspace: () => void;
  /** Long-press on backspace. */
  onClear?: () => void;
  disabled?: boolean;
};

const KEYS: [string, string][] = [
  ['1', ''],
  ['2', 'ABC'],
  ['3', 'DEF'],
  ['4', 'GHI'],
  ['5', 'JKL'],
  ['6', 'MNO'],
  ['7', 'PQRS'],
  ['8', 'TUV'],
  ['9', 'WXYZ'],
];

const KEY_HEIGHT = scale(48);
const GAP = scale(6);

/**
 * In-app numeric keypad from the PIN design. Mirrors the iOS number pad
 * (system font, letters under digits) but lives in our layout so the PIN
 * never touches a TextInput or the system keyboard.
 */
export function NumberPad({ onDigit, onBackspace, onClear, disabled }: NumberPadProps) {
  const rows = [KEYS.slice(0, 3), KEYS.slice(3, 6), KEYS.slice(6, 9)];

  return (
    <View style={styles.pad}>
      {rows.map((row, r) => (
        <View key={r} style={styles.row}>
          {row.map(([digit, letters]) => (
            <Key key={digit} label={`${digit}`} disabled={disabled} onPress={() => onDigit(digit)}>
              <RNText style={styles.digit} allowFontScaling={false}>
                {digit}
              </RNText>
              <RNText style={styles.letters} allowFontScaling={false}>
                {letters || ' '}
              </RNText>
            </Key>
          ))}
        </View>
      ))}

      <View style={styles.row}>
        <View style={styles.spacer} />
        <Key label="0" disabled={disabled} onPress={() => onDigit('0')}>
          <RNText style={styles.digit} allowFontScaling={false}>
            0
          </RNText>
        </Key>
        <Key
          label="Apagar"
          plain
          disabled={disabled}
          onPress={onBackspace}
          onLongPress={onClear}
        >
          {Platform.OS === 'ios' ? (
            <SymbolView name="delete.left" size={scale(23)} tintColor={colors.textPrimary} />
          ) : (
            <RNText style={styles.digit}>⌫</RNText>
          )}
        </Key>
      </View>
    </View>
  );
}

type KeyProps = {
  label: string;
  /** No background (backspace). */
  plain?: boolean;
  disabled?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  children: React.ReactNode;
};

/** Key highlights on touch like the iOS keyboard, then fades back. */
function Key({ label, plain, disabled, onPress, onLongPress, children }: KeyProps) {
  const pressed = useSharedValue(0);
  const style = useAnimatedStyle(() => ({ opacity: pressed.get() }));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPressIn={() => {
        pressed.set(withTiming(1, { duration: 40 }));
        void Haptics.selectionAsync();
      }}
      onPressOut={() => pressed.set(withTiming(0, { duration: duration.base, easing: easing.out }))}
      onPress={onPress}
      onLongPress={onLongPress}
      style={[styles.key, !plain && styles.keyFilled]}
    >
      <Animated.View pointerEvents="none" style={[styles.highlight, style]} />
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pad: {
    gap: GAP,
  },
  row: {
    flexDirection: 'row',
    gap: GAP,
    height: KEY_HEIGHT,
  },
  spacer: {
    flex: 1,
  },
  key: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: scale(8.5),
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  keyFilled: {
    backgroundColor: colors.surfaceMuted,
  },
  highlight: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.surfaceIcon,
  },
  // Keypad uses the system font (SF on iOS) like the native number pad.
  digit: {
    fontSize: scale(23),
    lineHeight: scale(28),
    color: colors.textPrimary,
  },
  letters: {
    fontSize: scale(10),
    lineHeight: scale(12),
    fontWeight: '600',
    letterSpacing: 2,
    color: colors.textPrimary,
  },
});
