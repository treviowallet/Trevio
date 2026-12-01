import { Image, type ImageSource } from 'expo-image';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { colors, PressableScale, scale, spacing, Text } from '@/design-system';

type Props = {
  label: string;
  value: string;
  /** Flag / token icon before the texts (Figma "Você envia"). */
  icon?: ImageSource;
  /** Element after the texts (an institution logo, a switch…). */
  trailing?: ReactNode;
  /** Shows the pencil; tapping it edits this value. */
  onEdit?: () => void;
};

const ICON = scale(24);
const ICON_WELL = scale(32);

/** Figma review row: small gray label over the value, divider below. */
export function ReviewRow({ label, value, icon, trailing, onEdit }: Props) {
  return (
    <View style={[styles.row, icon ? styles.rowWithIcon : null]}>
      {icon && (
        <View style={styles.iconWell}>
          <Image source={icon} style={styles.icon} accessibilityIgnoresInvertColors />
        </View>
      )}
      <View style={styles.texts}>
        <Text variant="caption" color="textRowSecondary">
          {label}
        </Text>
        <Text variant="label" color="textPrimary" numberOfLines={1} ellipsizeMode="middle">
          {value}
        </Text>
      </View>
      {trailing}
      {onEdit && (
        <PressableScale
          haptic={false}
          hitSlop={12}
          accessibilityLabel={`Editar ${label.toLowerCase()}`}
          onPress={onEdit}
        >
          <Image source={require('@/assets/icons/deposit/pencil.svg')} style={styles.pencil} />
        </PressableScale>
      )}
    </View>
  );
}

const LOGO = scale(36);

/** Bank / network mark on the right of a row; initial in a circle if no logo. */
export function InstitutionLogo({ name, logo }: { name: string; logo?: ImageSource }) {
  if (logo) {
    return <Image source={logo} style={styles.logo} accessibilityIgnoresInvertColors />;
  }
  return (
    <View style={[styles.logo, styles.initial]}>
      <Text variant="label" color="textStrong">
        {name.replace(/^Rede /, '').slice(0, 1)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth * 2,
    borderBottomColor: colors.divider,
  },
  /** Figma: icon rows start at the edge (the icon well brings its own inset). */
  rowWithIcon: {
    paddingLeft: 0,
  },
  iconWell: {
    width: ICON_WELL,
    height: ICON_WELL,
    borderRadius: ICON_WELL / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(242,242,242,0.56)',
  },
  icon: {
    width: ICON,
    height: ICON,
    borderRadius: ICON / 2,
  },
  texts: {
    flex: 1,
    gap: 2,
  },
  pencil: {
    width: scale(20),
    height: scale(20),
  },
  logo: {
    width: LOGO,
    height: LOGO,
    borderRadius: LOGO / 2,
  },
  initial: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceMuted,
  },
});
