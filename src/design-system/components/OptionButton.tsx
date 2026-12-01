import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';

import { colors, radius, sizes, spacing } from '../tokens';
import { PressableScale, type PressableScaleProps } from './PressableScale';
import { Text } from './Text';

export type OptionButtonProps = Omit<PressableScaleProps, 'children'> & {
  label: string;
  icon?: ReactNode;
};

/** Left-aligned row with an icon, used for "Continuar com Apple/Google". */
export function OptionButton({ label, icon, style, ...rest }: OptionButtonProps) {
  return (
    <PressableScale
      accessibilityLabel={label}
      pressedScale={0.98}
      style={[styles.base, style]}
      {...rest}
    >
      {icon}
      <Text variant="label" numberOfLines={1}>
        {label}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: {
    height: sizes.control,
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderCurve: 'continuous',
  },
});
