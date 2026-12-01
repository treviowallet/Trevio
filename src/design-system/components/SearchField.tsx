import { Image } from 'expo-image';
import type { ComponentRef, ReactNode, Ref } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { colors, radius, scale, spacing, typography } from '../tokens';

export type SearchFieldProps = Omit<TextInputProps, 'style'> & {
  /** Element at the right end of the field (e.g. a scan button). */
  trailing?: ReactNode;
  ref?: Ref<ComponentRef<typeof TextInput>>;
};

/** Figma "Barra de pesquisa": rounded gray field with a magnifier. */
export function SearchField({ trailing, ref, ...props }: SearchFieldProps) {
  return (
    <View style={[styles.container, trailing ? styles.withTrailing : null]}>
      <Image
        source={require('@/assets/icons/transactions/search.svg')}
        style={styles.icon}
        accessibilityIgnoresInvertColors
      />
      <TextInput
        ref={ref}
        placeholderTextColor={colors.textSearch}
        selectionColor={colors.primary}
        cursorColor={colors.primary}
        returnKeyType="search"
        clearButtonMode={trailing ? 'never' : 'while-editing'}
        autoCorrect={false}
        maxFontSizeMultiplier={1.4}
        style={styles.input}
        {...props}
      />
      {trailing}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    height: scale(44),
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.full,
  },
  /** Figma: the trailing button sits 6pt from the right edge. */
  withTrailing: {
    paddingLeft: spacing.sm,
    paddingRight: scale(6),
  },
  icon: {
    width: scale(16),
    height: scale(16),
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
