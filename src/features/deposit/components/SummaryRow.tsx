import { Image, type ImageSource } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { colors, PressableScale, scale, spacing, Text } from '@/design-system';

type Props = {
  label: string;
  value: string;
  /** Optional flag on the left (pay / receive rows). */
  flag?: ImageSource;
  /** Shows the pencil and makes the row tappable. */
  onEdit?: () => void;
  /** Drop the divider (last row). */
  last?: boolean;
  /** Remove top padding (first row inside a sheet). */
  flushTop?: boolean;
};

const FLAG_BOX = scale(32);
const FLAG = scale(24);

/** Figma "Revise sua compra" row: small gray label over a black value. */
export function SummaryRow({ label, value, flag, onEdit, last, flushTop }: Props) {
  const content = (
    <>
      <View style={styles.left}>
        {flag && (
          <View style={styles.flagBox}>
            <Image source={flag} style={styles.flag} />
          </View>
        )}
        <View style={styles.texts}>
          <Text variant="caption" color="textRowSecondary">
            {label}
          </Text>
          <Text variant="label" color="textPrimary">
            {value}
          </Text>
        </View>
      </View>
      {onEdit && (
        <Image source={require('@/assets/icons/deposit/pencil.svg')} style={styles.pencil} />
      )}
    </>
  );

  const rowStyle = [
    styles.row,
    !flag && styles.rowIndented,
    flushTop && styles.flushTop,
    !last && styles.divider,
  ];

  if (onEdit) {
    return (
      <PressableScale
        haptic={false}
        pressedScale={0.99}
        onPress={onEdit}
        accessibilityLabel={`${label}: ${value}. Editar`}
        style={rowStyle}
      >
        {content}
      </PressableScale>
    );
  }

  return (
    <View style={rowStyle} accessible accessibilityLabel={`${label}: ${value}`}>
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    paddingRight: spacing.md,
  },
  rowIndented: {
    paddingLeft: spacing.md,
  },
  flushTop: {
    paddingTop: 0,
  },
  divider: {
    borderBottomWidth: StyleSheet.hairlineWidth * 2,
    borderBottomColor: colors.divider,
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
  },
  flagBox: {
    width: FLAG_BOX,
    height: FLAG_BOX,
    borderRadius: FLAG_BOX / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.flagBackdrop,
  },
  flag: {
    width: FLAG,
    height: FLAG,
    borderRadius: FLAG / 2,
  },
  texts: {
    gap: 2,
  },
  pencil: {
    width: scale(20),
    height: scale(20),
  },
});
