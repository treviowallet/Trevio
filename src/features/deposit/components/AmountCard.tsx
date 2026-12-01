import { Image, type ImageSource } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import {
  Caret,
  colors,
  PressableScale,
  radius,
  scale,
  spacing,
  Text,
  type ColorToken,
} from '@/design-system';

type Props = {
  label: string;
  labelColor: ColorToken;
  /** Formatted amount, or null when empty (shows the placeholder). */
  amount: string | null;
  placeholder: string;
  amountColor: ColorToken;
  chipFlag: ImageSource;
  chipLabel: string;
  /** This card is the one receiving keypad input. */
  active: boolean;
  onPress: () => void;
};

/** Figma "Você compra" / "Você recebe" card. */
export function AmountCard({
  label,
  labelColor,
  amount,
  placeholder,
  amountColor,
  chipFlag,
  chipLabel,
  active,
  onPress,
}: Props) {
  return (
    <PressableScale
      haptic={false}
      pressedScale={0.99}
      onPress={onPress}
      accessibilityLabel={`${label}: ${amount ?? placeholder} ${chipLabel}`}
      accessibilityState={{ selected: active }}
      style={styles.card}
    >
      <Text variant="label" color={labelColor}>
        {label}
      </Text>

      <View style={styles.row}>
        <View style={styles.amountRow}>
          <Text
            variant="amount"
            color={amount ? amountColor : 'textFaint'}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
            style={styles.amountText}
          >
            {amount ?? placeholder}
          </Text>
          {active && <Caret height={scale(26)} width={2} color={colors.textAction} />}
        </View>

        <View style={styles.chip}>
          <Image source={chipFlag} style={styles.flag} />
          <Text variant="label" color="textAction">
            {chipLabel}
          </Text>
        </View>
      </View>
    </PressableScale>
  );
}

const FLAG = scale(24);

const styles = StyleSheet.create({
  card: {
    alignSelf: 'stretch',
    gap: spacing.sm,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  amountRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  amountText: {
    flexShrink: 1,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
    paddingLeft: spacing.xxs,
    paddingRight: spacing.xs,
    paddingVertical: 3,
    backgroundColor: colors.chip,
    borderRadius: scale(32),
  },
  flag: {
    width: FLAG,
    height: FLAG,
    borderRadius: FLAG / 2,
  },
});
