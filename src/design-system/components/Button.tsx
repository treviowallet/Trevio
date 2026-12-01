import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { colors, radius, sizes, spacing, type ColorToken } from '../tokens';
import { PressableScale, type PressableScaleProps } from './PressableScale';
import { Text } from './Text';

type ButtonVariant = 'primary' | 'secondary';

export type ButtonProps = Omit<PressableScaleProps, 'children'> & {
  title: string;
  variant?: ButtonVariant;
  loading?: boolean;
  /** Optional icon after the title (16pt, Figma "Compartilhar comprovante"). */
  icon?: ReactNode;
};

const VARIANTS: Record<ButtonVariant, { background: ColorToken; text: ColorToken }> = {
  primary: { background: 'primary', text: 'onPrimary' },
  secondary: { background: 'surfaceSecondary', text: 'textPrimary' },
};

/** Full-width 48pt button from the Figma file ("Comece agora" / "Eu já tenho uma conta"). */
export function Button({
  title,
  variant = 'primary',
  loading,
  disabled,
  icon,
  style,
  ...rest
}: ButtonProps) {
  const v = VARIANTS[variant];
  const isDisabled = disabled || loading;

  return (
    <PressableScale
      accessibilityLabel={title}
      disabled={isDisabled}
      style={[
        styles.base,
        { backgroundColor: colors[v.background] },
        isDisabled && styles.disabled,
        style,
      ]}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator color={colors[v.text]} />
      ) : (
        <View style={styles.content}>
          <Text variant="label" color={v.text} numberOfLines={1}>
            {title}
          </Text>
          {icon}
        </View>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: {
    height: sizes.control,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  /** Figma: disabled "Continuar" at 50% opacity. */
  disabled: {
    opacity: 0.5,
  },
});
