import { useState, type ReactNode } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { colors, radius, sizes, spacing, typography } from '../tokens';

export type TextFieldProps = Omit<TextInputProps, 'style'> & {
  /** Rendered before the input; receives whether the field has a value. */
  renderIcon?: (state: { filled: boolean; focused: boolean }) => ReactNode;
};

/**
 * 48pt input from the Figma file. A 2pt border is always reserved (transparent
 * when idle) so focusing never shifts the layout.
 */
export function TextField({ renderIcon, onFocus, onBlur, value, ...rest }: TextFieldProps) {
  const [focused, setFocused] = useState(false);
  const filled = !!value;

  return (
    <View style={[styles.container, focused && styles.focused]}>
      {renderIcon?.({ filled, focused })}
      <TextInput
        value={value}
        placeholderTextColor={colors.textPlaceholder}
        selectionColor={colors.primary}
        cursorColor={colors.primary}
        maxFontSizeMultiplier={1.4}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        style={styles.input}
        {...rest}
      />
    </View>
  );
}

const BORDER = 2;

const styles = StyleSheet.create({
  container: {
    height: sizes.control,
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md - BORDER,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    borderWidth: BORDER,
    borderColor: 'transparent',
  },
  focused: {
    borderColor: colors.borderFocus,
  },
  input: {
    flex: 1,
    height: '100%',
    padding: 0,
    fontFamily: typography.label.fontFamily,
    fontSize: typography.label.fontSize,
    color: colors.textInput,
  },
});
